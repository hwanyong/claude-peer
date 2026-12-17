import net from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import { parseHandleList, resolveBrokerSockPath } from './config.mjs';
import { EVENTS, makeEvent } from './events.mjs';

export function encodeFrame(obj) {
  return `${JSON.stringify(obj)}\n`;
}

// Splits a JSONL stream into trimmed non-empty lines in O(n) total time across arbitrarily large
// multi-chunk lines (avoids rescanning the accumulated prefix on every chunk).
export function createLineSplitter(onLine) {
  const decoder = new StringDecoder('utf8');
  let parts = [];
  return (chunk) => {
    const str = typeof chunk === 'string' ? chunk : decoder.write(chunk);
    let start = 0;
    let nl = str.indexOf('\n');
    if (nl === -1) {
      if (str) parts.push(str);
      return;
    }
    while (nl !== -1) {
      const piece = str.slice(start, nl);
      const line = (parts.length ? `${parts.join('')}${piece}` : piece).trim();
      parts = [];
      if (line) onLine(line);
      start = nl + 1;
      nl = str.indexOf('\n', start);
    }
    if (start < str.length) parts.push(str.slice(start));
  };
}

export class BrokerRpcError extends Error {
  constructor(code, message, data = undefined) {
    super(message || code);
    this.name = 'BrokerRpcError';
    this.code = code || 'RPC_ERROR';
    this.data = data;
  }
}

// protocol_version values of pbridged that this client speaks.
export const BROKER_PROTOCOL_VERSIONS = Object.freeze([1]);

// Takes the daemon.ping result. A broker from before the field existed counts as 0.
export function checkBrokerProtocol(pong) {
  const version = Number(pong?.protocol_version ?? 0);
  if (!BROKER_PROTOCOL_VERSIONS.includes(version)) {
    throw new BrokerRpcError(
      'PROTOCOL_MISMATCH',
      `pbridged (pid ${pong?.pid ?? 'unknown'}) speaks protocol ${pong?.protocol_version ?? 0}, this client speaks ${BROKER_PROTOCOL_VERSIONS.join(', ')}. Restart it: pbridge daemon stop && pbridge daemon start`,
    );
  }
  return version;
}

export function callBrokerRpc(method, params = {}, options = {}) {
  const timeoutMs = Number(options.timeoutMs ?? 30_000);
  const id = Math.floor(Math.random() * 1e9);

  return new Promise((resolve, reject) => {
    const sockPath = resolveBrokerSockPath({ sockPath: options.sockPath });
    const socket = net.createConnection(sockPath);
    let settled = false;

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(val);
    };

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            finish(new BrokerRpcError('RPC_TIMEOUT', `RPC "${method}" timed out after ${timeoutMs}ms`));
          }, timeoutMs)
        : null;

    socket.on('error', (err) => {
      finish(
        new BrokerRpcError(
          'DAEMON_UNREACHABLE',
          `Cannot connect to pbridged at ${sockPath}: ${err.message}`,
        ),
      );
    });

    socket.on('connect', () => {
      socket.write(encodeFrame({ jsonrpc: '2.0', id, method, params }));
    });

    socket.on(
      'data',
      createLineSplitter((line) => {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        if (msg.id !== id) return;
        if (msg.error) {
          finish(new BrokerRpcError(msg.error.code, msg.error.message, msg.error.data));
        } else {
          finish(null, msg.result);
        }
      }),
    );

    socket.on('close', () => {
      if (!settled) {
        finish(new BrokerRpcError('CONNECTION_CLOSED', `Socket closed before response to "${method}"`));
      }
    });
  });
}

export function subscribeBrokerChannel({ peerId, sockPath, onPush, onDisconnect } = {}) {
  const resolvedSock = resolveBrokerSockPath({ sockPath });
  const id = Math.floor(Math.random() * 1e9);
  const socket = net.createConnection(resolvedSock);

  let settled = false;
  let closed = false;

  const notifyDisconnect = () => {
    if (!settled || closed) return;
    closed = true;
    if (typeof onDisconnect === 'function') onDisconnect();
  };

  const ready = new Promise((resolve, reject) => {
    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(new BrokerRpcError('DAEMON_UNREACHABLE', err.message));
      } else {
        notifyDisconnect();
      }
    });

    socket.on('close', () => {
      notifyDisconnect();
    });

    socket.on('connect', () => {
      socket.write(
        encodeFrame({
          jsonrpc: '2.0',
          id,
          method: 'channel.subscribe',
          params: { peer_id: peerId },
        }),
      );
    });

    socket.on(
      'data',
      createLineSplitter((line) => {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        if (!settled && msg.id === id) {
          settled = true;
          if (msg.error) {
            reject(new BrokerRpcError(msg.error.code, msg.error.message, msg.error.data));
          } else {
            resolve(msg.result);
          }
          return;
        }
        if (msg.method === 'channel.push' && typeof onPush === 'function') {
          onPush(msg.params);
        }
      }),
    );
  });

  return {
    ready,
    close: () => {
      closed = true;
      socket.destroy();
    },
  };
}

// peer_send threads that still await a reply (PeerBridgeWorker.replyThreads).
const REPLY_THREADS_LIMIT = 256;

function shortSnippet(text, maxLen = 90) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Done';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 3)}...` : clean;
}

// The sender chooses its name and thread_id. A line break in them would add a line of its own to the header.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');

// The first lines of every peer task: who sent it, on which thread, when, and where the final answer goes.
// The model sees nothing else of the envelope; without them it cannot answer on the same thread, does not
// know the time, and cannot tell that its final answer of a message without reply_expected reaches no one.
function buildMessageHeader(envelope, senderHandle, receivedAt, peerSendTool) {
  const sender = senderHandle ? oneLine(senderHandle) : null;
  const threadId = oneLine(envelope?.thread_id || '');
  const hop =
    Number.isFinite(envelope?.hop_count) && Number.isFinite(envelope?.max_hops)
      ? ` hop=${envelope.hop_count}/${envelope.max_hops}`
      : '';
  const fields = `from=${JSON.stringify(sender ?? 'unknown')} thread_id=${JSON.stringify(threadId)}${hop}`;
  return `[peer-bridge message ${fields} received_at=${receivedAt}]\n${describeOutcomeRoute(
    resolveOutcomeRoute(envelope),
    sender,
    envelope?.kind,
    peerSendTool,
  )}`;
}

// The sentences follow two rules of the broker (peer-bridge src/daemon/broker.mjs sendMessage): a message
// without reply_expected lets only its own sender send next on that thread (LOOP_GUARD_NO_REPLY), and a reply
// is always sent without reply_expected. peerSendTool is the name the model calls peer_send by.
function describeOutcomeRoute(route, senderHandle, kind, peerSendTool) {
  if (route?.kind === 'task') {
    return 'Your final answer is reported to the sender with task.complete when you finish; reply concisely.';
  }
  if (route?.kind === 'reply') return `Your final answer is sent back to ${senderHandle} as a reply on this thread.`;
  if (kind === 'reply') {
    return `This is ${senderHandle}'s reply to a message you sent. Your final answer is not sent to anyone; no answer is expected.`;
  }
  if (senderHandle && !senderHandle.startsWith('cli:')) {
    return (
      `Your final answer is not sent to anyone. ${senderHandle} did not ask for a reply, and peer-bridge blocks ` +
      `your messages on this thread; to reach ${senderHandle}, call ${peerSendTool} without thread_id.`
    );
  }
  return 'Your final answer is not sent to anyone, and the sender is a command-line client that cannot receive messages.';
}

function buildInboundPrompt(envelope, cwd, senderHandle, receivedAt, peerSendTool) {
  const contract = envelope?.contract;
  const body = String(envelope?.body ?? '').trim();
  const header = buildMessageHeader(envelope, senderHandle, receivedAt, peerSendTool);
  if (!contract?.request_id) {
    return `${header}\n\n${body}`;
  }
  const lines = [header, `[peer-bridge task request_id=${contract.request_id}]`];
  if (contract.title) lines.push(`Title: ${contract.title}`);
  if (contract.cwd || cwd) lines.push(`Workspace: ${contract.cwd || cwd}`);
  if (Array.isArray(contract.expected_artifacts) && contract.expected_artifacts.length > 0) {
    lines.push(
      `Expected Artifacts (create/verify these on disk):\n${contract.expected_artifacts.map((a) => `- ${a}`).join('\n')}`,
    );
  }
  if (Array.isArray(contract.acceptance_criteria) && contract.acceptance_criteria.length > 0) {
    lines.push(
      `Acceptance Criteria:\n${contract.acceptance_criteria.map((c) => `- ${c}`).join('\n')}`,
    );
  }
  return `${lines.join('\n')}\n\n${body}`;
}

// Handle "<runtime>:<name>" of the sender, as written in envelope.from by the broker.
// peer_id is not used because it changes per session.
function resolveSenderHandle(envelope) {
  const from = envelope?.from;
  if (!from || typeof from !== 'object' || !from.runtime || !from.name) return null;
  return `${from.runtime}:${from.name}`;
}

// History key of a peer task. Each sender has its own namespace, so a thread_id the sender chooses never
// opens another sender's history or a local thread ('tui', 'default'). JSON keeps the two parts apart,
// because names and thread ids may contain ':'. Used inside claude-peer only: the broker counts hops and
// guards loops by envelope.thread_id, so replies keep that value.
function resolveThreadKey(senderHandle, envelope) {
  return `peer:${JSON.stringify([senderHandle, envelope.thread_id || 'default'])}`;
}

function resolveReplyTarget(envelope) {
  const from = envelope?.from;
  if (!from || typeof from !== 'object') return null;
  // Guard against one-shot cli:external senders (from.id === null, runtime === 'cli')
  if (from.id) return String(from.id);
  if (from.runtime && from.runtime !== 'cli' && from.name) {
    return `${from.runtime}:${from.name}`;
  }
  return null;
}

// Where the final answer of a peer task goes: task.complete for a contract task, a reply when the sender
// expects one and can receive it, otherwise nowhere. _reportOutcome sends by it and the message header
// tells the model the same, so the two cannot disagree.
function resolveOutcomeRoute(envelope) {
  if (envelope?.contract?.request_id) return { kind: 'task', requestId: envelope.contract.request_id };
  if (!envelope?.reply_expected) return null;
  const target = resolveReplyTarget(envelope);
  return target ? { kind: 'reply', target } : null;
}

// metadata.provider names where model requests are served: 'anthropic-api' for Anthropic itself, otherwise
// the host:port of the base URL (a gateway or proxy). A URL without a host gives null, and the key is left out.
export function resolveProvider(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl || 'https://api.anthropic.com');
  } catch {
    return null;
  }
  if (url.hostname === 'api.anthropic.com') return 'anthropic-api';
  return url.host || null;
}

export class PeerBridgeWorker {
  // engine is the process's EngineTaskRunner (src/engine-runner.mjs): it runs the peer tasks, holds the
  // local read-only setting, and reports setting changes the broker should know (config.updated).
  constructor({
    name,
    engine,
    cwd = process.cwd(),
    model = null,
    effort = null,
    baseUrl = null,
    sockPath = null,
    origin = 'spawned',
    heartbeatIntervalMs = 25_000,
    onShutdown = null,
    logger = console,
    sessionHost = null,
    openCommand = null,
    acceptFrom = [],
    allowWrite = false,
  } = {}) {
    if (!name) throw new Error('PeerBridgeWorker requires a "name"');
    if (!engine) throw new Error('PeerBridgeWorker requires an "engine"');
    this.name = String(name).trim();
    this.engine = engine;
    this.cwd = cwd;
    this.model = model || engine.model;
    this.effort = effort || engine.effort || null;
    this.provider = resolveProvider(baseUrl || engine.baseUrl);
    this.sockPath = resolveBrokerSockPath({ sockPath });
    this.origin = origin === 'attached' ? 'attached' : 'spawned';
    this.heartbeatIntervalMs = Math.max(1000, Number(heartbeatIntervalMs || 25_000));
    this.onShutdown = typeof onShutdown === 'function' ? onShutdown : null;
    this.logger = logger;
    this.sessionHost = sessionHost;
    this.openCommand = openCommand;
    // Empty list accepts every peer.
    this.acceptFrom = parseHandleList(acceptFrom);
    // Peer tasks get write tools only when allowWrite is set and the sender is named in acceptFrom.
    this.allowWrite = Boolean(allowWrite);
    this.peerSendTool = engine.peerSendToolName;
    this.sendPeerMessage = this.sendPeerMessage.bind(this);

    this.peerId = null;
    this.handle = null;
    this.subscription = null;
    this.heartbeatTimer = null;
    this.stopped = false;
    this._state = 'idle';
    this._lastSummary = 'Ready ($0.0000)';
    // Peer tasks running now: the peer is busy while there is one. Tasks of different threads run at the
    // same time (EngineTaskRunner keeps a query per thread); a message on a thread whose task runs is
    // steered into it.
    this._activeTasks = 0;
    this._configQueue = Promise.resolve();
    // thread key -> the latest message of the thread whose outcome goes back to its sender
    // (resolveOutcomeRoute): where the answer of a turn Claude Code ran for a background command goes.
    this.outcomeThreads = new Map();
    // `${turnId}\n${route target}\n${thread_id}` of the replies sent: messages steered into one turn get
    // one reply for it.
    this.repliedTurns = new Set();
    this.unsubscribeBackground = null;
    // [peer handle, thread_id] -> thread keys that asked with expect_reply, one entry per reply still awaited.
    // Only peer: threads are kept: a peer never writes into a local thread ('tui', 'default').
    this.replyThreads = new Map();
    this.unsubscribeConfig = null;
  }

  _rpc(method, params = {}, timeoutMs = 30_000) {
    return callBrokerRpc(method, params, { sockPath: this.sockPath, timeoutMs });
  }

  async _sendHeartbeat(state = this._state, summary = this._lastSummary) {
    this._state = state;
    this._lastSummary = summary;
    if (!this.peerId || this.stopped) return;
    try {
      await this._rpc('peer.heartbeat', {
        peer_id: this.peerId,
        state,
        summary,
        pid: process.pid,
      });
    } catch {
      // Ignore transient heartbeat errors during shutdown
    }
  }

  // Brings the registered model, provider and effort up to date. state is left out, so it stays as it is.
  // A null provider or effort clears the value on the broker.
  async _reportConfig({ model, effort, baseUrl }) {
    this.model = model;
    this.effort = effort;
    this.provider = resolveProvider(baseUrl);
    if (this.stopped) return;
    try {
      await this._rpc('peer.heartbeat', {
        peer_id: this.peerId,
        model: this.model,
        provider: this.provider,
        effort: this.effort,
      });
    } catch (err) {
      this.logger?.error?.(`[claude-peer] peer.heartbeat with new settings failed: ${err?.message || err}`);
    }
  }

  async start() {
    checkBrokerProtocol(await this._rpc('daemon.ping', {}, 5_000));

    const reg = await this._rpc('peer.register', {
      runtime: 'custom',
      name: this.name,
      origin: this.origin,
      exec_mode: 'headless',
      state: 'idle',
      cwd: this.cwd,
      model: this.model,
      pid: process.pid,
      summary: this._lastSummary,
      session_id: this.sessionHost?.sessionId || null,
      metadata: {
        ...(this.openCommand ? { open_command: this.openCommand } : {}),
        ...(this.provider ? { provider: this.provider } : {}),
        ...(this.effort ? { effort: this.effort } : {}),
        engine: 'claude-peer',
      },
    });

    const peer = reg?.peer || reg;
    this.peerId = peer.peer_id;
    this.handle = peer.handle || `custom:${this.name}`;
    this.sessionHost?.setPeerInfo({ peerId: this.peerId, handle: this.handle, state: 'idle' });

    // One report at a time, so the broker gets the changes in the order they were made.
    this.unsubscribeConfig = this.engine.onEvent((evt) => {
      if (evt.type !== EVENTS.CONFIG_UPDATED) return;
      if (!evt.changed.some((key) => key === 'model' || key === 'effort' || key === 'baseUrl')) return;
      this._configQueue = this._configQueue.then(() => this._reportConfig(evt.settings));
    });

    // The answer of a turn Claude Code ran by itself after a Bash command it moved to the background
    // ended goes to the sender of the thread's latest message that expected an outcome (card k76, user
    // decision A).
    this.unsubscribeBackground = this.engine.onEvent((evt) => {
      if (evt.type !== EVENTS.TURN_END || evt.origin !== 'background') return;
      const envelope = this.outcomeThreads.get(evt.threadId);
      if (envelope) this._sendBackgroundAnswer(envelope, evt).catch(() => {});
    });

    // Every task of this process, a local prompt too, gets peer_send from now on.
    this.engine.setPeerSendHandler(this.sendPeerMessage);

    try {
      this.subscription = subscribeBrokerChannel({
        peerId: this.peerId,
        sockPath: this.sockPath,
        onPush: (payload) => this._handlePush(payload),
        onDisconnect: () => {
          if (!this.stopped && this.onShutdown) {
            this.stop({ skipBrokerClose: true }).finally(() => this.onShutdown('disconnect'));
          }
        },
      });
      await this.subscription.ready;
    } catch (err) {
      await this.stop();
      throw err;
    }

    this.heartbeatTimer = setInterval(() => {
      this._sendHeartbeat().catch(() => {});
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();

    return { peer_id: this.peerId, handle: this.handle };
  }

  // Sends a peer_send call to peer-bridge (src/engine-runner.mjs callPeerSend checks the arguments first).
  // threadId continues a thread: the receiver keeps one history per sender and thread_id.
  // expectReply makes the receiver's final answer come back as a reply on that thread.
  // localThread is the thread of the task that called peer_send (see _awaitReply).
  async sendPeerMessage({ to, message, threadId, expectReply, localThread }) {
    const res = await this._rpc('message.send', {
      to,
      from: this.peerId,
      cwd: this.cwd,
      body: message,
      ...(threadId ? { thread_id: threadId } : {}),
      reply_expected: expectReply === true,
    });
    if (res.ok && expectReply === true && localThread?.startsWith('peer:')) {
      this._awaitReply(res.resolved_to, res.thread_id, localThread);
    }
    return {
      ok: res.ok,
      msg_id: res.msg_id,
      thread_id: res.thread_id,
      resolved_to: res.resolved_to,
      delivery_status: res.delivery_status,
      hop_count: res.hop_count,
      max_hops: res.max_hops,
      ...(res.message ? { message: res.message } : {}),
    };
  }

  _handlePush(payload) {
    if (!payload || this.stopped) return;
    if (payload.event === 'system' && payload.system?.action === 'shutdown') {
      this.stop({ skipBrokerClose: true }).finally(() => {
        if (this.onShutdown) this.onShutdown('broker_shutdown');
      });
      return;
    }
    if (payload.event === 'message' && payload.envelope) {
      this._processEnvelope(payload.envelope).catch((err) => {
        this.logger?.error?.(`[claude-peer] inbound error: ${err?.message || err}`);
      });
    }
  }

  _awaitReply(peerHandle, threadId, localThread) {
    if (!peerHandle || !threadId) return;
    const key = JSON.stringify([peerHandle, threadId]);
    const asked = this.replyThreads.get(key) ?? [];
    this.replyThreads.delete(key);
    this.replyThreads.set(key, [...asked, localThread]);
    while (this.replyThreads.size > REPLY_THREADS_LIMIT) {
      this.replyThreads.delete(this.replyThreads.keys().next().value);
    }
  }

  // The thread a peer task runs in: the sender's own thread (resolveThreadKey), except for a reply this worker
  // asked for, which runs once in the thread that asked. A message whose final answer would be sent back is not
  // such a reply: the answer would carry the history of the asking thread to the sender.
  _taskThread(senderHandle, envelope) {
    const own = resolveThreadKey(senderHandle, envelope);
    if (envelope.kind !== 'reply' || resolveOutcomeRoute(envelope)) return own;
    const key = JSON.stringify([senderHandle, envelope.thread_id]);
    const [asking, ...rest] = this.replyThreads.get(key) ?? [];
    if (rest.length) this.replyThreads.set(key, rest);
    else this.replyThreads.delete(key);
    return asking ?? own;
  }

  _isAccepted(senderHandle) {
    if (this.acceptFrom.length === 0) return true;
    return senderHandle !== null && this.acceptFrom.includes(senderHandle);
  }

  // An empty acceptFrom accepts every peer but grants write to none.
  _isWriteAllowed(senderHandle) {
    return this.allowWrite && senderHandle !== null && this.acceptFrom.includes(senderHandle);
  }

  async _rejectEnvelope(envelope, senderHandle) {
    const contract = envelope.contract || null;
    const reason = `Rejected by ${this.handle}: sender "${senderHandle ?? '(unknown)'}" is not in accept-from (${this.acceptFrom.join(', ')}).`;
    this.logger?.warn?.(`[claude-peer] ${reason}`);
    this.sessionHost?.recordEvent(makeEvent(EVENTS.PEER_REJECTED, {
      ts: new Date().toISOString(),
      from: envelope.from,
      senderHandle,
      threadId: resolveThreadKey(senderHandle, envelope),
      requestId: contract?.request_id || null,
      reason,
    }));
    await this._reportOutcome(envelope, { text: reason, isError: true });
  }

  // The answer of a background turn (see start) to the sender of envelope, as one more message on its
  // thread. A contract task was completed with the earlier answer, so this is a plain message to its sender.
  async _sendBackgroundAnswer(envelope, { text, isError }) {
    const target = resolveReplyTarget(envelope);
    if (!target || this.stopped) return;
    try {
      await this._rpc('message.send', {
        to: target,
        from: this.peerId,
        cwd: this.cwd,
        thread_id: envelope.thread_id,
        kind: 'reply',
        reply_expected: false,
        body: `[background command ended${isError ? ', failed' : ''}] ${text || '(empty response)'}`,
      });
    } catch (err) {
      this.logger?.error?.(`[claude-peer] background answer send failed: ${err?.message || err}`);
    }
  }

  // Reports the outcome to the sender: task.complete for contract tasks, otherwise a reply when expected.
  // turnId is the turn the task went into: a reply already sent for that turn to the same sender and
  // thread is not sent again (a message steered into another's turn gets the same answer).
  async _reportOutcome(envelope, { text, isError, turnId = null }) {
    const route = resolveOutcomeRoute(envelope);
    if (!route) return;
    if (route.kind === 'task') {
      try {
        await this._rpc('task.complete', {
          request_id: route.requestId,
          status: isError ? 'failed' : 'completed',
          summary: text || (isError ? 'Task failed' : 'Completed'),
          error: isError ? text : undefined,
        });
      } catch (err) {
        this.logger?.error?.(`[claude-peer] task.complete failed: ${err?.message || err}`);
      }
      return;
    }
    const sent = turnId ? `${turnId}\n${route.target}\n${envelope.thread_id}` : null;
    if (sent && this.repliedTurns.has(sent)) return;
    if (sent) {
      this.repliedTurns.add(sent);
      while (this.repliedTurns.size > REPLY_THREADS_LIMIT) this.repliedTurns.delete(this.repliedTurns.values().next().value);
    }
    try {
      await this._rpc('message.send', {
        to: route.target,
        from: this.peerId,
        cwd: this.cwd,
        thread_id: envelope.thread_id,
        kind: 'reply',
        reply_expected: false,
        body: text || '(empty response)',
      });
    } catch (err) {
      this.logger?.error?.(`[claude-peer] reply send failed: ${err?.message || err}`);
    }
  }

  async _processEnvelope(envelope) {
    if (this.stopped) return;
    const senderHandle = resolveSenderHandle(envelope);
    if (!this._isAccepted(senderHandle)) {
      await this._rejectEnvelope(envelope, senderHandle);
      return;
    }
    const contract = envelope.contract || null;
    const receivedAt = new Date().toISOString();
    const promptText = buildInboundPrompt(envelope, this.cwd, senderHandle, receivedAt, this.peerSendTool);
    const workSnippet = shortSnippet(contract?.title || envelope.body, 70);
    const threadId = this._taskThread(senderHandle, envelope);
    this.sessionHost?.recordEvent(makeEvent(EVENTS.PEER_INBOUND, {
      ts: receivedAt,
      from: envelope.from,
      senderHandle,
      threadId,
      hasContract: Boolean(contract?.request_id),
      preview: workSnippet,
    }));
    if (resolveOutcomeRoute(envelope)) {
      this.outcomeThreads.delete(threadId);
      this.outcomeThreads.set(threadId, envelope);
      while (this.outcomeThreads.size > REPLY_THREADS_LIMIT) this.outcomeThreads.delete(this.outcomeThreads.keys().next().value);
    }
    this._activeTasks += 1;
    this.sessionHost?.setPeerInfo({ state: 'busy' });
    const heartbeat = this._sendHeartbeat('busy', `[working] ${workSnippet}`);

    // A task's own setting can only narrow the local one (EngineTaskRunner.runTask): with the local
    // user read-only (config.json readOnly, or /readonly on in attach), every peer task is read-only too.
    // steer: a message on a thread whose turn runs goes into that turn; with none running it starts one.
    const readOnly = !this._isWriteAllowed(senderHandle);
    let res;
    try {
      res = await this.engine.runTask(promptText, { threadId, readOnly, delivery: 'steer' });
    } catch (err) {
      res = { text: `Error: ${err?.message || String(err)}`, isError: true, costUsd: 0, totalCostUsd: this.engine.totalCostUsd };
    }
    await heartbeat;
    this._activeTasks -= 1;

    // The task's own cost and the total of this process, apart (O-22): an engine session's
    // total_cost_usd carries its earlier tasks, so EngineTaskRunner works the task's cost out.
    const costTag = `(task $${Number(res.costUsd || 0).toFixed(4)}, total $${Number(res.totalCostUsd || 0).toFixed(4)})`;
    const prefix = res.isError ? '[failed] ' : '';
    const finalSummary = `${prefix}${shortSnippet(res.text, 78)} ${costTag}`;

    await this._reportOutcome(envelope, res);

    // Keep worker online (idle) after non-fatal task errors so subsequent tasks can still route to it.
    // A key the API refused fails every later task too, so the peer shows error (as 0.2.2 did on a 401).
    // It stays busy while a task of another thread runs.
    const nextState = res.authFailed ? 'error' : this._activeTasks > 0 ? 'busy' : 'idle';
    this.sessionHost?.setPeerInfo({ state: nextState });
    await this._sendHeartbeat(nextState, finalSummary);
  }

  async stop({ skipBrokerClose = false } = {}) {
    if (this.stopped) return;
    this.stopped = true;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.unsubscribeConfig?.();
    this.unsubscribeConfig = null;
    this.unsubscribeBackground?.();
    this.unsubscribeBackground = null;
    if (this.subscription) {
      this.subscription.close();
      this.subscription = null;
    }
    this.engine.setPeerSendHandler(null);
    if (!skipBrokerClose && this.peerId) {
      try {
        await this._rpc(
          'peer.close',
          {
            target: this.peerId,
            policy: this.origin === 'attached' ? 'detach' : 'archive',
            force: true,
            reason: 'claude-peer worker stopped',
          },
          5_000,
        );
      } catch {
        // Ignore if daemon already closed or peer already archived
      }
    }
  }
}
