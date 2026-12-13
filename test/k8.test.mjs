import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  loadConfig,
  maskApiKey,
  saveEnvConfig,
  saveUserConfig,
} from '../src/index.mjs';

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
});
