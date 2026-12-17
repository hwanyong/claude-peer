// Card mode: one uhd-kanban card run as a detached background process (claude-peer card) on the Agent
// SDK engine (src/engine-runner.mjs, docs/03-agent-sdk-migration.md P3). The card's session id is its
// SDK session id, and each task is one query in that session. Each session leaves two files in the
// cards folder that stay after the process ends:
//   <sessionId>.json   state file (state, pid, limits, cost), written to a temp file and renamed
//   <sessionId>.log    the worker's stdout and stderr
// While the worker runs it also has a session socket (src/session.mjs SessionHost, in the session
// folder, the state's sockPath) that `claude-peer attach` connects to; it is removed when the card ends.
// The transcript is the SDK session file Claude Code writes (<engine config folder>/projects/<folder
// name of cwd>/<sessionId>.jsonl, the state's transcriptPath), whose lines uhd-kanban's lastTurn reads.
// These hold command output and file contents of the session, so only the user may read them: every
// file is 0600 and the default folder and folders made here are 0700, whatever the umask. A folder
// the user already has and names in CLAUDE_PEER_CARDS_DIR keeps its mode (cardsDirWarning).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NO_RUNNING_TURN, createEngineRunner, finishReason, formatCacheHitRatio, summarizeUsage } from './engine-runner.mjs';
import { EVENTS } from './events.mjs';
import { dropParentSessionEnv } from './child-env.mjs';
import { SessionHost, removeSessionFiles } from './session.mjs';

export const CARD_EXECUTOR = 'claude-peer';
// Executor state contract 1 v1 (the document belongs to skill-kanban). exitReason is null while the
// session is working or idle, then budget or turns (blocked), error or rate_limited (failed), stopped
// (stopped), finished or idle_timeout (done). A session is idle (state and status idle) only while it
// waits for its --between-turns command to print something (runBetweenTurns).
export const CARD_SCHEMA_VERSION = 1;
export const CARD_SERVICE = 'claude-peer';
export const CARD_STATES = Object.freeze(['working', 'idle', 'done', 'failed', 'stopped', 'blocked']);
export const RESUME_DEFAULT_PROMPT = 'Continue the task from where it stopped.';
const THREAD_ID = 'card';
const LAUNCH_WAIT_MS = 10_000;
const STOP_WAIT_MS = 10_000;
const HOST_READ_TIMEOUT_MS = 5_000;
const POLL_MS = 100;
const CARDS_DIR_MODE = 0o700;
const CARD_FILE_MODE = 0o600;
// --idle-poll and --idle-timeout of `card`, in seconds.
export const IDLE_POLL_DEFAULT_SEC = 15;
export const IDLE_TIMEOUT_DEFAULT_SEC = 1800;
// --between-turns-timeout of `card`: how long one run of the command may take, in seconds.
export const BETWEEN_TURNS_TIMEOUT_DEFAULT_SEC = 120;
// After the timeout or a stop: SIGTERM, then SIGKILL this much later.
const BETWEEN_TURNS_KILL_GRACE_MS = 5_000;
// How long the output of a killed command is still read before its pipes are closed.
const BETWEEN_TURNS_DRAIN_MS = 1_000;
// The exit code of the --between-turns command that ends the session as done / finished.
const BETWEEN_TURNS_FINISHED = 4;
const CARD_FILE_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(json|jsonl|log|json\.\d+\.tmp)$/;

function defaultCardsDir() {
  return path.join(os.homedir(), '.claude-peer', 'cards');
}

// The environment file of `card` (contract 2 of `pbridge card launch`): one JSON object, variable
// name to string, or null to remove the variable. Returns the object. It may hold secrets, so a
// message names the file and the reason but never a value (a JSON.parse message quotes the input).
export function readEnvFile(file) {
  const fail = (reason) => new Error(`${file}: ${reason}`);
  let text;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      // The open file is checked, not the path, so the file read is the file checked.
      const stat = fs.fstatSync(fd);
      if (!stat.isFile()) throw fail('is not a regular file.');
      if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
        const mode = (stat.mode & 0o777).toString(8).padStart(4, '0');
        throw fail(`has mode ${mode}, so group or other users have access to it. Run chmod 600 on it.`);
      }
      text = fs.readFileSync(fd, 'utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    throw err.code ? fail(`cannot be read (${err.code}).`) : err;
  }
  let values;
  try {
    values = JSON.parse(text);
  } catch {
    throw fail('is not valid JSON.');
  }
  if (values === null || typeof values !== 'object' || Array.isArray(values)) throw fail('is not a JSON object.');
  for (const [name, value] of Object.entries(values)) {
    // spawn refuses these with a message that quotes the value.
    if (!name || /[=\0]/.test(name)) throw fail(`${JSON.stringify(name)} is not an environment variable name.`);
    if (value !== null && (typeof value !== 'string' || value.includes('\0'))) {
      throw fail(`the value of ${JSON.stringify(name)} is not a string without NUL characters, or null.`);
    }
  }
  return values;
}

// A copy of env with the values of readEnvFile applied.
export function applyEnvFile(env, values) {
  const merged = { ...env };
  for (const [name, value] of Object.entries(values)) {
    if (value === null) delete merged[name];
    else merged[name] = value;
  }
  return merged;
}

// Absolute, so that the worker, which runs in --cwd, gets the same folder: a relative
// CLAUDE_PEER_CARDS_DIR is resolved against the folder claude-peer was run from.
export function resolveCardsDir(env = process.env) {
  return env.CLAUDE_PEER_CARDS_DIR ? path.resolve(env.CLAUDE_PEER_CARDS_DIR) : defaultCardsDir();
}

function isDefaultCardsDir(dir) {
  return path.resolve(dir) === path.resolve(defaultCardsDir());
}

// A message when the user's own cards folder lets others in, else null.
export function cardsDirWarning(dir) {
  if (process.platform === 'win32' || isDefaultCardsDir(dir)) return null;
  const stat = fs.statSync(dir, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || (stat.mode & 0o077) === 0) return null;
  const mode = (stat.mode & 0o777).toString(8).padStart(4, '0');
  return `Cards folder ${dir} (CLAUDE_PEER_CARDS_DIR) has mode ${mode}, so group or other users have access to it. claude-peer does not change the mode of an existing folder: run chmod 700 on it, or give a folder used only for cards.`;
}

// The id the operating system keeps for this machine. It does not change with the network, as
// os.hostname() does on a Mac without a set HostName. Commands are run by absolute path, so that a
// process with another PATH reads the same value.
function readMachineId() {
  const run = (command, args) =>
    execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: HOST_READ_TIMEOUT_MS });
  if (process.platform === 'darwin') {
    return run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']).match(/"IOPlatformUUID"\s*=\s*"([^"]*)"/)?.[1];
  }
  if (process.platform === 'linux') return fs.readFileSync('/etc/machine-id', 'utf8');
  if (process.platform === 'win32') {
    const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    const output = run(reg, ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']);
    return output.match(/MachineGuid\s+REG_SZ\s+(\S+)/)?.[1];
  }
  return null;
}

function hostnameId() {
  return `hostname:${os.hostname().toLowerCase()}`;
}

let cachedHostId = null;

// The host value of executor state contract 1 v1, used only to tell whether two entries are of the
// same machine. Read once per process.
export function hostId() {
  if (cachedHostId === null) {
    let id = '';
    try {
      id = readMachineId()?.trim().toLowerCase() ?? '';
    } catch {
      // the command or file is missing, failed or timed out
    }
    cachedHostId = id || hostnameId();
  }
  return cachedHostId;
}

export function shortIdOf(sessionId) {
  return String(sessionId).slice(0, 8);
}

export function cardStatePath(dir, sessionId) {
  return path.join(dir, `${sessionId}.json`);
}

export function cardLogPath(dir, sessionId) {
  return path.join(dir, `${sessionId}.log`);
}

export function readCardState(dir, sessionId) {
  return JSON.parse(fs.readFileSync(cardStatePath(dir, sessionId), 'utf8'));
}

// The mode argument of mkdir and open leaves no moment at a wider mode; the chmod after it makes the
// mode exact under any umask and changes the default folder or a file an earlier version left at
// 0755 / 0644. mkdir returns undefined when the folder was already there.
function ensureCardsDir(dir) {
  const created = fs.mkdirSync(dir, { recursive: true, mode: CARDS_DIR_MODE });
  if (created !== undefined || isDefaultCardsDir(dir)) fs.chmodSync(dir, CARDS_DIR_MODE);
}

function openCardFile(file, flags) {
  const fd = fs.openSync(file, flags, CARD_FILE_MODE);
  fs.fchmodSync(fd, CARD_FILE_MODE);
  return fd;
}

function writeCardFile(file, data, flags = 'w') {
  const fd = openCardFile(file, flags);
  try {
    fs.writeFileSync(fd, data);
  } finally {
    fs.closeSync(fd);
  }
}

// For the files of earlier sessions, which are not opened for writing again.
function restrictCardFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !CARD_FILE_NAME.test(entry.name)) continue;
    try {
      fs.chmodSync(path.join(dir, entry.name), CARD_FILE_MODE);
    } catch (err) {
      // a temp file a running worker renamed after the listing
      if (err.code !== 'ENOENT') throw err;
    }
  }
}

export function writeCardState(dir, state) {
  ensureCardsDir(dir);
  const target = cardStatePath(dir, state.sessionId);
  const tmp = `${target}.${process.pid}.tmp`;
  writeCardFile(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, target);
}

function isRunningState(state) {
  return state === 'working' || state === 'idle';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// sleep that wake() ends early: { done, wake }.
function wakeableSleep(ms) {
  let wake;
  const done = new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
  });
  return { done, wake };
}

// The pid is this card's worker only if the process exists and its command line names the session
// id: a pid left in a state file can belong to another process after the worker ended.
export function isCardProcessAlive(pid, sessionId) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === 'win32') return true;
  const ps = spawnSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
  return ps.status === 0 && ps.stdout.includes(sessionId);
}

function readAllStates(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const states = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      states.push(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
    } catch {
      // a state file being replaced or not JSON is left out of this listing
    }
  }
  return states;
}

// A state file written on another host: its pid says nothing about the processes here. This host's
// are also files from before the host field, files with os.hostname() as written by earlier versions,
// and files written by a process of this host that could not read the machine id.
export function isForeignHost(entry) {
  if (!entry.host || entry.host === os.hostname() || entry.host === hostnameId()) return false;
  return entry.host !== hostId();
}

// A host id as messages write it: the first 8 characters, but a hostname: value whole, since its
// first 8 characters are the same for every machine.
function hostLabel(host) {
  return host.startsWith('hostname:') ? host : host.slice(0, 8);
}

// The state a listing reports. A worker killed without its exit handler (SIGKILL, reboot) leaves
// state working with a pid that is gone: that is reported as failed with exitReason error and detail
// process_gone, as `claude agents` reports a background session whose process is gone. An entry of
// another host is reported as written. The file is not changed.
function observedState(entry, dir) {
  if (isForeignHost(entry)) return entry;
  const alive = isCardProcessAlive(entry.pid, entry.sessionId);
  if (alive) return entry;
  // The worker can write its final state and exit between the read of entry and the pid check.
  if (isRunningState(entry.state)) {
    const current = readCardState(dir, entry.sessionId);
    if (!isRunningState(current.state)) return current;
  }
  return {
    ...entry,
    pid: null,
    status: null,
    ...(isRunningState(entry.state) ? { state: 'failed', exitReason: 'error', detail: 'process_gone' } : {}),
  };
}

// The exitReason of the contract, from the state and what the file holds. Files written before the
// contract have the response's stop_reason or null for done, and an error type for failed.
function contractExitReason({ state, exitReason }) {
  if (state === 'done') return exitReason === 'idle_timeout' ? 'idle_timeout' : 'finished';
  if (state === 'failed') return ['rate_limited', 'rate_limit_error'].includes(exitReason) ? 'rate_limited' : 'error';
  if (state === 'blocked') return ['turns', 'max_turns'].includes(exitReason) ? 'turns' : 'budget';
  if (state === 'stopped') return 'stopped';
  return null;
}

// An entry of `claude-peer cards --json`: exactly the fields of the contract, in its order. The state
// file holds more (limits, baseUrl, betweenTurns) that stays there. Every field is present, so
// a missing value is null; fields that older files lack are filled in.
function contractEntry(e) {
  return {
    schemaVersion: e.schemaVersion ?? CARD_SCHEMA_VERSION,
    executor: e.executor ?? CARD_EXECUTOR,
    service: e.service ?? CARD_SERVICE,
    host: e.host ?? null,
    sessionId: e.sessionId,
    shortId: e.shortId,
    name: e.name ?? null,
    cwd: e.cwd ?? null,
    pid: e.pid ?? null,
    state: e.state,
    status: e.status ?? null,
    startedAt: e.startedAt ?? null,
    endedAt: e.endedAt ?? null,
    exitReason: contractExitReason(e),
    detail: e.detail ?? null,
    model: e.model ?? null,
    effort: e.effort ?? null,
    transcriptPath: e.transcriptPath ?? null,
    resumedFrom: e.resumedFrom ?? null,
    serviceSessionId: e.serviceSessionId ?? e.sessionId,
    costUsd: e.costUsd ?? 0,
    usage: e.usage && typeof e.usage === 'object' ? summarizeUsage(e.usage) : null,
  };
}

// Without all, only sessions with a running process (for another host, a pid in the file). Ended
// sessions are never removed.
export function listCards({ dir = resolveCardsDir(), all = false } = {}) {
  return readAllStates(dir)
    .map((entry) => observedState(entry, dir))
    .filter((e) => all || (e.pid ?? null) !== null)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))
    .map(contractEntry);
}

// id is a session id or a short id.
export function findCard(dir, id) {
  const key = String(id || '').trim();
  if (!key) throw new Error('A card session id is required.');
  const matches = readAllStates(dir).filter((s) => s.sessionId === key || s.shortId === key);
  if (matches.length === 0) throw new Error(`No card session "${key}" in ${dir}.`);
  if (matches.length > 1) throw new Error(`"${key}" matches ${matches.length} card sessions; give the full session id.`);
  return matches[0];
}

function newSessionId(dir) {
  const taken = new Set(readAllStates(dir).map((s) => s.shortId));
  for (;;) {
    const id = randomUUID();
    if (!taken.has(shortIdOf(id))) return id;
  }
}

function logTail(dir, sessionId, lines = 20) {
  try {
    return fs.readFileSync(cardLogPath(dir, sessionId), 'utf8').trim().split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
}

// Starts the worker (`<entryPath> card-worker <sessionId>`) detached in its own process group and
// returns once it has written its pid to the state file, or a final state (a worker that already
// ended has set pid back to null). The prompt goes through the worker's stdin,
// so it is neither in `ps` output nor read from a file that may be gone by then.
// env is the launcher's environment with the readEnvFile values applied; the variables set or removed
// below win over it.
// cfg is loadConfig's result: model, effort, baseUrl, cardMaxBudgetUsd, cardMaxTurns are recorded in
// the state file, and the worker reads them from there. betweenTurns (an argv array or null),
// idlePollSec, idleTimeoutSec and betweenTurnsTimeoutSec go there too; a --resume does not take them
// from the old session.
export async function launchCard({
  entryPath,
  dir = resolveCardsDir(),
  name,
  prompt,
  cwd,
  cfg,
  resume = null,
  apiKeyOverride = null,
  env = process.env,
  betweenTurns = null,
  idlePollSec = IDLE_POLL_DEFAULT_SEC,
  idleTimeoutSec = IDLE_TIMEOUT_DEFAULT_SEC,
  betweenTurnsTimeoutSec = BETWEEN_TURNS_TIMEOUT_DEFAULT_SEC,
}) {
  const workspace = path.resolve(cwd);
  if (!fs.statSync(workspace, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`--cwd "${cwd}" is not a directory.`);
  }
  let resumedFrom = null;
  if (resume) {
    const previous = findCard(dir, resume);
    if (!previous.transcriptPath || !fs.existsSync(previous.transcriptPath)) {
      throw new Error(`Transcript of ${previous.sessionId} not found: ${previous.transcriptPath}`);
    }
    // claude-peer 0.2.2 wrote its own transcript into the cards folder; the SDK cannot resume it.
    if (path.dirname(path.resolve(previous.transcriptPath)) === path.resolve(dir)) {
      throw new Error(`Card session ${previous.shortId} was run by claude-peer 0.2.2, whose transcript ${previous.transcriptPath} the Agent SDK cannot resume.`);
    }
    resumedFrom = previous.sessionId;
  }

  ensureCardsDir(dir);
  restrictCardFiles(dir);
  const sessionId = newSessionId(dir);
  const state = {
    schemaVersion: CARD_SCHEMA_VERSION,
    service: CARD_SERVICE,
    serviceSessionId: sessionId,
    host: hostId(),
    sessionId,
    shortId: shortIdOf(sessionId),
    name,
    cwd: workspace,
    pid: null,
    state: 'working',
    status: 'busy',
    startedAt: Date.now(),
    endedAt: null,
    exitReason: null,
    model: cfg.model,
    effort: cfg.effort,
    // the SDK session file, written once the first query starts (runCardWorker)
    transcriptPath: null,
    resumedFrom,
    costUsd: 0,
    // total_cost_usd of the SDK session after its last query: it carries the cost of the session this
    // one was forked from, so the card's own cost is what its queries add to it (runCardWorker)
    sessionCostUsd: 0,
    usage: summarizeUsage(),
    detail: null,
    maxBudgetUsd: cfg.cardMaxBudgetUsd,
    maxTurns: cfg.cardMaxTurns,
    baseUrl: cfg.baseUrl,
    executor: CARD_EXECUTOR,
    betweenTurns,
    idlePollSec,
    idleTimeoutSec,
    betweenTurnsTimeoutSec,
  };
  writeCardState(dir, state);

  // The --env-json file may name a PARENT_SESSION_ENV variable, so the worker's environment is
  // cleaned here again, after the file was applied.
  const childEnv = dropParentSessionEnv({ ...env, UK_SESSION_ID: sessionId, UK_EXECUTOR: CARD_EXECUTOR, CLAUDE_PEER_CARDS_DIR: dir });
  if (apiKeyOverride) childEnv.CLAUDE_PEER_API_KEY = apiKeyOverride;

  const logFd = openCardFile(cardLogPath(dir, sessionId), 'a');
  const child = spawn(process.execPath, [entryPath, 'card-worker', sessionId], {
    cwd: workspace,
    detached: true,
    stdio: ['pipe', logFd, logFd],
    env: childEnv,
  });
  fs.closeSync(logFd);

  let exited = null;
  child.on('exit', (code, signal) => {
    exited = { code, signal };
  });
  await new Promise((resolve, reject) => {
    child.stdin.on('error', reject);
    child.stdin.end(prompt, resolve);
  });

  const deadline = Date.now() + LAUNCH_WAIT_MS;
  for (;;) {
    const current = readCardState(dir, sessionId);
    if (current.pid === child.pid || !isRunningState(current.state)) break;
    if (exited || Date.now() > deadline) {
      const why = exited ? `exited (code ${exited.code}, signal ${exited.signal})` : 'did not start';
      throw new Error(`Card worker ${why}. Log ${cardLogPath(dir, sessionId)}:\n${logTail(dir, sessionId)}`);
    }
    await sleep(POLL_MS);
  }
  child.unref();
  return {
    sessionId,
    shortId: state.shortId,
    startedAt: state.startedAt,
    pid: child.pid,
    statePath: path.resolve(cardStatePath(dir, sessionId)),
    transcriptPath: state.transcriptPath,
  };
}

// The state a task result ends the session with, from its finish reason (src/engine-runner.mjs
// finishReason). The contract's exitReason has no interrupted and no denied (uk reads it): a stopped
// turn is a failed task, as before, and a turn with a refused tool call is finished.
function finalState(result) {
  const reason = finishReason(result);
  if (reason === 'budget' || reason === 'turns') return { state: 'blocked', exitReason: reason };
  if (reason === 'finished' || reason === 'denied') return { state: 'done', exitReason: 'finished' };
  return {
    state: 'failed',
    exitReason: reason === 'rate_limited' ? 'rate_limited' : 'error',
    detail: result.text || result.stopReason || null,
  };
}

// The command leads its own process group, so a signal reaches what it started too. Windows has no
// group signals: only the command process gets it.
function signalCommand(pid, signal) {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, signal);
  } catch {
    // already gone
  }
}

// True while any process of the command's group exists.
function isCommandAlive(pid) {
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function terminateCommand(pid, signal = 'SIGTERM') {
  signalCommand(pid, signal);
  const deadline = Date.now() + BETWEEN_TURNS_KILL_GRACE_MS;
  while (isCommandAlive(pid) && Date.now() < deadline) await sleep(POLL_MS);
  if (isCommandAlive(pid)) signalCommand(pid, 'SIGKILL');
}

// Runs the --between-turns command once: argv without a shell, in cwd, with the worker's environment.
// Resolves to { prompt } (exit code 0 with output: the next user message), { idle: true } (exit code 0
// with only white space), or a final state patch: done / finished for exit code 4, failed / error for
// any other exit code, a signal, a command that cannot be started, or one that runs longer than
// timeoutSec (terminateCommand).
// The command is not in the worker's process group, so a signal to the worker does not reach it:
// onStart gets a function that ends the command for that signal and resolves once the worker may end.
export function runBetweenTurns(argv, cwd, { timeoutSec = BETWEEN_TURNS_TIMEOUT_DEFAULT_SEC, onStart } = {}) {
  return new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    const failed = (kind, firstLine) => ({
      state: 'failed',
      exitReason: 'error',
      detail: `between_turns_${kind}${firstLine ? `: ${firstLine}` : ''}`,
    });
    let termination = null;
    let drainTimer = null;
    const timer = setTimeout(() => {
      termination = terminateCommand(child.pid).then(() => {
        // A process that left the group can hold the pipes open, and 'close' waits for them.
        drainTimer = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, BETWEEN_TURNS_DRAIN_MS);
      });
    }, timeoutSec * 1000);
    // A stop ends the command as the timeout does (terminateCommand). During the grace period of a
    // timeout it sends SIGKILL at once, since the worker ends without waiting for the rest of it.
    if (child.pid) {
      onStart?.(async (signal) => {
        if (termination) {
          signalCommand(child.pid, 'SIGKILL');
          return;
        }
        clearTimeout(timer);
        await terminateCommand(child.pid, signal);
      });
    }
    // 'error' without 'close' when the command cannot be started (ENOENT, EACCES).
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve(failed(`exit_${err.code || 'spawn'}`, err.message));
    });
    child.on('close', async (code, signal) => {
      clearTimeout(timer);
      // Processes of the group may outlive the command and its pipes.
      await termination;
      clearTimeout(drainTimer);
      const out = Buffer.concat(stdout).toString('utf8');
      const errLine = Buffer.concat(stderr).toString('utf8').trim().split('\n')[0] ?? '';
      if (termination) resolve(failed(`timeout_${timeoutSec}s`, errLine));
      else if (signal) resolve(failed(`exit_${signal}`, errLine));
      else if (code === BETWEEN_TURNS_FINISHED) resolve({ state: 'done', exitReason: 'finished' });
      else if (code !== 0) resolve(failed(`exit_${code}`, errLine));
      else if (out.trim()) resolve({ prompt: out });
      else resolve({ idle: true });
    });
  });
}

// The limits of the state file left for the next task of a session: every task of the session counts,
// waits between them do not. { blocked: <final state patch> } when a limit is used up.
function remainingLimits(state, usedTurns, spentUsd) {
  if (usedTurns >= state.maxTurns) return { blocked: { state: 'blocked', exitReason: 'turns' } };
  if (state.maxBudgetUsd > 0 && spentUsd >= state.maxBudgetUsd) return { blocked: { state: 'blocked', exitReason: 'budget' } };
  return {
    maxTurns: state.maxTurns - usedTurns,
    // 0 is no cap, as in the state file
    maxBudgetUsd: state.maxBudgetUsd > 0 ? state.maxBudgetUsd - spentUsd : 0,
  };
}

// The card session itself (`claude-peer card-worker <sessionId>`, started by launchCard).
// Its own environment carries UK_SESSION_ID and UK_EXECUTOR and none of PARENT_SESSION_ENV (launchCard
// and bin/claude-peer.mjs delete them), so Bash commands, the project's hooks and the --between-turns
// command get the same values; the engine's `claude` child starts from it too (buildEngineEnv).
// The tasks run in one thread of the engine (EngineTaskRunner), in the card's own SDK session, whose id
// is the card's session id: the first task starts it (sessionId), or for a --resume forks the earlier
// card's session into it (resume + sessionId + forkSession), and a later task's query resumes it
// (docs/03-agent-sdk-migration.md 7, card turns ①). The convention context is always on, as in 0.2.2.
// Without betweenTurns the session ends after its first task. With it, each task that ends without a
// limit or an error is followed by the command (runBetweenTurns): its output is the next task's
// prompt; while it prints nothing the session is idle and runs it again every idlePollSec, up to
// idleTimeoutSec after it became idle. A comment comes in only between turns, from that command (card
// k76): the next task's limits are what the card has left, and Claude Code counts maxTurns per turn,
// so each task starts a query with its own limits; the one before is closed once its turn and its
// background commands have ended.
// The session socket (cardInputs, card k79, docs/executor-contract.md section 8): attach sees the
// events and sends inputs. A steer goes into the running task's turn and its model calls count in that
// task's turns; any other prompt, and a steer that turn did not take, is queued and runs as a task of
// its own after the running one (before the --between-turns command runs again), counted against the
// limits as every task is.
// Returns the process exit code.
export async function runCardWorker({ sessionId, prompt, cfg, dir = resolveCardsDir() }) {
  process.env.UK_SESSION_ID = sessionId;
  process.env.UK_EXECUTOR = CARD_EXECUTOR;

  const state = readCardState(dir, sessionId);
  state.pid = process.pid;
  writeCardState(dir, state);

  const engine = createEngineRunner(cfg, {
    baseUrl: state.baseUrl,
    model: state.model,
    effort: state.effort,
    cwd: state.cwd,
    readOnly: false,
    context: true,
    maxBudgetUsd: state.maxBudgetUsd,
    maxTurns: state.maxTurns,
    includePartialMessages: false,
    recallLateSteers: true,
  });
  const inputs = cardInputs(engine);
  // A card without its socket still runs as before: attach is the only thing it lacks, and the state
  // file has no sockPath.
  let host = null;
  try {
    host = new SessionHost({ sessionId, name: state.name, kind: 'card', engine, cwd: state.cwd, threadId: THREAD_ID, inputs, configurable: false });
    await host.start();
    state.sockPath = host.sockPath;
    writeCardState(dir, state);
  } catch (err) {
    process.stderr.write(`[claude-peer card] ${state.shortId} session socket not opened: ${err?.message || err}\n`);
    host = null;
  }

  // Once: a signal during the final write does not write it again. Inputs are refused first, and the
  // socket is closed (after the refusals are sent) before the final state is written.
  let finishing = null;
  const finish = (patch) => {
    finishing ??= (async () => {
      inputs.end(`card session ${state.shortId} ended: ${patch.state}`);
      await host?.stop();
      Object.assign(state, { pid: null, status: null, endedAt: Date.now() }, 'sockPath' in state ? { sockPath: null } : {}, patch);
      writeCardState(dir, state);
      process.stderr.write(
        `[claude-peer card] ${state.shortId} state=${state.state} exitReason=${state.exitReason} cost=$${Number(state.costUsd).toFixed(6)} cache=${formatCacheHitRatio(state.usage?.cache_hit_ratio)}\n`,
      );
    })();
    return finishing;
  };
  // Ends the --between-turns command that is running now.
  let stopBetweenTurns = null;
  let stopping = false;
  // A stop ends the running query and waits for its `claude` child to end (engine.abort) before the
  // state is written and the worker exits, so stopCard, which waits for the worker, returns with no
  // child left.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      inputs.end(`card session ${state.shortId} ended: stopped`);
      await stopBetweenTurns?.(signal);
      await engine.abort();
      await finish({ state: 'stopped', exitReason: 'stopped', costUsd: engine.totalCostUsd, usage: engine.getUsageSummary() });
      process.exit(143);
    });
  }
  const onTranscriptPath = (file) => {
    if (state.transcriptPath === file) return;
    state.transcriptPath = file;
    writeCardState(dir, state);
  };

  try {
    // The earlier card's SDK session total is where a fork's total_cost_usd starts.
    let previousSessionCostUsd = 0;
    let session = { sessionId };
    if (state.resumedFrom) {
      const previous = readCardState(dir, state.resumedFrom);
      previousSessionCostUsd = previous.sessionCostUsd ?? previous.costUsd ?? 0;
      session = { resume: previous.serviceSessionId ?? previous.sessionId, sessionId, forkSession: true };
    }
    const setStatus = (runState, status) => {
      host?.setState(runState);
      if (state.state === runState && state.status === status) return;
      Object.assign(state, { state: runState, status });
      writeCardState(dir, state);
    };
    // The session's total after each turn, background turns too (below).
    engine.onEvent((evt) => {
      if (evt.type !== EVENTS.TURN_END) return;
      if (evt.sessionCostUsd > 0) previousSessionCostUsd = evt.sessionCostUsd;
      if (!stopping && evt.origin === 'background') {
        Object.assign(state, { costUsd: engine.totalCostUsd, sessionCostUsd: previousSessionCostUsd, usage: engine.getUsageSummary() });
        writeCardState(dir, state);
      }
    });
    // Before the state is final the inputs are refused and the session's query is ended: done waits for
    // the Bash commands it moved to the background and the turns Claude Code runs when they end (their
    // cost counts), failed and blocked stop it at once.
    const end = async (ended) => {
      inputs.end(`card session ${state.shortId} ended: ${ended.state}`);
      if (ended.state === 'done') await engine.close();
      else await engine.abort();
      if (stopping) await new Promise(() => {});
      await finish({ ...ended, costUsd: engine.totalCostUsd, sessionCostUsd: previousSessionCostUsd, usage: engine.getUsageSummary() });
    };
    // The next task: { prompt, waiter } (waiter: the attach input the task runs, if it is one).
    let next = { prompt, waiter: null };
    let usedTurns = 0;
    for (;;) {
      const limits = remainingLimits(state, usedTurns + inputs.extraTurns, engine.totalCostUsd);
      if (limits.blocked) {
        next.waiter?.reject(new Error(`card session ${state.shortId} is blocked: ${limits.blocked.exitReason}`));
        await end(limits.blocked);
        return 1;
      }
      engine.updateSettings({ maxTurns: limits.maxTurns, maxBudgetUsd: limits.maxBudgetUsd });
      setStatus('working', 'busy');
      inputs.taskRunning = true;
      const result = await engine.runTask(next.prompt, { threadId: THREAD_ID, session, previousSessionCostUsd, onTranscriptPath });
      inputs.taskRunning = false;
      // The steers sent into the task's turn are answered, taken back (queued) or, if Claude Code ran
      // one as a turn of its own, counted (cardInputs) before anything depends on the totals.
      await inputs.settle();
      next.waiter?.resolve(result);
      // A task ended by a stop (engine.abort) does not decide the state: the signal handler writes it.
      if (stopping) await new Promise(() => {});
      usedTurns += result.turns;
      // Once Claude Code took a prompt, the session file exists and the next task resumes it.
      if (result.transcriptPath) session = { resume: sessionId };
      Object.assign(state, { costUsd: engine.totalCostUsd, sessionCostUsd: previousSessionCostUsd, usage: engine.getUsageSummary() });
      writeCardState(dir, state);
      // The task's own end decides first; a done task is failed or blocked by a steer's own turn.
      const own = finalState(result);
      const ended = own.state === 'done' ? (inputs.failure ?? own) : own;
      if (ended.state === 'done' && inputs.hasQueued()) {
        next = inputs.takeQueued();
        continue;
      }
      if (ended.state !== 'done' || !state.betweenTurns) {
        await end(ended);
        return result.isError || ended.state !== 'done' ? 1 : 0;
      }

      const betweenTurns = async () => {
        const out = await runBetweenTurns(state.betweenTurns, state.cwd, {
          timeoutSec: state.betweenTurnsTimeoutSec,
          onStart: (stop) => { stopBetweenTurns = stop; },
        });
        // A command that ends because of a stop does not decide the state: the signal handler writes
        // it and ends the process.
        if (stopping) await new Promise(() => {});
        // its process group id can be taken again once it has ended
        stopBetweenTurns = null;
        return out;
      };
      let idleSince = null;
      let out = await betweenTurns();
      // While idle, an attach input ends the wait (inputs.onQueued) and runs before the command again.
      while (out.idle && !inputs.hasQueued()) {
        idleSince ??= Date.now();
        setStatus('idle', 'idle');
        if (Date.now() - idleSince >= state.idleTimeoutSec * 1000) {
          out = { state: 'done', exitReason: 'idle_timeout' };
          break;
        }
        const wait = wakeableSleep(state.idlePollSec * 1000);
        inputs.onQueued = wait.wake;
        await wait.done;
        inputs.onQueued = null;
        if (inputs.hasQueued()) break;
        out = await betweenTurns();
      }
      if (out.prompt !== undefined) {
        // trimmed as 0.2.2's runTurn trimmed every prompt (the command's output ends with a newline)
        next = { prompt: out.prompt.trim(), waiter: null };
      } else if (out.idle) {
        // the command printed nothing and an attach input came
        next = inputs.takeQueued();
      } else {
        // The command's exit code ends the session (contract: done for 4, failed for any other failure);
        // the queued inputs are refused.
        await end(out);
        return out.state === 'done' ? 0 : 1;
      }
    }
  } catch (err) {
    await engine.abort();
    await finish({ state: 'failed', exitReason: 'error', detail: err?.message || String(err), costUsd: engine.totalCostUsd, usage: engine.getUsageSummary() });
    return 1;
  }
}

// Where the inputs of a card's session socket go (SessionHost inputs). The card's loop starts every
// turn (runCardWorker), so an input never starts one by itself:
//   steer         goes into the running task's turn (EngineTaskRunner intoRunningTurn); with no task
//                 running it is queued. A steer that turn did not take is taken back by the engine
//                 (recallLateSteers, delivered 'recalled') and queued first; the turns and cost of a turn
//                 it had already started, which the engine's interrupt ended, count as extraTurns and in
//                 the cost. A steer Claude Code ran as a turn of its own all the same (delivered
//                 'started') counts the same way, and a failure or limit of that turn ends the card
//                 (failure)
//   queue, prompt queued: the loop runs it as the next task, and its RPC answers with that task's result
//   replace       not taken: it would end the running task, which is session.interrupt
//   interrupt     ends the running task's turn (finish_reason interrupted: failed / error)
// settle() resolves once every steer sent so far has its result. end() refuses every later input and
// the queued ones.
function cardInputs(engine) {
  const queued = [];
  const inflight = new Set();
  let ended = null;
  const enqueue = (prompt, { first = false } = {}) =>
    new Promise((resolve, reject) => {
      const item = { prompt, waiter: { resolve, reject } };
      if (first) queued.unshift(item);
      else queued.push(item);
      inputs.onQueued?.();
    });
  // A steer sent into the running turn: its result, or a queued task's when it was taken back.
  const steer = async (prompt) => {
    let requeued = null;
    const sent = (async () => {
      const result = await engine.runTask(prompt, { threadId: THREAD_ID, delivery: 'steer', intoRunningTurn: true });
      if (result.delivered === 'steered') return result;
      inputs.extraTurns += result.turns;
      if (result.delivered === 'recalled') {
        requeued = ended ? Promise.reject(new Error(ended)) : enqueue(prompt, { first: true });
        return null;
      }
      const after = finalState(result);
      if (after.state !== 'done') inputs.failure ??= after;
      return result;
    })();
    // In flight until the engine has answered it: a taken-back steer then waits as a queued task, which
    // runs only after settle().
    inflight.add(sent);
    const done = () => inflight.delete(sent);
    sent.then(done, done);
    const result = await sent;
    return result ?? (await requeued);
  };
  const inputs = {
    taskRunning: false,
    extraTurns: 0,
    // the final state patch of a steer's own turn that did not end done
    failure: null,
    onQueued: null,
    hasQueued: () => queued.length > 0,
    takeQueued: () => queued.shift(),
    async settle() {
      while (inflight.size) await Promise.allSettled([...inflight]);
    },
    async runTask(prompt, { delivery }) {
      if (ended) throw new Error(ended);
      if (delivery === 'replace') {
        throw Object.assign(new Error('a card session does not take session.replace: use session.interrupt, then session.queue'), { code: -32602 });
      }
      if (delivery === 'steer' && inputs.taskRunning) {
        try {
          return await steer(prompt);
        } catch (err) {
          if (err?.code !== NO_RUNNING_TURN) throw err;
        }
      }
      return enqueue(prompt);
    },
    interrupt: () => engine.interrupt(THREAD_ID),
    end(reason) {
      ended ??= reason;
      for (const item of queued.splice(0)) item.waiter.reject(new Error(ended));
    },
  };
  return inputs;
}

// SIGTERM to the worker's process group (the worker and the commands it runs), then state stopped.
// A worker still running after STOP_WAIT_MS, which is longer than the grace it gives its
// --between-turns command, gets SIGKILL. Returns { state, wasRunning }.
export async function stopCard({ dir = resolveCardsDir(), id }) {
  const card = findCard(dir, id);
  if (isForeignHost(card) && isRunningState(card.state)) {
    throw new Error(`Card session ${card.shortId} runs on host ${hostLabel(card.host)}, not on this one (${hostLabel(hostId())}); stop it there.`);
  }
  if (!isCardProcessAlive(card.pid, card.sessionId)) {
    return { state: observedState(card, dir), wasRunning: false };
  }
  const signalGroup = (signal) => {
    try {
      process.kill(process.platform === 'win32' ? card.pid : -card.pid, signal);
    } catch {
      process.kill(card.pid, signal);
    }
  };
  signalGroup('SIGTERM');
  const deadline = Date.now() + STOP_WAIT_MS;
  while (isCardProcessAlive(card.pid, card.sessionId) && Date.now() < deadline) {
    await sleep(POLL_MS);
  }
  if (isCardProcessAlive(card.pid, card.sessionId)) signalGroup('SIGKILL');

  const current = readCardState(dir, card.sessionId);
  // A worker that got SIGKILL left its session socket and the state's sockPath.
  if (current.sockPath) removeSessionFiles(path.dirname(current.sockPath), card.sessionId);
  if (current.state !== 'stopped' || current.pid !== null || current.sockPath) {
    Object.assign(current, {
      state: 'stopped',
      exitReason: 'stopped',
      pid: null,
      status: null,
      endedAt: current.endedAt ?? Date.now(),
    }, current.sockPath ? { sockPath: null } : {});
    writeCardState(dir, current);
  }
  return { state: current, wasRunning: true };
}
