import net from 'node:net';
import { resolveBrokerSockPath, resolveKanbanCardProfile } from './config.mjs';

export function encodeFrame(obj) {
  return `${JSON.stringify(obj)}\n`;
}

export function createLineSplitter(onLine) {
  let buf = '';
  return (chunk) => {
    buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onLine(line);
    }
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

export function callBrokerRpc(method, params = {}, options = {}) {
  const sockPath = options.sockPath || resolveBrokerSockPath();
  const timeoutMs = Number(options.timeoutMs ?? 30_000);
  const id = Math.floor(Math.random() * 1e9);

  return new Promise((resolve, reject) => {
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
  const resolvedSock = sockPath || resolveBrokerSockPath();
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

function shortSnippet(text, maxLen = 90) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Done';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 3)}...` : clean;
}

function buildInboundPrompt(envelope, cwd) {
  const contract = envelope?.contract;
  const body = String(envelope?.body ?? '').trim();
  if (!contract?.request_id) {
    return body;
  }
  const lines = [`[peer-bridge task request_id=${contract.request_id}]`];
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
  lines.push(
    'Note: Your runtime will automatically report task.complete when you finish. Focus on completing the work and replying concisely.',
  );
  return `${lines.join('\n')}\n\n${body}`;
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

export class PeerBridgeWorker {
  constructor({
    name,
    agent,
    cwd = process.cwd(),
    model = null,
    sockPath = null,
    origin = 'spawned',
    heartbeatIntervalMs = 25_000,
    onShutdown = null,
    logger = console,
    sessionHost = null,
    openCommand = null,
  } = {}) {
    if (!name) throw new Error('PeerBridgeWorker requires a "name"');
    if (!agent) throw new Error('PeerBridgeWorker requires an "agent"');
    this.name = String(name).trim();
    this.agent = agent;
    this.cwd = cwd;
    this.model = model || agent.model;
    this.sockPath = sockPath || resolveBrokerSockPath();
    this.origin = origin === 'attached' ? 'attached' : 'spawned';
    this.heartbeatIntervalMs = Math.max(1000, Number(heartbeatIntervalMs || 25_000));
    this.onShutdown = typeof onShutdown === 'function' ? onShutdown : null;
    this.logger = logger;
    this.sessionHost = sessionHost;
    this.openCommand = openCommand;

    this.peerId = null;
    this.handle = null;
    this.subscription = null;
    this.heartbeatTimer = null;
    this.stopped = false;
    this._state = 'idle';
    this._lastSummary = 'Ready ($0.0000)';
    this._workQueue = Promise.resolve();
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

  async start() {
    await this._rpc('daemon.ping', {}, 5_000);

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
        open_command: this.openCommand || null,
        provider: 'anthropic-api',
        engine: 'claude-peer',
      },
    });

    const peer = reg?.peer || reg;
    this.peerId = peer.peer_id;
    this.handle = peer.handle || `custom:${this.name}`;
    this.sessionHost?.setPeerInfo({ peerId: this.peerId, handle: this.handle, state: 'idle' });

    if (typeof this.agent.toolset?.setPeerSendHandler === 'function') {
      this.agent.toolset.setPeerSendHandler(async ({ to, message }) => {
        const res = await this._rpc('message.send', {
          to,
          from: this.peerId,
          cwd: this.cwd,
          body: message,
          reply_expected: false,
        });
        return {
          ok: res.ok,
          msg_id: res.msg_id,
          resolved_to: res.resolved_to,
          delivery_status: res.delivery_status,
        };
      });
    }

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

  _handlePush(payload) {
    if (!payload || this.stopped) return;
    if (payload.event === 'system' && payload.system?.action === 'shutdown') {
      this.stop({ skipBrokerClose: true }).finally(() => {
        if (this.onShutdown) this.onShutdown('broker_shutdown');
      });
      return;
    }
    if (payload.event === 'message' && payload.envelope) {
      this._workQueue = this._workQueue
        .then(() => this._processEnvelope(payload.envelope))
        .catch((err) => {
          this.logger?.error?.(`[claude-peer] inbound error: ${err?.message || err}`);
        });
    }
  }

  async _processEnvelope(envelope) {
    if (this.stopped) return;
    const contract = envelope.contract || null;
    const promptText = buildInboundPrompt(envelope, this.cwd);
    const workSnippet = shortSnippet(contract?.title || envelope.body, 70);
    this.sessionHost?.recordEvent({
      type: 'peer.inbound',
      ts: new Date().toISOString(),
      from: envelope.from,
      threadId: envelope.thread_id,
      hasContract: Boolean(contract?.request_id),
      preview: workSnippet,
    });
    this.sessionHost?.setPeerInfo({ state: 'busy' });
    await this._sendHeartbeat('busy', `[working] ${workSnippet}`);

    let turnModel = null;
    let turnEffort = undefined;
    const kanbanTag = /\[kanban:(k?\d+)\]/i.exec(`${contract?.title || ''} ${envelope.body || ''}`);
    if (kanbanTag) {
      const cardProfile = resolveKanbanCardProfile(this.cwd, kanbanTag[1]);
      if (cardProfile?.model) turnModel = cardProfile.model;
      if (cardProfile?.effort) turnEffort = cardProfile.effort;
    }

    let res;
    let fatalAuthError = false;
    try {
      res = await this.agent.runTurn(promptText, {
        threadId: envelope.thread_id || 'default',
        model: turnModel,
        effort: turnEffort,
      });
    } catch (err) {
      fatalAuthError = err?.status === 401;
      res = {
        text: `Error: ${err?.message || String(err)}`,
        isError: true,
        costUsd: 0,
        totalCostUsd: this.agent.totalCostUsd,
      };
    }

    const costTag = `($${this.agent.totalCostUsd.toFixed(4)})`;
    const prefix = res.isError ? '[failed] ' : '';
    const finalSummary = `${prefix}${shortSnippet(res.text, 78)} ${costTag}`;

    if (contract?.request_id) {
      try {
        await this._rpc('task.complete', {
          request_id: contract.request_id,
          status: res.isError ? 'failed' : 'completed',
          summary: res.text || (res.isError ? 'Task failed' : 'Completed'),
          error: res.isError ? res.text : undefined,
        });
      } catch (err) {
        this.logger?.error?.(`[claude-peer] task.complete failed: ${err?.message || err}`);
      }
    } else if (envelope.reply_expected) {
      const replyTarget = resolveReplyTarget(envelope);
      if (replyTarget) {
        try {
          await this._rpc('message.send', {
            to: replyTarget,
            from: this.peerId,
            cwd: this.cwd,
            thread_id: envelope.thread_id,
            kind: 'reply',
            reply_expected: false,
            body: res.text || '(empty response)',
          });
        } catch (err) {
          this.logger?.error?.(`[claude-peer] reply send failed: ${err?.message || err}`);
        }
      }
    }

    // Keep worker online (idle) after non-fatal task errors so subsequent tasks can still route to it
    const nextState = fatalAuthError ? 'error' : 'idle';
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
    if (this.subscription) {
      this.subscription.close();
      this.subscription = null;
    }
    if (typeof this.agent.toolset?.setPeerSendHandler === 'function') {
      this.agent.toolset.setPeerSendHandler(null);
    }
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
