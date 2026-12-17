// Tasks of `claude-peer serve`, `tui`, `ask` and `card` on the Agent SDK engine (docs/03-agent-sdk-migration.md,
// P2, P2b and card k76). EngineTaskRunner keeps one query per thread (openEngineQuery, src/engine.mjs): it resumes
// the SDK session of the task's thread (ThreadSessionStore), gives the model peer_send through an SDK MCP server, turns
// the SDK's messages into the attach screen's events, and works out what the task cost.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import * as z from 'zod/v4';
import { DEFAULT_MAX_QUERIES, DEFAULT_MAX_THREADS, maskApiKey, normalizeEffort, resolveModel } from './config.mjs';
import { listModels } from './models-api.mjs';
import {
  buildEngineEnv,
  engineTools,
  inspectAgentsMd,
  defaultEngineConfigDir,
  prepareEngineConfigDir,
  openEngineQuery,
} from './engine.mjs';

// What claude-peer appends to Claude Code's system prompt on every query (0.2.2's src/agent.mjs).
const DEFAULT_SYSTEM_PROMPT = [
  'You are claude-peer, a concise, token-efficient engineering agent.',
  'Use the provided tools carefully to inspect, edit, and verify files within the workspace.',
  'Never run interactive TTY commands; prefer bounded, non-interactive checks.',
  'Keep final answers concise, factual, and grounded in observed tool outputs.',
  'When asked to review code in a cross-review workflow, finish with a final line: VERDICT: APPROVED or VERDICT: CHANGES_REQUESTED.',
].join('\n');

// The peer_send tool of the peers MCP server: its name, its description for the model and its input
// fields (createPeersMcpServer turns them into the zod schema). Moved from 0.2.2's src/tools.mjs.
const PEER_SEND_DEF = Object.freeze({
  name: 'peer_send',
  description:
    'Send a message to another peer-bridge agent (e.g. agy:lead, cc:reviewer). Set expect_reply to true when you need ' +
    "an answer: the receiver's final answer comes back as a reply. In a task from a peer, that reply continues the " +
    'conversation you are in now; otherwise this conversation does not receive it. Without expect_reply the receiver ' +
    'answers only if it calls peer_send itself, and your final answer to such a message reaches no one. To send one long ' +
    'message in parts, pass the thread_id this tool returned for the first part, so the receiver reads them in one ' +
    'history. peer-bridge blocks a send on a thread whose last message came from another peer without reply_expected, ' +
    'and any send past max_hops (hop_count/max_hops in the result); send again without thread_id then.',
  input_schema: {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'Target peer handle or name.' },
      message: { type: 'string', description: 'Message content to send.' },
      thread_id: {
        type: 'string',
        description: 'Thread to add to, such as the one returned for the first part of a message. Omit to start a new thread.',
      },
      expect_reply: {
        type: 'boolean',
        description: "Send the receiver's final answer back to you as a reply (default false).",
      },
    },
    required: ['to', 'message'],
  },
});

// One peer_send call: checks the model's arguments and passes them to handler (PeerBridgeWorker.sendPeerMessage).
// localThread is the thread of the task that called it. Returns { content, is_error } as a tool result.
async function callPeerSend(handler, args = {}, localThread = null) {
  if (typeof handler !== 'function') {
    return { content: 'Error: peer_send is unavailable (not connected to peer-bridge).', is_error: true };
  }
  const to = String(args.to || '').trim();
  const message = String(args.message || '').trim();
  if (!to || !message) {
    return { content: 'Error: peer_send requires non-empty "to" and "message".', is_error: true };
  }
  const threadId = String(args.thread_id || '').trim() || null;
  const out = await handler({ to, message, threadId, expectReply: args.expect_reply === true, localThread });
  return { content: typeof out === 'string' ? out : JSON.stringify(out), is_error: false };
}

// The model sees an SDK MCP tool as mcp__<server>__<tool> (docs/03-agent-sdk-migration.md 2.2, mcp).
export const PEERS_MCP_SERVER = 'peers';
export const PEER_SEND_TOOL = `mcp__${PEERS_MCP_SERVER}__${PEER_SEND_DEF.name}`;

// What Claude Code reports when `resume` names a session it has no file for.
const NO_CONVERSATION = /No conversation found with session ID/;

// Next to the engine's config folder (~/.claude-peer/claude-config) and the card state, so all of
// claude-peer's state stays in ~/.claude-peer.
export function defaultThreadsDir(home = os.homedir()) {
  return path.join(home, '.claude-peer', 'threads');
}

// One file per serve name (--name). A thread key holds the sender's handle and thread_id
// (src/bridge.mjs resolveThreadKey), so the senders of one serve share its file without meeting.
export function threadSessionsPath(name, home = os.homedir()) {
  return path.join(defaultThreadsDir(home), `${encodeURIComponent(name)}.json`);
}

// peer-bridge thread key -> SDK session, in a file that outlives the serve process (O-16). limit is how
// many threads the file keeps, the least recently used dropped first (--max-threads, src/config.mjs
// DEFAULT_MAX_THREADS). The file is
// read on every get and written whole, synchronously, on every set: the threads of one serve, which run at
// the same time, write it one after another in the one JS thread, and a serve
// killed between two tasks loses nothing. Each entry:
//   { sessionId, cwd, totalCostUsd, updatedAt }
// cwd is kept because the SDK files a session under its working folder: a serve started in another
// folder does not resume it. totalCostUsd is the session's total_cost_usd after its last task.
export class ThreadSessionStore {
  constructor({ file, limit = DEFAULT_MAX_THREADS, logger = console } = {}) {
    if (!file) throw new Error('ThreadSessionStore requires a "file"');
    this.file = file;
    this.limit = Math.max(1, Number(limit) || DEFAULT_MAX_THREADS);
    this.logger = logger;
  }

  _read() {
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    try {
      const data = JSON.parse(text);
      return data?.threads && typeof data.threads === 'object' ? data.threads : {};
    } catch (error) {
      this.logger?.warn?.(`[claude-peer] ${this.file} is not JSON (${error.message}); every thread starts a new session.`);
      return {};
    }
  }

  get(threadKey, cwd) {
    const entry = this._read()[threadKey];
    if (!entry?.sessionId || entry.cwd !== cwd) return null;
    return entry;
  }

  set(threadKey, entry) {
    const threads = this._read();
    threads[threadKey] = { ...entry, updatedAt: new Date().toISOString() };
    const kept = Object.entries(threads)
      .sort(([, a], [, b]) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, this.limit);
    this._write(Object.fromEntries(kept));
  }

  // Drops threadKey's entry: its session did not resume.
  forget(threadKey) {
    const threads = this._read();
    if (!(threadKey in threads)) return;
    delete threads[threadKey];
    this._write(threads);
  }

  _write(threads) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    // A rename replaces the file in one step, so a serve killed while writing leaves the old file.
    const temporary = `${this.file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify({ version: 1, threads }, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temporary, this.file);
  }
}

// The peers MCP server of one task. localThread is that task's thread key: a reply the model asks for
// with expect_reply runs in it (src/bridge.mjs _awaitReply). send is PeerBridgeWorker.sendPeerMessage.
export function createPeersMcpServer(send, localThread) {
  const fields = PEER_SEND_DEF.input_schema.properties;
  const peerSend = tool(
    PEER_SEND_DEF.name,
    PEER_SEND_DEF.description,
    {
      to: z.string().describe(fields.to.description),
      message: z.string().describe(fields.message.description),
      thread_id: z.string().optional().describe(fields.thread_id.description),
      expect_reply: z.boolean().optional().describe(fields.expect_reply.description),
    },
    async (args) => {
      let out;
      try {
        out = await callPeerSend(send, args, localThread);
      } catch (error) {
        out = { content: `Error: ${error?.message || String(error)}`, is_error: true };
      }
      return { content: [{ type: 'text', text: out.content }], ...(out.is_error ? { isError: true } : {}) };
    },
    { alwaysLoad: true },
  );
  return createSdkMcpServer({ name: PEERS_MCP_SERVER, tools: [peerSend] });
}

function blockText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

// Turns the SDK messages of one query into the events the old engine gave the attach screen
// (0.2.2's src/agent.mjs runTurn: text.delta, tool.start, tool.end; src/tui.mjs applySessionEventToState).
// turn counts the model's responses: a streamed response arrives as several assistant messages with
// one message id. With partial on, text comes from stream_event deltas and the assistant messages
// give only tool calls; with it off, each text block becomes one text.delta. A subagent's messages
// (parent_tool_use_id set) are left out, as the old engine had no subagents.
export function createEventMapper({ threadId, emit, partial = false }) {
  let turn = 0;
  let lastMessageId = null;
  const toolNames = new Map();
  const startResponse = (id) => {
    if (id && id === lastMessageId) return;
    lastMessageId = id ?? null;
    turn += 1;
  };
  return (message) => {
    if (!message || message.parent_tool_use_id) return;
    if (message.type === 'stream_event') {
      const event = message.event;
      if (event?.type === 'message_start') startResponse(event.message?.id);
      if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
        emit({ type: 'text.delta', threadId, turn, text: event.delta.text });
      }
      return;
    }
    if (message.type === 'assistant') {
      startResponse(message.message?.id);
      for (const block of message.message?.content ?? []) {
        if (block?.type === 'text' && !partial && block.text) emit({ type: 'text.delta', threadId, turn, text: block.text });
        if (block?.type === 'tool_use') {
          toolNames.set(block.id, block.name);
          emit({ type: 'tool.start', threadId, turn, id: block.id, name: block.name, input: block.input });
        }
      }
      return;
    }
    if (message.type === 'user' && Array.isArray(message.message?.content)) {
      for (const block of message.message.content) {
        if (block?.type !== 'tool_result') continue;
        emit({
          type: 'tool.end',
          threadId,
          turn,
          id: block.tool_use_id,
          name: toolNames.get(block.tool_use_id) ?? null,
          isError: Boolean(block.is_error),
          content: blockText(block.content),
        });
      }
    }
  };
}

// The usage fields the attach screen adds up (src/tui.mjs turn.end), from the result message's usage.
function usageSnapshot(usage, turns) {
  return {
    turns,
    input_tokens: usage?.input_tokens ?? 0,
    output_tokens: usage?.output_tokens ?? 0,
    cache_creation_input_tokens: usage?.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: usage?.cache_read_input_tokens ?? 0,
  };
}

// The task's answer as the peer gets it. A query stopped by a limit has no answer text (2.5, item 3),
// so the reason is said the way the old engine said it.
function outcomeText(out, { maxBudgetUsd, maxTurns }) {
  if (out.reason === 'interrupted') return 'Stopped: interrupted.';
  if (out.reason === 'replaced') return 'Stopped: replaced by a new prompt.';
  if (out.reason === 'budget') return `Stopped: task budget limit ($${Number(maxBudgetUsd).toFixed(4)}) exceeded.`;
  if (out.reason === 'max_turns') return `Stopped: reached max_turns limit (${maxTurns}).`;
  if (!out.isError) return out.result ?? '';
  const detail = out.result || out.errors.join('; ') || out.thrown || 'the query ended without a result';
  return `Error: ${detail}`;
}

// stopReason of a task result, in the old engine's words (0.2.2's src/agent.mjs runTurn): `ask` prints it and
// the attach screen and the card read it.
const STOP_REASONS = Object.freeze({
  success: 'end_turn',
  budget: 'budget_exceeded',
  max_turns: 'max_turns',
  error: 'error',
  interrupted: 'interrupted',
  replaced: 'replaced',
});

const ZERO_USAGE = Object.freeze({
  turns: 0,
  input_tokens: 0,
  output_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
});

const MISSING_API_KEY = 'Missing API key. Set CLAUDE_PEER_API_KEY in the environment or in ~/.config/claude-peer/.env, or enter one in Settings.';

// The runner of a claude-peer command from loadConfig's result (src/config.mjs). overrides wins over
// cfg: serve and tui give name and readOnly, a card gives its state file's values.
export function createEngineRunner(cfg, overrides = {}) {
  return new EngineTaskRunner({
    apiKey: cfg.apiKey || '',
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    effort: cfg.effort,
    cwd: cfg.cwd,
    readOnly: cfg.readOnly,
    context: cfg.context,
    maxBudgetUsd: cfg.maxBudgetUsd,
    maxTurns: cfg.maxTurns,
    maxTokens: cfg.maxTokens,
    streamIdleTimeoutMs: cfg.streamIdleTimeoutMs,
    apiTimeoutMs: cfg.apiTimeoutMs,
    maxRetries: cfg.maxRetries,
    maxThreads: cfg.maxThreads,
    maxQueries: cfg.maxQueries,
    queryIdleSec: cfg.queryIdleSec,
    claudeExecutable: cfg.claudeExecutable,
    ...overrides,
  });
}

// The deliveries of an input (src/engine.mjs INPUT_PRIORITY): with a turn running in the thread, steer
// goes into it, queue runs after it, replace ends it and runs instead.
export const TASK_DELIVERIES = Object.freeze(['steer', 'queue', 'replace']);

// The engine of one claude-peer process: `serve`, `tui`, `ask` and a card (docs/03-agent-sdk-migration.md
// P2, P2b, and its section on card k76). It holds the settings attach and tui change (model, effort,
// key, limits, read-only), keeps one SDK query per thread (openEngineQuery) and gives the attach screen
// its events. Threads run at the same time, up to maxQueries queries; inputs of one thread go into its
// query as they come (TASK_DELIVERIES). A thread's query is closed after queryIdleSec with no turn and
// no background command, and the thread's next input resumes its SDK session.
export class EngineTaskRunner {
  //   name            the serve's or tui's --name: names the thread file. Without one (ask) every thread
  //                   starts a new SDK session and no thread file is written
  //   apiKey, baseUrl, model, effort, cwd, maxTokens, context   from loadConfig. An empty apiKey is
  //                   allowed (tui asks for one in Settings); a task without one fails at once
  //   readOnly        the local user's setting: every task of this process is read-only when it is set
  //   maxBudgetUsd, maxTurns   limits of one task (0 budget: no limit)
  //   streamIdleTimeoutMs, apiTimeoutMs, maxRetries   network limits of the `claude` child (src/config.mjs)
  //   maxThreads      threads the thread file keeps (--max-threads)
  //   maxQueries      queries running at once (--max-queries, src/config.mjs DEFAULT_MAX_QUERIES)
  //   queryIdleSec    seconds an idle query stays open (--query-idle; loadConfig gives src/config.mjs
  //                   DEFAULT_QUERY_IDLE_SEC). 0 unless given: a runner made without loadConfig closes a
  //                   query when its turn ends, so its `claude` child does not keep the process running
  //   claudeExecutable   the Claude Code executable to run (src/engine.mjs resolveClaudeExecutable);
  //                   null runs the SDK's own
  //   homeDir         the user's home: ~/.claude-peer and ~/.claude are read from it
  //   includePartialMessages   stream the answer's text to the attach screen as it arrives
  constructor({
    name = null,
    apiKey = '',
    baseUrl = '',
    model,
    effort = null,
    cwd,
    readOnly = false,
    context = false,
    maxBudgetUsd = 0,
    maxTurns,
    maxTokens,
    streamIdleTimeoutMs,
    apiTimeoutMs,
    maxRetries,
    maxThreads = DEFAULT_MAX_THREADS,
    maxQueries = DEFAULT_MAX_QUERIES,
    queryIdleSec = 0,
    claudeExecutable = null,
    homeDir = os.homedir(),
    includePartialMessages = true,
    logger = console,
  } = {}) {
    if (!cwd) throw new Error('EngineTaskRunner requires a "cwd"');
    this.apiKey = apiKey || '';
    this.baseUrl = baseUrl || '';
    this.model = resolveModel(model);
    this.effort = normalizeEffort(effort);
    this.cwd = cwd;
    this.readOnly = Boolean(readOnly);
    this.context = Boolean(context);
    this.maxBudgetUsd = Math.max(0, Number(maxBudgetUsd) || 0);
    this.maxTurns = maxTurns;
    this.maxTokens = maxTokens;
    this.network = { streamIdleTimeoutMs, apiTimeoutMs, maxRetries };
    this.maxQueries = Math.max(1, Math.floor(Number(maxQueries) || DEFAULT_MAX_QUERIES));
    const idle = Number(queryIdleSec);
    this.queryIdleMs = Number.isFinite(idle) && idle >= 0 ? idle * 1000 : 0;
    this.homeDir = homeDir;
    this.includePartialMessages = Boolean(includePartialMessages);
    this.logger = logger;
    this.claudeExecutable = claudeExecutable || null;
    this.store = name ? new ThreadSessionStore({ file: threadSessionsPath(name, homeDir), limit: maxThreads, logger }) : null;
    this.peerSendToolName = PEER_SEND_TOOL;
    // PeerBridgeWorker.sendPeerMessage once the process is on peer-bridge, so every task has peer_send.
    this.peerSend = null;
    // What this process's turns have cost, summed turn by turn, and their token usage.
    this.totalCostUsd = 0;
    this.usage = { ...ZERO_USAGE };
    this.configDir = null;
    this._listeners = new Set();
    // threadId -> the thread's query and what the runner knows of its SDK session (_thread)
    this._threads = new Map();
    // resolves of tasks waiting for a free query (_acquireQuery)
    this._queryWaiters = [];
  }

  // Ends every query now: the SDK stops their `claude` children. Resolves once they have ended, so a
  // caller that exits afterwards leaves no child behind (a card stopped by `claude-peer stop`,
  // src/card.mjs; serve and tui on exit). The tasks waiting for them get reason 'error'.
  async abort() {
    const ending = [];
    for (const thread of this._threads.values()) {
      clearTimeout(thread.idleTimer);
      if (!thread.live) continue;
      thread.live.close();
      ending.push(thread.live.ended);
    }
    await Promise.all(ending);
  }

  // Closes the input of every query and resolves once they have ended: Claude Code first ends its
  // running turns and the Bash commands it moved to the background, with the turns that answer them
  // (`ask`, and a card that ends).
  async close() {
    const ending = [];
    for (const thread of this._threads.values()) {
      clearTimeout(thread.idleTimer);
      if (!thread.live) continue;
      thread.live.endInput();
      ending.push(thread.live.ended);
    }
    await Promise.all(ending);
  }

  // Ends the running turn of threadId (session.interrupt). Its tasks end with stopReason 'interrupted'.
  // Returns { interrupted }: false when no turn was running.
  async interrupt(threadId) {
    const live = this._threads.get(threadId)?.live;
    if (!live) return { interrupted: false };
    return { interrupted: await live.interrupt() };
  }

  // listener gets every attach event (SessionHost.recordEvent) and config.updated (PeerBridgeWorker).
  // Returns the function that removes it.
  onEvent(listener) {
    if (typeof listener !== 'function') return () => {};
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  _emit(evt) {
    const full = { ts: Date.now(), ...evt };
    for (const listener of [...this._listeners]) {
      try {
        listener(full);
      } catch {
        // a listener must not break the task
      }
    }
  }

  setPeerSendHandler(send) {
    this.peerSend = typeof send === 'function' ? send : null;
  }

  getSettings() {
    return {
      model: this.model,
      effort: this.effort,
      readOnly: this.readOnly,
      maxBudgetUsd: this.maxBudgetUsd,
      maxTurns: this.maxTurns,
      maxTokens: this.maxTokens,
      baseUrl: this.baseUrl,
      apiKeyMasked: maskApiKey(this.apiKey),
      hasApiKey: Boolean(this.apiKey),
    };
  }

  // A patch from attach or tui Settings (src/session.mjs session.configure). A value that does not
  // parse is left as it was. Emits config.updated with the names changed. A thread's query started
  // with other values is closed and resumed at its next task that starts a turn (_liveQuery).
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
    for (const [key, min] of [['maxBudgetUsd', 0], ['maxTurns', 1], ['maxTokens', 64]]) {
      if (p[key] === undefined) continue;
      const n = Number(p[key]);
      if (!Number.isFinite(n) || n < min) continue;
      this[key] = key === 'maxBudgetUsd' ? n : Math.floor(n);
      changed.push(key);
    }
    if (p.readOnly !== undefined) {
      this.readOnly = Boolean(p.readOnly);
      changed.push('readOnly');
    }
    if (p.apiKey !== undefined) {
      this.apiKey = String(p.apiKey || '');
      changed.push('apiKey');
    }
    if (p.baseUrl !== undefined && String(p.baseUrl || '').trim()) {
      this.baseUrl = String(p.baseUrl).trim();
      changed.push('baseUrl');
    }
    const settings = this.getSettings();
    this._emit({ type: 'config.updated', changed, settings });
    return settings;
  }

  getUsageSnapshot() {
    return { ...this.usage, total_cost_usd: Number(this.totalCostUsd.toFixed(6)) };
  }

  // The models the key can use (attach and tui /models): the Models API response (src/models-api.mjs).
  listModels({ limit = 20 } = {}) {
    return listModels({ apiKey: this.apiKey, baseUrl: this.baseUrl || undefined, limit });
  }

  // apiKey is this runner's key unless given: doctor's inspectAgentsMd starts Claude Code without one.
  _env(apiKey = this.apiKey) {
    if (!this.configDir) {
      this.configDir = prepareEngineConfigDir({
        dir: defaultEngineConfigDir(this.homeDir),
        claudeHome: path.join(this.homeDir, '.claude'),
      }).dir;
    }
    const extra = {};
    if (this.baseUrl) extra.ANTHROPIC_BASE_URL = this.baseUrl;
    if (this.maxTokens) extra.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(this.maxTokens);
    if (this.network.streamIdleTimeoutMs) extra.CLAUDE_STREAM_IDLE_TIMEOUT_MS = String(this.network.streamIdleTimeoutMs);
    if (this.network.apiTimeoutMs) extra.API_TIMEOUT_MS = String(this.network.apiTimeoutMs);
    if (this.network.maxRetries !== undefined) extra.CLAUDE_CODE_MAX_RETRIES = String(this.network.maxRetries);
    return buildEngineEnv({ apiKey, configDir: this.configDir, extra });
  }

  // What a task in this runner's folder would get of the project's AGENTS.md (src/engine.mjs
  // inspectAgentsMd), for `claude-peer doctor`. No prompt is sent, so a missing key is replaced by a
  // placeholder Claude Code never sends.
  inspectAgentsMd() {
    return inspectAgentsMd({
      cwd: this.cwd,
      env: this._env(this.apiKey || 'sk-claude-peer-doctor-no-request'),
      homeDir: this.homeDir,
      context: this.context,
      pathToClaudeCodeExecutable: this.claudeExecutable || undefined,
    });
  }

  // The runner's state of one thread:
  //   live        its query (openEngineQuery), null while none runs
  //   key         the settings live was started with (_queryKey)
  //   sessionId   the SDK session a result of this thread was written to: a new query resumes it
  //   costBase    total_cost_usd of the thread's session after its last result (a resumed query's
  //               total_cost_usd carries it, docs/03-agent-sdk-migration.md 2.5 item 8)
  //   openCost    costBase when live was started: a query with a budget that has spent something is
  //               not given a new turn (Claude Code counts maxBudgetUsd over the whole query)
  //   lock        _liveQuery calls of the thread, one after another
  _thread(threadId) {
    let thread = this._threads.get(threadId);
    if (thread) return thread;
    thread = {
      id: threadId,
      live: null,
      key: null,
      sessionId: null,
      costBase: 0,
      openCost: 0,
      known: null,
      lock: Promise.resolve(),
      idleTimer: null,
      lastUsed: Date.now(),
      quietWaiters: [],
      onTranscriptPath: null,
    };
    this._threads.set(threadId, thread);
    return thread;
  }

  _queryKey(readOnly) {
    return JSON.stringify({
      readOnly,
      model: this.model,
      effort: this.effort,
      maxTurns: this.maxTurns,
      maxBudgetUsd: this.maxBudgetUsd,
      maxTokens: this.maxTokens,
      apiKey: crypto.createHash('sha256').update(this.apiKey).digest('hex'),
      baseUrl: this.baseUrl,
      peerSend: Boolean(this.peerSend),
    });
  }

  static _quiet(live) {
    return !live.busy && live.backgroundTasks === 0 && !live.inputEnded;
  }

  // Closes the thread's query if nothing runs in it and waits for its claude child to exit.
  async _closeQuiet(thread, live) {
    if (thread.live === live && EngineTaskRunner._quiet(live)) {
      clearTimeout(thread.idleTimer);
      thread.idleTimer = null;
      live.endInput();
      this._emit({ type: 'query.closed', threadId: thread.id, reason: 'idle', idleSec: 0 });
    }
    if (live.inputEnded) await live.ended;
  }

  // After a query's turn or background commands changed: wakes the tasks waiting for the thread to be
  // quiet or for a free query, and starts or stops the idle timer.
  _settle(thread) {
    const live = thread.live;
    clearTimeout(thread.idleTimer);
    thread.idleTimer = null;
    if (live && !live.busy && live.backgroundTasks === 0) {
      for (const resolve of thread.quietWaiters.splice(0)) resolve();
    }
    if (live && EngineTaskRunner._quiet(live)) {
      thread.idleTimer = setTimeout(() => {
        if (thread.live !== live || !EngineTaskRunner._quiet(live)) return;
        live.endInput();
        this._emit({ type: 'query.closed', threadId: thread.id, reason: 'idle', idleSec: this.queryIdleMs / 1000 });
      }, this.queryIdleMs);
      thread.idleTimer.unref?.();
    }
    for (const resolve of this._queryWaiters.splice(0)) resolve();
  }

  // Waits until this process may start one more query: fewer than maxQueries run, or a quiet one of
  // another thread (the least recently used) has been closed for it.
  async _acquireQuery(thread) {
    let announced = false;
    for (;;) {
      const running = [...this._threads.values()].filter((t) => t.live);
      if (running.length < this.maxQueries) return;
      const idle = running
        .filter((t) => t !== thread && EngineTaskRunner._quiet(t.live))
        .sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (idle) {
        clearTimeout(idle.idleTimer);
        idle.live.endInput();
        this._emit({ type: 'query.closed', threadId: idle.id, reason: 'max_queries', forThread: thread.id });
        await idle.live.ended;
        continue;
      }
      if (!announced) {
        announced = true;
        this._emit({ type: 'query.waiting', threadId: thread.id, maxQueries: this.maxQueries });
      }
      await new Promise((resolve) => this._queryWaiters.push(resolve));
    }
  }

  // The thread's query a task goes into, started (or resumed) when there is none, or when the running one
  // was started with other settings or, with a budget, has spent something: Claude Code counts
  // maxBudgetUsd over its whole query, so each task with a budget gets a query of its own. That one is
  // closed once it is quiet (no turn, no background command) and the new one resumes its session. A steer
  // into a running turn always goes into the running query.
  _liveQuery(thread, request) {
    const next = thread.lock.then(() => this._ensureLive(thread, request));
    thread.lock = next.catch(() => {});
    return next;
  }

  async _ensureLive(thread, { readOnly, session, previousSessionCostUsd, delivery }) {
    const key = this._queryKey(readOnly);
    const live = thread.live;
    if (live && !live.inputEnded) {
      // A steer goes into the running turn only when the query was opened with this task's settings: a
      // read-only task never runs in a query opened with the write tools.
      if (delivery === 'steer' && live.busy && thread.key === key) return live;
      const spent = this.maxBudgetUsd > 0 && (live.spentUsd ?? thread.openCost) > thread.openCost;
      if (thread.key === key && !spent) return live;
      // A replace stops the running turn (its inputs get stopReason 'interrupted'); steer and queue wait
      // for it. The task then runs in a query opened with its own settings, resuming the session.
      if (delivery === 'replace' && live.busy) await live.interrupt();
      if (live.busy || live.backgroundTasks > 0) await new Promise((resolve) => thread.quietWaiters.push(resolve));
      live.endInput();
      this._emit({ type: 'query.closed', threadId: thread.id, reason: spent ? 'budget' : 'settings' });
    }
    if (thread.live) await thread.live.ended;
    await this._acquireQuery(thread);

    // The session: the one this thread wrote to, else the caller's (a card), else the thread file's.
    let sessionOptions;
    if (thread.sessionId) {
      sessionOptions = { resume: thread.sessionId };
    } else if (session) {
      sessionOptions = session;
      thread.costBase = previousSessionCostUsd;
    } else {
      thread.known = this.store?.get(thread.id, this.cwd) ?? null;
      sessionOptions = thread.known ? { resume: thread.known.sessionId } : { sessionId: crypto.randomUUID() };
      thread.costBase = thread.known?.totalCostUsd ?? 0;
    }
    thread.resumed = Boolean(sessionOptions.resume);
    thread.explicitSession = Boolean(session);
    thread.openCost = thread.costBase;
    thread.key = key;
    // maxBudgetUsd is checked against what this query spends, not against total_cost_usd: a resumed
    // query with a budget below the session's earlier total still ran (docs/03-agent-sdk-migration.md,
    // P2 section). So it is the task's budget as it is.
    const maxBudgetUsd = this.maxBudgetUsd > 0 ? this.maxBudgetUsd : undefined;
    const opened = openEngineQuery({
      cwd: this.cwd,
      env: this._env(),
      tools: engineTools({ readOnly, context: this.context }),
      ...(this.peerSend
        ? { mcpServers: { [PEERS_MCP_SERVER]: createPeersMcpServer(this.peerSend, thread.id) }, mcpTools: [PEER_SEND_TOOL] }
        : {}),
      maxBudgetUsd,
      maxTurns: this.maxTurns,
      session: sessionOptions,
      model: this.model,
      effort: this.effort,
      systemPromptAppend: DEFAULT_SYSTEM_PROMPT,
      includePartialMessages: this.includePartialMessages,
      onMessage: createEventMapper({ threadId: thread.id, emit: (evt) => this._emit(evt), partial: this.includePartialMessages }),
      onTranscriptPath: (file) => thread.onTranscriptPath?.(file),
      onTurnStart: ({ background }) => {
        if (background) this._emit({ type: 'turn.start', threadId: thread.id, origin: 'background', prompt: '(a background command ended)' });
      },
      onResult: (outcome, { background }) => this._turnResult(thread, outcome, { background }),
      onStateChange: () => this._settle(thread),
      pathToClaudeCodeExecutable: this.claudeExecutable || undefined,
      homeDir: this.homeDir,
      context: this.context,
    });
    thread.live = opened;
    this._emit({ type: 'query.opened', threadId: thread.id, resumed: thread.resumed });
    opened.ended.then(() => {
      if (thread.live === opened) thread.live = null;
      clearTimeout(thread.idleTimer);
      this._settle(thread);
    });
    return opened;
  }

  // One result of a thread's query: its cost and usage go to the totals, its session to the thread file,
  // and turn.end to the attach screen. Returns the task result its inputs get. background marks a turn
  // Claude Code started for a background command (no input of a task asked for it).
  _turnResult(thread, out, { background = false } = {}) {
    // total_cost_usd of a resumed session carries its earlier turns (2.5, item 8): the turn's own cost
    // is what it added to the session.
    const costUsd = Math.max(0, out.totalCostUsd - thread.costBase);
    thread.costBase = Math.max(thread.costBase, out.totalCostUsd);
    this.totalCostUsd += costUsd;
    // A query with a result message wrote its session file; one that ended without one may not have.
    if (out.subtype && out.sessionId) {
      thread.sessionId = out.sessionId;
      if (this.store && !thread.explicitSession) {
        this.store.set(thread.id, { sessionId: out.sessionId, cwd: this.cwd, totalCostUsd: thread.costBase });
      }
    }
    // Claude Code did not say what it loaded (getContextUsage failed), so the AGENTS.md files its mod
    // might load were not added (src/engine.mjs judgeAgentsMd).
    const unknownAgentsMd = (out.agentsMd?.files ?? []).filter((f) => f.by === 'unknown').map((f) => f.path);
    if (unknownAgentsMd.length) {
      this.logger?.warn?.(`[claude-peer] Claude Code did not report its instruction files; not added: ${unknownAgentsMd.join(', ')}`);
    }
    const usage = usageSnapshot(out.usage, out.numTurns);
    for (const key of Object.keys(ZERO_USAGE)) this.usage[key] += usage[key];
    const result = {
      text: outcomeText(out, { maxBudgetUsd: this.maxBudgetUsd, maxTurns: this.maxTurns }),
      isError: out.isError,
      authFailed: out.apiError === 'authentication_failed',
      apiError: out.apiError,
      turns: out.numTurns,
      stopReason: STOP_REASONS[out.reason],
      usage,
      costUsd,
      totalCostUsd: this.totalCostUsd,
      sessionCostUsd: out.totalCostUsd,
      sessionId: out.sessionId,
      transcriptPath: out.transcriptPath,
      turnId: out.userMessageUuids?.[0] ?? null,
      background,
    };
    this._emit({
      type: 'turn.end',
      threadId: thread.id,
      ...(background ? { origin: 'background' } : {}),
      ...result,
      ...(out.isError && out.reason === 'error' ? { error: result.text } : {}),
    });
    return result;
  }

  // Gives one task to the query of threadId. readOnly narrows the local setting for this task (the
  // bridge decides it from allowWrite and acceptFrom); it cannot widen it.
  //   delivery                'steer' | 'queue' | 'replace' (TASK_DELIVERIES): how the task goes into a
  //                           turn that runs in the thread. With none running each starts a turn
  //   session                 { resume, sessionId, forkSession } (src/engine.mjs sessionOptions) of the
  //                           thread's first query (a card); the thread file is then neither read nor
  //                           written
  //   previousSessionCostUsd  that session's total_cost_usd before this task (the cost a resumed or
  //                           forked session carries, docs/03-agent-sdk-migration.md 2.5 item 8)
  //   onTranscriptPath        gets the SDK session file when the query starts
  // Resolves when the turn the task went into ends, to { text, isError, authFailed, apiError, turns,
  // stopReason, usage, costUsd (that turn), totalCostUsd (this process), sessionCostUsd (the session),
  // sessionId, transcriptPath, turnId (the uuid of the input that started the turn), background (false),
  // delivered ('started' | 'steered': the task went into a turn another task started) }. Tasks steered
  // into one turn get the same result.
  runTask(prompt, { threadId, readOnly = false, session = null, previousSessionCostUsd = 0, onTranscriptPath, delivery = 'queue' } = {}) {
    if (!threadId) throw new Error('runTask requires a "threadId"');
    if (!TASK_DELIVERIES.includes(delivery)) throw new Error(`runTask: unknown delivery "${delivery}"`);
    return this._runTask(prompt, {
      threadId,
      readOnly: readOnly === true || this.readOnly,
      session,
      previousSessionCostUsd,
      onTranscriptPath,
      delivery,
    });
  }

  async _runTask(prompt, { threadId, readOnly, session, previousSessionCostUsd, onTranscriptPath, delivery }) {
    if (!this.apiKey) {
      this._emit({ type: 'turn.start', threadId, prompt });
      const result = {
        text: `Error: ${MISSING_API_KEY}`,
        isError: true,
        authFailed: false,
        apiError: null,
        turns: 0,
        stopReason: 'error',
        usage: { ...ZERO_USAGE },
        costUsd: 0,
        totalCostUsd: this.totalCostUsd,
        sessionCostUsd: 0,
        sessionId: null,
        transcriptPath: null,
        turnId: null,
        background: false,
        delivered: 'started',
      };
      this._emit({ type: 'turn.end', threadId, ...result, error: result.text });
      return result;
    }
    const thread = this._thread(threadId);
    if (onTranscriptPath) thread.onTranscriptPath = onTranscriptPath;
    for (let attempt = 0; ; attempt += 1) {
      const live = await this._liveQuery(thread, { readOnly, session, previousSessionCostUsd, delivery });
      thread.lastUsed = Date.now();
      // The old attach screen shows a turn.start as a new turn: a steer into a running one is turn.input.
      const into = delivery === 'steer' && live.busy;
      this._emit({ type: into ? 'turn.input' : 'turn.start', threadId, prompt, delivery });
      const { uuid, done } = live.send(prompt, delivery);
      const out = await done;
      // A session file can be gone (the config folder was cleared): the resumed query then ends with
      // error_during_execution, cost 0 and "No conversation found with session ID: <id>" (measured with
      // Claude Code 2.1.341), and the task starts the thread again in a new session.
      const missing = [out.thrown, ...out.errors].some((text) => NO_CONVERSATION.test(text ?? ''));
      if (attempt === 0 && thread.resumed && !thread.explicitSession && missing) {
        this.logger?.warn?.(`[claude-peer] session ${thread.sessionId ?? thread.known?.sessionId} of thread ${threadId} did not resume; starting a new session.`);
        live.close();
        await live.ended;
        thread.sessionId = null;
        thread.known = null;
        thread.costBase = 0;
        this.store?.forget(threadId);
        continue;
      }
      const result = out.task ?? this._turnResult(thread, out);
      // With queryIdleSec 0 the query closes when its turn ends, and the task resolves once its claude
      // child has exited, as before the query outlived a task: a caller can then remove the child's
      // folders. A query still running a turn or a background command stays open.
      if (this.queryIdleMs == 0) await this._closeQuiet(thread, live);
      return { ...result, delivered: result.turnId && result.turnId !== uuid ? 'steered' : 'started' };
    }
  }
}

// One small engine query ("Reply with OK."), for `claude-peer doctor --probe-api` and
// `claude-peer models --probe`: it runs the same `claude` child, key and API as a task does. Read-only,
// without the convention context, one turn, no thread file. model overrides cfg.model.
// Returns { ok, model, costUsd, error }.
export async function probeEngine(cfg, { model } = {}) {
  const runner = createEngineRunner(cfg, { readOnly: true, context: false, maxTurns: 1, ...(model ? { model } : {}) });
  const res = await runner.runTask('Reply with OK.', { threadId: 'probe' });
  await runner.close();
  return { ok: !res.isError, model: runner.model, costUsd: res.costUsd, error: res.isError ? res.text : null };
}
