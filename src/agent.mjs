import { CostTracker } from './anthropic.mjs';
import { maskApiKey, normalizeEffort, resolveModel } from './config.mjs';

export const DEFAULT_SYSTEM_PROMPT = [
  'You are claude-peer, a concise, token-efficient engineering agent.',
  'Use the provided tools carefully to inspect, edit, and verify files within the workspace.',
  'Never run interactive TTY commands; prefer bounded, non-interactive checks.',
  'Keep final answers concise, factual, and grounded in observed tool outputs.',
  'When asked to review code in a cross-review workflow, finish with a final line: VERDICT: APPROVED or VERDICT: CHANGES_REQUESTED.',
].join('\n');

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
    stream = false,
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
    this.stream = Boolean(stream);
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

  _enqueue(fn) {
    const next = this._queue.then(fn, fn);
    this._queue = next.catch(() => {});
    return next;
  }

  runTurn(userText, options = {}) {
    return this._enqueue(() => this._runTurnInternal(userText, options));
  }

  async _runTurnInternal(userText, { threadId = 'default', systemExtra = '', model = null, effort = undefined } = {}) {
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

    const baseHistory = this.threads.get(threadId) || [];
    const workingMessages = [...baseHistory, { role: 'user', content: prompt }];
    const effectiveSystem = systemExtra
      ? `${this.systemPrompt}\n\n${String(systemExtra).trim()}`
      : this.systemPrompt;

    const turnTracker = new CostTracker();
    let finalText = '';
    let lastStopReason = 'end_turn';
    this._emit('turn.start', { threadId, prompt });
    const endTurn = (result) => {
      this._emit('turn.end', { threadId, ...result });
      return result;
    };

    try {
      for (let turn = 1; turn <= this.maxTurns; turn++) {
        if (this.maxBudgetUsd > 0 && turnTracker.totalCostUsd >= this.maxBudgetUsd) {
          const msg = `Stopped: task budget limit ($${this.maxBudgetUsd.toFixed(4)}) exceeded (spent $${turnTracker.totalCostUsd.toFixed(4)}).`;
          workingMessages.push({ role: 'assistant', content: msg });
          this.threads.set(threadId, pruneThreadHistory(workingMessages, this.maxHistoryMessages));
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

        const activeModel = model ? resolveModel(model) : this.model;
        const activeEffort = effort !== undefined ? normalizeEffort(effort) : this.effort;
        const tools = this.toolset.getDefinitions ? this.toolset.getDefinitions() : this.toolset.definitions;
        const reqOpts = {
          model: activeModel,
          effort: activeEffort,
          system: effectiveSystem,
          messages: workingMessages,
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

        workingMessages.push({ role: 'assistant', content });
        const textChunk = extractTextFromContent(content);
        if (textChunk) finalText = textChunk;

        const toolUses = content.filter((b) => b && b.type === 'tool_use');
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
          this.threads.set(threadId, pruneThreadHistory(workingMessages, this.maxHistoryMessages));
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
          this.threads.set(threadId, pruneThreadHistory(workingMessages, this.maxHistoryMessages));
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
          const result = await this.toolset.execute(tu.name, tu.input);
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
      this.threads.set(threadId, pruneThreadHistory(workingMessages, this.maxHistoryMessages));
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
