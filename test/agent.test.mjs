import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import {
  AnthropicClient,
  ClaudePeerAgent,
  applyPromptCaching,
  calculateUsageCostUsd,
  createToolset,
  loadConfig,
  pruneThreadHistory,
  resolveModel,
  resolveSafePath,
  truncateOutput,
} from '../src/index.mjs';

function makeTmpDir(prefix = 'claude-peer-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('config.mjs — key isolation, pricing, model resolution', () => {
  it('prefers CLAUDE_PEER_API_KEY over ANTHROPIC_API_KEY and marks isolation', () => {
    const isolated = loadConfig({
      env: { CLAUDE_PEER_API_KEY: 'sk-isolated', ANTHROPIC_API_KEY: 'sk-global' },
      dotEnv: {},
      userConfig: {},
    });
    assert.equal(isolated.apiKey, 'sk-isolated');
    assert.equal(isolated.keySource, 'CLAUDE_PEER_API_KEY');
    assert.equal(isolated.isIsolatedKey, true);

    const fallback = loadConfig({
      env: { ANTHROPIC_API_KEY: 'sk-global' },
      dotEnv: {},
      userConfig: {},
    });
    assert.equal(fallback.apiKey, 'sk-global');
    assert.equal(fallback.isIsolatedKey, false);
  });

  it('resolves aliases and calculates Prompt Caching USD cost accurately', () => {
    assert.equal(resolveModel('haiku'), 'claude-haiku-5-5');
    assert.equal(resolveModel('sonnet'), 'claude-sonnet-5-5');
    const usd = calculateUsageCostUsd('sonnet', {
      input_tokens: 1_000_000,
      output_tokens: 100_000,
      cache_creation_input_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
    });
    // Sonnet 5.5 official pricing: 2.0 + 1.0 + 2.5 + 0.10 = 5.60
    assert.equal(Number(usd.toFixed(4)), 5.6);
  });
});

describe('tools.mjs — 5 tools, symlink/traversal sandbox, env scrubbing, read-only', () => {
  let tmpDir;
  let outsideDir;

  before(() => {
    tmpDir = makeTmpDir('claude-peer-ws-');
    outsideDir = makeTmpDir('claude-peer-out-');
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  });

  it('blocks path traversal and dangling symlinks escaping workspace, while allowing ..notes.md', () => {
    const insideDotDot = resolveSafePath(tmpDir, '..notes.md');
    assert.ok(insideDotDot.endsWith('..notes.md'));

    assert.throws(() => resolveSafePath(tmpDir, '../escape.txt'), /escapes workspace root/);

    const danglingLink = path.join(tmpDir, 'bad-link.txt');
    fs.symlinkSync(path.join(outsideDir, 'pwned.txt'), danglingLink);
    assert.throws(() => resolveSafePath(tmpDir, 'bad-link.txt'), /escapes workspace root/);
  });

  it('executes read/write/edit/run_command/peer_send safely and strips API keys from shell env', async () => {
    const prevKey = process.env.CLAUDE_PEER_API_KEY;
    process.env.CLAUDE_PEER_API_KEY = 'sk-secret-must-not-leak';
    const sent = [];
    const tools = createToolset({
      cwd: tmpDir,
      maxReadLines: 3,
      onPeerSend: async (msg) => {
        sent.push(msg);
        return { ok: true };
      },
    });
    try {
      assert.equal(tools.definitions.length, 6);
      const w = await tools.execute('write_file', {
        path: 'sub/demo.txt',
        content: 'line1\nprice=$100\nline3\nline4\nline5',
      });
      assert.equal(w.is_error, false);

      // Verify $ replacement characters are not interpreted as regex replacement patterns
      const e = await tools.execute('edit_file', {
        path: 'sub/demo.txt',
        target: 'price=$100',
        replacement: 'price=$&-$1',
      });
      assert.equal(e.is_error, false);

      const r = await tools.execute('read_file', { path: 'sub/demo.txt', start_line: 1, end_line: 5 });
      assert.equal(r.is_error, false);
      assert.match(r.content, /2: price=\$&-\$1/);
      assert.match(r.content, /clamped to max 3 lines/);

      // Absolute Node path: the shell's PATH may not contain `node`. cmd.exe /s strips the outer quote pair, so win32 wraps once more.
      const nodeCmd = `${JSON.stringify(process.execPath)} -e "console.log(process.env.CLAUDE_PEER_API_KEY || 'SCRUBBED')"`;
      const cmd = await tools.execute('run_command', {
        command: process.platform === 'win32' ? `"${nodeCmd}"` : nodeCmd,
      });
      assert.equal(cmd.is_error, false);
      assert.match(cmd.content, /SCRUBBED/);
      assert.doesNotMatch(cmd.content, /sk-secret-must-not-leak/);

      const p = await tools.execute('peer_send', { to: 'agy:lead', message: 'hello' });
      assert.equal(p.is_error, false);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].to, 'agy:lead');
    } finally {
      if (prevKey === undefined) delete process.env.CLAUDE_PEER_API_KEY;
      else process.env.CLAUDE_PEER_API_KEY = prevKey;
    }
  });

  it('enforces read-only mode and truncates large output', async () => {
    const ro = createToolset({ cwd: tmpDir, readOnly: true });
    assert.deepEqual(
      ro.definitions.map((d) => d.name),
      ['read_file', 'list_files'],
    );
    const w = await ro.execute('write_file', { path: 'x.txt', content: 'nope' });
    assert.equal(w.is_error, true);
    assert.match(w.content, /disabled in read-only mode/);

    const truncated = truncateOutput('a\nb\nc\nd\ne', { maxLines: 2, maxChars: 50 });
    assert.match(truncated, /\[truncated: total 5 lines/);
  });
});

describe('anthropic.mjs & agent.mjs — Prompt Caching, 429 retry, ReAct tool loop, budget & turn guards', () => {
  let server;
  let baseUrl;
  let requests = [];
  let responseQueue = [];
  let wsDir;

  before(async () => {
    wsDir = makeTmpDir('claude-peer-agent-');
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        requests.push({ headers: req.headers, body: JSON.parse(body || '{}') });
        const next = responseQueue.shift();
        if (!next) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { type: 'test_empty', message: 'No queued mock response' } }));
          return;
        }
        res.writeHead(next.status || 200, {
          'content-type': 'application/json',
          ...(next.headers || {}),
        });
        res.end(typeof next.body === 'string' ? next.body : JSON.stringify(next.body));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(wsDir, { recursive: true, force: true });
  });

  it('injects ephemeral cache_control breakpoints cleanly without mutating inputs', () => {
    const msgs = [{ role: 'user', content: 'hi' }];
    const tools = [{ name: 'read_file', description: 'r', input_schema: { type: 'object' } }];
    const cached = applyPromptCaching({ system: 'sys', tools, messages: msgs });
    assert.equal(cached.system[0].cache_control.type, 'ephemeral');
    assert.equal(cached.tools[0].cache_control.type, 'ephemeral');
    assert.equal(cached.messages[0].content[0].cache_control.type, 'ephemeral');
    assert.equal(typeof msgs[0].content, 'string');
  });

  it('retries HTTP 429 and completes a multi-turn tool_use ReAct loop', async () => {
    requests = [];
    responseQueue = [
      { status: 429, headers: { 'retry-after': '0' }, body: { error: { type: 'rate_limit_error', message: 'slow down' } } },
      {
        status: 200,
        body: {
          id: 'msg_1',
          model: 'claude-sonnet-4-5',
          stop_reason: 'tool_use',
          content: [
            { type: 'tool_use', id: 'tu_1', name: 'write_file', input: { path: 'hello.txt', content: 'hello world' } },
          ],
          usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 200 },
        },
      },
      {
        status: 200,
        body: {
          id: 'msg_2',
          model: 'claude-sonnet-4-5',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: 'Created hello.txt.' }],
          usage: { input_tokens: 150, output_tokens: 20, cache_read_input_tokens: 300 },
        },
      },
    ];

    const client = new AnthropicClient({ apiKey: 'sk-test', baseUrl, sleepImpl: async () => {} });
    const toolset = createToolset({ cwd: wsDir });
    const agent = new ClaudePeerAgent({ client, model: 'sonnet', toolset, maxBudgetUsd: 0.5 });

    const res = await agent.runTurn('Create hello.txt');
    assert.equal(res.isError, false);
    assert.equal(res.turns, 2);
    assert.equal(res.text, 'Created hello.txt.');
    assert.equal(fs.readFileSync(path.join(wsDir, 'hello.txt'), 'utf8'), 'hello world');
    assert.equal(requests.length, 3); // 1 failed 429 + 2 successful turns
    assert.equal(requests[1].headers['x-api-key'], 'sk-test');
    assert.equal(requests[1].body.system[0].cache_control.type, 'ephemeral');
  });

  it('stops cleanly when budget cap is exceeded and keeps valid alternating history', async () => {
    requests = [];
    responseQueue = [
      {
        status: 200,
        body: {
          id: 'msg_exp',
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', id: 'tu_9', name: 'read_file', input: { path: 'hello.txt' } }],
          usage: { input_tokens: 500_000, output_tokens: 100_000 }, // $3.00 on sonnet
        },
      },
    ];
    const client = new AnthropicClient({ apiKey: 'sk-test', baseUrl });
    const toolset = createToolset({ cwd: wsDir });
    const agent = new ClaudePeerAgent({ client, model: 'sonnet', toolset, maxBudgetUsd: 0.05 });

    const res = await agent.runTurn('Expensive task', { threadId: 't-budget' });
    assert.equal(res.isError, true);
    assert.equal(res.stopReason, 'budget_exceeded');
    const hist = agent.threads.get('t-budget');
    assert.equal(hist[hist.length - 1].role, 'assistant');
  });

  it('prunes long history without breaking tool_use / tool_result pairs', () => {
    const msgs = [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: [{ type: 'tool_use', id: '1', name: 'read_file', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: '1', content: 'x'.repeat(1000) }] },
      { role: 'assistant', content: 'done 1' },
      { role: 'user', content: 'second' },
      { role: 'assistant', content: 'done 2' },
    ];
    const pruned = pruneThreadHistory(msgs, 3);
    assert.equal(pruned[0].role, 'user');
    assert.equal(typeof pruned[0].content, 'string');
    assert.equal(pruned[0].content, 'second');
  });
});
