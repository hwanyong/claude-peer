import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { AnthropicClient } from '../src/anthropic.mjs';
import { PeerBridgeWorker, createLineSplitter, encodeFrame } from '../src/bridge.mjs';
import { calculateUsageCostUsd, resolveModel } from '../src/config.mjs';
import { EngineTaskRunner } from '../src/engine-runner.mjs';
import { SessionHost, connectSessionClient } from '../src/session.mjs';
import {
  applySessionEventToState,
  createTuiState,
  parseSlashCommand,
  renderTuiFrame,
} from '../src/tui.mjs';

const CLI_PATH = fileURLToPath(new URL('../bin/claude-peer.mjs', import.meta.url));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !~ ${b}`);
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function waitFor(pred, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (pred()) return resolve();
      if (Date.now() - start > timeoutMs) return reject(new Error('waitFor timeout'));
      setTimeout(tick, 10);
    };
    tick();
  });
}

describe('1) model catalog & 2026 pricing', () => {
  it('resolves aliases', () => {
    const cases = {
      fable: 'claude-fable-5-2',
      opus: 'claude-opus-5-5',
      sonnet: 'claude-sonnet-5-5',
      haiku: 'claude-haiku-5-5',
      'opus-4-5': 'claude-opus-4-5-20251101',
      'haiku-4-5': 'claude-haiku-4-5-20251001',
    };
    for (const [alias, id] of Object.entries(cases)) assert.equal(resolveModel(alias), id, alias);
  });

  it('rejects a bare word that is not an alias', () => {
    for (const name of ['top', 'deep', 'standard', 'fast', 'user', 'model:deep', 'sonet']) {
      assert.throws(() => resolveModel(name), /Unknown model/, name);
    }
  });

  it('prices fable-5-2 ($8/$40, cache $10/$0.20)', () => {
    near(calculateUsageCostUsd('claude-fable-5-2', { input_tokens: 1e6 }), 8);
    near(calculateUsageCostUsd('claude-fable-5-2', { output_tokens: 1e6 }), 40);
    near(calculateUsageCostUsd('claude-fable-5-2', { cache_creation_input_tokens: 1e6 }), 10);
    near(calculateUsageCostUsd('claude-fable-5-2', { cache_read_input_tokens: 1e6 }), 0.2);
  });

  it('prices opus-5-5 ($4/$20, cache $5/$0.20)', () => {
    near(calculateUsageCostUsd('claude-opus-5-5', { input_tokens: 1e6 }), 4);
    near(calculateUsageCostUsd('claude-opus-5-5', { output_tokens: 1e6 }), 20);
    near(calculateUsageCostUsd('claude-opus-5-5', { cache_creation_input_tokens: 1e6 }), 5);
    near(calculateUsageCostUsd('claude-opus-5-5', { cache_read_input_tokens: 1e6 }), 0.2);
  });

  it('prices haiku-5-5 short ($0.10/$0.50) and long-context >100k ($0.50/$2.50)', () => {
    // 100k exactly is still short-context
    near(calculateUsageCostUsd('claude-haiku-5-5', { input_tokens: 100_000, output_tokens: 1e6 }), 0.01 + 0.5);
    // >100k prompt tokens switches whole request to long rates
    near(calculateUsageCostUsd('claude-haiku-5-5', { input_tokens: 200_000, output_tokens: 1e6 }), 0.1 + 2.5);
    // cache tokens count toward threshold
    near(
      calculateUsageCostUsd('claude-haiku-5-5', { input_tokens: 1000, cache_read_input_tokens: 100_000 }),
      (1000 * 0.5 + 100_000 * 0.05) / 1e6,
    );
  });
});

describe('3) effort parameter & legacy 400 fallback', () => {
  const okBody = {
    id: 'msg',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: 'ok' }],
    usage: { input_tokens: 10, output_tokens: 5 },
  };

  it('sends output_config.effort', async () => {
    const bodies = [];
    const client = new AnthropicClient({
      apiKey: 'sk-test',
      fetchImpl: async (_url, init) => { bodies.push(JSON.parse(init.body)); return jsonResponse(200, okBody); },
    });
    const res = await client.createMessage({ model: 'opus', effort: 'high', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(bodies.length, 1);
    assert.deepEqual(bodies[0].output_config, { effort: 'high' });
    assert.equal(bodies[0].model, 'claude-opus-5-5');
    assert.equal(res.message.content[0].text, 'ok');
  });

  it('retries once without output_config on HTTP 400 mentioning output_config', async () => {
    const bodies = [];
    const client = new AnthropicClient({
      apiKey: 'sk-test',
      sleepImpl: async () => {},
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body);
        bodies.push(body);
        if (body.output_config) {
          return jsonResponse(400, { error: { type: 'invalid_request_error', message: 'output_config: Extra inputs are not permitted' } });
        }
        return jsonResponse(200, okBody);
      },
    });
    const res = await client.createMessage({ model: 'sonnet', effort: 'high', messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[0].output_config, { effort: 'high' });
    assert.equal('output_config' in bodies[1], false);
    assert.equal(res.message.content[0].text, 'ok');
  });
});

// A Messages API message as the server-sent events Claude Code reads (it streams every request).
function writeMessageEvents(res, message) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const events = [{ type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: message.usage.input_tokens, output_tokens: 1 } } }];
  message.content.forEach((block, index) => {
    if (block.type === 'text') {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } });
    } else {
      events.push({ type: 'content_block_start', index, content_block: { ...block, input: {} } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
    }
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: message.stop_reason }, usage: { output_tokens: message.usage.output_tokens } });
  events.push({ type: 'message_stop' });
  for (const evt of events) res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
  res.end();
}

describe('4) SessionHost <-> connectSessionClient live IPC', { timeout: 120_000 }, () => {
  let wsDir, cfgDir, prevConfigEnv, sessionDir, host, conn, requests, mockServer;
  const events = [];

  before(async () => {
    wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-tui-ws-'));
    // persist: 'dotenv' writes the user .env next to config.json, never into the workspace.
    cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-tui-cfg-'));
    prevConfigEnv = process.env.CLAUDE_PEER_CONFIG;
    process.env.CLAUDE_PEER_CONFIG = path.join(cfgDir, 'config.json');
    sessionDir = fs.mkdtempSync('/tmp/cpt-'); // short path: unix socket length limit
    fs.writeFileSync(path.join(wsDir, 'note.txt'), 'hello note');
    requests = [];
    const queue = [
      {
        id: 'm1',
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'Reading file.' },
          { type: 'tool_use', id: 'tu_1', name: 'Read', input: { file_path: path.join(wsDir, 'note.txt') } },
        ],
        usage: { input_tokens: 100, output_tokens: 20 },
      },
      { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done reading.' }], usage: { input_tokens: 120, output_tokens: 10 } },
    ];
    // The engine's claude child gets this stand-in as ANTHROPIC_BASE_URL with a made-up key, so no
    // request reaches the real API.
    mockServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.method !== 'POST') return res.end();
        const parsed = JSON.parse(body);
        // Claude Code also asks for a session title, in a request without tools: it does not take
        // an answer from the queue.
        if (!parsed.tools?.length) {
          writeMessageEvents(res, { type: 'message', role: 'assistant', model: parsed.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'title' }], usage: { input_tokens: 1, output_tokens: 1 } });
          return;
        }
        requests.push(parsed);
        writeMessageEvents(res, { type: 'message', role: 'assistant', model: parsed.model, ...queue.shift() });
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const engine = new EngineTaskRunner({
      name: 'tst',
      apiKey: 'sk-ant-test-1234567890abcd',
      baseUrl: `http://127.0.0.1:${mockServer.address().port}`,
      model: 'sonnet',
      cwd: wsDir,
      homeDir: cfgDir,
      maxRetries: 0,
    });
    host = new SessionHost({ sessionId: 'cp_test1', name: 'tst', engine, cwd: wsDir, sessionDir });
    await host.start();
    conn = await connectSessionClient({ target: 'cp_test1', sessionDir, onEvent: (e) => events.push(e) });
  });

  after(async () => {
    try { conn?.close(); } catch {}
    try { await host?.stop(); } catch {}
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    if (prevConfigEnv === undefined) delete process.env.CLAUDE_PEER_CONFIG;
    else process.env.CLAUDE_PEER_CONFIG = prevConfigEnv;
    fs.rmSync(wsDir, { recursive: true, force: true });
    fs.rmSync(cfgDir, { recursive: true, force: true });
    fs.rmSync(sessionDir, { recursive: true, force: true });
  });

  it('session.snapshot returns settings & usage', async () => {
    const snap = await conn.request('session.snapshot');
    assert.equal(snap.sessionId, 'cp_test1');
    assert.equal(snap.name, 'tst');
    assert.equal(snap.cwd, wsDir);
    assert.equal(snap.settings.model, 'claude-sonnet-5-5');
    assert.equal(snap.settings.hasApiKey, true);
    assert.ok(!JSON.stringify(snap).includes('sk-ant-test-1234567890abcd'), 'raw key must not leak');
    assert.ok(Array.isArray(snap.recentEvents));
  });

  it('session.prompt runs a turn and broadcasts text.delta / tool.start live', async () => {
    const res = await conn.request('session.prompt', { prompt: 'read note.txt' });
    assert.equal(res.isError, false);
    assert.equal(res.text, 'Done reading.');
    assert.equal(res.turns, 2);
    await waitFor(() => events.some((e) => e.type === 'turn.end'));
    const types = events.map((e) => e.type);
    assert.ok(types.includes('turn.start'));
    assert.ok(types.includes('text.delta'));
    const ts = events.find((e) => e.type === 'tool.start');
    assert.equal(ts.name, 'Read');
    assert.equal(ts.id, 'tu_1');
    assert.ok(types.includes('tool.end'));
    assert.ok(events.filter((e) => e.type === 'text.delta').map((e) => e.text).join('').includes('Done reading.'));
    // events are also retained for late attachers
    const snap = await conn.request('session.snapshot');
    assert.ok(snap.recentEvents.some((e) => e.type === 'tool.start'));
  });

  it('session.prompt rejects empty prompt', async () => {
    await assert.rejects(conn.request('session.prompt', { prompt: '  ' }), /prompt is required/);
  });

  it('session.configure hot-updates model/effort/readOnly and persists to the user .env (0o600)', async () => {
    const out = await conn.request('session.configure', {
      patch: { model: 'opus', effort: 'high', readOnly: true },
      persist: 'dotenv',
    });
    assert.equal(out.persisted, 'dotenv');
    assert.equal(out.settings.model, 'claude-opus-5-5');
    assert.equal(out.settings.effort, 'high');
    assert.equal(out.settings.readOnly, true);
    assert.equal(host.engine.model, 'claude-opus-5-5');
    await waitFor(() => events.some((e) => e.type === 'config.updated'));

    assert.equal(fs.existsSync(path.join(wsDir, '.env')), false);
    const envPath = path.join(cfgDir, '.env');
    const env = fs.readFileSync(envPath, 'utf8');
    const m = /^CLAUDE_PEER_MODEL=(.+)$/m.exec(env);
    assert.ok(m, 'model persisted');
    assert.equal(resolveModel(m[1]), 'claude-opus-5-5'); // raw alias persisted, resolved on load
    assert.match(env, /^CLAUDE_PEER_EFFORT=high$/m);
    if (process.platform !== 'win32') assert.equal(fs.statSync(envPath).mode & 0o777, 0o600);
  });

  it('session.configure allowlist drops unknown keys like sockPath', async () => {
    const origSock = host.sockPath;
    const out = await conn.request('session.configure', {
      patch: { sockPath: '/tmp/evil.sock', cwd: '/', maxTurns: 7 },
      persist: 'dotenv',
    });
    assert.equal(host.sockPath, origSock);
    assert.equal(host.cwd, wsDir);
    assert.equal(out.settings.maxTurns, 7);
    assert.equal('sockPath' in out.settings, false);
    const env = fs.readFileSync(path.join(cfgDir, '.env'), 'utf8');
    assert.ok(!env.includes('evil'));
    assert.match(env, /^CLAUDE_PEER_MAX_TURNS=7$/m);
  });

  it('unknown method -> -32601', async () => {
    await assert.rejects(conn.request('session.nope'), (err) => err.code === -32601);
  });

  it('session.configure of model/effort/baseUrl reaches the broker as peer.heartbeat without state', async () => {
    const brokerSock = path.join(sessionDir, 'broker.sock');
    const heartbeats = [];
    const sockets = new Set();
    let reject = false;
    const broker = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.on('data', createLineSplitter((line) => {
        const { id, method, params } = JSON.parse(line);
        if (method === 'peer.heartbeat') {
          heartbeats.push(params);
          if (reject) {
            socket.write(encodeFrame({ jsonrpc: '2.0', id, error: { code: 'INVALID_PARAMS', message: 'bad effort' } }));
            return;
          }
        }
        const result = method === 'daemon.ping' ? { protocol_version: 1 } : method === 'peer.register' ? { peer_id: 'p1' } : {};
        socket.write(encodeFrame({ jsonrpc: '2.0', id, result }));
      }));
    });
    await new Promise((resolve) => broker.listen(brokerSock, resolve));
    const errors = [];
    const worker = new PeerBridgeWorker({
      name: 'tst', engine: host.engine, sockPath: brokerSock, sessionHost: host,
      logger: { error: (m) => errors.push(m) },
    });
    try {
      await worker.start();
      await conn.request('session.configure', { patch: { readOnly: false } });
      await conn.request('session.configure', {
        patch: { model: 'haiku', effort: 'max', baseUrl: 'http://127.0.0.1:18500' },
      });
      await waitFor(() => heartbeats.length === 1);
      assert.deepEqual(heartbeats[0], {
        peer_id: 'p1', model: 'claude-haiku-5-5', provider: '127.0.0.1:18500', effort: 'max',
      });

      await conn.request('session.configure', { patch: { effort: null } });
      await waitFor(() => heartbeats.length === 2);
      assert.equal(heartbeats[1].effort, null);
      assert.equal('state' in heartbeats[1], false);

      reject = true;
      const out = await conn.request('session.configure', { patch: { effort: 'low' } });
      assert.equal(out.settings.effort, 'low');
      await waitFor(() => errors.length === 1);
      assert.match(errors[0], /peer\.heartbeat with new settings failed: bad effort/);
    } finally {
      await worker.stop();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => broker.close(resolve));
    }
  });
});

describe('5) TUI state & renderer', () => {
  const settings = {
    model: 'claude-fable-5-2',
    effort: 'medium',
    readOnly: false,
    maxBudgetUsd: 2,
    apiKeyMasked: 'sk-ant-***...abcd',
    hasApiKey: true,
  };

  it('auto-opens settings when no API key', () => {
    assert.equal(createTuiState({ settings: { hasApiKey: false } }).settingsOpen, true);
    assert.equal(createTuiState({ settings }).settingsOpen, false);
  });

  it('applies streaming/tool/peer events', () => {
    const st = createTuiState({ settings });
    applySessionEventToState(st, { type: 'turn.start', prompt: 'hi' });
    assert.equal(st.state, 'busy');
    applySessionEventToState(st, { type: 'text.delta', text: 'Hel' });
    applySessionEventToState(st, { type: 'text.delta', text: 'lo' });
    const claude = st.entries.filter((e) => e.kind === 'claude');
    assert.equal(claude.length, 1);
    assert.equal(claude[0].text, 'Claude > Hello');
    applySessionEventToState(st, { type: 'tool.start', id: 't1', name: 'read_file' });
    assert.equal(claude[0].streaming, false);
    const tool = st.entries.find((e) => e.kind === 'tool');
    assert.equal(tool.status, 'running');
    applySessionEventToState(st, { type: 'tool.end', id: 't1', name: 'read_file', isError: false });
    assert.equal(tool.status, 'ok');
    applySessionEventToState(st, { type: 'tool.start', id: 't2', name: 'bash' });
    applySessionEventToState(st, { type: 'tool.end', id: 't2', isError: true });
    assert.equal(st.entries.find((e) => e.id === 't2').status, 'err');
    applySessionEventToState(st, { type: 'peer.inbound', from: 'agy:lead', preview: 'ping' });
    assert.ok(st.entries.some((e) => e.kind === 'peer' && e.text === '[peer <- agy:lead] ping'));
    applySessionEventToState(st, { type: 'turn.end', usage: { turns: 1, input_tokens: 10 }, costUsd: 0.0123 });
    assert.equal(st.state, 'idle');
    assert.equal(st.usage.total_cost_usd, 0.0123);
  });

  it('renders header with model/effort/cost and body entries', () => {
    const st = createTuiState({ settings, usage: { total_cost_usd: 0.5 } });
    applySessionEventToState(st, { type: 'text.delta', text: 'streamed' });
    const frame = stripAnsi(renderTuiFrame(st, { cols: 200, rows: 20 }));
    assert.ok(frame.includes('claude-fable-5-2 [medium]'));
    assert.ok(frame.includes('$0.5000/$2.00'));
    assert.ok(frame.includes('Claude > streamed'));
  });

  it('renders Settings modal with masked apiKey (never raw draft key)', () => {
    const st = createTuiState({ settings });
    st.settingsOpen = true;
    let frame = stripAnsi(renderTuiFrame(st, { cols: 160, rows: 30 }));
    assert.ok(frame.includes('Settings'));
    assert.ok(frame.includes('API Key'));
    assert.ok(frame.includes('sk-ant-***...abcd'));
    st.draftSettings.apiKey = 'sk-ant-SECRETVALUE';
    frame = stripAnsi(renderTuiFrame(st, { cols: 160, rows: 30 }));
    assert.ok(!frame.includes('SECRETVALUE'));
    assert.ok(frame.includes('*'.repeat('sk-ant-SECRETVALUE'.length)));
  });

  it('parses slash commands', () => {
    assert.equal(parseSlashCommand('hello'), null);
    assert.deepEqual(parseSlashCommand('/settings'), { cmd: 'settings' });
    assert.deepEqual(parseSlashCommand('/models'), { cmd: 'models' });
    assert.deepEqual(parseSlashCommand('/model opus'), { cmd: 'configure', patch: { model: 'opus' } });
    assert.deepEqual(parseSlashCommand('/effort high'), { cmd: 'configure', patch: { effort: 'high' } });
    assert.deepEqual(parseSlashCommand('/budget 1.5'), { cmd: 'configure', patch: { maxBudgetUsd: 1.5 } });
    assert.equal(parseSlashCommand('/budget abc').cmd, 'error');
    assert.equal(parseSlashCommand('/model').cmd, 'error');
    assert.deepEqual(parseSlashCommand('/save dotenv'), { cmd: 'save', persist: 'dotenv' });
    assert.deepEqual(parseSlashCommand('/save user'), { cmd: 'save', persist: 'user' });
    assert.equal(parseSlashCommand('/save nowhere').cmd, 'error');
    assert.deepEqual(parseSlashCommand('/bogus'), { cmd: 'unknown', name: 'bogus' });
  });
});

describe('6) serve registers metadata.open_command (peer-bridge protocol v1)', () => {
  let dir, broker, child, params, sockPath, stderr = '';

  // Starts serve against the stand-in broker and resolves once it is registered. Provider settings of the
  // surrounding shell are removed so that only `args` decide effort and base URL.
  async function startServe(args = []) {
    const env = {
      ...process.env,
      CLAUDE_PEER_API_KEY: 'sk-test',
      CLAUDE_PEER_CONFIG: path.join(dir, 'config.json'),
      CLAUDE_PEER_SESSION_DIR: path.join(dir, 's'),
    };
    for (const key of ['CLAUDE_PEER_EFFORT', 'CLAUDE_PEER_BASE_URL', 'ANTHROPIC_BASE_URL']) delete env[key];
    const proc = spawn(
      process.execPath,
      [CLI_PATH, 'serve', '--name', 'reg', '--json', '--sock', sockPath, '--cwd', dir, ...args],
      { env, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    stderr = '';
    proc.stderr.on('data', (c) => (stderr += c));
    let stdout = '';
    proc.stdout.on('data', (c) => (stdout += c));
    await waitFor(() => stdout.includes('\n') || proc.exitCode !== null, 10_000);
    assert.equal(proc.exitCode, null, stderr);
    return proc;
  }

  async function stopServe(proc) {
    if (!proc || proc.exitCode !== null) return;
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill('SIGTERM');
    await exited;
  }

  before(async () => {
    dir = fs.mkdtempSync('/tmp/cpr-'); // short path: unix socket length limit
    sockPath = path.join(dir, 'broker.sock');
    // Line-delimited JSON-RPC stand-in for the broker: records peer.register, acknowledges everything else.
    broker = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.on('data', createLineSplitter((line) => {
        const req = JSON.parse(line);
        const isRegister = req.method === 'peer.register';
        if (isRegister) params = req.params;
        let result = isRegister ? { peer: { peer_id: 'p_fake', handle: 'custom:reg' } } : { ok: true };
        if (req.method === 'daemon.ping') result = { pong: true, pid: process.pid, protocol_version: 1 };
        socket.write(encodeFrame({ jsonrpc: '2.0', id: req.id, result }));
      }));
    });
    await new Promise((resolve) => broker.listen(sockPath, resolve));
    child = await startServe();
  });

  after(async () => {
    await stopServe(child);
    await new Promise((resolve) => broker.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('sends a shell command that attaches to the registered session', () => {
    const cmd = params.metadata.open_command;
    assert.equal(typeof cmd, 'string', stderr);
    assert.ok(cmd.trim().length >= 1 && cmd.trim().length <= 4096);
    assert.doesNotMatch(cmd.trim(), /[\x00-\x1f\x7f]/);
    assert.ok(params.session_id);
    assert.ok(cmd.includes(`attach ${params.session_id}`), cmd);
  });

  it('registers anthropic-api as provider and no effort key by default', () => {
    assert.equal(params.metadata.provider, 'anthropic-api', stderr);
    assert.equal(params.metadata.engine, 'claude-peer');
    assert.equal('effort' in params.metadata, false);
  });

  it('registers --effort and the host:port of a base URL that is not Anthropic', async () => {
    const proc = await startServe(['--effort', 'low', '--base-url', 'http://127.0.0.1:18500']);
    try {
      assert.equal(params.metadata.effort, 'low', stderr);
      assert.equal(params.metadata.provider, '127.0.0.1:18500');
      assert.equal(params.metadata.engine, 'claude-peer');
    } finally {
      await stopServe(proc);
    }
  });
});
