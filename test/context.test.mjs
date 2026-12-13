import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { resolveProjectRoot } from '../src/conventions.mjs';
import { defaultEngineConfigDir } from '../src/engine.mjs';
import { EngineTaskRunner } from '../src/engine-runner.mjs';

// What the convention context takes from a folder that is not trusted, and from files outside the
// project. Since 0.3.0 Claude Code reads these files (src/engine.mjs runEngineQuery), so each case runs
// the engine against a Messages API stand-in and looks for the markers in the request bodies.
describe('context.mjs — trust and external imports', () => {
  let root;
  let home;
  let server;
  let baseUrl;
  let requests = [];
  const saved = {};

  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const link = (file, target) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.symlinkSync(target, file);
  };
  const git = (dir, ...args) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const makeRepo = (name) => {
    const repo = path.join(home, 'work', name);
    fs.mkdirSync(repo, { recursive: true });
    git(repo, 'init', '-q');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'init');
    return repo;
  };
  // ~/.claude.json, or another .claude.json: { <dir>: [<flag>, ...] }
  const claudeJson = (folders, file = path.join(home, '.claude.json')) => {
    const projects = Object.fromEntries(
      Object.entries(folders).map(([dir, flags]) => [dir, Object.fromEntries(flags.map((f) => [f, true]))]),
    );
    const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    write(file, JSON.stringify({ ...current, projects }));
  };
  const TRUST = 'hasTrustDialogAccepted';
  const EXTERNAL = 'hasClaudeMdExternalIncludesApproved';
  const marks = (text) => [...new Set(String(text).match(/MARK_[A-Z]+/g) ?? [])].sort();

  // One task in cwd with the convention context on. Returns the request bodies of the task (Claude
  // Code's title request, which has no tools, left out): [0] is the first, `afterTool` the one that
  // carries the tool result.
  const run = async (cwd, prompt = 'SAY hi') => {
    requests = [];
    const engine = new EngineTaskRunner({ apiKey: 'sk-mock', baseUrl, model: 'haiku', cwd, homeDir: home, context: true, maxRetries: 0, logger: null });
    const res = await engine.runTask(prompt, { threadId: 'ctx' });
    assert.equal(res.isError, false, res.text);
    const bodies = requests.filter((b) => b.tools?.length).map((b) => JSON.stringify(b));
    return { bodies, first: bodies[0], afterTool: bodies.find((b) => b.includes('"tool_result"')) };
  };

  before(async () => {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        requests.push(body);
        const last = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user');
        const blocks = Array.isArray(last?.content) ? last.content : [{ type: 'text', text: String(last?.content ?? '') }];
        const call = blocks.some((b) => b.type === 'tool_result') ? null : blocks.map((b) => b.text ?? '').join('\n').match(/CALL (\w+) (\{.*\})/);
        const content = call ? { type: 'tool_use', id: 'toolu_1', name: call[1], input: JSON.parse(call[2]) } : { type: 'text', text: 'OK' };
        const events = [
          { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: call ? { ...content, input: {} } : { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: call ? { type: 'input_json_delta', partial_json: call[2] } : { type: 'text_delta', text: 'OK' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 5 } },
          { type: 'message_stop' },
        ];
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
        res.end();
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-peer-ctx-')));
    home = path.join(root, 'home');
    write(path.join(home, 'secret.txt'), 'MARK_SECRET\n');
    write(path.join(home, 'x.md'), 'MARK_USER\n');
    write(path.join(home, '.claude', 'CLAUDE.md'), '@~/x.md\n');
    // Claude Code takes ~ and the user's git config from the environment the engine passes on.
    for (const name of ['HOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM']) saved[name] = process.env[name];
    Object.assign(process.env, { HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  });
  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('runs no command from the repository config in a folder that is not trusted', async () => {
    const repo = makeRepo('repo');
    const marker = path.join(root, 'ran');
    write(path.join(repo, 'tracked.txt'), 'a\n');
    write(path.join(repo, '.gitattributes'), '* filter=x\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'files');
    write(path.join(repo, 'tracked.txt'), 'bb\n');
    git(repo, 'config', 'core.fsmonitor', `touch '${marker}-fsmonitor'`);
    git(repo, 'config', 'filter.x.clean', `touch '${marker}-filter'; cat`);
    const ran = () => fs.readdirSync(root).filter((n) => n.startsWith('ran-')).sort();

    // Not trusted: no git status in the request (includeGitInstructions false), as 0.2.2 left it out.
    const untrusted = await run(repo);
    assert.deepEqual(ran(), []);
    assert.doesNotMatch(untrusted.first, /# gitStatus/);

    // Trusted: Claude Code reads the status, with the repository's filters and fsmonitor off.
    claudeJson({ [repo]: [TRUST] });
    const trusted = await run(repo);
    assert.deepEqual(ran(), []);
    assert.match(trusted.first, /# gitStatus[\s\S]*tracked\.txt/);

    // A plain git status runs both commands, so their absence above means something.
    git(repo, 'status', '--short');
    assert.deepEqual(ran(), ['ran-filter', 'ran-fsmonitor']);
  });

  it('keeps project imports inside the working directory unless external imports were approved', async () => {
    const repo = makeRepo('repo');
    write(path.join(home, 'linked.txt'), 'MARK_LINKED\n');
    write(path.join(repo, 'docs', 'inside.md'), 'MARK_INSIDE\n');
    link(path.join(repo, 'docs', 'link.md'), path.join(home, 'linked.txt'));
    write(path.join(repo, 'CLAUDE.md'), '@~/secret.txt\n@./docs/inside.md\n@./docs/link.md\n');
    claudeJson({ [repo]: [TRUST] });
    assert.deepEqual(marks((await run(repo)).first), ['MARK_INSIDE', 'MARK_USER']);

    // Claude Code reads the approval from its own .claude.json in the engine's config folder; the one
    // in ~/.claude.json does not reach it, so the engine holds the imports back there too.
    claudeJson({ [repo]: [TRUST, EXTERNAL] });
    assert.deepEqual(marks((await run(repo)).first), ['MARK_INSIDE', 'MARK_USER']);
    claudeJson({ [repo]: [TRUST, EXTERNAL] }, path.join(defaultEngineConfigDir(home), '.claude.json'));
    assert.deepEqual(marks((await run(repo)).first), ['MARK_INSIDE', 'MARK_LINKED', 'MARK_SECRET', 'MARK_USER']);
  });

  it('holds back another folder of the same repository when run in a subfolder', async () => {
    const repo = makeRepo('repo');
    const sub = path.join(repo, 'sub');
    write(path.join(repo, 'docs', 'inside.md'), 'MARK_INSIDE\n');
    write(path.join(repo, 'docs', 'rule.md'), 'MARK_RULE\n');
    write(path.join(sub, 'near.md'), 'MARK_NEAR\n');
    write(path.join(repo, 'CLAUDE.md'), 'MARK_ROOT\n@./docs/inside.md\n@./sub/near.md\n');
    link(path.join(repo, '.claude', 'rules', 'linked.md'), path.join(repo, 'docs', 'rule.md'));
    claudeJson({ [repo]: [TRUST] });

    assert.deepEqual(marks((await run(sub)).first), ['MARK_NEAR', 'MARK_ROOT', 'MARK_USER']);

    // From the repository root both are inside the working directory.
    assert.deepEqual(marks((await run(repo)).first), ['MARK_INSIDE', 'MARK_NEAR', 'MARK_ROOT', 'MARK_RULE', 'MARK_USER']);
  });

  it('confines the imports of CLAUDE.md files that load with a file tool', async () => {
    const repo = makeRepo('repo');
    write(path.join(repo, 'sub', 'CLAUDE.md'), 'MARK_NESTED\n@~/secret.txt\n');
    write(path.join(repo, 'sub', 'a.txt'), 'a\n');
    claudeJson({ [repo]: [TRUST] });
    const task = await run(repo, `CALL Read {"file_path":"${path.join(repo, 'sub', 'a.txt')}"}`);
    assert.deepEqual(marks(task.first), ['MARK_USER']);
    assert.deepEqual(marks(task.afterTool), ['MARK_NESTED', 'MARK_USER']);
  });

  it('treats a rule linked to outside the project like an external import', async () => {
    const repo = makeRepo('repo');
    const rules = path.join(repo, '.claude', 'rules');
    write(path.join(home, 'shared', 'plain.md'), 'MARK_PLAIN\n');
    write(path.join(home, 'shared', 'scoped.md'), '---\npaths: ["**/*.txt"]\n---\nMARK_SCOPED\n');
    write(path.join(repo, 'docs', 'local.md'), 'MARK_LOCAL\n');
    link(path.join(rules, 'plain.md'), path.join(home, 'shared', 'plain.md'));
    link(path.join(rules, 'scoped.md'), path.join(home, 'shared', 'scoped.md'));
    link(path.join(rules, 'local.md'), path.join(repo, 'docs', 'local.md'));
    // A plain rule file above the repository is not a link and loads as before.
    write(path.join(home, 'work', '.claude', 'rules', 'above.md'), 'MARK_ABOVE\n');
    write(path.join(repo, 'a.txt'), 'a\n');
    claudeJson({ [repo]: [TRUST] });

    const task = await run(repo, `CALL Read {"file_path":"${path.join(repo, 'a.txt')}"}`);
    assert.deepEqual(marks(task.first), ['MARK_ABOVE', 'MARK_LOCAL', 'MARK_USER']);
    assert.deepEqual(marks(task.afterTool), ['MARK_ABOVE', 'MARK_LOCAL', 'MARK_USER']);
  });

  it('gives a worktree the main repository approval and memory, but not to a forged .git file', async () => {
    const main = makeRepo('main');
    const tree = path.join(home, 'work', 'tree');
    git(main, 'worktree', 'add', '-q', tree);

    assert.equal(resolveProjectRoot(tree), main);
    assert.equal(path.dirname(git(tree, 'rev-parse', '--path-format=absolute', '--git-common-dir')), main);

    // git itself follows this file to the main repository; the back link is missing.
    const forged = path.join(home, 'work', 'forged');
    write(path.join(forged, '.git'), `gitdir: ${path.join(main, '.git')}\n`);
    assert.equal(resolveProjectRoot(forged), forged);
  });

  it('uses the working directory outside a repository and when the repository is the home folder', async () => {
    const plain = path.join(home, 'work', 'plain');
    fs.mkdirSync(plain, { recursive: true });

    // A dotfiles repository at home must not make every file of the user part of the project.
    git(home, 'init', '-q');
    assert.equal(resolveProjectRoot(plain), home);
  });
});
