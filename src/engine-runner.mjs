// Tasks of `claude-peer serve`, `tui`, `ask` and `card` on the Agent SDK engine (docs/03-agent-sdk-migration.md,
// P2, P2b and card k76). EngineTaskRunner keeps one query per thread (openEngineQuery, src/engine.mjs): it resumes
// the SDK session of the task's thread (ThreadSessionStore), gives the model peer_send through an SDK MCP server, turns
// the SDK's messages into the attach screen's events, and works out what the task cost.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import * as z from 'zod/v4';
import { DEFAULT_MAX_QUERIES, DEFAULT_MAX_THREADS, maskApiKey, normalizeEffort, resolveModel } from './config.mjs';
import { EVENTS, makeEvent } from './events.mjs';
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

// An SDK session id (a UUID), as listSessions gives it.
const SDK_SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// How many sessions resumableSessions lists at most, and how long its worker may take: listSessions
// reads every session file of the folder, on a network share (SMB) one request each.
const RESUMABLE_MAX = 100;
const RESUMABLE_TIMEOUT_MS = 30_000;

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

// The total_cost_usd a thread file of any --name under home recorded for sessionId in cwd, the largest
// when several did (the last task's); 0 when none did (a session of a card or of ask).
function recordedSessionCost(home, sessionId, cwd) {
  const dir = defaultThreadsDir(home);
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
  } catch {
    return 0;
  }
  let cost = 0;
  for (const name of names) {
    const entry = new ThreadSessionStore({ file: path.join(dir, name), logger: null }).find(sessionId, cwd);
    if (Number.isFinite(entry?.totalCostUsd)) cost = Math.max(cost, entry.totalCostUsd);
  }
  return cost;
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
      if (error.code === 'ENOENT') return Object.create(null);
      throw error;
    }
    try {
      const data = JSON.parse(text);
      // without a prototype: a key named __proto__ is a key like any other
      return Object.assign(Object.create(null), data?.threads && typeof data.threads === 'object' ? data.threads : {});
    } catch (error) {
      this.logger?.warn?.(`[claude-peer] ${this.file} is not JSON (${error.message}); every thread starts a new session.`);
      return Object.create(null);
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

  // The entry of any thread that wrote sessionId in cwd, null when none did.
  find(sessionId, cwd) {
    return Object.values(this._read()).find((e) => e?.sessionId === sessionId && e.cwd === cwd) ?? null;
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

// Turns the SDK messages of one query into the events text.delta, tool.start and tool.end, as 0.2.2's
// src/agent.mjs runTurn gave them (src/chat-tui.mjs applyEvent, src/turn-state.mjs applyEventToTurn).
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
        emit(makeEvent(EVENTS.TEXT_DELTA, { threadId, turn, text: event.delta.text }));
      }
      return;
    }
    if (message.type === 'assistant') {
      startResponse(message.message?.id);
      for (const block of message.message?.content ?? []) {
        if (block?.type === 'text' && !partial && block.text) emit(makeEvent(EVENTS.TEXT_DELTA, { threadId, turn, text: block.text }));
        if (block?.type === 'tool_use') {
          toolNames.set(block.id, block.name);
          emit(makeEvent(EVENTS.TOOL_START, { threadId, turn, id: block.id, name: block.name, input: block.input }));
        }
      }
      return;
    }
    if (message.type === 'user' && Array.isArray(message.message?.content)) {
      for (const block of message.message.content) {
        if (block?.type !== 'tool_result') continue;
        emit(
          makeEvent(EVENTS.TOOL_END, {
            threadId,
            turn,
            id: block.tool_use_id,
            name: toolNames.get(block.tool_use_id) ?? null,
            isError: Boolean(block.is_error),
            content: blockText(block.content),
          }),
        );
      }
    }
  };
}

// A turn's usage fields (turn.end usage, added up into getUsageSnapshot), from the result message's usage.
function usageSnapshot(usage, turns) {
  return {
    turns,
    input_tokens: usage?.input_tokens ?? 0,
    output_tokens: usage?.output_tokens ?? 0,
    cache_creation_input_tokens: usage?.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: usage?.cache_read_input_tokens ?? 0,
  };
}

// Sums the four Anthropic token usage fields across one or more usage objects (SDK result.usage or
// prior totals) and computes cache_hit_ratio = cache_read / (input + cache_read + cache_creation),
// or null when the denominator is 0 (docs/executor-contract.md). Shared by EngineTaskRunner, card
// state / `cards --json` (`usage`), and `ask --json` (`usage_total`).
export function summarizeUsage(entries = []) {
  const list = Array.isArray(entries) ? entries : [entries];
  let input_tokens = 0;
  let output_tokens = 0;
  let cache_read_input_tokens = 0;
  let cache_creation_input_tokens = 0;
  for (const u of list) {
    if (!u || typeof u !== 'object') continue;
    const input = Number(u.input_tokens);
    const output = Number(u.output_tokens);
    const cacheRead = Number(u.cache_read_input_tokens);
    const cacheCreation = Number(u.cache_creation_input_tokens);
    if (Number.isFinite(input) && input > 0) input_tokens += input;
    if (Number.isFinite(output) && output > 0) output_tokens += output;
    if (Number.isFinite(cacheRead) && cacheRead > 0) cache_read_input_tokens += cacheRead;
    if (Number.isFinite(cacheCreation) && cacheCreation > 0) cache_creation_input_tokens += cacheCreation;
  }
  const totalInput = input_tokens + cache_read_input_tokens + cache_creation_input_tokens;
  return {
    input_tokens,
    output_tokens,
    cache_read_input_tokens,
    cache_creation_input_tokens,
    cache_hit_ratio: totalInput > 0 ? cache_read_input_tokens / totalInput : null,
  };
}

// Formats cache_hit_ratio for human-readable summary lines: percentage with one decimal, or '-'
// when the denominator is 0 (cache_hit_ratio is null).
export function formatCacheHitRatio(ratio) {
  return typeof ratio === 'number' && Number.isFinite(ratio) ? `${(ratio * 100).toFixed(1)}%` : '-';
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

// Why a task ended, in the card's exitReason words (Executor state contract 1 v1, src/card.mjs) plus two
// of its own (docs/04-improvement-plan.md H2): finished, budget, turns, error, rate_limited, interrupted
// (interrupt() or a replacing prompt stopped the turn) and denied (the turn ended normally, and the path
// guard or the user refused at least one tool call in it). `ask` prints it as finish_reason and exits
// with its code (docs/executor-contract.md); the card folds the two of its own into its exitReason.
export function finishReason(result) {
  if (result.stopReason === 'budget_exceeded') return 'budget';
  if (result.stopReason === 'max_turns') return 'turns';
  if (result.stopReason === 'interrupted' || result.stopReason === 'replaced') return 'interrupted';
  if (result.isError) return result.apiError === 'rate_limit' ? 'rate_limited' : 'error';
  if (result.denials > 0) return 'denied';
  return 'finished';
}

// The answers to a permission request of the ask mode (docs/04-improvement-plan.md 7.6): allow this
// call, allow the same request for the rest of the thread (requestKey), deny, deny with an instruction
// for the model.
const PERMISSION_DECISIONS = Object.freeze(['allow_once', 'allow_session', 'deny', 'deny_with_instruction']);

// What "the same request" is for allow_session: the same tool on the same target, compared exactly.
// Measured with SDK 0.3.349 (card k77), the SDK's own ways allowed more or less than that: canUseTool's
// suggestions were a session-wide setMode acceptEdits, so every later edit ran without asking; an
// addRules Write(<path>) rule changed nothing; Edit(//<path>) and Bash(<command>) rules are patterns
// (gitignore paths, Bash wildcards), so an Edit rule for x[1].txt asked again for x[1].txt and allowed
// x1.txt, and a Bash rule for `touch a*` asked again for `touch a*` and allowed `touch abc`.
function requestKey({ toolName, input }, cwd) {
  if (typeof input?.file_path === 'string') return JSON.stringify([toolName, 'file', path.resolve(cwd, input.file_path)]);
  if (typeof input?.command === 'string') return JSON.stringify([toolName, 'command', input.command]);
  return JSON.stringify([toolName, 'input', input ?? null]);
}

// The deny message the model gets as the tool_result of a refused call (is_error: true).
function denyMessage(toolName, decision, message) {
  if (decision === 'deny_with_instruction') return `The user denied this ${toolName} call and said: ${message}`;
  if (decision === 'cancelled') return `The ${toolName} call was not run: the turn was stopped before the user answered.`;
  return `The user denied this ${toolName} call.`;
}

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

// A task result of no turn (runTask): nothing ran and nothing was spent.
function emptyResult(totalCostUsd = 0) {
  return {
    text: '',
    isError: false,
    denials: 0,
    authFailed: false,
    apiError: null,
    turns: 0,
    stopReason: null,
    usage: { ...ZERO_USAGE },
    costUsd: 0,
    totalCostUsd,
    sessionCostUsd: 0,
    sessionId: null,
    transcriptPath: null,
    turnId: null,
    background: false,
  };
}

// The deliveries of an input (src/engine.mjs INPUT_PRIORITY): with a turn running in the thread, steer
// goes into it, queue runs after it, replace ends it and runs instead.
export const TASK_DELIVERIES = Object.freeze(['steer', 'queue', 'replace']);

// The error code of a task given with intoRunningTurn when its thread runs no turn it can go into.
export const NO_RUNNING_TURN = 'NO_RUNNING_TURN';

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
  //   askAllowed      the ask mode may be turned on (setting `ask`, updateSettings): only `tui` gives it.
  //                   serve, card and ask have no one to answer a permission request (E3)
  //   recallLateSteers   a steer its turn did not take is taken back, not run as a turn of its own
  //                   (src/engine.mjs openEngineQuery): its task resolves with delivered 'recalled'. Only a
  //                   card gives it (src/card.mjs cardInputs)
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
    askAllowed = false,
    recallLateSteers = false,
    logger = console,
  } = {}) {
    if (!cwd) throw new Error('EngineTaskRunner requires a "cwd"');
    this.apiKey = apiKey || '';
    this.baseUrl = baseUrl || '';
    this.model = resolveModel(model);
    this.effort = normalizeEffort(effort);
    this.cwd = cwd;
    this.readOnly = Boolean(readOnly);
    this.askAllowed = Boolean(askAllowed);
    this.recallLateSteers = Boolean(recallLateSteers);
    // The ask mode: a task that may write runs its write tools only after the local user allows each
    // call (permission.request, answerPermission). Off until updateSettings turns it on.
    this.ask = false;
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
    // requestId -> the permission request waiting for the local user's answer (_askPermission)
    this._permissions = new Map();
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

  // The context window use of threadId's query (session.context): { percentage, totalTokens,
  // maxTokens, model } from Claude Code's getContextUsage with detail 'summary', which answers from the
  // last response's usage and sends no token-count request. null when the thread has no open query
  // (none started yet, or closed when idle) or Claude Code did not answer.
  async contextUsage(threadId) {
    const live = this._threads.get(threadId)?.live;
    if (!live || live.inputEnded) return null;
    try {
      const usage = await live.contextUsage();
      return { percentage: usage.percentage, totalTokens: usage.totalTokens, maxTokens: usage.rawMaxTokens, model: usage.model };
    } catch {
      return null;
    }
  }

  // A tool call of thread's query in the ask mode (src/engine.mjs askingCanUseTool). A request the
  // local user allowed for the session runs at once; any other is sent as permission.request and waits
  // for answerPermission. signal aborts when the turn is stopped: the request is then answered as
  // 'cancelled'. Resolves to the SDK's PermissionResult.
  _askPermission(thread, request, signal) {
    const key = requestKey(request, this.cwd);
    if (thread.allowed.has(key)) return Promise.resolve({ behavior: 'allow' });
    const requestId = crypto.randomUUID();
    const decisions = request.oneTimeOnly ? PERMISSION_DECISIONS.filter((d) => d !== 'allow_session') : [...PERMISSION_DECISIONS];
    const event = makeEvent(EVENTS.PERMISSION_REQUEST, {
      threadId: thread.id,
      requestId,
      toolName: request.toolName,
      input: request.input,
      title: request.title,
      description: request.description,
      decisionReason: request.decisionReason,
      blockedPath: request.blockedPath,
      decisions,
    });
    return new Promise((resolve) => {
      const onAbort = () => this.answerPermission(requestId, { decision: 'cancelled' });
      this._permissions.set(requestId, { thread, key, toolName: request.toolName, decisions, event, resolve, signal, onAbort });
      signal?.addEventListener('abort', onAbort, { once: true });
      this._emit(event);
      if (signal?.aborted) onAbort();
    });
  }

  // The local user's answer to a permission request (session.permission). decision is one of the
  // request's decisions (PERMISSION_DECISIONS); deny_with_instruction needs a message, the instruction
  // the model gets. Emits permission.resolved. Returns { requestId, decision }.
  answerPermission(requestId, { decision, message } = {}) {
    const pending = this._permissions.get(requestId);
    if (!pending) throw Object.assign(new Error(`no permission request "${requestId}" is waiting`), { code: -32602 });
    if (decision !== 'cancelled' && !pending.decisions.includes(decision)) {
      throw Object.assign(new Error(`decision must be one of: ${pending.decisions.join(', ')}`), { code: -32602 });
    }
    const instruction = typeof message === 'string' ? message.trim() : '';
    if (decision === 'deny_with_instruction' && !instruction) {
      throw Object.assign(new Error('deny_with_instruction needs a "message"'), { code: -32602 });
    }
    this._permissions.delete(requestId);
    pending.signal?.removeEventListener('abort', pending.onAbort);
    if (decision === 'allow_session') pending.thread.allowed.add(pending.key);
    const allowed = decision === 'allow_once' || decision === 'allow_session';
    pending.resolve(allowed ? { behavior: 'allow' } : { behavior: 'deny', message: denyMessage(pending.toolName, decision, instruction) });
    this._emit(makeEvent(EVENTS.PERMISSION_RESOLVED, { threadId: pending.thread.id, requestId, decision }));
    return { requestId, decision };
  }

  // The permission.request events still waiting for an answer (session.snapshot).
  pendingPermissions() {
    return [...this._permissions.values()].map((p) => p.event);
  }

  // Threads running a turn or waiting for a background command (session.snapshot).
  activeThreads() {
    const active = [];
    for (const [id, thread] of this._threads) {
      if (thread.activeTasks > 0 || thread.live?.busy || (thread.live?.backgroundTasks ?? 0) > 0) {
        active.push(id);
      }
    }
    return active;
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
      ask: this.ask,
      maxBudgetUsd: this.maxBudgetUsd,
      maxTurns: this.maxTurns,
      maxTokens: this.maxTokens,
      baseUrl: this.baseUrl,
      apiKeyMasked: maskApiKey(this.apiKey),
      hasApiKey: Boolean(this.apiKey),
    };
  }

  // A patch from attach or tui Settings (src/session.mjs session.configure). A value that does not
  // parse is left as it was. An empty baseUrl clears it (the SDK's own endpoint). Emits config.updated
  // with the names changed. A thread's query started with other values is closed and resumed at its
  // next task that starts a turn (_liveQuery). Returns { settings, changed }: changed names the keys
  // of patch that were taken.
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
    // Without askAllowed the value is left as it was: no one would answer the requests.
    if (p.ask !== undefined && this.askAllowed) {
      this.ask = Boolean(p.ask);
      changed.push('ask');
    }
    if (p.apiKey !== undefined) {
      this.apiKey = String(p.apiKey || '');
      changed.push('apiKey');
    }
    if (p.baseUrl !== undefined && p.baseUrl !== null) {
      this.baseUrl = String(p.baseUrl).trim();
      changed.push('baseUrl');
    }
    const settings = this.getSettings();
    this._emit(makeEvent(EVENTS.CONFIG_UPDATED, { changed, settings }));
    return { settings, changed };
  }

  getUsageSnapshot() {
    return { ...this.usage, total_cost_usd: Number(this.totalCostUsd.toFixed(6)) };
  }

  // Accumulated token usage across every turn this runner has finished (including background turns),
  // with cache_hit_ratio, in the shape written to card state / `cards --json` (`usage`) and
  // `ask --json` (`usage_total`).
  getUsageSummary() {
    return summarizeUsage(this.usage);
  }

  // The models the key can use (attach and tui /models): the Models API response (src/models-api.mjs).
  listModels({ limit = 20 } = {}) {
    return listModels({ apiKey: this.apiKey, baseUrl: this.baseUrl || undefined, limit });
  }

  // The SDK sessions of this runner's folder that a thread can resume (tui /resume), newest first:
  // [{ sessionId, summary, lastModified }]. The SDK's listSessions reads the sessions under
  // process.env.CLAUDE_CONFIG_DIR, and this runner's are under its own config folder (_env), so it runs
  // in a worker thread given that folder: this process's environment is not changed.
  // The worker is ended when it answers, fails, ends without an answer or takes RESUMABLE_TIMEOUT_MS.
  async resumableSessions({ limit = 20 } = {}) {
    const env = this._env();
    const worker = new Worker(new URL('./engine-sessions-worker.mjs', import.meta.url), {
      workerData: { dir: this.cwd, limit: Math.max(1, Math.min(RESUMABLE_MAX, Math.floor(Number(limit) || 20))) },
      env: { ...process.env, CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR },
    });
    let timer = null;
    try {
      const sessions = await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`listSessions gave no answer in ${RESUMABLE_TIMEOUT_MS / 1000} s`)), RESUMABLE_TIMEOUT_MS);
        worker.once('message', resolve);
        worker.once('error', reject);
        worker.once('exit', (code) => reject(new Error(`listSessions ended (exit code ${code}) without an answer`)));
      });
      if (sessions?.error) throw new Error(`listSessions: ${sessions.error}`);
      return sessions;
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  }

  // The thread's next turn resumes the SDK session sdkSessionId (tui /resume) instead of its own. A quiet
  // query of the thread is closed; while one works the switch is refused. The thread file (--name)
  // records it, so the next tui of that name resumes it too. Returns { threadId, sessionId }.
  // sdkSessionId must be one of this runner's folder (resumableSessions, the newest RESUMABLE_MAX):
  // Claude Code resumes a session of another folder as well, with that folder's conversation.
  async resumeSession(threadId, sdkSessionId) {
    if (typeof threadId !== 'string' || !threadId.trim() || threadId in Object.prototype) {
      throw Object.assign(new Error('threadId must be a thread name'), { code: -32602 });
    }
    if (typeof sdkSessionId !== 'string' || !SDK_SESSION_ID.test(sdkSessionId)) {
      throw Object.assign(new Error('sdkSessionId must be a session UUID'), { code: -32602 });
    }
    const sessions = await this.resumableSessions({ limit: RESUMABLE_MAX });
    if (!sessions.some((x) => x.sessionId == sdkSessionId)) {
      throw Object.assign(new Error(`no session ${sdkSessionId} in ${this.cwd}`), { code: -32602 });
    }
    const thread = this._thread(threadId);
    const next = thread.lock.then(async () => {
      const live = thread.live;
      if (live && !live.inputEnded) {
        if (live.busy || live.backgroundTasks > 0) {
          throw Object.assign(new Error(`thread ${threadId} is working: wait for its turn to end, or stop it (Esc)`), { code: -32000 });
        }
        live.endInput();
        this._emit(makeEvent(EVENTS.QUERY_CLOSED, { threadId, reason: 'resume' }));
      }
      if (thread.live) await thread.live.ended;
      thread.sessionId = sdkSessionId;
      // total_cost_usd of the resumed session carries its earlier turns (_turnResult): known when a
      // thread of any --name wrote it
      thread.costBase = recordedSessionCost(this.homeDir, sdkSessionId, this.cwd);
      thread.known = null;
      thread.allowed = new Set();
      this.store?.set(thread.id, { sessionId: sdkSessionId, cwd: this.cwd, totalCostUsd: thread.costBase });
      return { threadId, sessionId: sdkSessionId };
    });
    thread.lock = next.catch(() => {});
    return next;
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
  //   allowed     requestKey of each request the local user allowed for the session (allow_session).
  //               It outlives the thread's query: a query closed when idle and resumed is the same
  //               session to the user. It ends with this process, or when the thread starts a new SDK
  //               session because its session file was gone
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
      allowed: new Set(),
      // the model and effort live runs with (_applyModel)
      model: null,
      effort: null,
      activeTasks: 0,
    };
    this._threads.set(threadId, thread);
    return thread;
  }

  // The permission mode of a task: 'read-only', 'ask' or 'write'.
  _mode(readOnly) {
    if (readOnly) return 'read-only';
    return this.ask ? 'ask' : 'write';
  }

  // The settings a query is opened with. model and effort are not in it: a running query takes them
  // (_applyModel), so /model and /effort keep its `claude` child.
  _queryKey(readOnly) {
    return JSON.stringify({
      mode: this._mode(readOnly),
      maxTurns: this.maxTurns,
      maxBudgetUsd: this.maxBudgetUsd,
      maxTokens: this.maxTokens,
      apiKey: crypto.createHash('sha256').update(this.apiKey).digest('hex'),
      baseUrl: this.baseUrl,
      peerSend: Boolean(this.peerSend),
    });
  }

  // The runner's model and effort, given to the thread's running query when they changed since it opened
  // or last took them (SDK setModel, applyFlagSettings). Returns live.
  async _applyModel(thread, live) {
    if (thread.model !== this.model) {
      await live.setModel(this.model);
      thread.model = this.model;
    }
    if (thread.effort !== this.effort) {
      await live.setEffort(this.effort);
      thread.effort = this.effort;
    }
    return live;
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
      this._emit(makeEvent(EVENTS.QUERY_CLOSED, { threadId: thread.id, reason: 'idle', idleSec: 0 }));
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
        this._emit(makeEvent(EVENTS.QUERY_CLOSED, { threadId: thread.id, reason: 'idle', idleSec: this.queryIdleMs / 1000 }));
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
        this._emit(makeEvent(EVENTS.QUERY_CLOSED, { threadId: idle.id, reason: 'max_queries', forThread: thread.id }));
        await idle.live.ended;
        continue;
      }
      if (!announced) {
        announced = true;
        this._emit(makeEvent(EVENTS.QUERY_WAITING, { threadId: thread.id, maxQueries: this.maxQueries }));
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

  async _ensureLive(thread, { readOnly, session, previousSessionCostUsd, delivery, intoRunningTurn }) {
    const key = this._queryKey(readOnly);
    const live = thread.live;
    if (intoRunningTurn && !(live && !live.inputEnded && live.busy && thread.key === key)) {
      throw Object.assign(new Error(`thread ${thread.id} runs no turn to steer into`), { code: NO_RUNNING_TURN });
    }
    if (live && !live.inputEnded) {
      // A steer goes into the running turn only when the query was opened with this task's settings: a
      // read-only task never runs in a query opened with the write tools.
      if (delivery === 'steer' && live.busy && thread.key === key) return this._applyModel(thread, live);
      const spent = this.maxBudgetUsd > 0 && (live.spentUsd ?? thread.openCost) > thread.openCost;
      if (thread.key === key && !spent) return this._applyModel(thread, live);
      // A replace stops the running turn (its inputs get stopReason 'interrupted'); steer and queue wait
      // for it. The task then runs in a query opened with its own settings, resuming the session.
      if (delivery === 'replace' && live.busy) await live.interrupt();
      if (live.busy || live.backgroundTasks > 0) await new Promise((resolve) => thread.quietWaiters.push(resolve));
      live.endInput();
      this._emit(makeEvent(EVENTS.QUERY_CLOSED, { threadId: thread.id, reason: spent ? 'budget' : 'settings' }));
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
    thread.model = this.model;
    thread.effort = this.effort;
    // maxBudgetUsd is checked against what this query spends, not against total_cost_usd: a resumed
    // query with a budget below the session's earlier total still ran (docs/03-agent-sdk-migration.md,
    // P2 section). So it is the task's budget as it is.
    const maxBudgetUsd = this.maxBudgetUsd > 0 ? this.maxBudgetUsd : undefined;
    const ask = this._mode(readOnly) === 'ask';
    const opened = openEngineQuery({
      cwd: this.cwd,
      env: this._env(),
      tools: engineTools({ readOnly, context: this.context }),
      ...(ask ? { askPermission: (request, signal) => this._askPermission(thread, request, signal) } : {}),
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
        if (background) this._emit(makeEvent(EVENTS.TURN_START, { threadId: thread.id, origin: 'background', prompt: '(a background command ended)' }));
      },
      onResult: (outcome, { background }) => this._turnResult(thread, outcome, { background }),
      onStateChange: () => this._settle(thread),
      pathToClaudeCodeExecutable: this.claudeExecutable || undefined,
      homeDir: this.homeDir,
      context: this.context,
      recallLateSteers: this.recallLateSteers,
    });
    thread.live = opened;
    this._emit(makeEvent(EVENTS.QUERY_OPENED, { threadId: thread.id, resumed: thread.resumed }));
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
    const totals = summarizeUsage([this.usage, usage]);
    this.usage = {
      turns: this.usage.turns + usage.turns,
      input_tokens: totals.input_tokens,
      output_tokens: totals.output_tokens,
      cache_creation_input_tokens: totals.cache_creation_input_tokens,
      cache_read_input_tokens: totals.cache_read_input_tokens,
    };
    const result = {
      text: outcomeText(out, { maxBudgetUsd: this.maxBudgetUsd, maxTurns: this.maxTurns }),
      isError: out.isError,
      // Tool calls the path guard or the user refused in this turn: Claude Code lists both in the
      // result's permission_denials (measured with SDK 0.3.349, card k77)
      denials: out.permissionDenials.length,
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
    this._emit(
      makeEvent(EVENTS.TURN_END, {
        threadId: thread.id,
        ...(background ? { origin: 'background' } : {}),
        finish_reason: finishReason(result),
        ...result,
        ...(out.isError && out.reason === 'error' ? { error: result.text } : {}),
      }),
    );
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
  //   intoRunningTurn         with delivery 'steer': the task goes only into a turn that runs now, and
  //                           rejects with code NO_RUNNING_TURN when none runs (a card, whose own loop
  //                           starts every turn, src/card.mjs)
  // Resolves when the turn the task went into ends, to { text, isError, denials (tool calls refused in
  // the turn), authFailed, apiError, turns, stopReason, usage, costUsd (that turn), totalCostUsd (this process), sessionCostUsd (the session),
  // sessionId, transcriptPath, turnId (the uuid of the input that started the turn), background (false),
  // delivered ('started' | 'steered': the task went into a turn another task started | 'recalled': with
  // recallLateSteers, a steer its turn did not take, taken back; turns and costUsd are those of the turn
  // the interrupt ended, 0 when it never ran) }. Tasks steered into one turn get the same result.
  runTask(prompt, { threadId, readOnly = false, session = null, previousSessionCostUsd = 0, onTranscriptPath, delivery = 'queue', intoRunningTurn = false } = {}) {
    if (!threadId) throw new Error('runTask requires a "threadId"');
    if (!TASK_DELIVERIES.includes(delivery)) throw new Error(`runTask: unknown delivery "${delivery}"`);
    return this._runTask(prompt, {
      threadId,
      readOnly: readOnly === true || this.readOnly,
      session,
      previousSessionCostUsd,
      onTranscriptPath,
      delivery,
      intoRunningTurn: delivery === 'steer' && intoRunningTurn === true,
    });
  }

  async _runTask(prompt, { threadId, readOnly, session, previousSessionCostUsd, onTranscriptPath, delivery, intoRunningTurn }) {
    if (!this.apiKey) {
      this._emit(makeEvent(EVENTS.TURN_START, { threadId, prompt }));
      const result = {
        ...emptyResult(this.totalCostUsd),
        text: `Error: ${MISSING_API_KEY}`,
        isError: true,
        stopReason: 'error',
        delivered: 'started',
      };
      this._emit(makeEvent(EVENTS.TURN_END, { threadId, finish_reason: finishReason(result), ...result, error: result.text }));
      return result;
    }
    const thread = this._thread(threadId);
    if (onTranscriptPath) thread.onTranscriptPath = onTranscriptPath;
    thread.activeTasks += 1;
    try {
      for (let attempt = 0; ; attempt += 1) {
        const live = await this._liveQuery(thread, { readOnly, session, previousSessionCostUsd, delivery, intoRunningTurn });
        thread.lastUsed = Date.now();
        // The old attach screen shows a turn.start as a new turn: a steer into a running one is turn.input.
        const into = delivery === 'steer' && live.busy;
        this._emit(makeEvent(into ? EVENTS.TURN_INPUT : EVENTS.TURN_START, { threadId, prompt, delivery }));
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
          thread.allowed.clear();
          this.store?.forget(threadId);
          continue;
        }
        // A steer taken back before it ran (recallLateSteers): no turn, no cost.
        if (out.reason === 'recalled') return { ...emptyResult(this.totalCostUsd), delivered: 'recalled' };
        const result = out.task ?? this._turnResult(thread, out);
        // With queryIdleSec 0 the query closes when its turn ends, and the task resolves once its claude
        // child has exited, as before the query outlived a task: a caller can then remove the child's
        // folders. A query still running a turn or a background command stays open.
        if (this.queryIdleMs == 0) await this._closeQuiet(thread, live);
        if (out.recalled) return { ...result, delivered: 'recalled' };
        return { ...result, delivered: result.turnId && result.turnId !== uuid ? 'steered' : 'started' };
      }
    } finally {
      thread.activeTasks = Math.max(0, thread.activeTasks - 1);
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
