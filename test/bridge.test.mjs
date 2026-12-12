import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';

import {
  EngineTaskRunner,
  PeerBridgeWorker,
  SessionHost,
  callBrokerRpc,
  connectSessionClient,
  createLineSplitter,
  encodeFrame,
  resolveBrokerSockPath,
  threadSessionsPath,
} from '../src/index.mjs';

// peer-bridge is a separate program: PBRIDGED_BIN, or the `pbridged` executable on PATH.
function findPbridged() {
  if (process.env.PBRIDGED_BIN) return process.env.PBRIDGED_BIN;
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, 'pbridged');
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // not in this PATH entry
    }
  }
  return null;
}

const PBRIDGED_BIN = findPbridged();

// The model side is a stand-in Messages API on 127.0.0.1: the engine's claude child gets it as
// ANTHROPIC_BASE_URL (EngineTaskRunner baseUrl) with a made-up key, so no request reaches the real API.
// Claude Code streams every request, so the stand-in answers in server-sent events.
function writeMessageEvents(res, message) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const events = [{ type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: message.usage?.input_tokens ?? 1, output_tokens: 1 } } }];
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
  events.push({ type: 'message_delta', delta: { stop_reason: message.stop_reason }, usage: { output_tokens: message.usage?.output_tokens ?? 1 } });
  events.push({ type: 'message_stop' });
  for (const evt of events) res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
  res.end();
}

// The prompt of a request: the text of its last user message, without Claude Code's system reminders.
function lastUserMessage(messages = []) {
  return [...messages].reverse().find((m) => m.role === 'user');
}

function engineFor(name, { home, cwd, baseUrl }) {
  return new EngineTaskRunner({ name, apiKey: 'sk-mock', baseUrl, model: 'haiku', cwd, homeDir: home, maxRetries: 0 });
}

async function waitUntil(pred, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await pred();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('waitUntil timeout');
}

async function waitForDaemon(sockPath, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await callBrokerRpc('daemon.ping', {}, { sockPath, timeoutMs: 500 });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  throw new Error(`Timed out waiting for pbridged at ${sockPath}`);
}

describe('bridge.mjs — real pbridged integration (register, send, task delegate, cross-review, shutdown)', { skip: !PBRIDGED_BIN && 'pbridged not found on PATH' }, () => {
  let tmpHome;
  let wsDir;
  let sockPath;
  let daemonProc;
  let mockServer;
  let mockBaseUrl;

  before(async () => {
    tmpHome = fs.mkdtempSync(path.join('/tmp', 'cp-pb-'));
    wsDir = fs.mkdtempSync(path.join('/tmp', 'cp-ws-'));
    sockPath = resolveBrokerSockPath({ env: { ...process.env, PBRIDGE_HOME: tmpHome } });

    daemonProc = spawn(PBRIDGED_BIN, [], {
      env: { ...process.env, PBRIDGE_HOME: tmpHome },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    await waitForDaemon(sockPath);

    mockServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.method !== 'POST') return res.end();
        const parsed = JSON.parse(body || '{}');
        // Claude Code also asks for a session title, in a request without tools.
        if (!parsed.tools?.length) {
          writeMessageEvents(res, { type: 'message', role: 'assistant', model: parsed.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'title' }] });
          return;
        }
        const lastMsg = lastUserMessage(parsed.messages);
        const lastText =
          typeof lastMsg?.content === 'string'
            ? lastMsg.content
            : Array.isArray(lastMsg?.content)
              ? lastMsg.content
                  .filter((b) => b.type === 'text' && !b.text.startsWith('<system-reminder>'))
                  .map((b) => b.text)
                  .join('\n')
              : '';

        const hasToolResult =
          Array.isArray(lastMsg?.content) && lastMsg.content.some((b) => b.type === 'tool_result');

        let responsePayload;
        if (!hasToolResult && lastText.includes('out.txt') && !lastText.includes('Review')) {
          responsePayload = {
            id: 'm_tool',
            stop_reason: 'tool_use',
            content: [
              {
                type: 'tool_use',
                id: 'tu_write_out',
                name: 'Write',
                input: { file_path: path.join(wsDir, 'out.txt'), content: 'artifact-ok\n' },
              },
            ],
            usage: { input_tokens: 120, output_tokens: 40 },
          };
        } else if (lastText.includes('Review') || lastText.includes('VERDICT')) {
          responsePayload = {
            id: 'm_rev',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: 'Artifact looks clean and verified.\nVERDICT: APPROVED' }],
            usage: { input_tokens: 100, output_tokens: 20 },
          };
        } else {
          responsePayload = {
            id: 'm_done',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: hasToolResult ? 'Created out.txt successfully.' : `Echo: ${lastText.slice(0, 400)}` }],
            usage: { input_tokens: 80, output_tokens: 25 },
          };
        }

        writeMessageEvents(res, { type: 'message', role: 'assistant', model: parsed.model, ...responsePayload });
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    mockBaseUrl = `http://127.0.0.1:${mockServer.address().port}`;
  });

  after(async () => {
    if (daemonProc && !daemonProc.killed) {
      daemonProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 150));
    }
    if (mockServer) {
      await new Promise((resolve) => mockServer.close(resolve));
    }
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(wsDir, { recursive: true, force: true });
  });

  it('registers custom peers, handles cli:external, peer replies, artifact task.delegate, cross-review, and shutdown', async () => {
    const engineHome = path.join(tmpHome, 'home');
    const coderEngine = engineFor('coder', { home: engineHome, cwd: wsDir, baseUrl: mockBaseUrl });
    const reviewerEngine = engineFor('reviewer', { home: engineHome, cwd: wsDir, baseUrl: mockBaseUrl });
    reviewerEngine.readOnly = true;

    let shutdownReason = null;
    const coder = new PeerBridgeWorker({
      name: 'coder',
      engine: coderEngine,
      cwd: wsDir,
      sockPath,
      onShutdown: (reason) => {
        shutdownReason = reason;
      },
    });
    const reviewer = new PeerBridgeWorker({
      name: 'reviewer',
      engine: reviewerEngine,
      cwd: wsDir,
      sockPath,
    });
    // Peer tasks get write tools only with allowWrite and a sender named in acceptFrom;
    // coder (empty acceptFrom) runs every peer task read-only.
    const writer = new PeerBridgeWorker({
      name: 'writer',
      engine: engineFor('writer', { home: engineHome, cwd: wsDir, baseUrl: mockBaseUrl }),
      cwd: wsDir,
      sockPath,
      allowWrite: true,
      acceptFrom: ['cli:user'],
    });

    const regCoder = await coder.start();
    const regReviewer = await reviewer.start();
    await writer.start();
    assert.equal(regCoder.handle, 'custom:coder');
    assert.equal(regReviewer.handle, 'custom:reviewer');

    try {
      // 1. Verify peers visible in pbridged peer.list
      const list = await callBrokerRpc('peer.list', { cwd: wsDir }, { sockPath });
      const handles = (list.peers || []).map((p) => p.handle);
      assert.ok(handles.includes('custom:coder'));
      assert.ok(handles.includes('custom:reviewer'));

      // 2. One-shot cli:external message does not crash and updates cost summary
      const cliSend = await callBrokerRpc(
        'message.send',
        { to: 'custom:coder', body: 'Ping from cli', cwd: wsDir, reply_expected: true },
        { sockPath },
      );
      assert.equal(cliSend.ok, true);
      // The task ends when the summary carries its cost; the engine's claude child takes seconds.
      const coderPeer = await waitUntil(async () => {
        const afterCli = await callBrokerRpc('peer.list', { cwd: wsDir }, { sockPath });
        const peer = afterCli.peers.find((p) => p.handle === 'custom:coder');
        return peer?.state === 'idle' && /\(task /.test(peer.metadata?.summary || '') ? peer : null;
      });
      assert.match(coderPeer.metadata?.summary || '', /\(task \$\d+\.\d{4}, total \$\d+\.\d{4}\)/);

      // 3. Direct peer-to-peer message from registered agy:lead receives automatic reply
      const lead = await callBrokerRpc(
        'peer.register',
        { runtime: 'agy', name: 'lead', origin: 'attached', exec_mode: 'interactive', cwd: wsDir },
        { sockPath },
      );
      await callBrokerRpc(
        'message.send',
        {
          to: 'custom:coder',
          from: lead.peer.peer_id,
          cwd: wsDir,
          body: 'Hello from lead',
          reply_expected: true,
        },
        { sockPath },
      );
      const polled = await waitUntil(async () => {
        const res = await callBrokerRpc('message.poll', { peer_id: lead.peer.peer_id }, { sockPath });
        return res.count > 0 ? res : null;
      });
      assert.equal(polled.count, 1);
      assert.equal(polled.messages[0].envelope.kind, 'reply');
      assert.match(
        polled.messages[0].envelope.body,
        /Echo: \[peer-bridge message from="agy:lead" thread_id="thr_[^"]+" hop=1\/\d+ received_at=[^\]]+\]\nYour final answer is sent back to agy:lead as a reply on this thread\.\n\nHello from lead/,
      );

      // 4. Structured task.create with expected_artifacts + wait=true
      const taskRes = await callBrokerRpc(
        'task.create',
        {
          to: 'custom:writer',
          cwd: wsDir,
          prompt: 'Please create out.txt with artifact-ok',
          expected_artifacts: ['out.txt'],
          require_artifacts: true,
          wait: true,
          timeout_ms: 60_000,
        },
        { sockPath, timeoutMs: 65_000 },
      );
      assert.equal(taskRes.status, 'completed');
      assert.equal(taskRes.artifact_report?.verified, true);
      assert.equal(fs.readFileSync(path.join(wsDir, 'out.txt'), 'utf8'), 'artifact-ok\n');

      // 5. Full peer-bridge workflow cross-review between custom:coder and custom:reviewer
      const wf = await callBrokerRpc(
        'workflow.run',
        {
          template: 'cross-review',
          cwd: wsDir,
          author: 'custom:coder',
          reviewer: 'custom:reviewer',
          prompt: 'Verify out.txt',
          expected_artifacts: ['out.txt'],
          require_artifacts: true,
          max_rounds: 1,
          auto_close: false,
          wait: true,
          timeout_ms: 90_000,
        },
        { sockPath, timeoutMs: 95_000 },
      );
      assert.equal(wf.status, 'completed');
      assert.equal(wf.result?.approved, true);
      assert.equal(wf.result?.status_detail, 'approved');
      assert.equal(wf.result?.rounds?.[0]?.verdict, 'APPROVED');

      // 6. Broker peer.close triggers graceful worker self-shutdown
      await callBrokerRpc('peer.close', { target: 'custom:coder', policy: 'archive' }, { sockPath });
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(shutdownReason, 'broker_shutdown');
    } finally {
      await coder.stop({ skipBrokerClose: true });
      await reviewer.stop();
      await writer.stop();
    }
  });
});

const CLI_PATH = fileURLToPath(new URL('../bin/claude-peer.mjs', import.meta.url));

describe('bridge.mjs — broker protocol check (stand-in broker)', () => {
  for (const [label, extra, spoken] of [
    ['has no protocol_version', {}, 0],
    ['speaks protocol 2', { protocol_version: 2 }, 2],
  ]) {
    it(`serve exits 1 without registering when the broker ${label}`, async () => {
      const dir = fs.mkdtempSync('/tmp/cp-pv-'); // short path: unix socket length limit
      const sockPath = path.join(dir, 'broker.sock');
      const methods = [];
      const broker = net.createServer((socket) => {
        socket.on('error', () => {});
        socket.on('data', createLineSplitter((line) => {
          const req = JSON.parse(line);
          methods.push(req.method);
          socket.write(encodeFrame({ jsonrpc: '2.0', id: req.id, result: { pong: true, pid: 4242, ...extra } }));
        }));
      });
      let child = null;
      try {
        await new Promise((resolve) => broker.listen(sockPath, resolve));
        child = spawn(process.execPath, [CLI_PATH, 'serve', '--name', 'pv', '--sock', sockPath, '--cwd', dir], {
          env: {
            ...process.env,
            CLAUDE_PEER_API_KEY: 'sk-test',
            CLAUDE_PEER_CONFIG: path.join(dir, 'config.json'),
            CLAUDE_PEER_SESSION_DIR: path.join(dir, 's'),
          },
          stdio: ['ignore', 'ignore', 'pipe'],
          timeout: 10_000,
        });
        let stderr = '';
        child.stderr.on('data', (c) => (stderr += c));
        const code = await new Promise((resolve) => child.once('close', resolve));
        assert.equal(code, 1, stderr);
        assert.ok(stderr.includes(`pbridged (pid 4242) speaks protocol ${spoken}, this client speaks 1.`), stderr);
        assert.ok(stderr.includes('pbridge daemon stop && pbridge daemon start'), stderr);
        assert.deepEqual(methods, ['daemon.ping']);
      } finally {
        child?.kill('SIGKILL');
        await new Promise((resolve) => broker.close(resolve));
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

// A broker that only does what a worker needs, so a test can write envelope.from and envelope.thread_id.
async function startStandInBroker(sockPath) {
  const channels = new Map();
  const replyWaiters = [];
  let peers = 0;
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', createLineSplitter((line) => {
      const req = JSON.parse(line);
      let result = { ok: true };
      if (req.method === 'daemon.ping') result = { pong: true, pid: 1, protocol_version: 1 };
      if (req.method === 'peer.register') {
        result = { peer: { peer_id: `peer_${++peers}`, handle: `custom:${req.params.name}` } };
      }
      if (req.method === 'channel.subscribe') channels.set(req.params.peer_id, socket);
      if (req.method === 'message.send') replyWaiters.shift()?.(req.params);
      socket.write(encodeFrame({ jsonrpc: '2.0', id: req.id, result }));
    }));
  });
  await new Promise((resolve) => server.listen(sockPath, resolve));
  return {
    // Pushes one message to the worker and resolves with the reply the worker sends back.
    deliver(peerId, { from, threadId, body }) {
      const colon = from.indexOf(':');
      const sender = { id: 'peer_sender', runtime: from.slice(0, colon), name: from.slice(colon + 1) };
      const reply = new Promise((resolve) => replyWaiters.push(resolve));
      channels.get(peerId).write(encodeFrame({
        jsonrpc: '2.0',
        method: 'channel.push',
        params: { event: 'message', envelope: { from: sender, thread_id: threadId, body, reply_expected: true } },
      }));
      return reply;
    },
    async close() {
      for (const socket of channels.values()) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

describe('bridge.mjs — peer threads are kept apart by sender (stand-in broker)', { timeout: 180_000 }, () => {
  let dir;
  let broker;
  let mockServer;
  let baseUrl;
  const requests = []; // messages of each model request, as JSON text

  before(async () => {
    dir = fs.mkdtempSync('/tmp/cp-th-'); // short path: unix socket length limit
    broker = await startStandInBroker(path.join(dir, 'broker.sock'));
    mockServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.method !== 'POST') return res.end();
        const parsed = JSON.parse(body);
        // Claude Code also asks for a session title, in a request without tools: not a task's request.
        if (parsed.tools?.length) requests.push(JSON.stringify(parsed.messages));
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const evt of [
          { type: 'message_start', message: { id: 'm', usage: { input_tokens: 1, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `answer-${requests.length}` } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
          { type: 'message_stop' },
        ]) res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
        res.end();
      });
    });
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${mockServer.address().port}`;
  });

  after(async () => {
    await broker.close();
    await new Promise((resolve) => mockServer.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // One serve: a worker plus the session socket that attach and tui use.
  async function startServe(name, options) {
    const engine = engineFor(name, { home: path.join(dir, 'home'), cwd: dir, baseUrl });
    const sessionHost = new SessionHost({ name, engine, cwd: dir, sessionDir: path.join(dir, name) });
    await sessionHost.start();
    const worker = new PeerBridgeWorker({
      name,
      engine,
      cwd: dir,
      sockPath: path.join(dir, 'broker.sock'),
      sessionHost,
      logger: { warn() {}, error() {} },
      ...options,
    });
    const { peer_id: peerId } = await worker.start();
    return {
      engine,
      sessionHost,
      // Resolves with the reply and the messages of the model request made for this task.
      async send(from, threadId, body) {
        const reply = await broker.deliver(peerId, { from, threadId, body });
        return { reply, messages: requests.at(-1) };
      },
      async stop() {
        await worker.stop();
        await sessionHost.stop();
      },
    };
  }

  for (const [label, acceptFrom] of [
    ['accepts every peer read-only', []],
    ['gives write to cli:a', ['cli:a']],
  ]) {
    it(`serve that ${label}: cli:b's message does not enter cli:a's turn on the same thread_id`, async () => {
      const serve = await startServe(`s${acceptFrom.length}`, { allowWrite: true, acceptFrom });
      try {
        await serve.send('cli:b', 'x', 'planted-by-b');
        const { messages } = await serve.send('cli:a', 'x', 'task-of-a');
        assert.ok(messages.includes('task-of-a'), messages);
        assert.ok(!messages.includes('planted-by-b'), messages);
      } finally {
        await serve.stop();
      }
    });
  }

  it("keeps a peer's thread_id 'tui' out of the local thread", async () => {
    const serve = await startServe('local', {});
    let attach = null;
    try {
      await serve.send('cli:b', 'tui', 'planted-in-tui');
      attach = await connectSessionClient({ sockPath: serve.sessionHost.sockPath });
      await attach.request('session.prompt', { prompt: 'local question' });
      const messages = requests.at(-1);
      assert.ok(messages.includes('local question'), messages);
      assert.ok(!messages.includes('planted-in-tui'), messages);
    } finally {
      attach?.close();
      await serve.stop();
    }
  });

  it('continues a thread for the same sender and thread_id, and replies on the thread_id it got', async () => {
    const serve = await startServe('same', {});
    try {
      await serve.send('cli:a', 'round', 'round-one');
      const { reply, messages } = await serve.send('cli:a', 'round', 'round-two');
      assert.ok(messages.includes('round-one') && messages.includes('round-two'), messages);
      assert.equal(reply.thread_id, 'round');
    } finally {
      await serve.stop();
    }
  });

  it("does not merge two senders when ':' is in the name or the thread_id", async () => {
    const serve = await startServe('colon', {});
    try {
      await serve.send('cli:a', 'x:y', 'colon-in-thread');
      const { messages } = await serve.send('cli:a:x', 'y', 'colon-in-name');
      assert.ok(!messages.includes('colon-in-thread'), messages);
    } finally {
      await serve.stop();
    }
  });

  it('names the thread the turn ran in on its session events', async () => {
    const serve = await startServe('names', {});
    const started = [];
    serve.engine.onEvent((evt) => evt.type === 'turn.start' && started.push(evt.threadId));
    try {
      await serve.send('cli:a', 'n', 'one');
      await serve.send('cli:b', 'n', 'two');
      const inbound = serve.sessionHost.recentEvents.filter((e) => e.type === 'peer.inbound').map((e) => e.threadId);
      assert.deepEqual(inbound, started);
      // The thread file keeps the most recently used thread first.
      const kept = JSON.parse(fs.readFileSync(threadSessionsPath('names', path.join(dir, 'home')), 'utf8')).threads;
      assert.deepEqual(Object.keys(kept).reverse(), started);
    } finally {
      await serve.stop();
    }
  });
});
