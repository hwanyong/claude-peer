import { execFileSync } from 'node:child_process';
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
  'fable-5-2': 'claude-fable-5-2',
  'fable-5-1': 'claude-fable-5-1',
  'fable-5': 'claude-fable-5',
  'mythos-5-2': 'claude-mythos-5-2',
  'mythos-5-1': 'claude-mythos-5-1',
  'mythos-5': 'claude-mythos-5',
  opus: 'claude-opus-5-5',
  'opus-5-5': 'claude-opus-5-5',
  'opus-5': 'claude-opus-5',
  'opus-4-8': 'claude-opus-4-8',
  'opus-4-7': 'claude-opus-4-7',
  'opus-4-6': 'claude-opus-4-6',
  'opus-4-5': 'claude-opus-4-5-20251101',
  sonnet: 'claude-sonnet-5-5',
  'sonnet-5-5': 'claude-sonnet-5-5',
  'sonnet-5': 'claude-sonnet-5',
  'sonnet-4-6': 'claude-sonnet-4-6',
  haiku: 'claude-haiku-5-5',
  'haiku-5-5': 'claude-haiku-5-5',
  'haiku-4-5': 'claude-haiku-4-5-20251001',
});

export const KNOWN_MODELS = Object.freeze([
  { id: 'claude-fable-5-2', alias: 'fable', label: 'Claude Fable 5.2' },
  { id: 'claude-opus-5-5', alias: 'opus', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', alias: 'sonnet', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', alias: 'haiku', label: 'Claude Haiku 5.5' },
  { id: 'claude-fable-5-1', alias: 'fable-5-1', label: 'Claude Fable 5.1' },
  { id: 'claude-fable-5', alias: 'fable-5', label: 'Claude Fable 5' },
  { id: 'claude-opus-5', alias: 'opus-5', label: 'Claude Opus 5' },
  { id: 'claude-opus-4-8', alias: 'opus-4-8', label: 'Claude Opus 4.8' },
  { id: 'claude-opus-4-7', alias: 'opus-4-7', label: 'Claude Opus 4.7' },
  { id: 'claude-opus-4-6', alias: 'opus-4-6', label: 'Claude Opus 4.6' },
  { id: 'claude-opus-4-5-20251101', alias: 'opus-4-5', label: 'Claude Opus 4.5' },
  { id: 'claude-sonnet-5', alias: 'sonnet-5', label: 'Claude Sonnet 5' },
  { id: 'claude-sonnet-4-6', alias: 'sonnet-4-6', label: 'Claude Sonnet 4.6' },
  { id: 'claude-haiku-4-5-20251001', alias: 'haiku-4-5', label: 'Claude Haiku 4.5' },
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

function expandModelAlias(modelInput) {
  const raw = String(modelInput || '').trim();
  if (!raw) return MODEL_ALIASES.sonnet;
  return MODEL_ALIASES[raw.toLowerCase()] || raw;
}

// A name that is not an alias is passed on as a model ID. Model IDs carry a hyphen or a digit, so a
// bare word is rejected here instead of failing at the API.
export function resolveModel(modelInput) {
  const model = expandModelAlias(modelInput);
  if (!/[-0-9]/.test(model)) {
    throw new Error(`Unknown model "${model}". Use an alias (fable, opus, sonnet, haiku) or a full model ID.`);
  }
  return model;
}

export function getModelPricing(modelInput) {
  const resolved = expandModelAlias(modelInput);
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

// User settings live in one folder: config.json and .env side by side.
// CLAUDE_PEER_CONFIG moves both; the working directory never supplies settings.
export function userConfigPath(configPath = null, env = process.env) {
  return path.resolve(
    configPath || env?.CLAUDE_PEER_CONFIG || path.join(os.homedir(), '.config', 'claude-peer', 'config.json'),
  );
}

export function userDotEnvPath(configPath = null, env = process.env) {
  return path.join(path.dirname(userConfigPath(configPath, env)), '.env');
}

export function readDotEnvFile(envPath = userDotEnvPath()) {
  try {
    if (!fs.existsSync(envPath)) return {};
    return parseDotEnv(fs.readFileSync(envPath, 'utf8'));
  } catch {
    return {};
  }
}

export function readUserConfigFile(configPath = null, env = process.env) {
  const target = userConfigPath(configPath, env);
  try {
    if (!fs.existsSync(target)) return {};
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

// An explicit socket path (--sock, config.json sockPath) wins. Otherwise peer-bridge is asked for it:
// where the broker listens is peer-bridge's rule, read only through its CLI.
export function resolveBrokerSockPath({ sockPath = null, env = process.env } = {}) {
  if (sockPath) return String(sockPath);
  const hint = 'Pass --sock <path> or set sockPath in config.json.';
  const command = 'pbridge daemon status --json';
  let stdout;
  let failure = null;
  try {
    stdout = execFileSync('pbridge', ['daemon', 'status', '--json'], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    });
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(`Cannot find the broker socket: "pbridge" is not on PATH. ${hint}`);
    }
    // pbridge exits 1 for a stopped broker and still prints the JSON, so stdout decides.
    stdout = err.stdout;
    failure = String(err.stderr || '').trim().split('\n')[0] || err.message;
  }
  let status = null;
  try {
    status = JSON.parse(stdout);
  } catch {
    throw new Error(
      `Cannot find the broker socket: "${command}" did not print JSON${failure ? ` (${failure})` : ''}. ${hint}`,
    );
  }
  if (typeof status?.sock_path !== 'string' || !status.sock_path) {
    throw new Error(`Cannot find the broker socket: "${command}" printed no sock_path. ${hint}`);
  }
  return status.sock_path;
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

// Limits of one card session (claude-peer card) when no setting is given (user decision 2026-12-09: $1 a card).
export const CARD_DEFAULTS = Object.freeze({ maxBudgetUsd: 1, maxTurns: 100 });

// Network limits of the engine's `claude` child (src/engine-runner.mjs puts them in its env as
// CLAUDE_STREAM_IDLE_TIMEOUT_MS, API_TIMEOUT_MS and CLAUDE_CODE_MAX_RETRIES). Measured with Claude Code
// 2.1.341 (docs/03-agent-sdk-migration.md 2.4, item 3, and the P2 section): with its own defaults
// (300000 ms idle, 10 retries) one request to a server that never answered waited about 360 s before
// its retry, so a 1-minute outage held a task for 361 s, and a dead server would hold it for about
// 11 such waits. 60000 ms is three times the 20000 ms that measured a 1-minute outage at 64.8 s, and
// 6 retries keep a refused connection retrying for about half a minute of back-off.
export const ENGINE_NETWORK_DEFAULTS = Object.freeze({ streamIdleTimeoutMs: 60_000, apiTimeoutMs: 60_000, maxRetries: 6 });

// Threads whose SDK session one serve or tui keeps in its thread file (--max-threads, src/engine-runner.mjs
// ThreadSessionStore), the least recently used dropped first. The same number as the peer_send threads
// awaiting a reply (src/bridge.mjs REPLY_THREADS_LIMIT): a reply that comes back runs in the asking
// thread, so that thread's session should still be known then (docs/03-agent-sdk-migration.md 2.6).
export const DEFAULT_MAX_THREADS = 256;

// SDK queries one serve or tui keeps running at once, one per thread (--max-queries, src/engine-runner.mjs
// EngineTaskRunner). Each holds a `claude` child of 176 to 187 MB (docs/03-agent-sdk-migration.md 2), so 4
// is about 750 MB. A thread that needs a query past it closes the least recently used idle query, or,
// with none idle, waits for one (card k76). Not the same number as --max-threads, which counts the
// threads of the thread file.
export const DEFAULT_MAX_QUERIES = 4;

// Seconds a thread's query stays open with no turn and no background command running before its input
// is closed (--query-idle). The next input resumes the thread's SDK session. Measured with SDK 0.3.341
// (docs/04-improvement-plan.md 3): an idle query's child held 148 MB after 1 minute and 153 MB after 5,
// the next turn of the same query took 655 ms to its first byte, a resumed one 868 to 971 ms. A query
// kept longer saves about 0.3 s a turn for about 150 MB; 300 s keeps it through a conversation's pauses.
// 0 closes it as soon as its turn ends, as before card k76.
export const DEFAULT_QUERY_IDLE_SEC = 300;

export function loadConfig(overrides = {}) {
  const env = overrides.env || process.env;
  const cwd = path.resolve(overrides.cwd || process.cwd());
  const dotEnvPath = userDotEnvPath(overrides.configPath || null, env);
  const dotEnv = overrides.dotEnv ?? readDotEnvFile(dotEnvPath);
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
    keySource = 'user .env (CLAUDE_PEER_API_KEY)';
  } else if (userCfg.apiKey) {
    apiKey = String(userCfg.apiKey).trim();
    keySource = 'config.json';
  } else if (env.ANTHROPIC_API_KEY) {
    apiKey = String(env.ANTHROPIC_API_KEY).trim();
    keySource = 'ANTHROPIC_API_KEY (fallback)';
    isIsolatedKey = false;
  } else if (dotEnv.ANTHROPIC_API_KEY) {
    apiKey = String(dotEnv.ANTHROPIC_API_KEY).trim();
    keySource = 'user .env (ANTHROPIC_API_KEY fallback)';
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

  const model = resolveModel(
    overrides.model ||
      env.CLAUDE_PEER_MODEL ||
      dotEnv.CLAUDE_PEER_MODEL ||
      userCfg.model ||
      'sonnet',
  );

  const effort = normalizeEffort(
    overrides.effort !== undefined
      ? overrides.effort
      : env.CLAUDE_PEER_EFFORT ??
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

  const maxThreads = Math.max(
    1,
    Math.floor(
      parsePositiveNumber(
        overrides.maxThreads ??
          env.CLAUDE_PEER_MAX_THREADS ??
          dotEnv.CLAUDE_PEER_MAX_THREADS ??
          userCfg.maxThreads,
        DEFAULT_MAX_THREADS,
      ),
    ),
  );

  const maxQueries = Math.max(
    1,
    Math.floor(
      parsePositiveNumber(
        overrides.maxQueries ?? env.CLAUDE_PEER_MAX_QUERIES ?? dotEnv.CLAUDE_PEER_MAX_QUERIES ?? userCfg.maxQueries,
        DEFAULT_MAX_QUERIES,
      ),
    ),
  );
  const queryIdleSec = parsePositiveNumber(
    overrides.queryIdleSec ?? env.CLAUDE_PEER_QUERY_IDLE_SEC ?? dotEnv.CLAUDE_PEER_QUERY_IDLE_SEC ?? userCfg.queryIdleSec,
    DEFAULT_QUERY_IDLE_SEC,
  );

  // The Claude Code executable the engine runs instead of the SDK's own (src/engine.mjs
  // resolveClaudeExecutable), such as one on a local disk when node_modules is on a network share.
  const claudeExecutable =
    String(
      overrides.claudeExecutable ??
        env.CLAUDE_PEER_CLAUDE_EXECUTABLE ??
        dotEnv.CLAUDE_PEER_CLAUDE_EXECUTABLE ??
        userCfg.claudeExecutable ??
        '',
    ).trim() || null;

  // Card mode (claude-peer card) has its own limits: a kanban card is a whole task, and the
  // per-task limits above are sized for ask and peer tasks.
  const cardMaxBudgetUsd = parsePositiveNumber(
    overrides.cardMaxBudgetUsd ??
      env.CLAUDE_PEER_CARD_MAX_BUDGET_USD ??
      dotEnv.CLAUDE_PEER_CARD_MAX_BUDGET_USD ??
      userCfg.cardMaxBudgetUsd,
    CARD_DEFAULTS.maxBudgetUsd,
  );

  const cardMaxTurns = Math.max(
    1,
    Math.floor(
      parsePositiveNumber(
        overrides.cardMaxTurns ??
          env.CLAUDE_PEER_CARD_MAX_TURNS ??
          dotEnv.CLAUDE_PEER_CARD_MAX_TURNS ??
          userCfg.cardMaxTurns,
        CARD_DEFAULTS.maxTurns,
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

  const streamIdleTimeoutMs = Math.floor(
    parsePositiveNumber(
      overrides.streamIdleTimeoutMs ??
        env.CLAUDE_PEER_STREAM_IDLE_TIMEOUT_MS ??
        dotEnv.CLAUDE_PEER_STREAM_IDLE_TIMEOUT_MS ??
        userCfg.streamIdleTimeoutMs,
      ENGINE_NETWORK_DEFAULTS.streamIdleTimeoutMs,
    ),
  );
  const apiTimeoutMs = Math.floor(
    parsePositiveNumber(
      overrides.apiTimeoutMs ?? env.CLAUDE_PEER_API_TIMEOUT_MS ?? dotEnv.CLAUDE_PEER_API_TIMEOUT_MS ?? userCfg.apiTimeoutMs,
      ENGINE_NETWORK_DEFAULTS.apiTimeoutMs,
    ),
  );
  const maxRetries = Math.floor(
    parsePositiveNumber(
      overrides.maxRetries ?? env.CLAUDE_PEER_MAX_RETRIES ?? dotEnv.CLAUDE_PEER_MAX_RETRIES ?? userCfg.maxRetries,
      ENGINE_NETWORK_DEFAULTS.maxRetries,
    ),
  );

  // Only an explicit path is set here: ask, card and models need no broker, so loadConfig does not run
  // pbridge. Commands that connect pass this to resolveBrokerSockPath().
  const sockPath = overrides.sockPath || userCfg.sockPath || null;
  const sockSource = overrides.sockPath ? '--sock' : userCfg.sockPath ? 'config.json' : null;

  return {
    apiKey,
    keySource,
    isIsolatedKey,
    baseUrl,
    model,
    effort,
    maxBudgetUsd,
    maxTurns,
    maxThreads,
    maxQueries,
    queryIdleSec,
    claudeExecutable,
    cardMaxBudgetUsd,
    cardMaxTurns,
    maxTokens,
    streamIdleTimeoutMs,
    apiTimeoutMs,
    maxRetries,
    cwd,
    dotEnvPath,
    sockPath,
    sockSource,
    readOnly: Boolean(overrides.readOnly ?? userCfg.readOnly ?? false),
    // Convention context (src/engine.mjs openEngineQuery context): off by default for ask, serve and tui.
    context: parseBooleanSetting(
      overrides.context ?? env.CLAUDE_PEER_CONTEXT ?? dotEnv.CLAUDE_PEER_CONTEXT ?? userCfg.context,
      false,
    ),
    // Peer tasks (serve, tui) get write tools only with allowWrite and a sender in acceptFrom;
    // serve's local user is also read-only without allowWrite. tui/ask local-user writes follow readOnly.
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

export function saveEnvConfig(patch = {}, envPath = userDotEnvPath()) {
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
  makeUserConfigDir(path.dirname(envPath));
  fs.writeFileSync(envPath, out.join(eol) + eol, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(envPath, 0o600);
  } catch {
    // best effort
  }
  return envPath;
}

function makeUserConfigDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // best effort
  }
}

export function saveUserConfig(patch = {}, configPath = null, env = process.env) {
  const target = userConfigPath(configPath, env);
  const merged = { ...readUserConfigFile(target, env) };
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === undefined) continue;
    merged[k] = v;
  }
  makeUserConfigDir(path.dirname(target));
  fs.writeFileSync(target, `${JSON.stringify(merged, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // best effort
  }
  return target;
}
