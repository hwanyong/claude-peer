#!/usr/bin/env node
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  AnthropicClient,
  ClaudePeerAgent,
  KNOWN_MODELS,
  PeerBridgeWorker,
  SessionHost,
  callBrokerRpc,
  connectSessionClient,
  createToolset,
  getModelPricing,
  listActiveSessions,
  loadConfig,
  runInteractiveTui,
} from '../src/index.mjs';

const BOOLEAN_FLAGS = new Set(['help', 'read-only', 'allow-write', 'json', 'probe-api', 'no-bridge', 'probe']);
const SELF_PATH = fileURLToPath(import.meta.url);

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
  process.stdout.write(`claude-peer — Zero-dependency Anthropic API agent for peer-bridge

Usage:
  claude-peer serve --name <role> [options]      Run as a peer-bridge worker (+ attachable session)
  claude-peer tui [--name <role>] [--no-bridge]  Interactive TUI (registers on peer-bridge unless --no-bridge)
  claude-peer attach [<name|session_id>]         Attach a TUI to a running serve/tui session
  claude-peer sessions [--json]                  List active local sessions
  claude-peer models [--probe] [--json]          List available models (+ pricing, optional live probe)
  claude-peer ask "<prompt>" [options]           One-shot prompt
  claude-peer doctor [--probe-api] [options]     Diagnose config, API key, and broker connectivity

Options:
  --name <role>            Peer name registered as custom:<role> (required for serve)
  --card <k_id>            Kanban card profile to apply (e.g. model/effort defaults)
  --model <alias|id>       Model alias (haiku | sonnet | opus | fable) or exact model ID
  --effort <level>         Reasoning effort level (e.g. low | medium | high)
  --cwd <dir>              Workspace root directory (default: current directory)
  --read-only              Disable write_file, edit_file, and run_command tools (serve: already the default)
  --allow-write            (serve) Enable write_file, edit_file, and run_command; requires --accept-from
  --accept-from <handles>  (serve, tui) Accept peer messages only from these <runtime>:<name> handles,
                           comma-separated (e.g. cc:lead,custom:planner); empty accepts every peer
  --max-budget-usd <usd>   Per-task USD budget cap (default: 0.50; 0 disables cap)
  --max-turns <n>          Max ReAct tool turns per task (default: 12)
  --max-tokens <n>         Max output tokens per API call
  --base-url <url>         Anthropic-compatible API base URL
  --sock <path>            Explicit peer-bridge broker socket path
  --origin <mode>          Peer origin: spawned (default) | attached
  --no-bridge              (tui) Do not register on peer-bridge; local-only mode
  --probe                  (models) Send a tiny test request to each model
  --thread <id>            Thread ID for ask (default: default)
  --probe-api              (doctor) Send a tiny test request to verify API key
  --json                   Machine-readable JSON output
  -h, --help               Show this help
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
  if (typeof flags.card === 'string') overrides.kanbanCard = flags.card;
  if (typeof flags.model === 'string') overrides.model = flags.model;
  if (typeof flags.effort === 'string') overrides.effort = flags.effort;
  if (typeof flags['base-url'] === 'string') overrides.baseUrl = flags['base-url'];
  if (typeof flags['api-key'] === 'string') overrides.apiKey = flags['api-key'];
  if (typeof flags.sock === 'string') overrides.sockPath = flags.sock;
  if (flags['read-only']) overrides.readOnly = true;
  if (flags['allow-write']) overrides.allowWrite = true;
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
  if (flags['max-tokens'] !== undefined) {
    overrides.maxTokens = parseStrictNumberFlag('max-tokens', flags['max-tokens'], { min: 64, integer: true });
  }
  return overrides;
}

function buildAgent(cfg, { stream = false, readOnly = cfg.readOnly } = {}) {
  const client = new AnthropicClient({ apiKey: cfg.apiKey || '', baseUrl: cfg.baseUrl });
  const toolset = createToolset({ cwd: cfg.cwd, readOnly });
  return new ClaudePeerAgent({
    client,
    model: cfg.model,
    effort: cfg.effort,
    toolset,
    maxTurns: cfg.maxTurns,
    maxTokens: cfg.maxTokens,
    maxBudgetUsd: cfg.maxBudgetUsd,
    stream,
  });
}

async function runDoctor(flags) {
  const cfg = loadConfig(buildConfigOverrides(flags));
  let daemonReachable = false;
  let daemonError = null;
  try {
    await callBrokerRpc('daemon.ping', {}, { sockPath: cfg.sockPath, timeoutMs: 3000 });
    daemonReachable = true;
  } catch (err) {
    daemonError = err?.message || String(err);
  }

  let apiProbe = null;
  if (flags['probe-api']) {
    if (!cfg.apiKey) {
      apiProbe = { ok: false, error: 'Missing API key' };
    } else {
      try {
        const client = new AnthropicClient({
          apiKey: cfg.apiKey,
          baseUrl: cfg.baseUrl,
          enableCaching: false,
          maxRetries: 0,
        });
        const res = await client.createMessage({
          model: cfg.model,
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          maxTokens: 8,
        });
        apiProbe = { ok: true, model: res.message?.model || cfg.model, cost_usd: res.costUsd };
      } catch (err) {
        apiProbe = { ok: false, error: err?.message || String(err) };
      }
    }
  }

  const report = {
    ok: Boolean(cfg.apiKey) && daemonReachable && (!apiProbe || apiProbe.ok),
    node_version: process.version,
    cwd: cfg.cwd,
    model: cfg.model,
    effort: cfg.effort,
    kanban_card: cfg.kanbanCard?.cardId || null,
    base_url: cfg.baseUrl,
    api_key_configured: Boolean(cfg.apiKey),
    key_source: cfg.keySource,
    key_isolated: cfg.isIsolatedKey,
    sock_path: cfg.sockPath,
    daemon_reachable: daemonReachable,
    daemon_error: daemonError,
    max_budget_usd: cfg.maxBudgetUsd,
    max_turns: cfg.maxTurns,
    read_only: cfg.readOnly,
    allow_write: cfg.allowWrite,
    accept_from: cfg.acceptFrom,
    api_probe: apiProbe,
  };

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      [
        `Node:         ${report.node_version}`,
        `Workspace:    ${report.cwd}`,
        `Model:        ${report.model}`,
        `Base URL:     ${report.base_url}`,
        `API Key:      ${report.api_key_configured ? `OK (${report.key_source}, isolated=${report.key_isolated})` : 'MISSING (set CLAUDE_PEER_API_KEY)'}`,
        `peer-bridge:  ${report.daemon_reachable ? `OK (${report.sock_path})` : `UNREACHABLE (${report.daemon_error})`}`,
        `Guardrails:   budget=$${report.max_budget_usd}/task, max_turns=${report.max_turns}, read_only=${report.read_only} (tui/ask), allow_write=${report.allow_write} (serve)`,
        `Accept from:  ${formatAcceptFrom(report.accept_from)}`,
        ...(apiProbe ? [`API Probe:    ${apiProbe.ok ? `OK ($${apiProbe.cost_usd.toFixed(6)})` : `FAILED (${apiProbe.error})`}`] : []),
      ].join('\n') + '\n',
    );
  }
  return report.ok ? 0 : 1;
}

async function runAsk(positionals, flags) {
  const prompt = positionals.slice(1).join(' ').trim();
  if (!prompt) {
    process.stderr.write('Error: "ask" requires a prompt string.\n');
    return 2;
  }
  const cfg = loadConfig(buildConfigOverrides(flags));
  if (!cfg.apiKey) {
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in .env or environment.\n');
    return 1;
  }
  const client = new AnthropicClient({ apiKey: cfg.apiKey, baseUrl: cfg.baseUrl });
  const toolset = createToolset({ cwd: cfg.cwd, readOnly: cfg.readOnly });
  const agent = new ClaudePeerAgent({
    client,
    model: cfg.model,
    effort: cfg.effort,
    toolset,
    maxTurns: cfg.maxTurns,
    maxTokens: cfg.maxTokens,
    maxBudgetUsd: cfg.maxBudgetUsd,
  });

  const res = await agent.runTurn(prompt, {
    threadId: typeof flags.thread === 'string' ? flags.thread : 'default',
  });

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
  } else {
    process.stdout.write(`${res.text}\n`);
    process.stderr.write(
      `[claude-peer] turns=${res.turns} stop=${res.stopReason} cost=$${res.costUsd.toFixed(6)}\n`,
    );
  }
  return res.isError ? 1 : 0;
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
  // serve is read-only unless allowWrite is set (flag, CLAUDE_PEER_ALLOW_WRITE, or config.json allowWrite).
  const readOnly = cfg.readOnly || !cfg.allowWrite;
  if (!readOnly && cfg.acceptFrom.length === 0) {
    throw new CliUsageError(
      '"serve" with write tools enabled requires --accept-from <handles> (or CLAUDE_PEER_ACCEPT_FROM / config.json acceptFrom): write access is given only to named peers.',
    );
  }
  if (!cfg.apiKey) {
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in .env or environment.\n');
    return 1;
  }
  const agent = buildAgent(cfg, { readOnly });

  let resolveExit;
  const exitPromise = new Promise((resolve) => {
    resolveExit = resolve;
  });

  const sessionHost = new SessionHost({ name, agent, cwd: cfg.cwd });
  await sessionHost.start();
  const openCommand = `node '${SELF_PATH}' attach ${sessionHost.sessionId}`;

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
    resolveExit(exitCode);
  };

  const worker = new PeerBridgeWorker({
    name,
    agent,
    cwd: cfg.cwd,
    model: cfg.model,
    sockPath: cfg.sockPath,
    origin: flags.origin === 'attached' ? 'attached' : 'spawned',
    sessionHost,
    openCommand,
    acceptFrom: cfg.acceptFrom,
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
        `[claude-peer] attach with: ${openCommand}\n`,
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
  // Empty API key is allowed: the TUI opens the Settings modal so the user can enter one.
  const agent = buildAgent(cfg, { stream: true });
  const name = typeof flags.name === 'string' && flags.name.trim() ? flags.name.trim() : 'tui';
  const sessionHost = new SessionHost({ name, agent, cwd: cfg.cwd });
  await sessionHost.start();

  let worker = null;
  let clientConn = null;
  if (!flags['no-bridge']) {
    const candidate = new PeerBridgeWorker({
      name,
      agent,
      cwd: cfg.cwd,
      model: cfg.model,
      sockPath: cfg.sockPath,
      origin: flags.origin === 'attached' ? 'attached' : 'spawned',
      sessionHost,
      openCommand: `node '${SELF_PATH}' attach ${sessionHost.sessionId}`,
      acceptFrom: cfg.acceptFrom,
    });
    try {
      await candidate.start();
      worker = candidate;
    } catch (err) {
      await candidate.stop({ skipBrokerClose: true }).catch(() => {});
      process.stderr.write(
        `[claude-peer] peer-bridge unavailable (${err?.message || err}); continuing in local-only mode.\n`,
      );
    }
  }

  try {
    clientConn = await connectSessionClient({ sockPath: sessionHost.sockPath });
    await runInteractiveTui({ clientConn, mode: 'tui' });
  } finally {
    try {
      clientConn?.close();
    } catch {
      // ignore
    }
    if (worker) await worker.stop().catch(() => {});
    await sessionHost.stop().catch(() => {});
  }
  return 0;
}

async function runAttach(positionals) {
  const clientConn = await connectSessionClient({ target: positionals[1] || null });
  try {
    await runInteractiveTui({ clientConn, mode: 'attach' });
  } finally {
    try {
      clientConn.close();
    } catch {
      // ignore
    }
  }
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
    process.stderr.write('Error: Missing API key. Set CLAUDE_PEER_API_KEY in .env or environment.\n');
    return 1;
  }
  const client = new AnthropicClient({ apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, enableCaching: false, maxRetries: 0 });
  const res = await client.listModels({ limit: 100 });
  const list = Array.isArray(res?.data) ? res.data : [];
  const models = [];
  for (const m of list) {
    const id = m.id;
    const known = KNOWN_MODELS.find((k) => k.id === id);
    const pricing = getModelPricing(id);
    const entry = {
      id,
      display_name: m.display_name || known?.label || id,
      tier: known?.tier || null,
      alias: known?.alias || null,
      created_at: m.created_at || null,
      pricing: pricing ? { input: pricing.input, output: pricing.output } : null,
    };
    if (flags.probe) {
      const t0 = Date.now();
      try {
        const r = await client.createMessage({
          model: id,
          maxTokens: 16,
          effort: cfg.effort || 'medium',
          messages: [{ role: 'user', content: 'Reply OK' }],
        });
        entry.probe = { ok: true, latency_ms: Date.now() - t0, cost_usd: r.costUsd };
      } catch (err) {
        entry.probe = { ok: false, latency_ms: Date.now() - t0, error: err?.message || String(err) };
      }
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
  const headers = ['MODEL', 'ALIAS', 'TIER', 'IN $/MTok', 'OUT $/MTok'];
  if (flags.probe) headers.push('PROBE');
  const rows = models.map((m) => {
    const row = [m.id, m.alias || '-', m.tier || '-', m.pricing ? m.pricing.input : '-', m.pricing ? m.pricing.output : '-'];
    if (flags.probe) row.push(m.probe.ok ? `OK ${m.probe.latency_ms}ms` : `FAIL: ${m.probe.error.slice(0, 60)}`);
    return row;
  });
  process.stdout.write(formatTable(headers, rows));
  return flags.probe && models.some((m) => !m.probe.ok) ? 1 : 0;
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];
  if (flags.help || !cmd) {
    printHelp();
    process.exit(0);
  }

  try {
    let code = 0;
    if (cmd === 'doctor') code = await runDoctor(flags);
    else if (cmd === 'ask') code = await runAsk(positionals, flags);
    else if (cmd === 'serve') code = await runServe(flags);
    else if (cmd === 'tui') code = await runTui(flags);
    else if (cmd === 'attach') code = await runAttach(positionals);
    else if (cmd === 'sessions') code = runSessions(flags);
    else if (cmd === 'models') code = await runModels(flags);
    else {
      process.stderr.write(`Unknown command "${cmd}". Run "claude-peer --help".\n`);
      code = 2;
    }
    process.exit(code);
  } catch (err) {
    process.stderr.write(`Error: ${err?.message || String(err)}\n`);
    process.exit(err instanceof CliUsageError ? 2 : 1);
  }
}

main();
