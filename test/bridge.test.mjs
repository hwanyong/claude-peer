import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, describe, it } from 'node:test';

import {
  AnthropicClient,
  ClaudePeerAgent,
  PeerBridgeWorker,
  callBrokerRpc,
  createToolset,
  resolveBrokerSockPath,
} from '../src/index.mjs';

const PBRIDGED_BIN = '/Users/uhd/LOCAL/01-01_Projects/peer-bridge/bin/pbridged.mjs';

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

describe('bridge.mjs — real pbridged integration (register, send, task delegate, cross-review, shutdown)', () => {
  let tmpHome;
  let wsDir;
  let sockPath;
  let daemonProc;
  let mockServer;
  let mockBaseUrl;

  before(async () => {
    tmpHome = fs.mkdtempSync(path.join('/tmp', 'cp-pb-'));
    wsDir = fs.mkdtempSync(path.join('/tmp', 'cp-ws-'));
    sockPath = resolveBrokerSockPath({ homeDir: tmpHome });

    daemonProc = spawn(process.execPath, [PBRIDGED_BIN], {
      env: { ...process.env, PBRIDGE_HOME: tmpHome, PEER_BRIDGE_HOME: tmpHome },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    await waitForDaemon(sockPath);

    mockServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        const msgs = parsed.messages || [];
        const lastMsg = msgs[msgs.length - 1];
        const lastText =
          typeof lastMsg?.content === 'string'
            ? lastMsg.content
            : Array.isArray(lastMsg?.content)
              ? lastMsg.content.map((b) => b.text || b.content || '').join('\n')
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
                name: 'write_file',
                input: { path: 'out.txt', content: 'artifact-ok\n' },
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
            content: [{ type: 'text', text: hasToolResult ? 'Created out.txt successfully.' : `Echo: ${lastText.slice(0, 60)}` }],
            usage: { input_tokens: 80, output_tokens: 25 },
          };
        }

        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(responsePayload));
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
    const client = new AnthropicClient({ apiKey: 'sk-mock', baseUrl: mockBaseUrl });
    const coderAgent = new ClaudePeerAgent({
      client,
      model: 'haiku',
      toolset: createToolset({ cwd: wsDir }),
    });
    const reviewerAgent = new ClaudePeerAgent({
      client,
      model: 'haiku',
      toolset: createToolset({ cwd: wsDir, readOnly: true }),
    });

    let shutdownReason = null;
    const coder = new PeerBridgeWorker({
      name: 'coder',
      agent: coderAgent,
      cwd: wsDir,
      sockPath,
      onShutdown: (reason) => {
        shutdownReason = reason;
      },
    });
    const reviewer = new PeerBridgeWorker({
      name: 'reviewer',
      agent: reviewerAgent,
      cwd: wsDir,
      sockPath,
    });

    const regCoder = await coder.start();
    const regReviewer = await reviewer.start();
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
      await new Promise((r) => setTimeout(r, 250));
      const afterCli = await callBrokerRpc('peer.list', { cwd: wsDir }, { sockPath });
      const coderPeer = afterCli.peers.find((p) => p.handle === 'custom:coder');
      assert.match(coderPeer.metadata?.summary || '', /\(\$\d+\.\d{4}\)/);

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
      await new Promise((r) => setTimeout(r, 250));
      const polled = await callBrokerRpc('message.poll', { peer_id: lead.peer.peer_id }, { sockPath });
      assert.equal(polled.count, 1);
      assert.equal(polled.messages[0].envelope.kind, 'reply');
      assert.match(polled.messages[0].envelope.body, /Echo: Hello from lead/);

      // 4. Structured task.create with expected_artifacts + wait=true
      const taskRes = await callBrokerRpc(
        'task.create',
        {
          to: 'custom:coder',
          cwd: wsDir,
          prompt: 'Please create out.txt with artifact-ok',
          expected_artifacts: ['out.txt'],
          require_artifacts: true,
          wait: true,
          timeout_ms: 10_000,
        },
        { sockPath, timeoutMs: 15_000 },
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
          timeout_ms: 15_000,
        },
        { sockPath, timeoutMs: 20_000 },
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
    }
  });
});
