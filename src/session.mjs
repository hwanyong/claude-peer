import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createLineSplitter, encodeFrame } from './bridge.mjs';
import { saveEnvConfig, saveUserConfig } from './config.mjs';
import { SESSION_EVENT_METHOD, SESSION_PROTOCOL } from './events.mjs';

export function resolveSessionDir(env = process.env) {
  return env.CLAUDE_PEER_SESSION_DIR || path.join('/tmp', `claude-peer-${process.getuid?.() ?? 'user'}`);
}

export function makeSessionId() {
  return `cp_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

// A log without metadata cannot be attributed to a pid, so only its age tells it is stale.
const ORPHAN_LOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// The longest unix socket path the platform takes (sockaddr_un sun_path, less its NUL): 104 bytes on
// macOS and the BSDs, 108 on Linux.
const MAX_SOCKET_PATH_BYTES = process.platform === 'linux' ? 107 : 103;
// A session id is a file name in the session folder.
const SESSION_ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
// How long stop() waits for a client to read what was written to it before the socket is destroyed.
const CLIENT_CLOSE_WAIT_MS = 1_000;

// Removes the files of a session: socket, event log, and the metadata last (while it exists, a failed
// removal is retried by the next start(), removeDeadSessions).
export function removeSessionFiles(sessionDir, sessionId) {
  for (const ext of ['.sock', '.jsonl', '.json']) fs.rmSync(path.join(sessionDir, sessionId + ext), { force: true });
}

function rpcError(code, message) {
  return { code, message };
}

// The attachable session of `serve`, `tui` and a card: a unix socket that attach and tui talk to, and
// the log of the engine's events. engine is the process's EngineTaskRunner (src/engine-runner.mjs).
//   threadId      the thread of an input that names none (the old tui and attach name none)
//   inputs        { runTask(prompt, { threadId, delivery }), interrupt(threadId) }: where the inputs of
//                 session.prompt / steer / queue / replace and session.interrupt go. The engine's own
//                 unless given; a card gives its own, since its loop starts every turn (src/card.mjs)
//   configurable  session.configure is taken. A card's settings and limits come from its flags, so it
//                 gives false
export class SessionHost {
  constructor({
    sessionId = makeSessionId(),
    name = 'local',
    engine,
    cwd = process.cwd(),
    sessionDir = resolveSessionDir(),
    maxRecentEvents = 200,
    threadId = 'tui',
    inputs = null,
    configurable = true,
  } = {}) {
    if (!engine) throw new Error('SessionHost requires an "engine"');
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) {
      throw new Error(`Session id ${JSON.stringify(sessionId)} is not a file name: use letters, digits, ".", "_" and "-", not starting with "."`);
    }
    this.sessionId = sessionId;
    this.name = name;
    this.engine = engine;
    this.threadId = threadId;
    this.inputs = inputs ?? {
      runTask: (prompt, options) => engine.runTask(prompt, options),
      interrupt: (thread) => engine.interrupt(thread),
    };
    this.configurable = Boolean(configurable);
    this.cwd = cwd;
    this.sessionDir = sessionDir;
    this.maxRecentEvents = Math.max(1, Number(maxRecentEvents) || 200);

    this.sockPath = path.join(sessionDir, `${sessionId}.sock`);
    this.metaPath = path.join(sessionDir, `${sessionId}.json`);
    this.logPath = path.join(sessionDir, `${sessionId}.jsonl`);
    this.peerId = null;
    this.handle = null;
    this.state = 'idle';
    this.createdAt = new Date().toISOString();
    this.recentEvents = [];
    this.clients = new Set();
    this.server = null;
    this.logStream = null;
    this.unsubscribe = null;
  }

  _metadata() {
    return {
      sessionId: this.sessionId,
      name: this.name,
      handle: this.handle,
      peerId: this.peerId,
      cwd: this.cwd,
      pid: process.pid,
      sockPath: this.sockPath,
      createdAt: this.createdAt,
    };
  }

  _writeMetadata() {
    fs.writeFileSync(this.metaPath, `${JSON.stringify(this._metadata(), null, 2)}\n`, { mode: 0o600 });
    try {
      fs.chmodSync(this.metaPath, 0o600);
    } catch {
      // best effort
    }
  }

  async start() {
    fs.mkdirSync(this.sessionDir, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(this.sessionDir, 0o700);
    } catch {
      // best effort
    }
    if (typeof process.getuid === 'function') {
      const st = fs.lstatSync(this.sessionDir);
      if (!st.isDirectory() || st.isSymbolicLink() || st.uid !== process.getuid()) {
        throw new Error(`Unsafe session directory "${this.sessionDir}"`);
      }
    }
    const bytes = Buffer.byteLength(this.sockPath);
    if (bytes > MAX_SOCKET_PATH_BYTES) {
      throw new Error(`Session socket path ${this.sockPath} is ${bytes} bytes, over the ${MAX_SOCKET_PATH_BYTES} a unix socket path may have here; set CLAUDE_PEER_SESSION_DIR to a shorter folder`);
    }
    removeDeadSessions(this.sessionDir);
    // A live process's session of the same id keeps its socket (removeDeadSessions removed a dead one's).
    const owner = readMetadataPid(this.metaPath);
    if (owner !== null && owner !== process.pid && pidAlive(owner)) {
      throw new Error(`Session ${this.sessionId} is already served by pid ${owner} (${this.sockPath})`);
    }
    try {
      fs.rmSync(this.sockPath, { force: true });
    } catch {
      // ignore
    }

    this.server = net.createServer((socket) => this._onConnection(socket));
    await new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      this.server.once('error', onError);
      this.server.listen(this.sockPath, () => {
        this.server.off('error', onError);
        resolve();
      });
    });
    try {
      fs.chmodSync(this.sockPath, 0o600);
    } catch {
      // best effort
    }

    this._writeMetadata();
    this.logStream = fs.createWriteStream(this.logPath, { flags: 'a', mode: 0o600 });
    this.logStream.on('error', () => {}); // logging is best effort
    this.unsubscribe = this.engine.onEvent((evt) => this.recordEvent(evt));
    return this._metadata();
  }

  setPeerInfo({ peerId, handle, state } = {}) {
    if (peerId !== undefined) this.peerId = peerId;
    if (handle !== undefined) this.handle = handle;
    if (state !== undefined) this.state = state;
    if (this.server) {
      try {
        this._writeMetadata();
      } catch {
        // best effort
      }
    }
  }

  setState(state) {
    this.state = state;
  }

  recordEvent(evt) {
    this.recentEvents.push(evt);
    if (this.recentEvents.length > this.maxRecentEvents) {
      this.recentEvents.splice(0, this.recentEvents.length - this.maxRecentEvents);
    }
    try {
      this.logStream?.write(`${JSON.stringify(evt)}\n`);
    } catch {
      // best effort
    }
    const frame = encodeFrame({ jsonrpc: '2.0', method: SESSION_EVENT_METHOD, params: evt });
    for (const socket of this.clients) {
      try {
        socket.write(frame);
      } catch {
        // ignore broken client
      }
    }
  }

  _onConnection(socket) {
    this.clients.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => this.clients.delete(socket));
    socket.on(
      'data',
      createLineSplitter((line) => {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          socket.write(
            encodeFrame({ jsonrpc: '2.0', id: null, error: rpcError(-32700, 'Parse error') }),
          );
          return;
        }
        if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') return;
        this._handleRequest(msg).then((reply) => {
          if (msg.id === undefined || msg.id === null || socket.destroyed) return;
          socket.write(encodeFrame({ jsonrpc: '2.0', id: msg.id, ...reply }));
        });
      }),
    );
  }

  async _handleRequest(msg) {
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    try {
      return { result: await this._dispatch(msg.method, params) };
    } catch (err) {
      return { error: rpcError(err?.code && typeof err.code === 'number' ? err.code : -32000, err?.message || String(err)) };
    }
  }

  async _dispatch(method, params) {
    switch (method) {
      case 'session.snapshot':
        return {
          protocol: SESSION_PROTOCOL,
          sessionId: this.sessionId,
          name: this.name,
          handle: this.handle,
          peerId: this.peerId,
          state: this.state,
          cwd: this.cwd,
          settings: this.engine.getSettings(),
          usage: this.engine.getUsageSnapshot(),
          recentEvents: this.recentEvents,
          // permission.request events of the ask mode still waiting for session.permission
          pendingPermissions: this.engine.pendingPermissions(),
        };
      // session.prompt is session.queue: with no turn running in the thread it starts one (the old tui
      // sends it only then). steer, queue and replace say how the prompt goes into a running turn
      // (EngineTaskRunner TASK_DELIVERIES). Each answers with the result of the turn the prompt went into.
      case 'session.prompt':
      case 'session.steer':
      case 'session.queue':
      case 'session.replace': {
        const { prompt, threadId = this.threadId } = params;
        if (typeof prompt !== 'string' || !prompt.trim()) {
          throw Object.assign(new Error('prompt is required'), { code: -32602 });
        }
        const delivery = method === 'session.prompt' ? 'queue' : method.slice('session.'.length);
        // The local user's prompt (tui, attach) runs with the local read-only setting.
        return await this.inputs.runTask(prompt, { threadId, delivery });
      }
      case 'session.interrupt': {
        const { threadId = this.threadId } = params;
        return await this.inputs.interrupt(threadId);
      }
      // The local user's answer to a permission.request of the ask mode (EngineTaskRunner
      // answerPermission): { requestId, decision, message }.
      case 'session.permission': {
        const { requestId, decision, message } = params;
        if (typeof requestId !== 'string' || typeof decision !== 'string') {
          throw Object.assign(new Error('requestId and decision are required'), { code: -32602 });
        }
        return this.engine.answerPermission(requestId, { decision, message });
      }
      // The context window use of a thread's query (EngineTaskRunner contextUsage): { context }, null
      // while the thread has no open query.
      case 'session.context': {
        const { threadId = 'tui' } = params;
        // an engine without contextUsage (src/engine-runner.mjs has it) answers null, as with no query
        return { context: (await this.engine.contextUsage?.(threadId)) ?? null };
      }
      // The SDK sessions of the session's folder a thread can resume (tui /resume): { sessions:
      // [{ sessionId, summary, lastModified }] }, newest first.
      case 'session.resumable': {
        const { limit = 20 } = params;
        if (typeof this.engine.resumableSessions !== 'function') {
          throw Object.assign(new Error('session.resumable is not taken by this session: its engine lists no sessions'), { code: -32601 });
        }
        return { sessions: await this.engine.resumableSessions({ limit }) };
      }
      // A thread's next turn resumes the SDK session sdkSessionId (EngineTaskRunner resumeSession).
      case 'session.resume': {
        const { sdkSessionId, threadId = this.threadId } = params;
        if (!this.configurable) {
          throw Object.assign(new Error('session.resume is not taken by this session: its session comes from its command line'), { code: -32601 });
        }
        if (typeof this.engine.resumeSession !== 'function') {
          throw Object.assign(new Error('session.resume is not taken by this session: its engine resumes no sessions'), { code: -32601 });
        }
        return await this.engine.resumeSession(threadId, sdkSessionId);
      }
      case 'session.configure': {
        if (!this.configurable) {
          throw Object.assign(new Error('session.configure is not taken by this session: its settings come from its command line'), { code: -32601 });
        }
        const rawPatch = params.patch && typeof params.patch === 'object' ? params.patch : {};
        const persist = typeof params.persist === 'string' ? params.persist : 'none';
        const ALLOWED_KEYS = ['model', 'effort', 'apiKey', 'baseUrl', 'readOnly', 'ask', 'maxBudgetUsd', 'maxTurns', 'maxTokens'];
        const safePatch = {};
        for (const k of ALLOWED_KEYS) {
          if (rawPatch[k] !== undefined) safePatch[k] = rawPatch[k];
        }
        // only what the engine took is saved: a value it left as it was (maxBudgetUsd "abc") is
        // answered in ignored, and the files keep theirs
        const { changed } = this.engine.updateSettings(safePatch);
        const ignored = Object.keys(safePatch).filter((k) => !changed.includes(k));
        // ask belongs to this session only: no config file reads it.
        const persisted = Object.fromEntries(Object.entries(safePatch).filter(([k]) => k !== 'ask' && changed.includes(k)));
        if (persist === 'dotenv') saveEnvConfig(persisted);
        else if (persist === 'user') saveUserConfig(persisted);
        return { settings: this.engine.getSettings(), persisted: persist, ignored };
      }
      case 'session.models': {
        const { limit = 20 } = params;
        const models = await this.engine.listModels({ limit });
        return { models };
      }
      default:
        throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
    }
  }

  async stop() {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    // Replies already given (a refusal of the session's end) are written before the sockets close:
    // they are queued once the pending promise callbacks have run, and end() sends them before FIN.
    await new Promise((resolve) => setImmediate(resolve));
    await Promise.all(
      [...this.clients].map(
        (socket) =>
          new Promise((resolve) => {
            if (socket.destroyed) return resolve();
            const timer = setTimeout(() => socket.destroy(), CLIENT_CLOSE_WAIT_MS);
            socket.once('close', () => {
              clearTimeout(timer);
              resolve();
            });
            socket.end();
          }),
      ),
    );
    this.clients.clear();
    if (this.server) {
      const server = this.server;
      this.server = null;
      await new Promise((resolve) => server.close(() => resolve()));
    }
    if (this.logStream) {
      const stream = this.logStream;
      this.logStream = null;
      if (!stream.closed) {
        await new Promise((resolve) => {
          stream.once('close', resolve);
          stream.end();
        });
      }
    }
    removeSessionFiles(this.sessionDir, this.sessionId);
  }
}

// The pid of a session's metadata file, null when there is none or it cannot be read.
function readMetadataPid(metaPath) {
  try {
    const pid = JSON.parse(fs.readFileSync(metaPath, 'utf8'))?.pid;
    return Number.isInteger(pid) ? pid : null;
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

// Removes the files left behind by sessions that exited without stop().
function removeDeadSessions(sessionDir) {
  let files;
  try {
    files = fs.readdirSync(sessionDir);
  } catch {
    return;
  }
  const present = new Set(files);
  for (const file of files) {
    const ext = path.extname(file);
    if (ext !== '.json' && ext !== '.jsonl') continue;
    const id = file.slice(0, -ext.length);
    try {
      if (ext === '.json') {
        const meta = JSON.parse(fs.readFileSync(path.join(sessionDir, file), 'utf8'));
        if (meta?.sessionId !== id || pidAlive(meta.pid)) continue;
        removeSessionFiles(sessionDir, id);
      } else if (!present.has(`${id}.json`)) {
        const logPath = path.join(sessionDir, file);
        if (Date.now() - fs.statSync(logPath).mtimeMs > ORPHAN_LOG_MAX_AGE_MS) fs.rmSync(logPath, { force: true });
      }
    } catch {
      // unreadable or already removed by another session
    }
  }
}

export function listActiveSessions({ sessionDir = resolveSessionDir() } = {}) {
  let files;
  try {
    files = fs.readdirSync(sessionDir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out = [];
  for (const file of files) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(sessionDir, file), 'utf8'));
      if (!meta || !meta.sessionId || !meta.sockPath) continue;
      if (!pidAlive(meta.pid)) continue;
      if (!fs.existsSync(meta.sockPath)) continue;
      out.push(meta);
    } catch {
      // skip unreadable metadata
    }
  }
  out.sort(
    (a, b) =>
      String(a.createdAt).localeCompare(String(b.createdAt)) ||
      String(a.sessionId).localeCompare(String(b.sessionId)),
  );
  return out;
}

function resolveTarget(target, sessionDir) {
  const sessions = listActiveSessions({ sessionDir });
  if (!target) {
    if (sessions.length === 0) {
      throw new Error(`No active claude-peer sessions found in ${sessionDir}. Start one first.`);
    }
    if (sessions.length > 1) {
      const list = sessions.map((s) => `${s.sessionId} (${s.name})`).join(', ');
      throw new Error(`Multiple active sessions; specify one: ${list}`);
    }
    return sessions[0];
  }
  const byId = sessions.find((s) => s.sessionId === target);
  if (byId) return byId;
  const byName = sessions.filter((s) => s.name === target);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    const list = byName.map((s) => s.sessionId).join(', ');
    throw new Error(`Session name "${target}" is ambiguous; use a session id: ${list}`);
  }
  const avail = sessions.map((s) => `${s.sessionId} (${s.name})`).join(', ') || 'none';
  throw new Error(`No active session matching "${target}". Active: ${avail}`);
}

export async function connectSessionClient({
  target = null,
  sessionDir = resolveSessionDir(),
  sockPath = null,
  onEvent = null,
  onDisconnect = null,
} = {}) {
  let session = null;
  let eventHandler = onEvent;
  let disconnectHandler = onDisconnect;
  if (!sockPath) {
    session = resolveTarget(target, sessionDir);
    sockPath = session.sockPath;
  } else {
    session = { sockPath, sessionId: target, name: null };
  }

  const socket = net.createConnection(sockPath);
  const pending = new Map();
  let nextId = 1;
  let closed = false;

  const failAll = (err) => {
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    pending.clear();
  };

  await new Promise((resolve, reject) => {
    const onErr = (err) => reject(new Error(`Cannot connect to session at ${sockPath}: ${err.message}`));
    socket.once('error', onErr);
    socket.once('connect', () => {
      socket.off('error', onErr);
      resolve();
    });
  });

  socket.on('error', () => {});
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
      if (msg.method === SESSION_EVENT_METHOD) {
        if (typeof eventHandler === 'function') {
          try {
            eventHandler(msg.params);
          } catch {
            // ignore handler errors
          }
        }
        return;
      }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) {
        const err = new Error(msg.error.message || 'RPC error');
        err.code = msg.error.code;
        p.reject(err);
      } else {
        p.resolve(msg.result);
      }
    }),
  );
  socket.on('close', () => {
    failAll(new Error('Session connection closed'));
    if (!closed) {
      closed = true;
      if (typeof disconnectHandler === 'function') disconnectHandler();
    }
  });

  return {
    session,
    request(method, params = {}, timeoutMs = 60_000) {
      return new Promise((resolve, reject) => {
        if (closed || socket.destroyed) {
          reject(new Error('Session connection closed'));
          return;
        }
        const id = nextId++;
        const timer =
          timeoutMs > 0
            ? setTimeout(() => {
                pending.delete(id);
                reject(new Error(`Session request "${method}" timed out after ${timeoutMs}ms`));
              }, timeoutMs)
            : null;
        pending.set(id, { resolve, reject, timer });
        socket.write(encodeFrame({ jsonrpc: '2.0', id, method, params }));
      });
    },
    setOnEvent(fn) {
      eventHandler = typeof fn === 'function' ? fn : null;
    },
    setOnDisconnect(fn) {
      disconnectHandler = typeof fn === 'function' ? fn : null;
    },
    close() {
      closed = true;
      socket.destroy();
    },
  };
}
