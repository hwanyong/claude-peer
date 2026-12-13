import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import {
  calculateUsageCostUsd,
  loadConfig,
  resolveModel,
  resolveSafePath,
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
});
