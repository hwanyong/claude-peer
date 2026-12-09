import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { AnthropicClient } from '../src/anthropic.mjs';
import { ClaudePeerAgent } from '../src/agent.mjs';
import { calculateUsageCostUsd, resolveKanbanCardProfile, resolveModel } from '../src/config.mjs';
import { SessionHost, connectSessionClient } from '../src/session.mjs';
import { createToolset } from '../src/tools.mjs';
import {
  applySessionEventToState,
  createTuiState,
  parseSlashCommand,
  renderTuiFrame,
} from '../src/tui.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEWER_PATH = '/Users/uhd/LOCAL/01-01_Projects/peer-bridge/src/tui/viewer.mjs';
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
      top: 'claude-fable-5-2',
      'model:top': 'claude-fable-5-2',
      opus: 'claude-opus-5-5',
      deep: 'claude-opus-5-5',
      sonnet: 'claude-sonnet-5-5',
      standard: 'claude-sonnet-5-5',
      haiku: 'claude-haiku-5-5',
      fast: 'claude-haiku-5-5',
      'opus-4-5': 'claude-opus-4-5-20251101',
      'haiku-4-5': 'claude-haiku-4-5-20251001',
    };
    for (const [alias, id] of Object.entries(cases)) assert.equal(resolveModel(alias), id, alias);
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

describe('2) kanban card profiles (project cwd)', () => {
  it('k10 -> fable-5-2 medium; k11 -> opus-5-5 medium', () => {
    const k10 = resolveKanbanCardProfile(PROJECT_ROOT, 'k10');
    assert.equal(k10.cardId, 'k10');
    assert.equal(k10.model, 'claude-fable-5-2');
    assert.equal(k10.effort, 'medium');
    const k11 = resolveKanbanCardProfile(PROJECT_ROOT, '11');
    assert.equal(k11.cardId, 'k11');
    assert.equal(k11.model, 'claude-opus-5-5');
    assert.equal(k11.effort, 'medium');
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

describe('4) SessionHost <-> connectSessionClient live IPC', () => {
  let wsDir, sessionDir, host, conn, requests;
  const events = [];

  before(async () => {
    wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-tui-ws-'));
    sessionDir = fs.mkdtempSync('/tmp/cpt-'); // short path: unix socket length limit
    fs.writeFileSync(path.join(wsDir, 'note.txt'), 'hello note');
    requests = [];
    const queue = [
      {
        id: 'm1',
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'Reading file.' },
          { type: 'tool_use', id: 'tu_1', name: 'read_file', input: { path: 'note.txt' } },
        ],
        usage: { input_tokens: 100, output_tokens: 20 },
      },
      { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done reading.' }], usage: { input_tokens: 120, output_tokens: 10 } },
    ];
    const client = new AnthropicClient({
      apiKey: 'sk-ant-test-1234567890abcd',
      sleepImpl: async () => {},
      fetchImpl: async (_url, init) => {
        requests.push(JSON.parse(init.body));
        return jsonResponse(200, queue.shift());
      },
    });
    const agent = new ClaudePeerAgent({ client, model: 'sonnet', toolset: createToolset({ cwd: wsDir }) });
    host = new SessionHost({ sessionId: 'cp_test1', name: 'tst', agent, cwd: wsDir, sessionDir });
    await host.start();
    conn = await connectSessionClient({ target: 'cp_test1', sessionDir, onEvent: (e) => events.push(e) });
  });

  after(async () => {
    try { conn?.close(); } catch {}
    try { await host?.stop(); } catch {}
    fs.rmSync(wsDir, { recursive: true, force: true });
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
    assert.equal(ts.name, 'read_file');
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

  it('session.configure hot-updates model/effort/readOnly and persists to .env (0o600)', async () => {
    const out = await conn.request('session.configure', {
      patch: { model: 'opus', effort: 'high', readOnly: true },
      persist: 'dotenv',
    });
    assert.equal(out.persisted, 'dotenv');
    assert.equal(out.settings.model, 'claude-opus-5-5');
    assert.equal(out.settings.effort, 'high');
    assert.equal(out.settings.readOnly, true);
    assert.equal(host.agent.model, 'claude-opus-5-5');
    await waitFor(() => events.some((e) => e.type === 'config.updated'));

    const envPath = path.join(wsDir, '.env');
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
    const env = fs.readFileSync(path.join(wsDir, '.env'), 'utf8');
    assert.ok(!env.includes('evil'));
    assert.match(env, /^CLAUDE_PEER_MAX_TURNS=7$/m);
  });

  it('unknown method -> -32601', async () => {
    await assert.rejects(conn.request('session.nope'), (err) => err.code === -32601);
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

describe('6) peer-bridge viewer buildOpenSessionCommand', { skip: !fs.existsSync(VIEWER_PATH) && 'peer-bridge not present' }, () => {
  it('returns metadata.open_command for claude-peer peers', async () => {
    const { buildOpenSessionCommand } = await import(VIEWER_PATH);
    const cmd = "node '/opt/claude-peer/bin/claude-peer.mjs' attach cp_abc123";
    const peer = { runtime: 'claude-peer', name: 'cp', cwd: '/tmp/x', exec_mode: 'detached', metadata: { open_command: `  ${cmd}  ` } };
    assert.equal(buildOpenSessionCommand(peer), cmd);
    assert.equal(buildOpenSessionCommand({ runtime: 'claude-peer', cwd: '/tmp/x' }), 'cd /tmp/x');
  });
});
