// claude-peer card --between-turns: the real CLI and worker against a local mock of the Messages API.
// The worker's engine (src/engine-runner.mjs) runs Claude Code, which gets the mock as
// ANTHROPIC_BASE_URL (--base-url) with a made-up key, so no request reaches the real API.
// The between-turns command is a node script that answers each call from a plan file.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const CLI = fileURLToPath(new URL('../bin/claude-peer.mjs', import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'k50-'));

// Call n (1-based) of the plan file's entries gets entry n, or the last one: { code, stdout, stderr }.
// Every call is appended to calls.log in the card's cwd.
const FAKE = path.join(root, 'between-turns.mjs');
fs.writeFileSync(
  FAKE,
  `import fs from 'node:fs';
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
fs.appendFileSync('calls.log', 'call\\n');
const n = fs.readFileSync('calls.log', 'utf8').split('\\n').filter(Boolean).length;
const step = plan[Math.min(n, plan.length) - 1];
if (step.stdout) process.stdout.write(step.stdout);
if (step.stderr) process.stderr.write(step.stderr);
process.exitCode = step.code;
`,
);

// Claude Code streams every request, so the mock answers in server-sent events.
function writeTextEvents(res, id, model, text) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const events = [
    { type: 'message_start', message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ];
  for (const evt of events) res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
  res.end();
}

// Messages API mock: each task request body is kept; the answer is a text-only end_turn after delayMs.
// Claude Code also asks for a session title, in a request without tools: that one is answered at once
// and not kept.
let requests = [];
let delayMs = 0;
let baseUrl = '';
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.method !== 'POST') return res.end();
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body.tools?.length) return writeTextEvents(res, 'title', body.model, 'title');
    requests.push(body);
    const n = requests.length;
    setTimeout(() => writeTextEvents(res, `m${n}`, body.model, `answer ${n}`), delayMs);
  });
});

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// One folder per case: HOME (no user CLAUDE.md, settings or hooks), cards folder, card cwd.
function caseDirs(label) {
  const dir = fs.mkdtempSync(path.join(root, `${label}-`));
  const home = path.join(dir, 'home');
  const cards = path.join(dir, 'cards');
  const cwd = path.join(dir, 'cwd');
  for (const d of [home, cwd]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Do the card.');
  const env = { PATH: process.env.PATH, HOME: home, CLAUDE_PEER_CARDS_DIR: cards, CLAUDE_PEER_CONFIG: path.join(home, 'config.json'), CLAUDE_PEER_API_KEY: 'test-key' };
  return { dir, cards, cwd, env };
}

function cli(c, args) {
  return run(process.execPath, [CLI, ...args], { env: c.env, cwd: c.dir });
}

async function launch(c, plan, extra = []) {
  const planFile = path.join(c.dir, 'plan.json');
  fs.writeFileSync(planFile, JSON.stringify(plan));
  const betweenTurns = JSON.stringify([process.execPath, FAKE, planFile]);
  const { stdout } = await cli(c, [
    'card', '--name', 'k50', '--prompt-file', path.join(c.dir, 'prompt.md'), '--cwd', c.cwd,
    '--base-url', baseUrl, '--between-turns', betweenTurns, '--json', ...extra,
  ]);
  return JSON.parse(stdout).sessionId;
}

async function entry(c, sessionId) {
  const { stdout } = await cli(c, ['cards', '--json', '--all']);
  return JSON.parse(stdout).find((e) => e.sessionId === sessionId);
}

// Polls `cards --json --all` until done(entry) and returns the (state, status) pairs seen, in order.
async function watch(c, sessionId, done, timeoutMs = 20_000) {
  const seen = [];
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const e = await entry(c, sessionId);
    const pair = `${e.state}/${e.status}`;
    if (seen.at(-1) !== pair) seen.push(pair);
    if (done(e)) return { entry: e, seen };
    if (Date.now() > deadline) throw new Error(`timed out; seen ${seen.join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const ended = (e) => !['working', 'idle'].includes(e.state);
const calls = (c) => fs.readFileSync(path.join(c.cwd, 'calls.log'), 'utf8').split('\n').filter(Boolean).length;

// The text of the last user message, without the system reminders Claude Code adds to it. Claude Code
// puts its environment text in a system-role message after it.
function lastUserText(body) {
  const last = [...body.messages].reverse().find((m) => m.role === 'user');
  assert.ok(last, 'the request has a user message');
  if (typeof last.content === 'string') return last.content;
  return last.content
    .filter((b) => b.type === 'text' && !b.text.startsWith('<system-reminder>'))
    .map((b) => b.text)
    .join('');
}

describe('card --between-turns', () => {
  it('stdout of the command is the next user turn; exit 4 ends as done / finished', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stdout');
    const id = await launch(c, [{ code: 0, stdout: 'Comment c7: please also update the README.\n' }, { code: 4 }]);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.state, 'done');
    assert.equal(e.exitReason, 'finished');
    assert.equal(requests.length, 2);
    assert.equal(lastUserText(requests[1]), 'Comment c7: please also update the README.');
    assert.equal(calls(c), 2);
  });

  it('empty stdout makes the session idle, then stdout makes it work again', async () => {
    requests = [];
    delayMs = 1500;
    const c = caseDirs('idle');
    const id = await launch(c, [{ code: 0, stdout: '' }, { code: 0, stdout: ' \n\t' }, { code: 0, stdout: 'next' }, { code: 4 }], ['--idle-poll', '1']);
    const { entry: e, seen } = await watch(c, id, ended);
    assert.deepEqual(seen, ['working/busy', 'idle/idle', 'working/busy', 'done/null']);
    assert.equal(e.exitReason, 'finished');
    assert.equal(requests.length, 2);
    assert.equal(lastUserText(requests[1]), 'next');
  });

  it('stays idle past --idle-timeout: done / idle_timeout', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('timeout');
    const id = await launch(c, [{ code: 0, stdout: '' }], ['--idle-poll', '1', '--idle-timeout', '2']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.state, 'done');
    assert.equal(e.exitReason, 'idle_timeout');
    assert.equal(e.status, null);
    assert.equal(requests.length, 1);
    assert.ok(calls(c) >= 3);
  });

  it('exit code 1: failed / error with the first stderr line, and the command is not run again', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('fail');
    const id = await launch(c, [{ code: 1, stderr: 'boom\nsecond line\n' }], ['--idle-poll', '1']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.state, 'failed');
    assert.equal(e.exitReason, 'error');
    assert.equal(e.detail, 'between_turns_exit_1: boom');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(calls(c), 1);
  });

  it('a command that does not exist: failed', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('missing');
    const { stdout } = await cli(c, [
      'card', '--name', 'k50', '--prompt-file', path.join(c.dir, 'prompt.md'), '--cwd', c.cwd,
      '--base-url', baseUrl, '--between-turns', JSON.stringify([path.join(c.dir, 'no-such-command')]), '--json',
    ]);
    const { entry: e } = await watch(c, JSON.parse(stdout).sessionId, ended);
    assert.equal(e.state, 'failed');
    assert.equal(e.exitReason, 'error');
    assert.match(e.detail, /^between_turns_exit_ENOENT: /);
  });

  // A between-turns command that writes `stderr` and never ends. It starts a child of its own and
  // records both pids in pids.log of the card's cwd.
  function stuckCommand(c, { stderr = '', ignoreSigterm = false } = {}) {
    const file = path.join(c.dir, 'stuck.mjs');
    const ignore = ignoreSigterm ? "process.on('SIGTERM', () => {});" : '';
    const sleeper = `${ignore} setInterval(() => {}, 1000);`;
    fs.writeFileSync(
      file,
      `import { spawn } from 'node:child_process';
import fs from 'node:fs';
${ignore}
const child = spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore' });
fs.writeFileSync('pids.log', process.pid + ' ' + child.pid);
process.stderr.write(${JSON.stringify(stderr)});
setInterval(() => {}, 1000);
`,
    );
    return JSON.stringify([process.execPath, file]);
  }

  async function launchCommand(c, betweenTurns, extra) {
    const { stdout } = await cli(c, [
      'card', '--name', 'k51', '--prompt-file', path.join(c.dir, 'prompt.md'), '--cwd', c.cwd,
      '--base-url', baseUrl, '--between-turns', betweenTurns, '--json', ...extra,
    ]);
    return JSON.parse(stdout).sessionId;
  }

  const isAlive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const pids = (c) => fs.readFileSync(path.join(c.cwd, 'pids.log'), 'utf8').split(' ').map(Number);

  async function assertGone(list) {
    for (let i = 0; i < 20 && list.some(isAlive); i += 1) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(list.filter(isAlive), []);
  }

  it('--between-turns-timeout: failed with the first stderr line, no process left', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stuck');
    const id = await launchCommand(c, stuckCommand(c, { stderr: 'stuck\n' }), ['--between-turns-timeout', '1']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.state, 'failed');
    assert.equal(e.exitReason, 'error');
    assert.equal(e.detail, 'between_turns_timeout_1s: stuck');
    assert.ok(e.endedAt - e.startedAt < 5000, `${e.endedAt - e.startedAt} ms`);
    await assertGone(pids(c));
  });

  it('a command and its child that ignore SIGTERM get SIGKILL 5 s later; no stderr, no colon', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('sigkill');
    const id = await launchCommand(c, stuckCommand(c, { ignoreSigterm: true }), ['--between-turns-timeout', '1']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.detail, 'between_turns_timeout_1s');
    const took = e.endedAt - e.startedAt;
    assert.ok(took >= 5900 && took < 10_000, `${took} ms`);
    await assertGone(pids(c));
  });

  it('a child that ignores SIGTERM is killed even after the command itself has ended', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('orphan');
    const file = path.join(c.dir, 'orphan.mjs');
    fs.writeFileSync(
      file,
      `import { spawn } from 'node:child_process';
import fs from 'node:fs';
const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); process.stdout.write('ready'); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'ignore'] });
child.stdout.once('data', () => fs.writeFileSync('pids.log', process.pid + ' ' + child.pid));
setInterval(() => {}, 1000);
`,
    );
    const id = await launchCommand(c, JSON.stringify([process.execPath, file]), ['--between-turns-timeout', '1']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.detail, 'between_turns_timeout_1s');
    await assertGone(pids(c));
  });

  it('exit code 1 without stderr: detail without a colon', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('quiet');
    const id = await launch(c, [{ code: 1 }]);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.detail, 'between_turns_exit_1');
  });

  it('the --idle-poll wait is not part of --between-turns-timeout', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('poll');
    const plan = [{ code: 0, stdout: '' }, { code: 0, stdout: '' }, { code: 0, stdout: 'next' }, { code: 4 }];
    const id = await launch(c, plan, ['--between-turns-timeout', '1', '--idle-poll', '2']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.state, 'done');
    assert.equal(e.exitReason, 'finished');
    assert.equal(requests.length, 2);
  });

  it('claude-peer stop while the command runs stops the command and its child', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stoprun');
    const id = await launchCommand(c, stuckCommand(c), []);
    await watch(c, id, () => fs.existsSync(path.join(c.cwd, 'pids.log')) && pids(c).length === 2);
    await cli(c, ['stop', id]);
    assert.equal((await entry(c, id)).state, 'stopped');
    await assertGone(pids(c));
  });

  it('claude-peer stop: a command and its child that ignore SIGTERM get SIGKILL 5 s later', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stopkill');
    const id = await launchCommand(c, stuckCommand(c, { ignoreSigterm: true }), []);
    await watch(c, id, () => fs.existsSync(path.join(c.cwd, 'pids.log')) && pids(c).length === 2);
    const started = Date.now();
    const { stdout } = await cli(c, ['stop', id]);
    const took = Date.now() - started;
    assert.match(stdout, /^stopped /);
    assert.ok(took >= 5000 && took < 9000, `${took} ms`);
    const e = await entry(c, id);
    assert.equal(e.state, 'stopped');
    assert.equal(e.exitReason, 'stopped');
    await assertGone(pids(c));
  });

  it('claude-peer stop: a child that ignores SIGTERM is killed after the command has ended on it', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stoporphan');
    const file = path.join(c.dir, 'orphan.mjs');
    fs.writeFileSync(
      file,
      `import { spawn } from 'node:child_process';
import fs from 'node:fs';
const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); process.stdout.write('ready'); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'ignore'] });
child.stdout.once('data', () => fs.writeFileSync('pids.log', process.pid + ' ' + child.pid));
setInterval(() => {}, 1000);
`,
    );
    const id = await launchCommand(c, JSON.stringify([process.execPath, file]), []);
    await watch(c, id, () => fs.existsSync(path.join(c.cwd, 'pids.log')) && pids(c).length === 2);
    await cli(c, ['stop', id]);
    // The command ending with SIGTERM does not make the session failed.
    assert.equal((await entry(c, id)).state, 'stopped');
    await assertGone(pids(c));
  });

  it('claude-peer stop does not wait 5 s for a command that ends on SIGTERM', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stopfast');
    const id = await launchCommand(c, stuckCommand(c), []);
    await watch(c, id, () => fs.existsSync(path.join(c.cwd, 'pids.log')) && pids(c).length === 2);
    const started = Date.now();
    await cli(c, ['stop', id]);
    const took = Date.now() - started;
    assert.ok(took < 4000, `${took} ms`);
    assert.equal((await entry(c, id)).state, 'stopped');
    await assertGone(pids(c));
  });

  it('claude-peer stop while idle: stopped', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('stop');
    const id = await launch(c, [{ code: 0, stdout: '' }], ['--idle-poll', '1', '--idle-timeout', '60']);
    await watch(c, id, (e) => e.state === 'idle');
    await cli(c, ['stop', id]);
    const e = await entry(c, id);
    assert.equal(e.state, 'stopped');
    assert.equal(e.exitReason, 'stopped');
    assert.equal(e.pid, null);
  });

  it('--max-turns and --max-budget-usd count every task of the session', async () => {
    requests = [];
    delayMs = 0;
    const c = caseDirs('turns');
    const id = await launch(c, [{ code: 0, stdout: 'more' }], ['--max-turns', '2']);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.state, 'blocked');
    assert.equal(e.exitReason, 'turns');
    assert.equal(requests.length, 2);

    requests = [];
    const b = caseDirs('budget');
    // The SDK's budget also counts Claude Code's title request ($0.000012 with this mock), which comes
    // first: below that no task request is sent at all.
    const bid = await launch(b, [{ code: 0, stdout: 'more' }], ['--max-budget-usd', '0.00002']);
    const { entry: be } = await watch(b, bid, ended);
    assert.equal(be.state, 'blocked');
    assert.equal(be.exitReason, 'budget');
    assert.equal(requests.length, 1);
  });

  it('the seconds flags take whole numbers from 1 to 2147483', async () => {
    const c = caseDirs('seconds');
    const base = ['card', '--name', 'k50', '--prompt-file', path.join(c.dir, 'prompt.md'), '--cwd', c.cwd, '--base-url', baseUrl];
    for (const name of ['idle-poll', 'idle-timeout', 'between-turns-timeout']) {
      for (const value of ['0', '-1', '1.5', 'abc', '2147484']) {
        const err = await cli(c, [...base, `--${name}`, value]).then(() => null, (e) => e);
        assert.equal(err?.code, 2, `${name} ${value}`);
        assert.ok(err.stderr.includes(`--${name} must be an integer from 1 to 2147483 seconds`), err.stderr);
      }
    }
    assert.equal(fs.existsSync(c.cards), false);

    requests = [];
    delayMs = 0;
    const id = await launch(c, [{ code: 4 }], [
      '--idle-poll', '2147483', '--idle-timeout', '2147483', '--between-turns-timeout', '2147483',
    ]);
    const { entry: e } = await watch(c, id, ended);
    assert.equal(e.exitReason, 'finished');
  });

  it('--between-turns, --idle-poll and --idle-timeout values that are refused: exit code 2', async () => {
    const c = caseDirs('usage');
    const base = ['card', '--name', 'k50', '--prompt-file', path.join(c.dir, 'prompt.md'), '--cwd', c.cwd, '--base-url', baseUrl];
    const refused = [
      ['--between-turns', '{"a":1}'],
      ['--between-turns', 'not json'],
      ['--between-turns', '[]'],
      ['--between-turns', '["uk", 1]'],
      ['--between-turns', '["uk"]', '--idle-poll', '0'],
      ['--between-turns', '["uk"]', '--idle-timeout', 'x'],
      ['--between-turns', '["uk"]', '--between-turns-timeout', '0'],
      ['--between-turns', '["uk"]', '--between-turns-timeout', '-1'],
      ['--between-turns', '["uk"]', '--between-turns-timeout', 'x'],
    ];
    for (const extra of refused) {
      const err = await cli(c, [...base, ...extra]).then(() => null, (e) => e);
      assert.equal(err?.code, 2, extra.join(' '));
    }
    assert.equal(fs.existsSync(c.cards), false);
  });
});
