import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { resolveProjectRoot } from '../src/conventions.mjs';

// The project a folder belongs to (src/conventions.mjs resolveProjectRoot): its auto memory folder
// follows the main repository of a worktree, never a forged .git file.
describe('context.mjs — trust and external imports', () => {
  let root;
  let home;

  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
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

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-peer-ctx-')));
    home = path.join(root, 'home');
    fs.mkdirSync(home, { recursive: true });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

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
