import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const EFFORT_LEVELS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);

export function normalizeEffort(val) {
  if (val === undefined || val === null || val === '' || val === 'off' || val === 'none' || val === 'default') {
    return null;
  }
  const lower = String(val).trim().toLowerCase();
  return EFFORT_LEVELS.includes(lower) ? lower : null;
}

export const MODEL_ALIASES = Object.freeze({
  fable: 'claude-fable-5-2',
  top: 'claude-fable-5-2',
  'model:top': 'claude-fable-5-2',
  'fable-5-2': 'claude-fable-5-2',
  'fable-5-1': 'claude-fable-5-1',
  'fable-5': 'claude-fable-5',
  'mythos-5-2': 'claude-mythos-5-2',
  'mythos-5-1': 'claude-mythos-5-1',
  'mythos-5': 'claude-mythos-5',
  opus: 'claude-opus-5-5',
  deep: 'claude-opus-5-5',
  'model:deep': 'claude-opus-5-5',
  'opus-5-5': 'claude-opus-5-5',
  'opus-5': 'claude-opus-5',
  'opus-4-8': 'claude-opus-4-8',
  'opus-4-7': 'claude-opus-4-7',
  'opus-4-6': 'claude-opus-4-6',
  'opus-4-5': 'claude-opus-4-5-20251101',
  sonnet: 'claude-sonnet-5-5',
  standard: 'claude-sonnet-5-5',
  'model:standard': 'claude-sonnet-5-5',
  'sonnet-5-5': 'claude-sonnet-5-5',
  'sonnet-5': 'claude-sonnet-5',
  'sonnet-4-6': 'claude-sonnet-4-6',
  haiku: 'claude-haiku-5-5',
  fast: 'claude-haiku-5-5',
  'model:fast': 'claude-haiku-5-5',
  'haiku-5-5': 'claude-haiku-5-5',
  'haiku-4-5': 'claude-haiku-4-5-20251001',
});

export const KNOWN_MODELS = Object.freeze([
  { id: 'claude-fable-5-2', tier: 'top', alias: 'fable', label: 'Claude Fable 5.2' },
  { id: 'claude-opus-5-5', tier: 'deep', alias: 'opus', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', tier: 'standard', alias: 'sonnet', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', tier: 'fast', alias: 'haiku', label: 'Claude Haiku 5.5' },
  { id: 'claude-fable-5-1', tier: 'top', alias: 'fable-5-1', label: 'Claude Fable 5.1' },
  { id: 'claude-fable-5', tier: 'top', alias: 'fable-5', label: 'Claude Fable 5' },
  { id: 'claude-opus-5', tier: 'deep', alias: 'opus-5', label: 'Claude Opus 5' },
  { id: 'claude-opus-4-8', tier: 'deep', alias: 'opus-4-8', label: 'Claude Opus 4.8' },
  { id: 'claude-opus-4-7', tier: 'deep', alias: 'opus-4-7', label: 'Claude Opus 4.7' },
  { id: 'claude-opus-4-6', tier: 'deep', alias: 'opus-4-6', label: 'Claude Opus 4.6' },
  { id: 'claude-opus-4-5-20251101', tier: 'deep', alias: 'opus-4-5', label: 'Claude Opus 4.5' },
  { id: 'claude-sonnet-5', tier: 'standard', alias: 'sonnet-5', label: 'Claude Sonnet 5' },
  { id: 'claude-sonnet-4-6', tier: 'standard', alias: 'sonnet-4-6', label: 'Claude Sonnet 4.6' },
  { id: 'claude-haiku-4-5-20251001', tier: 'fast', alias: 'haiku-4-5', label: 'Claude Haiku 4.5' },
]);

// Official Anthropic API pricing (USD per 1,000,000 tokens; 5-min ephemeral cache write)
export const MODEL_PRICING = Object.freeze({
  'claude-fable-5-2': Object.freeze({ input: 8.0, output: 40.0, cacheWrite: 10.0, cacheRead: 0.2 }),
  'claude-fable-5-1': Object.freeze({ input: 10.0, output: 50.0, cacheWrite: 12.5, cacheRead: 0.25 }),
  'claude-fable-5': Object.freeze({ input: 10.0, output: 50.0, cacheWrite: 12.5, cacheRead: 1.0 }),
  'claude-mythos-5-2': Object.freeze({ input: 8.0, output: 40.0, cacheWrite: 10.0, cacheRead: 0.2 }),
  'claude-mythos-5-1': Object.freeze({ input: 10.0, output: 50.0, cacheWrite: 12.5, cacheRead: 0.25 }),
  'claude-mythos-5': Object.freeze({ input: 10.0, output: 50.0, cacheWrite: 12.5, cacheRead: 1.0 }),
  'claude-opus-5-5': Object.freeze({ input: 4.0, output: 20.0, cacheWrite: 5.0, cacheRead: 0.2 }),
  'claude-opus-5': Object.freeze({ input: 5.0, output: 25.0, cacheWrite: 6.25, cacheRead: 0.5 }),
  'claude-opus-4-8': Object.freeze({ input: 5.0, output: 25.0, cacheWrite: 6.25, cacheRead: 0.5 }),
  'claude-opus-4-7': Object.freeze({ input: 5.0, output: 25.0, cacheWrite: 6.25, cacheRead: 0.5 }),
  'claude-opus-4-6': Object.freeze({ input: 5.0, output: 25.0, cacheWrite: 6.25, cacheRead: 0.5 }),
  'claude-opus-4-5-20251101': Object.freeze({ input: 5.0, output: 25.0, cacheWrite: 6.25, cacheRead: 0.5 }),
  'claude-opus-4-5': Object.freeze({ input: 5.0, output: 25.0, cacheWrite: 6.25, cacheRead: 0.5 }),
  'claude-sonnet-5-5': Object.freeze({ input: 2.0, output: 10.0, cacheWrite: 2.5, cacheRead: 0.1 }),
  'claude-sonnet-5': Object.freeze({ input: 2.0, output: 10.0, cacheWrite: 2.5, cacheRead: 0.2 }),
  'claude-sonnet-4-6': Object.freeze({ input: 3.0, output: 15.0, cacheWrite: 3.75, cacheRead: 0.3 }),
  'claude-haiku-5-5': Object.freeze({
    input: 0.1,
    output: 0.5,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    longContextThreshold: 100_000,
    longInput: 0.5,
    longOutput: 2.5,
    longCacheWrite: 0.625,
    longCacheRead: 0.05,
  }),
  'claude-haiku-4-5-20251001': Object.freeze({ input: 1.0, output: 5.0, cacheWrite: 1.25, cacheRead: 0.1 }),
  'claude-haiku-4-5': Object.freeze({ input: 1.0, output: 5.0, cacheWrite: 1.25, cacheRead: 0.1 }),
});

export const DEFAULT_PRICING = MODEL_PRICING['claude-sonnet-5-5'];

export function resolveModel(modelInput) {
  const raw = String(modelInput || '').trim();
  if (!raw) return MODEL_ALIASES.sonnet;
  const lower = raw.toLowerCase();
  return MODEL_ALIASES[lower] || raw;
}

export function getModelPricing(modelInput) {
  const resolved = resolveModel(modelInput);
  if (MODEL_PRICING[resolved]) return MODEL_PRICING[resolved];
  const lower = resolved.toLowerCase();
  if (lower.includes('fable') || lower.includes('mythos')) return MODEL_PRICING['claude-fable-5-2'];
  if (lower.includes('haiku-4-5')) return MODEL_PRICING['claude-haiku-4-5-20251001'];
  if (lower.includes('haiku')) return MODEL_PRICING['claude-haiku-5-5'];
  if (lower.includes('opus-5-5')) return MODEL_PRICING['claude-opus-5-5'];
  if (lower.includes('opus')) return MODEL_PRICING['claude-opus-5'];
  if (lower.includes('sonnet-4-6')) return MODEL_PRICING['claude-sonnet-4-6'];
  if (lower.includes('sonnet')) return MODEL_PRICING['claude-sonnet-5-5'];
  return DEFAULT_PRICING;
}

export function calculateUsageCostUsd(model, usage = {}) {
  if (!usage || typeof usage !== 'object') return 0;
  const pricing = getModelPricing(model);
  const input = Math.max(0, Number(usage.input_tokens || 0));
  const output = Math.max(0, Number(usage.output_tokens || 0));
  const cacheWrite = Math.max(0, Number(usage.cache_creation_input_tokens || 0));
  const cacheRead = Math.max(0, Number(usage.cache_read_input_tokens || 0));
  const totalPromptTokens = input + cacheWrite + cacheRead;
  const isLong =
    Number.isFinite(pricing.longContextThreshold) && totalPromptTokens > pricing.longContextThreshold;
  const inRate = isLong ? pricing.longInput : pricing.input;
  const outRate = isLong ? pricing.longOutput : pricing.output;
  const cwRate = isLong ? pricing.longCacheWrite : pricing.cacheWrite;
  const crRate = isLong ? pricing.longCacheRead : pricing.cacheRead;
  const usd =
    (input * inRate + output * outRate + cacheWrite * cwRate + cacheRead * crRate) / 1_000_000;
  return Number.isFinite(usd) ? usd : 0;
}

export function resolveKanbanCardProfile(cwd, cardId) {
  const match = /^k?(\d+)$/i.exec(String(cardId || '').trim());
  if (!match) return null;
  const num = match[1];
  const root = path.resolve(cwd || process.cwd());
  const kanbanDir = path.join(root, 'kanban');
  if (!fs.existsSync(kanbanDir)) return null;

  let cardFile = null;
  const scanDir = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        scanDir(full);
        if (cardFile) return;
      } else if (ent.isFile() && new RegExp(`-k${num}-.*\\.md$`, 'i').test(ent.name)) {
        cardFile = full;
        return;
      }
    }
  };
  try {
    scanDir(kanbanDir);
  } catch {
    return null;
  }
  if (!cardFile) return null;

  const content = fs.readFileSync(cardFile, 'utf8');
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!fmMatch) return null;
  const fm = fmMatch[1];
  const titleMatch = /^title:\s*(.+)$/m.exec(fm);
  const tagsMatch = /^tags:\s*\[([^\]]*)\]/m.exec(fm);
  const tags = tagsMatch
    ? tagsMatch[1]
        .split(',')
        .map((t) => t.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean)
    : [];

  let profiles = null;
  const profilesPath = path.join(root, '.uhd-kanban', 'profiles.json');
  try {
    if (fs.existsSync(profilesPath)) {
      profiles = JSON.parse(fs.readFileSync(profilesPath, 'utf8'));
    }
  } catch {
    profiles = null;
  }

  let profile = null;
  let effort = null;
  for (const tag of tags) {
    if (tag.startsWith('model:')) profile = tag.slice(6).trim();
    else if (tag.startsWith('effort:')) effort = normalizeEffort(tag.slice(7).trim());
  }

  let model = null;
  if (profile) {
    const entry = profiles?.models?.[profile];
    // A listed profile with neither agent nor cli (e.g. "user") picks no model.
    const mapped = entry ? entry.agent || entry.cli : profile;
    if (mapped) model = resolveModel(mapped);
  }

  return {
    cardId: `k${num}`,
    cardPath: cardFile,
    title: titleMatch ? titleMatch[1].trim() : null,
    profile,
    model,
    effort,
    tags,
  };
}

export function parseDotEnv(content) {
  const result = {};
  if (!content || typeof content !== 'string') return result;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const stripped = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = stripped.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = stripped.slice(0, eqIdx).trim();
    let val = stripped.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const commentIdx = val.indexOf(' #');
      if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
    }
    if (key) result[key] = val;
  }
  return result;
}

export function readDotEnvFile(cwd = process.cwd()) {
  try {
    const envPath = path.join(path.resolve(cwd), '.env');
    if (!fs.existsSync(envPath)) return {};
    return parseDotEnv(fs.readFileSync(envPath, 'utf8'));
  } catch {
    return {};
  }
}

export function readUserConfigFile(configPath = null, env = process.env) {
  const target =
    configPath ||
    env.CLAUDE_PEER_CONFIG ||
    path.join(os.homedir(), '.config', 'claude-peer', 'config.json');
  try {
    if (!fs.existsSync(target)) return {};
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

// Same rule as peer-bridge getConfig(): PBRIDGE_HOME is the only environment variable.
export function resolveBrokerSockPath({
  sockPath = null,
  homeDir = null,
  env = process.env,
  platform = process.platform,
} = {}) {
  if (sockPath) return String(sockPath);
  // peer-bridge hashes an explicit win32 home as given, without path.resolve.
  const resolvedHome =
    platform === 'win32' && homeDir
      ? String(homeDir)
      : path.resolve(homeDir || env.PBRIDGE_HOME || path.join(os.homedir(), '.peer-bridge'));
  if (platform === 'win32') {
    const hash = crypto
      .createHash('sha1')
      .update(resolvedHome.toLowerCase())
      .digest('hex')
      .slice(0, 12);
    return `\\\\.\\pipe\\peer-bridge-${hash}`;
  }
  return path.join(resolvedHome, 'broker.sock');
}

function parsePositiveNumber(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function parseBooleanSetting(val, fallback = false) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'boolean') return val;
  const lower = String(val).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
  if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  return fallback;
}

// Peer handles are "<runtime>:<name>" (e.g. "cc:lead"): a comma-separated string or an array.
export function parseHandleList(val) {
  if (val === undefined || val === null || val === '') return [];
  const items = Array.isArray(val) ? val : String(val).split(',');
  return [...new Set(items.map((h) => String(h).trim()).filter(Boolean))];
}

export function loadConfig(overrides = {}) {
  const env = overrides.env || process.env;
  const cwd = path.resolve(overrides.cwd || process.cwd());
  const dotEnv = overrides.dotEnv ?? readDotEnvFile(cwd);
  const userCfg = overrides.userConfig ?? readUserConfigFile(overrides.configPath || null, env);

  let apiKey = '';
  let keySource = 'missing';
  let isIsolatedKey = true;

  if (overrides.apiKey) {
    apiKey = String(overrides.apiKey).trim();
    keySource = 'override';
  } else if (env.CLAUDE_PEER_API_KEY) {
    apiKey = String(env.CLAUDE_PEER_API_KEY).trim();
    keySource = 'CLAUDE_PEER_API_KEY';
  } else if (dotEnv.CLAUDE_PEER_API_KEY) {
    apiKey = String(dotEnv.CLAUDE_PEER_API_KEY).trim();
    keySource = '.env (CLAUDE_PEER_API_KEY)';
  } else if (userCfg.apiKey) {
    apiKey = String(userCfg.apiKey).trim();
    keySource = 'config.json';
  } else if (env.ANTHROPIC_API_KEY) {
    apiKey = String(env.ANTHROPIC_API_KEY).trim();
    keySource = 'ANTHROPIC_API_KEY (fallback)';
    isIsolatedKey = false;
  } else if (dotEnv.ANTHROPIC_API_KEY) {
    apiKey = String(dotEnv.ANTHROPIC_API_KEY).trim();
    keySource = '.env (ANTHROPIC_API_KEY fallback)';
    isIsolatedKey = false;
  }

  const baseUrl = String(
    overrides.baseUrl ||
      env.CLAUDE_PEER_BASE_URL ||
      dotEnv.CLAUDE_PEER_BASE_URL ||
      userCfg.baseUrl ||
      env.ANTHROPIC_BASE_URL ||
      dotEnv.ANTHROPIC_BASE_URL ||
      'https://api.anthropic.com',
  ).trim();

  const kanbanInfo = overrides.kanbanCard ? resolveKanbanCardProfile(cwd, overrides.kanbanCard) : null;

  const model = resolveModel(
    overrides.model ||
      kanbanInfo?.model ||
      env.CLAUDE_PEER_MODEL ||
      dotEnv.CLAUDE_PEER_MODEL ||
      userCfg.model ||
      'sonnet',
  );

  const effort = normalizeEffort(
    overrides.effort !== undefined
      ? overrides.effort
      : kanbanInfo?.effort ??
          env.CLAUDE_PEER_EFFORT ??
          dotEnv.CLAUDE_PEER_EFFORT ??
          userCfg.effort ??
          null,
  );

  const maxBudgetUsd = parsePositiveNumber(
    overrides.maxBudgetUsd ??
      env.CLAUDE_PEER_MAX_BUDGET_USD ??
      dotEnv.CLAUDE_PEER_MAX_BUDGET_USD ??
      userCfg.maxBudgetUsd,
    0.5,
  );

  const maxTurns = Math.max(
    1,
    Math.floor(
      parsePositiveNumber(
        overrides.maxTurns ??
          env.CLAUDE_PEER_MAX_TURNS ??
          dotEnv.CLAUDE_PEER_MAX_TURNS ??
          userCfg.maxTurns,
        12,
      ),
    ),
  );

  const maxTokens = Math.max(
    64,
    Math.floor(
      parsePositiveNumber(
        overrides.maxTokens ??
          env.CLAUDE_PEER_MAX_TOKENS ??
          dotEnv.CLAUDE_PEER_MAX_TOKENS ??
          userCfg.maxTokens,
        16384,
      ),
    ),
  );

  const sockPath = resolveBrokerSockPath({
    sockPath: overrides.sockPath || userCfg.sockPath || null,
    homeDir: overrides.peerBridgeHome || null,
    env,
    platform: overrides.platform || process.platform,
  });

  return {
    apiKey,
    keySource,
    isIsolatedKey,
    baseUrl,
    model,
    effort,
    kanbanCard: kanbanInfo,
    maxBudgetUsd,
    maxTurns,
    maxTokens,
    cwd,
    sockPath,
    readOnly: Boolean(overrides.readOnly ?? userCfg.readOnly ?? false),
    // serve only: write tools stay off unless allowWrite is set (tui/ask use readOnly).
    allowWrite: parseBooleanSetting(
      overrides.allowWrite ??
        env.CLAUDE_PEER_ALLOW_WRITE ??
        dotEnv.CLAUDE_PEER_ALLOW_WRITE ??
        userCfg.allowWrite,
      false,
    ),
    acceptFrom: parseHandleList(
      overrides.acceptFrom ??
        env.CLAUDE_PEER_ACCEPT_FROM ??
        dotEnv.CLAUDE_PEER_ACCEPT_FROM ??
        userCfg.acceptFrom,
    ),
  };
}

export function maskApiKey(key) {
  const k = String(key || '').trim();
  if (!k) return '(not set)';
  const prefix = k.startsWith('sk-ant-') ? 'sk-ant-' : k.slice(0, Math.min(3, k.length));
  const tail = k.length > 12 ? k.slice(-4) : '';
  return `${prefix}***...${tail}`;
}

const ENV_PATCH_KEYS = Object.freeze({
  apiKey: 'CLAUDE_PEER_API_KEY',
  baseUrl: 'CLAUDE_PEER_BASE_URL',
  model: 'CLAUDE_PEER_MODEL',
  effort: 'CLAUDE_PEER_EFFORT',
  maxBudgetUsd: 'CLAUDE_PEER_MAX_BUDGET_USD',
  maxTurns: 'CLAUDE_PEER_MAX_TURNS',
  maxTokens: 'CLAUDE_PEER_MAX_TOKENS',
});

function formatEnvValue(val) {
  const str = String(val).replace(/[\r\n]+/g, '');
  if (/^[A-Za-z0-9_@%+=:,./-]*$/.test(str)) return str;
  const escaped = str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function saveEnvConfig(cwd = process.cwd(), patch = {}) {
  const envPath = path.join(path.resolve(cwd), '.env');
  const updates = new Map();
  for (const [field, envKey] of Object.entries(ENV_PATCH_KEYS)) {
    const v = patch?.[field] ?? patch?.[envKey];
    if (v === undefined || v === null) continue;
    updates.set(envKey, String(v));
  }
  let existing = '';
  try {
    if (fs.existsSync(envPath)) existing = fs.readFileSync(envPath, 'utf8');
  } catch {
    existing = '';
  }
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const lines = existing ? existing.split(/\r?\n/) : [];
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const done = new Set();
  const out = lines.map((line) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!m || !updates.has(m[1]) || line.trim().startsWith('#')) return line;
    if (done.has(m[1])) return line;
    done.add(m[1]);
    return `${m[1]}=${formatEnvValue(updates.get(m[1]))}`;
  });
  for (const [k, v] of updates) {
    if (!done.has(k)) out.push(`${k}=${formatEnvValue(v)}`);
  }
  fs.mkdirSync(path.dirname(envPath), { recursive: true });
  fs.writeFileSync(envPath, out.join(eol) + eol, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(envPath, 0o600);
  } catch {
    // best effort
  }
  return envPath;
}

export function saveUserConfig(patch = {}, configPath = null, env = process.env) {
  const target =
    configPath ||
    env?.CLAUDE_PEER_CONFIG ||
    path.join(os.homedir(), '.config', 'claude-peer', 'config.json');
  const merged = { ...readUserConfigFile(target, env) };
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === undefined) continue;
    merged[k] = v;
  }
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // best effort
  }
  fs.writeFileSync(target, `${JSON.stringify(merged, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // best effort
  }
  return target;
}
