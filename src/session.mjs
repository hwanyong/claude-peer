import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createLineSplitter, encodeFrame } from './bridge.mjs';
import { saveEnvConfig, saveUserConfig } from './config.mjs';
import { EVENTS, SESSION_EVENT_METHOD, SESSION_PROTOCOL } from './events.mjs';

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
// Bounds on the per-thread lastTurn record kept for session.snapshot / peek (holds > 64 KB outputs
// without truncation while keeping memory bounded).
const MAX_TURN_TEXT_CHARS = 2 * 1024 * 1024;
const MAX_TURN_TOOLS = 200;
const MAX_TRACKED_TURNS = 32;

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
    kind = null,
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
    this.kind = typeof kind === 'string' && kind ? kind : null;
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
    this.lastActivityAt = this.createdAt;
    this.recentEvents = [];
    this._activeThreads = new Set();
    this._turns = new Map();
    this._lastTurnThread = null;
    this.clients = new Set();
    this.server = null;
    this.logStream = null;
    this.unsubscribe = null;
  }

  _metadata() {
    return {
      sessionId: this.sessionId,
      name: this.name,
      kind: this.kind,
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

  _eventTimestamp(evt) {
    if (typeof evt?.ts === 'number' && Number.isFinite(evt.ts)) return new Date(evt.ts).toISOString();
    if (typeof evt?.ts === 'string' && evt.ts) return evt.ts;
    return new Date().toISOString();
  }

  _ensureTurn(threadId, ts) {
    let turn = this._turns.get(threadId);
    if (!turn) {
      turn = {
        threadId,
        origin: null,
        prompt: '',
        steers: [],
        text: '',
        hasTextDelta: false,
        afterTool: false,
        tools: [],
        running: true,
        finishReason: null,
        isError: false,
        error: null,
        startedAt: ts,
        endedAt: null,
      };
      this._turns.set(threadId, turn);
      this._trimTurns();
    }
    return turn;
  }

  _trimTurns() {
    if (this._turns.size <= MAX_TRACKED_TURNS) return;
    for (const [id, turn] of this._turns) {
      if (this._turns.size <= MAX_TRACKED_TURNS) break;
      if (id !== this._lastTurnThread && !turn.running) this._turns.delete(id);
    }
  }

  _recordTurnEvent(evt, ts) {
    if (!evt || typeof evt !== 'object') return;
    const threadId = evt.threadId || this.threadId;
    switch (evt.type) {
      case EVENTS.TURN_START: {
        this._activeThreads.add(threadId);
        this._lastTurnThread = threadId;
        this._turns.set(threadId, {
          threadId,
          origin: evt.origin ?? null,
          prompt: typeof evt.prompt === 'string' ? evt.prompt : '',
          steers: [],
          text: '',
          hasTextDelta: false,
          afterTool: false,
          tools: [],
          running: true,
          finishReason: null,
          isError: false,
          error: null,
          startedAt: ts,
          endedAt: null,
        });
        this._trimTurns();
        return;
      }
      case EVENTS.TURN_INPUT: {
        this._lastTurnThread = threadId;
        const turn = this._ensureTurn(threadId, ts);
        if (typeof evt.prompt === 'string') turn.steers.push(evt.prompt);
        return;
      }
      case EVENTS.TEXT_DELTA: {
        this._lastTurnThread = threadId;
        const turn = this._ensureTurn(threadId, ts);
        const chunk = typeof evt.text === 'string' ? evt.text : '';
        if (chunk) {
          if (turn.afterTool && turn.text && !turn.text.endsWith('\n')) turn.text += '\n';
          turn.afterTool = false;
          turn.hasTextDelta = true;
          if (turn.text.length < MAX_TURN_TEXT_CHARS) {
            turn.text += chunk.slice(0, MAX_TURN_TEXT_CHARS - turn.text.length);
          }
        }
        return;
      }
      case EVENTS.TOOL_START: {
        this._lastTurnThread = threadId;
        const turn = this._ensureTurn(threadId, ts);
        turn.afterTool = true;
        turn.tools.push({
          id: evt.id ?? null,
          name: evt.name || '?',
          input: evt.input ?? null,
          state: 'running',
          isError: false,
        });
        if (turn.tools.length > MAX_TURN_TOOLS) turn.tools.shift();
        return;
      }
      case EVENTS.TOOL_END: {
        const turn = this._turns.get(threadId);
        if (!turn) return;
        const tool = [...turn.tools]
          .reverse()
          .find((t) => (evt.id ? t.id === evt.id : t.name === evt.name && t.state === 'running'));
        if (tool) {
          tool.state = evt.isError ? 'error' : 'done';
          tool.isError = Boolean(evt.isError);
        }
        return;
      }
      case EVENTS.TURN_END: {
        this._activeThreads.delete(threadId);
        this._lastTurnThread = threadId;
        const turn = this._ensureTurn(threadId, ts);
        for (const t of turn.tools) {
          if (t.state === 'running') t.state = 'stopped';
        }
        turn.running = false;
        turn.finishReason = evt.finish_reason ?? null;
        turn.isError = Boolean(evt.isError);
        turn.error = evt.error || (evt.isError && typeof evt.text === 'string' && evt.text ? evt.text : null);
        turn.endedAt = ts;
        if (!turn.hasTextDelta && typeof evt.text === 'string' && evt.text) {
          turn.text = evt.text.slice(0, MAX_TURN_TEXT_CHARS);
        }
        return;
      }
      default:
    }
  }

  recordEvent(evt) {
    const ts = this._eventTimestamp(evt);
    this.lastActivityAt = ts;
    this._recordTurnEvent(evt, ts);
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
      case 'session.snapshot': {
        const pendingPermissions = this.engine.pendingPermissions();
        const activeThreads =
          typeof this.engine.activeThreads === 'function'
            ? this.engine.activeThreads()
            : [...this._activeThreads];
        const busy = activeThreads.length > 0 || this.state === 'busy' || this.state === 'working';
        const last = this._lastTurnThread ? this._turns.get(this._lastTurnThread) ?? null : null;
        return {
          protocol: SESSION_PROTOCOL,
          sessionId: this.sessionId,
          name: this.name,
          kind: this.kind,
          threadId: this.threadId,
          configurable: this.configurable,
          handle: this.handle,
          peerId: this.peerId,
          state: this.state,
          busy,
          activeThreads,
          cwd: this.cwd,
          createdAt: this.createdAt,
          lastActivityAt: this.lastActivityAt,
          settings: this.engine.getSettings(),
          usage: this.engine.getUsageSnapshot(),
          recentEvents: this.recentEvents,
          lastTurn: last
            ? {
                threadId: last.threadId,
                origin: last.origin,
                prompt: last.prompt,
                steers: [...last.steers],
                text: last.text,
                tools: last.tools.map((t) => ({
                  id: t.id,
                  name: t.name,
                  input: t.input,
                  state: t.state,
                  isError: t.isError,
                })),
                running: last.running,
                finishReason: last.finishReason,
                isError: last.isError,
                error: last.error,
                startedAt: last.startedAt,
                endedAt: last.endedAt,
              }
            : null,
          // permission.request events of the ask mode still waiting for session.permission
          pendingPermissions,
        };
      }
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

function isSafeSessionDir(sessionDir) {
  try {
    const st = fs.lstatSync(sessionDir);
    if (!st.isDirectory() || st.isSymbolicLink()) return false;
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return false;
    return true;
  } catch {
    return false;
  }
}

function isOwnPath(filePath, { socket = false } = {}) {
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink()) return false;
    if (socket ? !st.isSocket() : !st.isFile()) return false;
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return false;
    return true;
  } catch {
    return false;
  }
}

function assertOwnSocket(sockPath) {
  let st;
  try {
    st = fs.lstatSync(sockPath);
  } catch (err) {
    throw new Error(`Cannot connect to session at ${sockPath}: ${err.message}`);
  }
  if (st.isSymbolicLink() || !st.isSocket()) {
    throw new Error(`Refusing to connect to unsafe session socket at ${sockPath}`);
  }
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) {
    throw new Error(`Refusing to connect to another user's session socket at ${sockPath}`);
  }
}

// The pid of a session's metadata file, null when there is none or it cannot be read.
function readMetadataPid(metaPath) {
  try {
    if (!isOwnPath(metaPath)) return null;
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

// A live process owned by the current user: EPERM means another user's pid and is not taken.
function isOwnPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// Removes the files left behind by sessions that exited without stop().
function removeDeadSessions(sessionDir) {
  if (!isSafeSessionDir(sessionDir)) return;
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
    if (!SESSION_ID.test(id)) continue;
    try {
      const fullPath = path.join(sessionDir, file);
      if (!isOwnPath(fullPath)) continue;
      if (ext === '.json') {
        const meta = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        if (meta?.sessionId !== id || pidAlive(meta.pid)) continue;
        removeSessionFiles(sessionDir, id);
      } else if (!present.has(`${id}.json`)) {
        if (Date.now() - fs.statSync(fullPath).mtimeMs > ORPHAN_LOG_MAX_AGE_MS) fs.rmSync(fullPath, { force: true });
      }
    } catch {
      // unreadable or already removed by another session
    }
  }
}

export function listActiveSessions({ sessionDir = resolveSessionDir() } = {}) {
  if (!isSafeSessionDir(sessionDir)) return [];
  let realDir;
  let files;
  try {
    realDir = fs.realpathSync(sessionDir);
    files = fs.readdirSync(sessionDir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out = [];
  for (const file of files) {
    const id = file.slice(0, -'.json'.length);
    if (!SESSION_ID.test(id)) continue;
    const metaPath = path.join(sessionDir, file);
    if (!isOwnPath(metaPath)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (!meta || meta.sessionId !== id || typeof meta.sockPath !== 'string') continue;
      if (!isOwnPidAlive(meta.pid)) continue;
      const expectedSock = path.join(sessionDir, `${id}.sock`);
      // Never follow a sockPath pointing outside sessionDir or to another file.
      if (path.basename(meta.sockPath) !== `${id}.sock`) continue;
      if (fs.realpathSync(path.dirname(meta.sockPath)) !== realDir) continue;
      if (!isOwnPath(expectedSock, { socket: true })) continue;
      out.push({ ...meta, sockPath: expectedSock });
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

export function resolveActiveSession(target, { sessionDir = resolveSessionDir() } = {}) {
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
  const byShort = sessions.filter((s) => s.sessionId.slice(0, 8) === target);
  if (byShort.length === 1) return byShort[0];
  if (byShort.length > 1) {
    const list = byShort.map((s) => s.sessionId).join(', ');
    throw new Error(`Session id prefix "${target}" is ambiguous; use a full session id: ${list}`);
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
    session = resolveActiveSession(target, { sessionDir });
    sockPath = session.sockPath;
  } else {
    session = { sockPath, sessionId: target, name: null };
  }
  assertOwnSocket(sockPath);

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
