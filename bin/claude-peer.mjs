#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  KNOWN_MODELS,
  PeerBridgeWorker,
  SessionHost,
  callBrokerRpc,
  checkBrokerProtocol,
  claudeExecutableVersion,
  connectSessionClient,
  createEngineRunner,
  defaultEngineConfigDir,
  finishReason,
  formatCacheHitRatio,
  formatPeekText,
  dropParentSessionEnv,
  getModelPricing,
  listActiveSessions,
  listModels,
  loadConfig,
  makeSessionId,
  peekSession,
  prepareEngineConfigDir,
  probeEngine,
  projectMemoryDir,
  resolveActiveSession,
  resolveBrokerSockPath,
  resolveClaudeExecutable,
  runInteractiveTui,
  runSessionNavigator,
  settingSourcesFor,
  summarizeUsage,
} from '../src/index.mjs';
import {
  RESUME_DEFAULT_PROMPT,
  applyEnvFile,
  BETWEEN_TURNS_TIMEOUT_DEFAULT_SEC,
  cardsDirWarning,
  IDLE_POLL_DEFAULT_SEC,
  IDLE_TIMEOUT_DEFAULT_SEC,
  launchCard,
  listCards,
  readEnvFile,
  resolveCardsDir,
  runCardWorker,
  stopCard,
} from '../src/card.mjs';
import { EVENTS, TURN_EVENTS, resultEvent } from '../src/events.mjs';

// The option of `card` that names the environment file (readEnvFile).
const ENV_JSON_FLAG = 'env-json';
const BOOLEAN_FLAGS = new Set([
  'help',
  'version',
  'read-only',
  'allow-write',
  'json',
  'probe-api',
  'no-bridge',
  'classic',
  'probe',
  'context',
  'no-context',
  'all',
]);
const VALUE_FLAGS = new Set([
  'name',
  'model',
  'effort',
  'cwd',
  'accept-from',
  'max-budget-usd',
  'max-turns',
  'max-threads',
  'max-queries',
  'query-idle',
  'max-tokens',
  'prompt-file',
  ENV_JSON_FLAG,
  'between-turns',
  'idle-poll',
  'idle-timeout',
  'between-turns-timeout',
  'resume',
  'base-url',
  'api-key',
  'sock',
  'origin',
  'output-format',
]);
const SELF_PATH = fileURLToPath(import.meta.url);

// peer-bridge protocol v1 metadata.open_command: a string of 1..4096 characters (trimmed) without control
// characters, which the user pastes into a shell. Returns null for a value the broker would drop.
function buildOpenCommand(sessionId) {
  const quotedPath = `'${SELF_PATH.replaceAll("'", "'\\''")}'`;
  const command = `node ${quotedPath} attach ${sessionId}`;
  if (command.length > 4096 || /[\x00-\x1f\x7f]/.test(command)) {
    process.stderr.write('[claude-peer] open_command not registered: it has a control character or exceeds 4096 characters.\n');
    return null;
  }
  return command;
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h' || token === '--help') {
      flags.help = true;
      continue;
    }
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eq = body.indexOf('=');
      if (eq !== -1) {
        const key = body.slice(0, eq);
        const val = body.slice(eq + 1);
        flags[key] = BOOLEAN_FLAGS.has(key) ? val !== 'false' && val !== '0' : val;
      } else if (BOOLEAN_FLAGS.has(body)) {
        flags[body] = true;
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[body] = next;
          i += 1;
        } else {
          flags[body] = true;
        }
      }
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

function printHelp() {
  process.stdout.write(`claude-peer — Claude Agent SDK agent for peer-bridge

Usage:
  claude-peer serve --name <role> [options]      Run as a peer-bridge worker (+ attachable session)
  claude-peer tui [--name <role>] [--no-bridge] [--classic]
                                                 Interactive TUI (registers on peer-bridge unless --no-bridge);
                                                 --classic runs the old full-screen TUI
  claude-peer attach [<name|session_id>] [--classic]
                                                 Attach a TUI to a running serve/tui/card session;
                                                 --classic runs the old full-screen TUI
  claude-peer peek <name|session_id> [--json]    Show a session's recent output (last turn, tools, permissions)
  claude-peer sessions [--json]                  List active local sessions
  claude-peer models [--probe] [--json]          List available models (+ pricing, optional live probe)
  claude-peer ask "<prompt>" [options]           One-shot prompt
  claude-peer doctor [--probe-api] [options]     Diagnose config, API key, Claude Code executable, engine
                                                 config folder and broker connectivity
  claude-peer card --name <k_id> --prompt-file <path> [--cwd <dir>] [--model <m>] [--effort <e>]
                   [--resume <id>] [--max-budget-usd <usd>] [--max-turns <n>] [--base-url <url>]
                   [--${ENV_JSON_FLAG} <path>] [--between-turns '<JSON argv>'] [--idle-poll <s>]
                   [--between-turns-timeout <s>] [--idle-timeout <s>] [--json]
                                                 Run a kanban card as a detached background session;
                                                 prints "<sessionId> <shortId>"
  claude-peer cards [--json] [--all]             List card sessions (--all: also ended ones)
  claude-peer stop <sessionId|shortId>           Stop a card session (SIGTERM, then state stopped; a running
                                                 --between-turns command gets SIGKILL after 5 s)

Options:
  --name <role>            Peer name registered as custom:<role> (required for serve)
  --model <alias|id>       Model alias (haiku | sonnet | opus | fable) or exact model ID
  --effort <level>         Reasoning effort level (e.g. low | medium | high)
  --cwd <dir>              Workspace root directory (default: current directory)
  --read-only              Disable Write, Edit, and Bash for every task (serve: the default)
  --allow-write            (serve, tui) Give Write, Edit, and Bash to peer tasks whose sender
                           is in --accept-from; other peer tasks stay read-only whatever the local setting is.
                           serve: also enables them for the local user and requires --accept-from
  --accept-from <handles>  (serve, tui) Accept peer messages only from these <runtime>:<name> handles,
                           comma-separated (e.g. cc:lead,custom:planner); empty accepts every peer,
                           and then every peer task is read-only
  --context                Read the convention context: ~/.claude CLAUDE.md, rules and skills, the project's
                           CLAUDE.md and settings (trusted folders), its auto memory (read-only) and git
                           status (default: off; card: always on)
  --no-context             Leave the convention context out (overrides CLAUDE_PEER_CONTEXT / config.json context)
  --max-budget-usd <usd>   Per-task USD budget cap (default: 0.50, card: 1.00 for the whole session; 0 disables cap)
  --max-turns <n>          Max turns per task (default: 12, card: 100 for the whole session)
  --max-threads <n>        (serve, tui) Threads whose SDK session the thread file keeps
                           (~/.claude-peer/threads/<name>.json); the least recently used is dropped (default: 256)
  --max-queries <n>        (serve, tui) SDK queries (one per thread, a \`claude\` child each) running at once; past it
                           the least recently used idle one is closed, or the task waits (default: 4)
  --query-idle <s>         (serve, tui) Seconds a thread's query stays open with nothing running; the next
                           prompt resumes its session (default: 300; 0 closes it when its turn ends)
  --prompt-file <path>     (card) File with the card prompt (optional with --resume)
  --${ENV_JSON_FLAG} <path>        (card) JSON object of environment variables for the session
                           (value null removes one); the file mode must be 0600 or stricter
  --between-turns <json>   (card) JSON array argv, e.g. '["uk","inbox","k50","--turn"]', run without a shell
                           in --cwd after each task: exit 0 with stdout gives the next prompt; exit 0 with
                           empty stdout makes the session idle and runs it again; exit 4 ends it (done);
                           any other exit fails it. Without it the session ends after its first task.
                           Not taken over by --resume
  --idle-poll <s>          (card) Seconds between runs of --between-turns while idle (default: ${IDLE_POLL_DEFAULT_SEC})
  --between-turns-timeout <s>
                           (card) Seconds one run of --between-turns may take, then SIGTERM, SIGKILL 5 s
                           later, and the session fails (default: ${BETWEEN_TURNS_TIMEOUT_DEFAULT_SEC})
  --idle-timeout <s>       (card) Seconds idle before the session ends as done / idle_timeout (default: ${IDLE_TIMEOUT_DEFAULT_SEC})
                           --idle-poll, --between-turns-timeout and --idle-timeout take a whole
                           number of seconds from 1 to ${MAX_FLAG_SECONDS}
  --resume <id>            (card) Continue a card session's transcript in a new session
  --all                    (cards) Also list sessions whose process has ended
  --max-tokens <n>         Max output tokens per API call
  --base-url <url>         Anthropic-compatible API base URL
  --sock <path>            peer-bridge broker socket path (default: sock_path of "pbridge daemon status --json")
  --origin <mode>          Peer origin: spawned (default) | attached
  --no-bridge              (tui) Do not register on peer-bridge; local-only mode
  --classic                (tui, attach) The old full-screen TUI (Settings form, /slash commands) instead of
                           the new conversation screen
  --probe                  (models) Run a tiny engine query with each model
  --probe-api              (doctor) Run a tiny engine query to verify the executable, API key and API
  --json                   Machine-readable JSON output (card: one line with sessionId, shortId,
                           statePath, transcriptPath)
  --output-format <fmt>    (ask) text (default) | json (same as --json) | stream-json: one event per
                           line (JSON Lines) as the turn runs; the last line is a result event
  -h, --help               Show this help
  --version                Print the claude-peer version
`);
}

function parseStrictNumberFlag(name, raw, { min = 0, integer = false } = {}) {
  if (raw === true || raw === '' || raw === null) {
    throw new CliUsageError(`Flag "--${name}" requires a numeric value.`);
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || (integer && !Number.isInteger(num))) {
    throw new CliUsageError(`Invalid value "${raw}" for "--${name}".`);
  }
  return num;
}

class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CliUsageError';
  }
}

function buildConfigOverrides(flags) {
  const overrides = {};
  if (typeof flags.cwd === 'string') overrides.cwd = flags.cwd;
  if (typeof flags.model === 'string') overrides.model = flags.model;
  if (typeof flags.effort === 'string') overrides.effort = flags.effort;
  if (typeof flags['base-url'] === 'string') overrides.baseUrl = flags['base-url'];
  if (typeof flags['api-key'] === 'string') overrides.apiKey = flags['api-key'];
  if (typeof flags.sock === 'string') overrides.sockPath = flags.sock;
  if (flags['read-only']) overrides.readOnly = true;
  if (flags['allow-write']) overrides.allowWrite = true;
  if (flags.context && flags['no-context']) {
    throw new CliUsageError('Use only one of --context and --no-context.');
  }
  if (flags.context) overrides.context = true;
  if (flags['no-context']) overrides.context = false;
  if (flags['accept-from'] === true) {
    throw new CliUsageError('Flag "--accept-from" requires a comma-separated list of handles.');
  }
  if (typeof flags['accept-from'] === 'string') overrides.acceptFrom = flags['accept-from'];
  if (flags['max-budget-usd'] !== undefined) {
    overrides.maxBudgetUsd = parseStrictNumberFlag('max-budget-usd', flags['max-budget-usd'], { min: 0 });
  }
  if (flags['max-turns'] !== undefined) {
    overrides.maxTurns = parseStrictNumberFlag('max-turns', flags['max-turns'], { min: 1, integer: true });
  }
  if (flags['max-threads'] !== undefined) {
    overrides.maxThreads = parseStrictNumberFlag('max-threads', flags['max-threads'], { min: 1, integer: true });
  }
  if (flags['max-queries'] !== undefined) {
    overrides.maxQueries = parseStrictNumberFlag('max-queries', flags['max-queries'], { min: 1, integer: true });
  }
  if (flags['query-idle'] !== undefined) {
    overrides.queryIdleSec = parseStrictNumberFlag('query-idle', flags['query-idle'], { min: 0, integer: true });
  }
  if (flags['max-tokens'] !== undefined) {
    overrides.maxTokens = parseStrictNumberFlag('max-tokens', flags['max-tokens'], { min: 64, integer: true });
  }
  return overrides;
}

// The engine of serve, tui and ask (src/engine-runner.mjs). name names the thread file of serve and
// tui (~/.claude-peer/threads/<name>.json); ask has none, so each ask starts a new SDK session.
// readOnly is the local user's setting. askAllowed lets the session turn on the ask mode: only tui has
// a local user to answer its permission requests (docs/04-improvement-plan.md E3).
function buildEngine(cfg, { name = null, readOnly = cfg.readOnly, askAllowed = false } = {}) {
  return createEngineRunner(cfg, { name, readOnly, askAllowed });
}

// The exit code of `ask` for each finish_reason (src/engine-runner.mjs finishReason), as
// docs/executor-contract.md lists them. 2 is a usage error, before any task.
const ASK_EXIT_CODES = Object.freeze({
  finished: 0,
  error: 1,
  budget: 3,
  turns: 4,
  rate_limited: 5,
  denied: 6,
  interrupted: 130,
});

async function runDoctor(flags) {
  const cfg = loadConfig(buildConfigOverrides(flags));
  let sockPath = null;
  let daemonReachable = false;
  let protocolVersion = null;
  let protocolOk = false;
  let daemonError = null;
  try {
    sockPath = resolveBrokerSockPath({ sockPath: cfg.sockPath });
    const pong = await callBrokerRpc('daemon.ping', {}, { sockPath, timeoutMs: 3000 });
    daemonReachable = true;
    protocolVersion = pong?.protocol_version ?? 0;
    checkBrokerProtocol(pong);
    protocolOk = true;
  } catch (err) {
    daemonError = err?.message || String(err);
  }

  // The Claude Code executable every query runs (src/engine.mjs resolveClaudeExecutable): a missing
  // one, or one that does not run, fails doctor, as every task would fail.
  const executable = resolveClaudeExecutable({ configured: cfg.claudeExecutable });
  const executableRun = claudeExecutableVersion(executable.path);
  const claudeCode = {
    path: executable.path,
    source: executable.source === 'configured' ? 'CLAUDE_PEER_CLAUDE_EXECUTABLE / config.json claudeExecutable' : executable.source,
    ok: executableRun.ok,
    version: executableRun.version,
    error: executableRun.error,
  };

  // The engine's config folder (CLAUDE_CONFIG_DIR of every query), prepared as the first task would
  // prepare it: links to the user's ~/.claude CLAUDE.md, rules and skills.
  const configDir = prepareEngineConfigDir({ dir: defaultEngineConfigDir() });
  const engineConfig = {
    dir: configDir.dir,
    linked: configDir.linked.map((name) => ({ name, target: fs.readlinkSync(path.join(configDir.dir, name)) })),
    missing: configDir.skipped,
    kept: configDir.kept,
  };

  // What a query in cfg.cwd reads of the conventions (src/engine.mjs openEngineQuery).
  const trusted = settingSourcesFor(cfg.cwd).includes('project');
  const context = {
    enabled: cfg.context,
    trusted_folder: trusted,
    setting_sources: cfg.context ? settingSourcesFor(cfg.cwd) : [],
    auto_memory: cfg.context ? projectMemoryDir(cfg.cwd) : null,
    // The project's AGENTS.md: who gives a task each file (src/engine.mjs inspectAgentsMd). Claude Code
    // is started without a prompt to say what it loaded.
    agents_md: await createEngineRunner(cfg).inspectAgentsMd(),
  };

  let apiProbe = null;
  if (flags['probe-api']) {
    if (!cfg.apiKey) apiProbe = { ok: false, error: 'Missing API key' };
    else {
      const probe = await probeEngine(cfg);
      apiProbe = { ok: probe.ok, model: probe.model, cost_usd: probe.costUsd, ...(probe.error ? { error: probe.error } : {}) };
    }
  }

  // A .env in the workspace is not read (it could carry another project's key, base URL or write settings).
  const cwdDotEnv = path.join(cfg.cwd, '.env');
  const ignoredDotEnv = cwdDotEnv !== cfg.dotEnvPath && fs.existsSync(cwdDotEnv) ? cwdDotEnv : null;
  const warnings = ignoredDotEnv
    ? [`${ignoredDotEnv} is not read. claude-peer reads only ${cfg.dotEnvPath}: move claude-peer settings there.`]
    : [];
  const cardsWarning = cardsDirWarning(resolveCardsDir());
  if (cardsWarning) warnings.push(cardsWarning);

  const report = {
    ok: Boolean(cfg.apiKey) && claudeCode.ok && protocolOk && (!apiProbe || apiProbe.ok),
    node_version: process.version,
    cwd: cfg.cwd,
    dotenv_path: cfg.dotEnvPath,
    dotenv_found: fs.existsSync(cfg.dotEnvPath),
    ignored_dotenv: ignoredDotEnv,
    model: cfg.model,
    effort: cfg.effort,
    base_url: cfg.baseUrl,
    api_key_configured: Boolean(cfg.apiKey),
    key_source: cfg.keySource,
    key_isolated: cfg.isIsolatedKey,
    sock_path: sockPath,
    sock_source: cfg.sockSource || 'pbridge daemon status --json',
    daemon_reachable: daemonReachable,
    protocol_version: protocolVersion,
    daemon_error: daemonError,
    max_budget_usd: cfg.maxBudgetUsd,
    max_turns: cfg.maxTurns,
    max_threads: cfg.maxThreads,
    max_queries: cfg.maxQueries,
    query_idle_sec: cfg.queryIdleSec,
    read_only: cfg.readOnly,
    allow_write: cfg.allowWrite,
    accept_from: cfg.acceptFrom,
    claude_code: claudeCode,
    engine_config: engineConfig,
    context,
    api_probe: apiProbe,
    warnings,
  };

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      [
        `Node:         ${report.node_version}`,
        `Workspace:    ${report.cwd}`,
        `Settings:     ${report.dotenv_path} (${report.dotenv_found ? 'found' : 'not found'})`,
        `Model:        ${report.model}`,
        `Base URL:     ${report.base_url}`,
        `API Key:      ${report.api_key_configured ? `OK (${report.key_source}, isolated=${report.key_isolated})` : 'MISSING (set CLAUDE_PEER_API_KEY)'}`,
        `peer-bridge:  ${protocolOk ? `OK (${report.sock_path}, protocol ${report.protocol_version}, path from ${report.sock_source})` : `${daemonReachable ? 'INCOMPATIBLE' : 'UNREACHABLE'} (${report.daemon_error})`}`,
        `Guardrails:   budget=$${report.max_budget_usd}/task, max_turns=${report.max_turns}, max_threads=${report.max_threads}, read_only=${report.read_only} (tui/ask), allow_write=${report.allow_write} (peer tasks)`,
        `Accept from:  ${formatAcceptFrom(report.accept_from)}`,
        `Claude Code:  ${claudeCode.ok ? `OK ${claudeCode.version}` : `FAILED (${claudeCode.error})`} (${claudeCode.path ?? 'not found'}, from ${claudeCode.source ?? 'the SDK platform package'})`,
        `Config dir:   ${engineConfig.dir}`,
        ...engineConfig.linked.map((l) => `  link:       ${l.name} -> ${l.target}`),
        ...(engineConfig.missing.length ? [`  no link:    ${engineConfig.missing.join(', ')} (not in ~/.claude)`] : []),
        ...(engineConfig.kept.length ? [`  not a link: ${engineConfig.kept.join(', ')} (left as they are)`] : []),
        `Context:      ${context.enabled ? 'on' : 'off'} (--context; trusted folder=${context.trusted_folder ? 'yes' : 'no'}, settingSources=${JSON.stringify(context.setting_sources)})`,
        `Auto memory:  ${!context.enabled ? 'off (context off)' : context.auto_memory ? `${context.auto_memory} (read-only)` : 'none (no memory folder for this project)'}`,
        ...formatAgentsMd(context.agents_md),
        ...warnings.map((w) => `Warning:      ${w}`),
        ...(apiProbe ? [`API Probe:    ${apiProbe.ok ? `OK ${apiProbe.model} ($${apiProbe.cost_usd.toFixed(6)})` : `FAILED (${apiProbe.error})`}`] : []),
      ].join('\n') + '\n',
    );
  }
  return report.ok ? 0 : 1;
}

// The AGENTS.md lines of doctor: one line per file with who adds it, or why none is added.
const AGENTS_MD_BY = Object.freeze({
  'claude-code': 'Claude Code loads it',
  'claude-peer': 'claude-peer adds it',
  unknown: 'not added: Claude Code did not answer and its AGENTS.md mod might load it',
  none: 'not added: folder not trusted',
});

function formatAgentsMd(agentsMd) {
  if (agentsMd.state === 'off') return ['AGENTS.md:    off (context off)'];
  if (!agentsMd.files.length) {
    if (agentsMd.state === 'untrusted') return ['AGENTS.md:    none (folder not trusted: none would be added)'];
    return [`AGENTS.md:    none${agentsMd.claudeMd ? ` (${agentsMd.claudeMd} is on the path, so Claude Code's AGENTS.md mod loads none)` : ''}`];
  }
  return agentsMd.files.map((f, i) => `${i ? '              ' : 'AGENTS.md:    '}${f.path} (${AGENTS_MD_BY[f.by]})`);
}

// The output format of `ask`: 'text', 'json' (--json) or 'stream-json'. Throws CliUsageError for an
// unknown one or for --json with another format.
const ASK_OUTPUT_FORMATS = Object.freeze(['text', 'json', 'stream-json']);
function askOutputFormat(flags) {
  const raw = flags['output-format'];
  if (raw === undefined) return flags.json ? 'json' : 'text';
  if (raw === true) throw new CliUsageError(`Flag "--output-format" requires a value (one of: ${ASK_OUTPUT_FORMATS.join(', ')}).`);
  if (!ASK_OUTPUT_FORMATS.includes(raw)) {
    throw new CliUsageError(`Invalid value "${raw}" for "--output-format" (one of: ${ASK_OUTPUT_FORMATS.join(', ')}).`);
  }
  if (flags.json && raw !== 'json') throw new CliUsageError('Use only one of --json and --output-format.');
  return raw;
}

// One line of `ask --output-format stream-json` (src/events.mjs).
function writeEventLine(evt) {
  process.stdout.write(`${JSON.stringify(evt)}\n`);
}

async function runAsk(positionals, flags) {
  const prompt = positionals.slice(1).join(' ').trim();
  if (!prompt) {
    process.stderr.write('Error: "ask" requires a prompt string.\n');
    return 2;
  }
  const format = askOutputFormat(flags);
  const stream = format === 'stream-json';
  const cfg = loadConfig(buildConfigOverrides(flags));
  if (!cfg.apiKey) {
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in the environment or in ~/.config/claude-peer/.env.\n');
    return 1;
  }
  const engine = buildEngine(cfg);
  // A Bash command the turn moved to the background (its timeout, 120 s by default) is waited for, and
  // the answer of the turn Claude Code runs when it ends follows the task's answer (card k76, user
  // decision A): printed as it comes, or with --json in the field background. stream-json writes the
  // events of every turn as they come and a result event after each turn.end: the task's turn gets
  // its result once runTask has resolved (its finish_reason is the one `ask` exits with), a background
  // turn right after its turn.end. A background turn starts only after the task's turn has ended.
  let answered = false;
  const background = [];
  let lastResultFinish = null;
  const writeResult = (turnEnd, finish) => {
    const evt = resultEvent(turnEnd, finish);
    lastResultFinish = evt.finish_reason;
    writeEventLine(evt);
  };
  const printBackground = (bg) => {
    const bgUsage = summarizeUsage(bg.usage);
    process.stdout.write(`${bg.text}\n`);
    process.stderr.write(
      `[claude-peer] background turns=${bg.turns} stop=${bg.stopReason} cost=$${bg.costUsd.toFixed(6)} cache=${formatCacheHitRatio(bgUsage.cache_hit_ratio)}\n`,
    );
  };
  engine.onEvent((evt) => {
    if (stream && TURN_EVENTS.has(evt.type)) writeEventLine(evt);
    if (evt.type !== EVENTS.TURN_END || evt.origin !== 'background') return;
    if (stream) writeResult(evt);
    const { type, ts, threadId, origin, protocol, finish_reason, ...bg } = evt;
    background.push(bg);
    if (answered && format == 'text') printBackground(bg);
  });
  // SIGINT or SIGTERM stops the turn (finish_reason interrupted); a second one exits at once. Before
  // a turn runs there is nothing to interrupt, so the query is closed. A signal while ask waits for a
  // background command or its turn also ends ask as interrupted (card k85): the exit code is 130 and,
  // for stream-json, the last line is a result with finish_reason interrupted.
  let signalled = false;
  const onSignal = async () => {
    if (signalled) process.exit(ASK_EXIT_CODES.interrupted);
    signalled = true;
    const { interrupted } = await engine.interrupt('default');
    if (!interrupted) await engine.abort();
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  const res = await engine.runTask(prompt, { threadId: 'default' });
  answered = true;
  let finish = signalled ? 'interrupted' : finishReason(res);
  if (stream) writeResult({ threadId: 'default', ...res }, finish);

  // A failed query (not a limit) ends as 0.2.2 ended when the API call threw: the error on stderr
  // and nothing on stdout.
  if (finish === 'error' || finish === 'rate_limited') {
    process.stderr.write(`${res.text}\n`);
    await engine.abort();
    return ASK_EXIT_CODES[finish];
  }
  if (format != 'json') {
    const mainUsage = summarizeUsage(res.usage);
    if (!stream) process.stdout.write(`${res.text}\n`);
    process.stderr.write(
      `[claude-peer] turns=${res.turns} stop=${res.stopReason} cost=$${res.costUsd.toFixed(6)} finish=${finish} denials=${res.denials} cache=${formatCacheHitRatio(mainUsage.cache_hit_ratio)}\n`,
    );
    // a background turn that ended before the answer was printed
    if (!stream) for (const bg of background) printBackground(bg);
  }
  if (finish === 'interrupted') await engine.abort();
  else await engine.close();
  if (signalled && finish !== 'interrupted') {
    // the signal came while ask waited for a background command or its turn, after the task's turn ended
    finish = 'interrupted';
    if (stream && lastResultFinish !== 'interrupted') {
      writeResult({ threadId: 'default', origin: 'background', text: 'Stopped: interrupted.', isError: true }, finish);
    }
  }
  if (format == 'json') {
    process.stdout.write(
      `${JSON.stringify({ ...res, finish_reason: finish, background, usage_total: engine.getUsageSummary() }, null, 2)}\n`,
    );
  }
  return ASK_EXIT_CODES[finish];
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

// --between-turns of `card`: a JSON array of strings, at least one. null when the flag is not given.
function parseBetweenTurns(raw) {
  if (raw === undefined) return null;
  let argv;
  try {
    argv = JSON.parse(String(raw));
  } catch {
    argv = null;
  }
  if (!Array.isArray(argv) || argv.length === 0 || argv.some((arg) => typeof arg !== 'string')) {
    throw new CliUsageError('Flag "--between-turns" requires a JSON array of strings with at least one element, e.g. \'["uk","inbox","k50","--turn"]\'.');
  }
  return argv;
}

// The largest whole number of seconds whose milliseconds setTimeout takes: it fires at once for a
// longer delay.
const MAX_FLAG_SECONDS = 2147483;

function parseSecondsFlag(flags, name, fallback) {
  const raw = flags[name];
  if (raw === undefined) return fallback;
  const value = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : 0;
  if (value < 1 || value > MAX_FLAG_SECONDS) {
    throw new CliUsageError(`--${name} must be an integer from 1 to ${MAX_FLAG_SECONDS} seconds`);
  }
  return value;
}

async function runCard(flags) {
  const name = typeof flags.name === 'string' ? flags.name.trim() : '';
  if (!name) throw new CliUsageError('"card" requires --name <k_id>.');
  const resume = typeof flags.resume === 'string' ? flags.resume.trim() : null;
  if (flags.resume !== undefined && !resume) throw new CliUsageError('Flag "--resume" requires a session id.');
  let prompt = '';
  if (typeof flags['prompt-file'] === 'string') {
    prompt = fs.readFileSync(flags['prompt-file'], 'utf8').trim();
  } else if (flags['prompt-file'] !== undefined) {
    throw new CliUsageError('Flag "--prompt-file" requires a path.');
  }
  if (!prompt && !resume) throw new CliUsageError('"card" requires --prompt-file <path> with a non-empty prompt.');
  const betweenTurns = parseBetweenTurns(flags['between-turns']);
  const idlePollSec = parseSecondsFlag(flags, 'idle-poll', IDLE_POLL_DEFAULT_SEC);
  const idleTimeoutSec = parseSecondsFlag(flags, 'idle-timeout', IDLE_TIMEOUT_DEFAULT_SEC);
  const betweenTurnsTimeoutSec = parseSecondsFlag(flags, 'between-turns-timeout', BETWEEN_TURNS_TIMEOUT_DEFAULT_SEC);

  // Read here, so the caller may remove the file once this command returns.
  let env = process.env;
  const envFile = flags[ENV_JSON_FLAG];
  if (typeof envFile === 'string') {
    try {
      env = applyEnvFile(env, readEnvFile(envFile));
    } catch (err) {
      throw new CliUsageError(`--${ENV_JSON_FLAG} ${err.message}`);
    }
  } else if (envFile !== undefined) {
    throw new CliUsageError(`Flag "--${ENV_JSON_FLAG}" requires a path.`);
  }

  const overrides = buildConfigOverrides(flags);
  if (overrides.maxBudgetUsd !== undefined) overrides.cardMaxBudgetUsd = overrides.maxBudgetUsd;
  if (overrides.maxTurns !== undefined) overrides.cardMaxTurns = overrides.maxTurns;
  const cfg = loadConfig({ ...overrides, env });
  if (!cfg.apiKey) {
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in the environment or in ~/.config/claude-peer/.env.\n');
    return 2;
  }
  const cardsWarning = cardsDirWarning(resolveCardsDir());
  if (cardsWarning) process.stderr.write(`Warning: ${cardsWarning}\n`);
  const launched = await launchCard({
    entryPath: SELF_PATH,
    name,
    prompt: prompt || RESUME_DEFAULT_PROMPT,
    cwd: cfg.cwd,
    cfg,
    resume,
    apiKeyOverride: overrides.apiKey || null,
    env,
    betweenTurns,
    idlePollSec,
    idleTimeoutSec,
    betweenTurnsTimeoutSec,
  });
  const { sessionId, shortId, statePath, transcriptPath } = launched;
  process.stdout.write(
    flags.json
      ? `${JSON.stringify({ sessionId, shortId, statePath, transcriptPath })}\n`
      : `${sessionId} ${shortId}\n`,
  );
  return 0;
}

// Internal: the detached process launchCard starts. The prompt arrives on stdin.
async function runCardWorkerCommand(positionals) {
  const sessionId = positionals[1];
  if (!sessionId) throw new CliUsageError('"card-worker" requires a session id.');
  const prompt = await readStdin();
  const cfg = loadConfig({});
  return runCardWorker({ sessionId, prompt, cfg });
}

async function runStop(positionals) {
  const id = positionals[1];
  if (!id) throw new CliUsageError('"stop" requires a card session id or short id.');
  const { state, wasRunning } = await stopCard({ id });
  process.stdout.write(
    wasRunning
      ? `stopped ${state.shortId} (${state.name})\n`
      : `${state.shortId} (${state.name}) was not running: state ${state.state}\n`,
  );
  return 0;
}

function runCards(flags) {
  const cards = listCards({ all: Boolean(flags.all) });
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(cards, null, 2)}\n`);
    return 0;
  }
  if (cards.length === 0) {
    process.stdout.write(`No ${flags.all ? '' : 'running '}card sessions in ${resolveCardsDir()}.\n`);
    return 0;
  }
  process.stdout.write(
    formatTable(
      ['SHORT_ID', 'NAME', 'STATE', 'EXIT', 'PID', 'COST', 'CWD'],
      cards.map((c) => [
        c.shortId,
        c.name,
        c.state,
        c.exitReason || '-',
        c.pid ?? '-',
        `$${Number(c.costUsd || 0).toFixed(4)}`,
        c.cwd,
      ]),
    ),
  );
  return 0;
}

function formatAcceptFrom(handles) {
  return handles.length > 0 ? handles.join(',') : '(any peer)';
}

async function runServe(flags) {
  const name = typeof flags.name === 'string' ? flags.name.trim() : '';
  if (!name) {
    process.stderr.write('Error: "serve" requires --name <role>.\n');
    return 2;
  }
  if (flags['read-only'] && flags['allow-write']) {
    throw new CliUsageError('"serve" accepts only one of --read-only and --allow-write.');
  }
  const cfg = loadConfig(buildConfigOverrides(flags));
  // serve's local user is read-only unless allowWrite is set (flag, CLAUDE_PEER_ALLOW_WRITE, or config.json allowWrite).
  // Peer tasks are decided per task by PeerBridgeWorker (allowWrite and acceptFrom), not by this setting.
  const readOnly = cfg.readOnly || !cfg.allowWrite;
  if (!readOnly && cfg.acceptFrom.length === 0) {
    throw new CliUsageError(
      '"serve" with write tools enabled requires --accept-from <handles> (or CLAUDE_PEER_ACCEPT_FROM / config.json acceptFrom): write access is given only to named peers.',
    );
  }
  if (!cfg.apiKey) {
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in the environment or in ~/.config/claude-peer/.env.\n');
    return 1;
  }
  const sockPath = resolveBrokerSockPath({ sockPath: cfg.sockPath });
  const sessionId = makeSessionId();
  const engine = buildEngine(cfg, { name, readOnly });

  let resolveExit;
  const exitPromise = new Promise((resolve) => {
    resolveExit = resolve;
  });

  const sessionHost = new SessionHost({ sessionId, name, kind: 'serve', engine, cwd: cfg.cwd });
  await sessionHost.start();
  const openCommand = buildOpenCommand(sessionHost.sessionId);

  let shuttingDown = false;
  const stopAll = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await worker.stop();
    } catch {
      // ignore
    }
    try {
      await sessionHost.stop();
    } catch {
      // ignore
    }
    // Every thread's query ends with its `claude` child.
    await engine.abort();
    resolveExit(exitCode);
  };

  const worker = new PeerBridgeWorker({
    name,
    engine,
    cwd: cfg.cwd,
    model: cfg.model,
    effort: cfg.effort,
    baseUrl: cfg.baseUrl,
    sockPath,
    origin: flags.origin === 'attached' ? 'attached' : 'spawned',
    sessionHost,
    openCommand,
    acceptFrom: cfg.acceptFrom,
    allowWrite: cfg.allowWrite,
    onShutdown: (reason) => {
      process.stderr.write(`[claude-peer] shutdown (${reason})\n`);
      stopAll(0);
    },
  });

  let reg;
  try {
    reg = await worker.start();
  } catch (err) {
    await sessionHost.stop().catch(() => {});
    throw err;
  }
  if (flags.json) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, peer_id: reg.peer_id, handle: reg.handle, session_id: sessionHost.sessionId, model: cfg.model, effort: cfg.effort, cwd: cfg.cwd, read_only: readOnly, allow_write: cfg.allowWrite, accept_from: cfg.acceptFrom, open_command: openCommand })}\n`,
    );
  } else {
    process.stdout.write(
      `[claude-peer] online as ${reg.handle} (peer_id=${reg.peer_id}, session=${sessionHost.sessionId}, model=${cfg.model}, effort=${cfg.effort ?? 'default'}, cwd=${cfg.cwd}, read_only=${readOnly}, allow_write=${cfg.allowWrite}, accept_from=${formatAcceptFrom(cfg.acceptFrom)})\n` +
        (openCommand ? `[claude-peer] attach with: ${openCommand}\n` : ''),
    );
  }

  const handleSignal = (sig) => {
    if (shuttingDown) {
      process.stderr.write(`[claude-peer] received second ${sig}, forcing exit.\n`);
      process.exit(130);
    }
    process.stderr.write(`[claude-peer] received ${sig}, closing ${reg.handle}...\n`);
    stopAll(0);
  };
  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));

  return exitPromise;
}

async function runTui(flags) {
  const cfg = loadConfig(buildConfigOverrides(flags));
  // Empty API key is allowed: `tui --classic` opens the Settings modal so the user can enter one, and the
  // conversation screen (src/chat-tui.mjs) says where to set it.
  const sessionId = makeSessionId();
  const name = typeof flags.name === 'string' && flags.name.trim() ? flags.name.trim() : 'tui';
  const engine = buildEngine(cfg, { name, askAllowed: true });
  const sessionHost = new SessionHost({ sessionId, name, kind: 'tui', engine, cwd: cfg.cwd });
  await sessionHost.start();

  let worker = null;
  let clientConn = null;
  if (!flags['no-bridge']) {
    if (cfg.allowWrite && cfg.acceptFrom.length === 0) {
      process.stderr.write(
        '[claude-peer] allowWrite is set but acceptFrom is empty: every peer task stays read-only. Name the peers with --accept-from.\n',
      );
    }
    let candidate = null;
    try {
      candidate = new PeerBridgeWorker({
        name,
        engine,
        cwd: cfg.cwd,
        model: cfg.model,
        effort: cfg.effort,
        baseUrl: cfg.baseUrl,
        sockPath: resolveBrokerSockPath({ sockPath: cfg.sockPath }),
        origin: flags.origin === 'attached' ? 'attached' : 'spawned',
        sessionHost,
        openCommand: buildOpenCommand(sessionHost.sessionId),
        acceptFrom: cfg.acceptFrom,
        allowWrite: cfg.allowWrite,
      });
      await candidate.start();
      worker = candidate;
    } catch (err) {
      await candidate?.stop({ skipBrokerClose: true }).catch(() => {});
      process.stderr.write(
        `[claude-peer] peer-bridge unavailable (${err?.message || err}); continuing in local-only mode.\n`,
      );
    }
  }

  try {
    // The new TUI (src/chat-tui.mjs + src/sessions-tui.mjs); --classic keeps the old TUI until P5 removes it.
    if (flags.classic) {
      clientConn = await connectSessionClient({ sockPath: sessionHost.sockPath });
      await runInteractiveTui({ clientConn });
    } else {
      await runSessionNavigator({
        initialTarget: { sockPath: sessionHost.sockPath, sessionId: sessionHost.sessionId },
        ownSessionId: sessionHost.sessionId,
      });
    }
  } finally {
    // Once the screen stopped, raw mode is off and Ctrl+C reaches the process as SIGINT: it would end the
    // process before the session socket is removed. It is ignored until then; during engine.abort below
    // it ends the process as before.
    const holdSigint = () => {};
    process.on('SIGINT', holdSigint);
    try {
      clientConn?.close();
    } catch {
      // ignore
    }
    if (worker) await worker.stop().catch(() => {});
    await sessionHost.stop().catch(() => {});
    process.off('SIGINT', holdSigint);
    await engine.abort();
  }
  return 0;
}

async function runAttach(positionals, flags) {
  const targetArg = positionals[1] || null;
  if (flags.classic) {
    const clientConn = await connectSessionClient({ target: targetArg });
    try {
      await runInteractiveTui({ clientConn });
    } finally {
      try {
        clientConn.close();
      } catch {
        // ignore
      }
    }
    return 0;
  }
  if (targetArg) {
    const target = resolveActiveSession(targetArg);
    await runSessionNavigator({ initialTarget: { sockPath: target.sockPath, sessionId: target.sessionId } });
    return 0;
  }
  const active = listActiveSessions();
  if (active.length === 1) {
    await runSessionNavigator({ initialTarget: { sockPath: active[0].sockPath, sessionId: active[0].sessionId } });
    return 0;
  }
  if (process.stdin.isTTY && process.stdout.isTTY) {
    await runSessionNavigator({ openListFirst: true });
    return 0;
  }
  resolveActiveSession(null);
  return 0;
}

async function runPeek(positionals, flags) {
  const targetArg = positionals[1] || null;
  if (!targetArg) throw new CliUsageError('"peek" requires a session name or id.');
  const data = await peekSession(targetArg);
  process.stdout.write(flags.json ? `${JSON.stringify(data, null, 2)}\n` : formatPeekText(data));
  return 0;
}

function formatTable(headers, rows) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)));
  const line = (cells) => cells.map((c, i) => String(c ?? '').padEnd(widths[i])).join('  ').trimEnd();
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n') + '\n';
}

function runSessions(flags) {
  const sessions = listActiveSessions();
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(sessions, null, 2)}\n`);
    return 0;
  }
  if (sessions.length === 0) {
    process.stdout.write('No active claude-peer sessions.\n');
    return 0;
  }
  process.stdout.write(
    formatTable(
      ['SESSION_ID', 'NAME', 'HANDLE', 'STATE', 'PID', 'CWD'],
      sessions.map((s) => [s.sessionId, s.name, s.handle || '-', s.state || '-', s.pid, s.cwd]),
    ),
  );
  return 0;
}

async function runModels(flags) {
  const cfg = loadConfig(buildConfigOverrides(flags));
  if (!cfg.apiKey) {
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in the environment or in ~/.config/claude-peer/.env.\n');
    return 1;
  }
  const res = await listModels({ apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, limit: 100 });
  const list = Array.isArray(res?.data) ? res.data : [];
  const models = [];
  for (const m of list) {
    const id = m.id;
    const known = KNOWN_MODELS.find((k) => k.id === id);
    const pricing = getModelPricing(id);
    const entry = {
      id,
      display_name: m.display_name || known?.label || id,
      alias: known?.alias || null,
      created_at: m.created_at || null,
      pricing: pricing ? { input: pricing.input, output: pricing.output } : null,
    };
    if (flags.probe) {
      const t0 = Date.now();
      const probe = await probeEngine(cfg, { model: id });
      entry.probe = { ok: probe.ok, latency_ms: Date.now() - t0, cost_usd: probe.costUsd, ...(probe.error ? { error: probe.error } : {}) };
    }
    models.push(entry);
  }

  if (flags.json) {
    process.stdout.write(`${JSON.stringify({ models }, null, 2)}\n`);
    return 0;
  }
  if (models.length === 0) {
    process.stdout.write('No models returned.\n');
    return 0;
  }
  const headers = ['MODEL', 'ALIAS', 'IN $/MTok', 'OUT $/MTok'];
  if (flags.probe) headers.push('PROBE');
  const rows = models.map((m) => {
    const row = [m.id, m.alias || '-', m.pricing ? m.pricing.input : '-', m.pricing ? m.pricing.output : '-'];
    if (flags.probe) row.push(m.probe.ok ? `OK ${m.probe.latency_ms}ms` : `FAIL: ${m.probe.error.slice(0, 60)}`);
    return row;
  });
  process.stdout.write(formatTable(headers, rows));
  return flags.probe && models.some((m) => !m.probe.ok) ? 1 : 0;
}

// Exits with code once what was written to stdout and stderr has left the process. A pipe is written
// asynchronously, so process.exit while the reader is slow cut the last lines of `ask --json` and
// `ask --output-format stream-json` (card k85). An empty write's callback runs after the writes before it.
async function exitAfterFlush(code) {
  await Promise.all([process.stdout, process.stderr].map((stream) => new Promise((resolve) => stream.write('', resolve))));
  process.exit(code);
}

async function main() {
  // Before any command: the engine's `claude` child, --between-turns and the card worker all start from this environment.
  dropParentSessionEnv();
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];
  const unknown = Object.keys(flags).find((key) => !BOOLEAN_FLAGS.has(key) && !VALUE_FLAGS.has(key));
  if (unknown !== undefined) {
    process.stderr.write(`Error: Unknown option "--${unknown}". Run "claude-peer --help".\n`);
    await exitAfterFlush(2);
  }
  if (flags.version) {
    const manifest = fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    process.stdout.write(`${JSON.parse(manifest).version}\n`);
    await exitAfterFlush(0);
  }
  if (flags.help || !cmd) {
    printHelp();
    await exitAfterFlush(0);
  }

  try {
    let code = 0;
    if (cmd === 'doctor') code = await runDoctor(flags);
    else if (cmd === 'ask') code = await runAsk(positionals, flags);
    else if (cmd === 'serve') code = await runServe(flags);
    else if (cmd === 'tui') code = await runTui(flags);
    else if (cmd === 'attach') code = await runAttach(positionals, flags);
    else if (cmd === 'peek') code = await runPeek(positionals, flags);
    else if (cmd === 'sessions') code = runSessions(flags);
    else if (cmd === 'models') code = await runModels(flags);
    else if (cmd === 'card') code = await runCard(flags);
    else if (cmd === 'card-worker') code = await runCardWorkerCommand(positionals);
    else if (cmd === 'stop') code = await runStop(positionals);
    else if (cmd === 'cards') code = runCards(flags);
    else {
      process.stderr.write(`Unknown command "${cmd}". Run "claude-peer --help".\n`);
      code = 2;
    }
    await exitAfterFlush(code);
  } catch (err) {
    process.stderr.write(`Error: ${err?.message || String(err)}\n`);
    await exitAfterFlush(err instanceof CliUsageError ? 2 : 1);
  }
}

main();
