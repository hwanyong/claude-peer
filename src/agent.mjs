import { randomUUID } from 'node:crypto';
import { CostTracker } from './anthropic.mjs';
import { maskApiKey, normalizeEffort, resolveModel } from './config.mjs';
import { buildContext } from './context.mjs';

export const DEFAULT_SYSTEM_PROMPT = [
  'You are claude-peer, a concise, token-efficient engineering agent.',
  'Use the provided tools carefully to inspect, edit, and verify files within the workspace.',
  'Never run interactive TTY commands; prefer bounded, non-interactive checks.',
  'Keep final answers concise, factual, and grounded in observed tool outputs.',
  'When asked to review code in a cross-review workflow, finish with a final line: VERDICT: APPROVED or VERDICT: CHANGES_REQUESTED.',
].join('\n');

// How many responses in a row may be cut at max_tokens inside a tool call before the task ends (runTurn).
const TRUNCATED_RETRY_LIMIT = 2;

function extractTextFromContent(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

function isToolResultUserMessage(msg) {
  return (
    msg?.role === 'user' &&
    Array.isArray(msg.content) &&
    msg.content.some((b) => b && b.type === 'tool_result')
  );
}

// Pairs each unexecuted tool_use with an error tool_result and closes the turn, so the next task's request stays valid.
function closeSkippedToolUses(messages, toolUses, reason, closingText) {
  messages.push({
    role: 'user',
    content: toolUses.map((tu) => ({
      type: 'tool_result',
      tool_use_id: tu.id,
      content: reason,
      is_error: true,
    })),
  });
  messages.push({ role: 'assistant', content: closingText });
}

// The convention context goes in front of the first user message of the request, not into the
// stored history, so it stays first after pruning. Block 0 (stable) carries the cache breakpoint;
// block 1 (date, git status) follows it.
function withThreadContext(messages, ctx) {
  if (!ctx || messages.length === 0 || messages[0].role !== 'user') return { messages, contextBreakpoint: null };
  const first = messages[0];
  const rest = typeof first.content === 'string' ? [{ type: 'text', text: first.content }] : first.content;
  return {
    messages: [
      {
        ...first,
        content: [{ type: 'text', text: ctx.stable }, { type: 'text', text: ctx.dynamic }, ...rest],
      },
      ...messages.slice(1),
    ],
    contextBreakpoint: { messageIndex: 0, blockIndex: 0 },
  };
}

// A history read back from a transcript (card --resume) can end where the process was stopped:
// on an assistant tool_use without its tool_result, or on a user message with no reply. Closes
// that turn so the next user prompt makes a valid request. Returns a new array.
export function closeInterruptedHistory(messages) {
  const out = Array.isArray(messages)
    ? messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    : [];
  const last = out[out.length - 1];
  if (!last) return out;
  const pending =
    last.role === 'assistant' && Array.isArray(last.content)
      ? last.content.filter((b) => b && b.type === 'tool_use')
      : [];
  if (pending.length > 0) {
    closeSkippedToolUses(out, pending, 'Skipped: the session was stopped before this tool ran.', 'Interrupted.');
  } else if (last.role === 'user') {
    out.push({ role: 'assistant', content: 'Interrupted.' });
  }
  return out;
}

// History is left byte-identical up to the cap so the next task hits the prompt cache.
// Over the cap it is cut to about half, so the cache breaks once per cap, not on every task.
export function pruneThreadHistory(messages, maxMessages = 24) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  if (messages.length <= maxMessages) return messages;

  let start = messages.length - Math.ceil(maxMessages / 2);
  // Advance start until we begin cleanly on a non-tool_result user message
  while (start < messages.length) {
    const msg = messages[start];
    if (msg?.role === 'user' && !isToolResultUserMessage(msg)) {
      break;
    }
    start += 1;
  }
  if (start < messages.length) {
    return messages.slice(start);
  }
  // Fallback: search backwards for the most recent clean user turn start
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role === 'user' && !isToolResultUserMessage(msg)) {
      return messages.slice(i);
    }
  }
  return [];
}

export class ClaudePeerAgent {
  constructor({
    client,
    model = 'claude-sonnet-5-5',
    effort = null,
    systemPrompt = DEFAULT_SYSTEM_PROMPT,
    toolset,
    maxTurns = 12,
    maxTokens = 16384,
    maxBudgetUsd = 0.5,
    maxHistoryMessages = 24,
    pruneHistory = true,
    maxThreads = 32,
    stream = false,
    contextCwd = null,
    sessionId = null,
    onMessage = null,
  } = {}) {
    if (!client) throw new Error('ClaudePeerAgent requires an AnthropicClient instance');
    if (!toolset) throw new Error('ClaudePeerAgent requires a toolset');
    this.client = client;
    this.model = resolveModel(model);
    this.effort = normalizeEffort(effort);
    this.systemPrompt = systemPrompt || DEFAULT_SYSTEM_PROMPT;
    this.toolset = toolset;
    this.maxTurns = Math.max(1, Number(maxTurns || 12));
    this.maxTokens = Math.max(64, Number(maxTokens || 16384));
    this.maxBudgetUsd = Math.max(0, Number(maxBudgetUsd ?? 0.5));
    this.maxHistoryMessages = Math.max(4, Number(maxHistoryMessages || 24));
    // false keeps every message of a thread (card mode: the transcript and --resume need the whole task).
    this.pruneHistory = pruneHistory !== false;
    // Thread histories kept in memory; past this the least recently used thread is dropped.
    const threadCap = Math.floor(Number(maxThreads ?? 32));
    this.maxThreads = Number.isFinite(threadCap) ? Math.max(1, threadCap) : 32;
    this.stream = Boolean(stream);
    // When set, each thread starts with the convention context read from this folder (src/context.mjs).
    this.contextCwd = contextCwd || null;
    // The session id given to hooks (session_id) and Skill (${CLAUDE_SESSION_ID}): one for every thread of this
    // agent, as Claude Code gives one per session. A hook that keeps state per session_id (Doghoodie opens one
    // terminal tab per session_id) then keeps one per process. A new UUID when unset.
    this.sessionId = sessionId || randomUUID();
    // Called with { threadId, message, stopReason } for each message a task adds to a thread, in order
    // (card mode writes them to the transcript). stopReason is the API stop_reason of an assistant
    // message the API returned, null for other messages. Not an event: SessionHost relays and logs
    // every event, and whole messages do not belong there.
    this.onMessage = typeof onMessage === 'function' ? onMessage : null;
    this.threadContexts = new Map();
    this._listeners = new Set();
    this.threads = new Map();
    this.costTracker = new CostTracker();
    this._queue = Promise.resolve();
  }

  get totalCostUsd() {
    return this.costTracker.totalCostUsd;
  }

  getUsageSnapshot() {
    return this.costTracker.snapshot();
  }

  onEvent(listener) {
    if (typeof listener !== 'function') return () => {};
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  _emit(type, payload = {}) {
    if (this._listeners.size === 0) return;
    const evt = { type, ts: Date.now(), ...payload };
    for (const listener of [...this._listeners]) {
      try {
        listener(evt);
      } catch {
        // listener errors must not break the agent
      }
    }
  }

  getSettings() {
    const apiKey = this.client?.apiKey || '';
    return {
      model: this.model,
      effort: this.effort,
      readOnly: Boolean(this.toolset?.getReadOnly?.() ?? false),
      maxBudgetUsd: this.maxBudgetUsd,
      maxTurns: this.maxTurns,
      maxTokens: this.maxTokens,
      baseUrl: this.client?.baseUrl || '',
      apiKeyMasked: maskApiKey(apiKey),
      hasApiKey: Boolean(apiKey),
    };
  }

  updateSettings(patch = {}) {
    const p = patch && typeof patch === 'object' ? patch : {};
    const changed = [];
    if (p.model !== undefined && String(p.model || '').trim()) {
      this.model = resolveModel(p.model);
      changed.push('model');
    }
    if (p.effort !== undefined) {
      this.effort = normalizeEffort(p.effort);
      changed.push('effort');
    }
    if (p.maxBudgetUsd !== undefined) {
      const n = Number(p.maxBudgetUsd);
      if (Number.isFinite(n) && n >= 0) {
        this.maxBudgetUsd = n;
        changed.push('maxBudgetUsd');
      }
    }
    if (p.maxTurns !== undefined) {
      const n = Number(p.maxTurns);
      if (Number.isFinite(n) && n >= 1) {
        this.maxTurns = Math.floor(n);
        changed.push('maxTurns');
      }
    }
    if (p.maxTokens !== undefined) {
      const n = Number(p.maxTokens);
      if (Number.isFinite(n) && n >= 64) {
        this.maxTokens = Math.floor(n);
        changed.push('maxTokens');
      }
    }
    if (p.readOnly !== undefined && typeof this.toolset?.setReadOnly === 'function') {
      this.toolset.setReadOnly(Boolean(p.readOnly));
      changed.push('readOnly');
    }
    const creds = {};
    if (p.apiKey !== undefined) {
      creds.apiKey = p.apiKey;
      changed.push('apiKey');
    }
    if (p.baseUrl !== undefined && String(p.baseUrl || '').trim()) {
      creds.baseUrl = p.baseUrl;
      changed.push('baseUrl');
    }
    if (Object.keys(creds).length > 0 && typeof this.client?.setCredentials === 'function') {
      this.client.setCredentials(creds);
    }
    const settings = this.getSettings();
    this._emit('config.updated', { changed, settings });
    return settings;
  }

  // Starts a thread from an earlier history (card --resume). The history must end on a closed turn
  // (closeInterruptedHistory).
  loadThread(threadId, messages) {
    this._setThread(threadId, Array.isArray(messages) ? [...messages] : []);
  }

  _storeThread(threadId, messages) {
    this._setThread(threadId, this.pruneHistory ? pruneThreadHistory(messages, this.maxHistoryMessages) : messages);
  }

  // The only writer of this.threads. Map order is use order (oldest first): the key moves to the
  // end, then threads past maxThreads are dropped from the front with their convention context.
  _setThread(threadId, messages) {
    this.threads.delete(threadId);
    this.threads.set(threadId, messages);
    while (this.threads.size > this.maxThreads) {
      const oldest = this.threads.keys().next().value;
      this.threads.delete(oldest);
      this.threadContexts.delete(oldest);
    }
  }

  // Reading a thread counts as a use.
  _readThread(threadId) {
    const history = this.threads.get(threadId);
    if (!history) return [];
    this._setThread(threadId, history);
    return history;
  }

  _enqueue(fn) {
    const next = this._queue.then(fn, fn);
    this._queue = next.catch(() => {});
    return next;
  }

  // Built once per thread and reused, so the cached prefix stays byte-identical across tasks.
  // { prompt, tools }: prompt is the context block (null when empty); tools is the thread's
  // convention tools object (Skill, read-only folders, `paths` rules, PreToolUse hooks).
  async _threadContext(threadId, model) {
    if (!this.contextCwd) return null;
    if (this.threadContexts.has(threadId)) return this.threadContexts.get(threadId);
    const built = await buildContext({ cwd: this.contextCwd, sessionId: this.sessionId, model });
    const ctx = {
      prompt: built.stable ? { stable: built.stable, dynamic: built.dynamic } : null,
      tools: built.tools,
    };
    this.threadContexts.set(threadId, ctx);
    this._emit('context.loaded', {
      threadId,
      stableBytes: built.stableBytes,
      dynamicBytes: built.dynamicBytes,
      files: built.files.length,
      skills: built.skills.length,
      hooks: built.hooks.length,
    });
    return ctx;
  }

  runTurn(userText, options = {}) {
    return this._enqueue(() => this._runTurnInternal(userText, options));
  }

  // readOnly: true runs this task read-only whatever the toolset's (local user's) setting is; it cannot widen that setting.
  async _runTurnInternal(
    userText,
    { threadId = 'default', model = null, effort = undefined, readOnly = false } = {},
  ) {
    const taskReadOnly = readOnly === true;
    const prompt = String(userText ?? '').trim();
    if (!prompt) {
      return {
        text: '',
        turns: 0,
        stopReason: 'empty_input',
        isError: true,
        usage: new CostTracker().snapshot(),
        costUsd: 0,
        totalCostUsd: this.totalCostUsd,
      };
    }

    const baseHistory = this._readThread(threadId);
    const workingMessages = [...baseHistory, { role: 'user', content: prompt }];

    const threadContext = await this._threadContext(threadId, model ? resolveModel(model) : this.model);

    const turnTracker = new CostTracker();
    let finalText = '';
    let lastStopReason = 'end_turn';
    let truncatedInRow = 0;
    const stopReasons = new WeakMap();
    let appended = baseHistory.length;
    const flushAppended = () => {
      if (!this.onMessage) return;
      for (; appended < workingMessages.length; appended++) {
        const message = workingMessages[appended];
        this.onMessage({ threadId, message, stopReason: stopReasons.get(message) ?? null });
      }
    };
    this._emit('turn.start', { threadId, prompt });
    const endTurn = (result) => {
      flushAppended();
      this._emit('turn.end', { threadId, ...result });
      return result;
    };

    try {
      for (let turn = 1; turn <= this.maxTurns; turn++) {
        if (this.maxBudgetUsd > 0 && turnTracker.totalCostUsd >= this.maxBudgetUsd) {
          const msg = `Stopped: task budget limit ($${this.maxBudgetUsd.toFixed(4)}) exceeded (spent $${turnTracker.totalCostUsd.toFixed(4)}).`;
          workingMessages.push({ role: 'assistant', content: msg });
          this._storeThread(threadId, workingMessages);
          return endTurn({
            text: finalText ? `${finalText}\n\n${msg}` : msg,
            turns: turn - 1,
            stopReason: 'budget_exceeded',
            isError: true,
            usage: turnTracker.snapshot(),
            costUsd: turnTracker.totalCostUsd,
            totalCostUsd: this.totalCostUsd,
          });
        }

        flushAppended();

        const activeModel = model ? resolveModel(model) : this.model;
        const activeEffort = effort !== undefined ? normalizeEffort(effort) : this.effort;
        const conventions = threadContext?.tools ?? null;
        const tools = this.toolset.getDefinitions({ readOnly: taskReadOnly, conventions });
        const prepared = withThreadContext(workingMessages, threadContext?.prompt ?? null);
        const reqOpts = {
          model: activeModel,
          effort: activeEffort,
          system: this.systemPrompt,
          messages: prepared.messages,
          contextBreakpoint: prepared.contextBreakpoint,
          tools,
          maxTokens: this.maxTokens,
        };
        if (this.stream || this._listeners.size > 0) {
          reqOpts.stream = true;
          reqOpts.onTextDelta = (text) => this._emit('text.delta', { threadId, turn, text });
        }
        const res = await this.client.createMessage(reqOpts);

        const assistantMsg = res.message;
        const content = Array.isArray(assistantMsg?.content) ? assistantMsg.content : [];
        lastStopReason = assistantMsg?.stop_reason || 'end_turn';

        turnTracker.record(activeModel, res.usage);
        this.costTracker.record(activeModel, res.usage);

        const assistantEntry = { role: 'assistant', content };
        stopReasons.set(assistantEntry, lastStopReason);
        workingMessages.push(assistantEntry);
        flushAppended();
        const textChunk = extractTextFromContent(content);
        if (textChunk) finalText = textChunk;

        const toolUses = content.filter((b) => b && b.type === 'tool_use');
        // A tool call cut at max_tokens has incomplete input. None of the calls of that response run, and the
        // model gets them back as errors and goes on, at most TRUNCATED_RETRY_LIMIT times in a row; past that
        // the task ends as before.
        if (lastStopReason !== 'max_tokens') truncatedInRow = 0;
        if (lastStopReason === 'max_tokens' && toolUses.length > 0 && truncatedInRow < TRUNCATED_RETRY_LIMIT) {
          truncatedInRow += 1;
          const reason =
            `Not run: your response was cut at max_tokens=${this.maxTokens} before its tool calls were complete, ` +
            'so none of them ran. Make the calls again with less content per response: for write_file, write the ' +
            'first part and add the rest with edit_file.';
          for (const tu of toolUses) {
            this._emit('tool.start', { threadId, turn, id: tu.id, name: tu.name, input: tu.input });
            this._emit('tool.end', { threadId, turn, id: tu.id, name: tu.name, isError: true, content: reason });
          }
          workingMessages.push({
            role: 'user',
            content: toolUses.map((tu) => ({ type: 'tool_result', tool_use_id: tu.id, content: reason, is_error: true })),
          });
          continue;
        }
        if (lastStopReason !== 'tool_use' || toolUses.length === 0) {
          let isError = false;
          let outText = finalText;
          if (lastStopReason === 'max_tokens') {
            const warn = `[Warning: response truncated at max_tokens=${this.maxTokens}]`;
            outText = finalText ? `${finalText}\n\n${warn}` : warn;
            isError = !finalText || toolUses.length > 0;
            if (toolUses.length > 0) {
              closeSkippedToolUses(workingMessages, toolUses, 'Skipped: response truncated at max_tokens.', warn);
            }
          }
          this._storeThread(threadId, workingMessages);
          return endTurn({
            text: outText,
            turns: turn,
            stopReason: lastStopReason,
            isError,
            usage: turnTracker.snapshot(),
            costUsd: turnTracker.totalCostUsd,
            totalCostUsd: this.totalCostUsd,
          });
        }

        // Check budget again before executing tools if we already hit cap on this response
        if (this.maxBudgetUsd > 0 && turnTracker.totalCostUsd >= this.maxBudgetUsd) {
          const msg = `Stopped: task budget limit ($${this.maxBudgetUsd.toFixed(4)}) exceeded (spent $${turnTracker.totalCostUsd.toFixed(4)}).`;
          closeSkippedToolUses(workingMessages, toolUses, 'Skipped: task budget limit reached.', msg);
          this._storeThread(threadId, workingMessages);
          return endTurn({
            text: finalText ? `${finalText}\n\n${msg}` : msg,
            turns: turn,
            stopReason: 'budget_exceeded',
            isError: true,
            usage: turnTracker.snapshot(),
            costUsd: turnTracker.totalCostUsd,
            totalCostUsd: this.totalCostUsd,
          });
        }

        const toolResults = [];
        for (const tu of toolUses) {
          this._emit('tool.start', { threadId, turn, id: tu.id, name: tu.name, input: tu.input });
          const result = await this.toolset.execute(tu.name, tu.input, {
            readOnly: taskReadOnly,
            conventions,
            toolUseId: tu.id,
            threadId,
          });
          this._emit('tool.end', {
            threadId,
            turn,
            id: tu.id,
            name: tu.name,
            isError: Boolean(result?.is_error),
            content: String(result?.content ?? ''),
          });
          toolResults.push({
            type: 'tool_result',
            tool_use_id: tu.id,
            content: String(result?.content ?? ''),
            is_error: Boolean(result?.is_error),
          });
        }
        workingMessages.push({ role: 'user', content: toolResults });
      }

      const maxTurnMsg = `Stopped: reached max_turns limit (${this.maxTurns}).`;
      workingMessages.push({ role: 'assistant', content: maxTurnMsg });
      this._storeThread(threadId, workingMessages);
      return endTurn({
        text: finalText ? `${finalText}\n\n${maxTurnMsg}` : maxTurnMsg,
        turns: this.maxTurns,
        stopReason: 'max_turns',
        isError: true,
        usage: turnTracker.snapshot(),
        costUsd: turnTracker.totalCostUsd,
        totalCostUsd: this.totalCostUsd,
      });
    } catch (err) {
      // A thread whose first task failed has no history to evict it by, so its context goes here.
      if (!this.threads.has(threadId)) this.threadContexts.delete(threadId);
      endTurn({
        error: err?.message || String(err),
        isError: true,
        stopReason: 'error',
        usage: turnTracker.snapshot(),
        costUsd: turnTracker.totalCostUsd,
        totalCostUsd: this.totalCostUsd,
      });
      throw err;
    }
  }
}
