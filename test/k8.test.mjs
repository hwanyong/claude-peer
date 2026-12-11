import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  AnthropicClient,
  ClaudePeerAgent,
  createToolset,
  loadConfig,
  maskApiKey,
  saveEnvConfig,
  saveUserConfig,
} from '../src/index.mjs';

function sseResponse(events) {
  const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const SSE = [
  { type: 'message_start', message: { id: 'm1', role: 'assistant', content: [], usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'read_file', input: {} } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"path":' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"a.txt"}' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } },
  { type: 'message_stop' },
];

describe('card k8', () => {
  it('config helpers', () => {
    assert.equal(maskApiKey(''), '(not set)');
    assert.equal(maskApiKey('sk-ant-api03-abcdefghijklmnopABCD'), 'sk-ant-***...ABCD');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k8-'));
    fs.writeFileSync(path.join(dir, '.env'), '# note\nFOO=bar\nCLAUDE_PEER_MODEL=old\n');
    saveEnvConfig({ model: 'opus', maxTokens: 9000, apiKey: 'sk-x' }, path.join(dir, '.env'));
    const txt = fs.readFileSync(path.join(dir, '.env'), 'utf8');
    assert.match(txt, /^# note\nFOO=bar\nCLAUDE_PEER_MODEL=opus\n/);
    assert.match(txt, /CLAUDE_PEER_MAX_TOKENS=9000/);
    assert.equal(fs.statSync(path.join(dir, '.env')).mode & 0o777, 0o600);
    const cfgPath = path.join(dir, 'sub', 'config.json');
    saveUserConfig({ a: 1 }, cfgPath);
    saveUserConfig({ b: 2 }, cfgPath);
    assert.deepEqual(JSON.parse(fs.readFileSync(cfgPath, 'utf8')), { a: 1, b: 2 });
    assert.equal(fs.statSync(cfgPath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(cfgPath)).mode & 0o777, 0o700);
    assert.equal(loadConfig({ env: {}, dotEnv: {}, userConfig: {} }).maxTokens, 16384);
  });

  it('reads .env only from the config.json folder, never from cwd', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'k37-ws-'));
    const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'k37-cfg-'));
    const lines = 'CLAUDE_PEER_ALLOW_WRITE=1\nCLAUDE_PEER_ACCEPT_FROM=cc:x\nANTHROPIC_BASE_URL=http://127.0.0.1:9\n';
    fs.writeFileSync(path.join(ws, '.env'), lines);
    const env = { CLAUDE_PEER_CONFIG: path.join(cfgDir, 'config.json') };
    const fromCwd = loadConfig({ cwd: ws, env, userConfig: {} });
    assert.equal(fromCwd.dotEnvPath, path.join(cfgDir, '.env'));
    assert.equal(fromCwd.allowWrite, false);
    assert.deepEqual(fromCwd.acceptFrom, []);
    assert.equal(fromCwd.baseUrl, 'https://api.anthropic.com');
    fs.writeFileSync(path.join(cfgDir, '.env'), lines);
    const fromUser = loadConfig({ cwd: ws, env, userConfig: {} });
    assert.equal(fromUser.allowWrite, true);
    assert.deepEqual(fromUser.acceptFrom, ['cc:x']);
    assert.equal(fromUser.baseUrl, 'http://127.0.0.1:9');
    // process environment still wins over the user .env
    assert.equal(loadConfig({ cwd: ws, env: { ...env, CLAUDE_PEER_ALLOW_WRITE: '0' }, userConfig: {} }).allowWrite, false);
  });

  it('streams SSE and parses tool json', async () => {
    let reqBody;
    const client = new AnthropicClient({
      apiKey: 'k',
      fetchImpl: async (_u, init) => {
        reqBody = JSON.parse(init.body);
        return sseResponse(SSE);
      },
    });
    const deltas = [];
    const res = await client.createMessage({ model: 'sonnet', messages: [], onTextDelta: (t) => deltas.push(t) });
    assert.equal(reqBody.stream, true);
    assert.deepEqual(deltas, ['Hel', 'lo']);
    assert.equal(res.message.stop_reason, 'tool_use');
    assert.deepEqual(res.message.content[1].input, { path: 'a.txt' });
    assert.equal(res.message.content[0].text, 'Hello');
    assert.equal(res.usage.input_tokens, 10);
    assert.equal(res.usage.output_tokens, 20);
    assert.ok(res.costUsd > 0);
  });

  it('JSON response invokes onTextDelta once; setCredentials/listModels', async () => {
    const urls = [];
    const client = new AnthropicClient({
      apiKey: 'k',
      fetchImpl: async (u) => {
        urls.push(u);
        const body = u.includes('/models')
          ? { data: [{ id: 'm' }] }
          : { content: [{ type: 'text', text: 'hi' }], usage: {}, stop_reason: 'end_turn' };
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
    client.setCredentials({ apiKey: 'k2', baseUrl: 'http://x.test' });
    assert.equal(client.endpoint, 'http://x.test/v1/messages');
    const d = [];
    await client.createMessage({ model: 'sonnet', messages: [], onTextDelta: (t) => d.push(t) });
    assert.deepEqual(d, ['hi']);
    const models = await client.listModels({ limit: 5 });
    assert.equal(models.data[0].id, 'm');
    assert.equal(urls[1], 'http://x.test/v1/models?limit=5');
  });

  it('list_files works in read-only; setReadOnly toggles', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k8t-'));
    fs.mkdirSync(path.join(dir, 'sub'));
    fs.writeFileSync(path.join(dir, 'b.txt'), '12345');
    const ts = createToolset({ cwd: dir, readOnly: true });
    const r = await ts.execute('list_files', {});
    assert.equal(r.content, '[file] b.txt (5B)\n[dir] sub/');
    assert.equal(ts.getReadOnly(), true);
    ts.setReadOnly(false);
    assert.equal(ts.getDefinitions().length, 5);
  });

  it('agent events, settings, max_tokens warning', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k8a-'));
    const client = new AnthropicClient({
      apiKey: 'sk-ant-abcdefghijklmnop1234',
      fetchImpl: async () => sseResponse([
        { type: 'message_start', message: { role: 'assistant', content: [], usage: { input_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'partial' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 5 } },
        { type: 'message_stop' },
      ]),
    });
    const agent = new ClaudePeerAgent({ client, toolset: createToolset({ cwd: dir }), maxTokens: 128 });
    const types = [];
    const off = agent.onEvent((e) => types.push(e.type));
    const out = await agent.runTurn('go');
    assert.deepEqual(types, ['turn.start', 'text.delta', 'turn.end']);
    assert.match(out.text, /\[Warning: response truncated at max_tokens=128\]/);
    assert.equal(out.isError, false);
    const s = agent.updateSettings({ model: 'opus', readOnly: true, maxTurns: 3, apiKey: 'zzz', baseUrl: 'http://y.test' });
    assert.equal(types.at(-1), 'config.updated');
    assert.equal(s.readOnly, true);
    assert.equal(s.maxTurns, 3);
    assert.equal(s.baseUrl, 'http://y.test');
    assert.equal(agent.getSettings().hasApiKey, true);
    off();
  });
});
