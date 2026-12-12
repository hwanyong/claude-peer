// Peer tasks of `claude-peer serve` on the Agent SDK engine (docs/03-agent-sdk-migration.md, P2).
// EngineTaskRunner runs one task as one runEngineQuery (src/engine.mjs): it resumes the SDK session of
// the task's thread (ThreadSessionStore), gives the model peer_send through an SDK MCP server, turns
// the SDK's messages into the attach screen's events, and works out what the task cost.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import * as z from 'zod/v4';
import { DEFAULT_SYSTEM_PROMPT } from './agent.mjs';
import { PEER_SEND_DEF, callPeerSend } from './tools.mjs';
import {
  READ_ONLY_TOOLS,
  WRITE_TOOLS,
  buildEngineEnv,
  defaultEngineConfigDir,
  prepareEngineConfigDir,
  runEngineQuery,
} from './engine.mjs';

// The model sees an SDK MCP tool as mcp__<server>__<tool> (docs/03-agent-sdk-migration.md 2.2, mcp).
export const PEERS_MCP_SERVER = 'peers';
export const PEER_SEND_TOOL = `mcp__${PEERS_MCP_SERVER}__${PEER_SEND_DEF.name}`;

// Threads whose SDK session a serve remembers, the least recently used dropped first. The same number
// as the peer_send threads awaiting a reply (src/bridge.mjs REPLY_THREADS_LIMIT): a reply that comes
// back runs in the asking thread, so that thread's session should still be known then.
export const THREAD_SESSIONS_LIMIT = 256;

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

// peer-bridge thread key -> SDK session, in a file that outlives the serve process (O-16). The file is
// read on every get and written whole on every set: a serve runs one task at a time, and a serve
// killed between two tasks loses nothing. Each entry:
//   { sessionId, cwd, totalCostUsd, updatedAt }
// cwd is kept because the SDK files a session under its working folder: a serve started in another
// folder does not resume it. totalCostUsd is the session's total_cost_usd after its last task.
export class ThreadSessionStore {
  constructor({ file, limit = THREAD_SESSIONS_LIMIT, logger = console } = {}) {
    if (!file) throw new Error('ThreadSessionStore requires a "file"');
    this.file = file;
    this.limit = Math.max(1, Number(limit) || THREAD_SESSIONS_LIMIT);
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
    const dir = path.dirname(this.file);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // A rename replaces the file in one step, so a serve killed while writing leaves the old file.
    const temporary = `${this.file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify({ version: 1, threads: Object.fromEntries(kept) }, null, 2)}\n`, { mode: 0o600 });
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
// (src/agent.mjs runTurn: text.delta, tool.start, tool.end; src/tui.mjs applySessionEventToState).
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
  if (out.reason === 'budget') return `Stopped: task budget limit ($${Number(maxBudgetUsd).toFixed(4)}) exceeded.`;
  if (out.reason === 'max_turns') return `Stopped: reached max_turns limit (${maxTurns}).`;
  if (!out.isError) return out.result ?? '';
  const detail = out.result || out.errors.join('; ') || out.thrown || 'the query ended without a result';
  return `Error: ${detail}`;
}

export class EngineTaskRunner {
  //   name            the serve's --name: names the thread file
  //   apiKey, baseUrl, model, effort, cwd   from loadConfig
  //   maxBudgetUsd, maxTurns   limits of one task (0 budget: no limit)
  //   streamIdleTimeoutMs, apiTimeoutMs, maxRetries   network limits of the `claude` child (src/config.mjs)
  //   onEvent         gets every attach event (SessionHost.recordEvent)
  //   homeDir         the user's home: ~/.claude-peer and ~/.claude are read from it
  //   includePartialMessages   stream the answer's text to the attach screen as it arrives
  constructor({
    name,
    apiKey,
    baseUrl,
    model,
    effort = null,
    cwd,
    maxBudgetUsd = 0,
    maxTurns,
    streamIdleTimeoutMs,
    apiTimeoutMs,
    maxRetries,
    onEvent = null,
    homeDir = os.homedir(),
    includePartialMessages = true,
    logger = console,
  } = {}) {
    if (!name) throw new Error('EngineTaskRunner requires a "name"');
    if (!apiKey) throw new Error('EngineTaskRunner requires an "apiKey"');
    if (!cwd) throw new Error('EngineTaskRunner requires a "cwd"');
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.model = model;
    this.effort = effort;
    this.cwd = cwd;
    this.maxBudgetUsd = Number(maxBudgetUsd) || 0;
    this.maxTurns = maxTurns;
    this.network = { streamIdleTimeoutMs, apiTimeoutMs, maxRetries };
    this.onEvent = typeof onEvent === 'function' ? onEvent : null;
    this.homeDir = homeDir;
    this.includePartialMessages = Boolean(includePartialMessages);
    this.logger = logger;
    this.store = new ThreadSessionStore({ file: threadSessionsPath(name, homeDir), logger });
    this.peerSendToolName = PEER_SEND_TOOL;
    // What this serve's tasks have cost, summed task by task.
    this.totalCostUsd = 0;
    this.configDir = null;
  }

  _emit(evt) {
    if (!this.onEvent) return;
    try {
      this.onEvent({ ts: Date.now(), ...evt });
    } catch {
      // an attach listener must not break the task
    }
  }

  _env() {
    if (!this.configDir) {
      this.configDir = prepareEngineConfigDir({
        dir: defaultEngineConfigDir(this.homeDir),
        claudeHome: path.join(this.homeDir, '.claude'),
      }).dir;
    }
    const extra = {};
    if (this.baseUrl) extra.ANTHROPIC_BASE_URL = this.baseUrl;
    if (this.network.streamIdleTimeoutMs) extra.CLAUDE_STREAM_IDLE_TIMEOUT_MS = String(this.network.streamIdleTimeoutMs);
    if (this.network.apiTimeoutMs) extra.API_TIMEOUT_MS = String(this.network.apiTimeoutMs);
    if (this.network.maxRetries !== undefined) extra.CLAUDE_CODE_MAX_RETRIES = String(this.network.maxRetries);
    return buildEngineEnv({ apiKey: this.apiKey, configDir: this.configDir, extra });
  }

  _query(prompt, { threadId, readOnly, sendPeerMessage, known }) {
    // maxBudgetUsd is checked against what this query spends, not against total_cost_usd: a resumed
    // query with a budget below the session's earlier total still ran (docs/03-agent-sdk-migration.md,
    // P2 section). So it is the task's budget as it is.
    const maxBudgetUsd = this.maxBudgetUsd > 0 ? this.maxBudgetUsd : undefined;
    return runEngineQuery({
      prompt,
      cwd: this.cwd,
      env: this._env(),
      tools: readOnly ? READ_ONLY_TOOLS : WRITE_TOOLS,
      ...(sendPeerMessage
        ? { mcpServers: { [PEERS_MCP_SERVER]: createPeersMcpServer(sendPeerMessage, threadId) }, mcpTools: [PEER_SEND_TOOL] }
        : {}),
      maxBudgetUsd,
      maxTurns: this.maxTurns,
      session: known ? { resume: known.sessionId } : { sessionId: crypto.randomUUID() },
      model: this.model,
      effort: this.effort,
      systemPromptAppend: DEFAULT_SYSTEM_PROMPT,
      includePartialMessages: this.includePartialMessages,
      onMessage: createEventMapper({ threadId, emit: (evt) => this._emit(evt), partial: this.includePartialMessages }),
      homeDir: this.homeDir,
    });
  }

  // Runs one peer task in the SDK session of threadId. readOnly picks the tool list (the bridge
  // decides it from allowWrite and acceptFrom). Returns { text, isError, turns, stopReason, usage,
  // costUsd (this task), totalCostUsd (this serve), sessionCostUsd (the session), sessionId }.
  async runTask(prompt, { threadId, readOnly = true, sendPeerMessage = null } = {}) {
    if (!threadId) throw new Error('runTask requires a "threadId"');
    this._emit({ type: 'turn.start', threadId, prompt });
    let known = this.store.get(threadId, this.cwd);
    let out = await this._query(prompt, { threadId, readOnly, sendPeerMessage, known });
    // A session file can be gone (the config folder was cleared): the resumed query then ends with
    // error_during_execution, cost 0 and "No conversation found with session ID: <id>" (measured with
    // Claude Code 2.1.341), and the task starts the thread again in a new session.
    if (known && out.subtype === 'error_during_execution' && NO_CONVERSATION.test(out.thrown ?? '')) {
      this.logger?.warn?.(`[claude-peer] session ${known.sessionId} of thread ${threadId} did not resume (${out.thrown}); starting a new session.`);
      known = null;
      out = await this._query(prompt, { threadId, readOnly, sendPeerMessage, known });
    }
    const previousCost = known && out.sessionId === known.sessionId ? known.totalCostUsd ?? 0 : 0;
    const costUsd = Math.max(0, out.totalCostUsd - previousCost);
    this.totalCostUsd += costUsd;
    if (out.subtype && out.sessionId) {
      this.store.set(threadId, { sessionId: out.sessionId, cwd: this.cwd, totalCostUsd: out.totalCostUsd });
    }
    const maxBudgetUsd = this.maxBudgetUsd;
    const result = {
      text: outcomeText(out, { maxBudgetUsd, maxTurns: this.maxTurns }),
      isError: out.isError,
      turns: out.numTurns,
      stopReason: out.reason,
      usage: usageSnapshot(out.usage, out.numTurns),
      costUsd,
      totalCostUsd: this.totalCostUsd,
      sessionCostUsd: out.totalCostUsd,
      sessionId: out.sessionId,
    };
    this._emit({
      type: 'turn.end',
      threadId,
      ...result,
      ...(out.isError && out.reason === 'error' ? { error: result.text } : {}),
    });
    return result;
  }
}
