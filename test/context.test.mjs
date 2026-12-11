import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { buildContext, resolveProjectRoot } from '../src/context.mjs';

// What the context takes from a folder that is not trusted, and from files outside the project.
describe('context.mjs — trust and external imports', () => {
  let root;
  let home;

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
  // ~/.claude.json: { <dir>: [<flag>, ...] }
  const claudeJson = (folders) => {
    const projects = Object.fromEntries(
      Object.entries(folders).map(([dir, flags]) => [dir, Object.fromEntries(flags.map((f) => [f, true]))]),
    );
    write(path.join(home, '.claude.json'), JSON.stringify({ projects }));
  };
  const TRUST = 'hasTrustDialogAccepted';
  const EXTERNAL = 'hasClaudeMdExternalIncludesApproved';
  const build = (cwd) => buildContext({ cwd, homeDir: home, managedPath: null, runHooks: false });
  const marks = (text) => [...new Set(text.match(/MARK_[A-Z]+/g) ?? [])].sort();

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-peer-ctx-')));
    home = path.join(root, 'home');
    write(path.join(home, 'secret.txt'), 'MARK_SECRET\n');
    write(path.join(home, 'x.md'), 'MARK_USER\n');
    write(path.join(home, '.claude', 'CLAUDE.md'), '@~/x.md\n');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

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

    const untrusted = await build(repo);
    assert.deepEqual(ran(), []);
    assert.equal(untrusted.gitStatus, 'skipped (folder not trusted)');
    assert.doesNotMatch(untrusted.dynamic, /# gitStatus/);

    // The same repository once trusted: the markers appear, so their absence above means something.
    claudeJson({ [repo]: [TRUST] });
    const trusted = await build(repo);
    assert.deepEqual(ran(), ['ran-filter', 'ran-fsmonitor']);
    assert.equal(trusted.gitStatus, 'included');
    assert.match(trusted.dynamic, /# gitStatus\n[\s\S]*tracked\.txt/);
  });

  it('keeps project imports inside the working directory unless external imports were approved', async () => {
    const repo = makeRepo('repo');
    const sub = path.join(repo, 'sub');
    write(path.join(home, 'linked.txt'), 'MARK_LINKED\n');
    write(path.join(repo, 'docs', 'inside.md'), 'MARK_INSIDE\n');
    link(path.join(repo, 'docs', 'link.md'), path.join(home, 'linked.txt'));
    write(path.join(repo, 'CLAUDE.md'), '@~/secret.txt\n@./docs/inside.md\n@./docs/link.md\n');
    fs.mkdirSync(sub);
    claudeJson({ [repo]: [TRUST] });

    const ctx = await build(repo);
    assert.deepEqual(marks(ctx.stable), ['MARK_INSIDE', 'MARK_USER']);
    assert.deepEqual(
      ctx.skippedFiles.map((s) => s.path),
      [path.join(home, 'secret.txt'), path.join(repo, 'docs', 'link.md')],
    );
    assert.match(ctx.skippedFiles[1].reason, /resolves to .*linked\.txt, outside /);
    assert.doesNotMatch(JSON.stringify(ctx.skippedFiles), /MARK_/);

    // The approval is the main repository's, not the working directory's.
    claudeJson({ [repo]: [TRUST], [sub]: [EXTERNAL] });
    assert.deepEqual(marks((await build(sub)).stable), ['MARK_USER']);
    claudeJson({ [repo]: [TRUST, EXTERNAL] });
    const approved = await build(sub);
    assert.deepEqual(marks(approved.stable), ['MARK_INSIDE', 'MARK_LINKED', 'MARK_SECRET', 'MARK_USER']);
    assert.deepEqual(approved.skippedFiles, []);
  });

  it('holds back another folder of the same repository when run in a subfolder', async () => {
    const repo = makeRepo('repo');
    const sub = path.join(repo, 'sub');
    write(path.join(repo, 'docs', 'inside.md'), 'MARK_INSIDE\n');
    write(path.join(repo, 'docs', 'rule.md'), 'MARK_RULE\n');
    write(path.join(sub, 'near.md'), 'MARK_NEAR\n');
    write(path.join(repo, 'CLAUDE.md'), 'MARK_ROOT\n@./docs/inside.md\n@./sub/near.md\n');
    link(path.join(repo, '.claude', 'rules', 'linked.md'), path.join(repo, 'docs', 'rule.md'));

    const held = await build(sub);
    assert.deepEqual(marks(held.stable), ['MARK_NEAR', 'MARK_ROOT', 'MARK_USER']);
    assert.deepEqual(
      held.skippedFiles.map((s) => s.path),
      [path.join(repo, 'docs', 'inside.md'), path.join(repo, '.claude', 'rules', 'linked.md')],
    );

    // From the repository root both are inside the working directory.
    assert.deepEqual(marks((await build(repo)).stable), ['MARK_INSIDE', 'MARK_NEAR', 'MARK_ROOT', 'MARK_RULE', 'MARK_USER']);

    claudeJson({ [repo]: [EXTERNAL] });
    assert.deepEqual(marks((await build(sub)).stable), ['MARK_INSIDE', 'MARK_NEAR', 'MARK_ROOT', 'MARK_RULE', 'MARK_USER']);
  });

  it('confines the imports of CLAUDE.md files that load with a file tool', async () => {
    const repo = makeRepo('repo');
    write(path.join(repo, 'sub', 'CLAUDE.md'), 'MARK_NESTED\n@~/secret.txt\n');
    write(path.join(repo, 'sub', 'a.txt'), 'a\n');
    const ctx = await build(repo);
    const after = ctx.tools.afterFileTool(path.join(repo, 'sub', 'a.txt'));
    assert.deepEqual(marks(after), ['MARK_NESTED']);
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

    const held = await build(repo);
    assert.deepEqual(marks(held.stable), ['MARK_ABOVE', 'MARK_LOCAL', 'MARK_USER']);
    assert.deepEqual(held.skippedFiles.map((s) => path.basename(s.path)).sort(), ['plain.md', 'scoped.md']);
    assert.equal(held.tools.afterFileTool(path.join(repo, 'a.txt')), '');

    // Approved: the rule without paths loads; a linked rule with paths still does not.
    claudeJson({ [repo]: [EXTERNAL] });
    const approved = await build(repo);
    assert.deepEqual(marks(approved.stable), ['MARK_ABOVE', 'MARK_LOCAL', 'MARK_PLAIN', 'MARK_USER']);
    assert.equal(approved.tools.afterFileTool(path.join(repo, 'a.txt')), '');
  });

  it('gives a worktree the main repository approval and memory, but not to a forged .git file', async () => {
    const main = makeRepo('main');
    const tree = path.join(home, 'work', 'tree');
    git(main, 'worktree', 'add', '-q', tree);
    const memory = path.join(home, '.claude', 'projects', main.replace(/[^a-zA-Z0-9]/g, '-'), 'memory', 'MEMORY.md');
    write(memory, 'MARK_MEMORY\n');
    claudeJson({ [main]: [EXTERNAL] });

    write(path.join(tree, 'CLAUDE.md'), '@~/secret.txt\n');
    assert.equal(resolveProjectRoot(tree), main);
    assert.equal(path.dirname(git(tree, 'rev-parse', '--path-format=absolute', '--git-common-dir')), main);
    assert.deepEqual(marks((await build(tree)).stable), ['MARK_MEMORY', 'MARK_SECRET', 'MARK_USER']);

    // git itself follows this file to the main repository; the back link is missing.
    const forged = path.join(home, 'work', 'forged');
    write(path.join(forged, '.git'), `gitdir: ${path.join(main, '.git')}\n`);
    write(path.join(forged, 'CLAUDE.md'), '@~/secret.txt\n');
    assert.equal(resolveProjectRoot(forged), forged);
    assert.deepEqual(marks((await build(forged)).stable), ['MARK_USER']);

    // A .git file that borrows the real worktree's admin folder fails the back link too.
    write(path.join(forged, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'tree')}\n`);
    assert.deepEqual(marks((await build(forged)).stable), ['MARK_USER']);
  });

  it('uses the working directory outside a repository and when the repository is the home folder', async () => {
    const plain = path.join(home, 'work', 'plain');
    write(path.join(plain, 'CLAUDE.md'), '@~/secret.txt\n');
    assert.deepEqual(marks((await build(plain)).stable), ['MARK_USER']);
    claudeJson({ [plain]: [EXTERNAL] });
    assert.deepEqual(marks((await build(plain)).stable), ['MARK_SECRET', 'MARK_USER']);

    // A dotfiles repository at home must not make every file of the user part of the project.
    claudeJson({});
    git(home, 'init', '-q');
    assert.equal(resolveProjectRoot(plain), home);
    assert.deepEqual(marks((await build(plain)).stable), ['MARK_USER']);
  });
});
