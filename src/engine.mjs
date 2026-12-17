// The execution engine on the Claude Agent SDK (docs/03-agent-sdk-migration.md, P1). openEngineQuery
// keeps one SDK query() that takes input as it comes; runEngineQuery runs one prompt in one. prepareEngineConfigDir makes the
// CLAUDE_CONFIG_DIR that claude-peer gives every query (section 7.1, choice ①: the user's global
// CLAUDE.md, rules and skills through symbolic links, none of the user's settings.json or plugins).
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { buildSanitizedCommandEnv, dropParentSessionEnv } from './child-env.mjs';
import {
  agentsMdAtStart,
  createReadOnlyFolderCheck,
  isTrustedFolder,
  memoryDirFor,
  nestedAgentsMd,
  resolveProjectRoot,
} from './conventions.mjs';
import { isPathInside, resolveSafePath } from './paths.mjs';

// Tool lists for the `tools` option. `tools` decides which built-in tools the model has at all;
// `allowedTools` would only approve them without a prompt (section 3), so the limit is set here.
// Skill loads a skill's instructions and writes nothing. 0.2.2 gave its skill tool whenever the
// convention context was on, and the engine always reads the user's skills (CONFIG_DIR_LINKS); without
// it the model looked for SKILL.md with Glob and Read (docs/03-agent-sdk-migration.md, P2 section).
export const READ_ONLY_TOOLS = Object.freeze(['Read', 'Glob', 'Grep', 'Skill']);
export const WRITE_TOOLS = Object.freeze([...READ_ONLY_TOOLS, 'Write', 'Edit', 'Bash']);

// The tool list of one query. Without the convention context there is no skill to load (0.2.2 had no
// Skill tool then either: README, Convention context), so Skill is left out.
export function engineTools({ readOnly = true, context = true } = {}) {
  const tools = readOnly ? READ_ONLY_TOOLS : WRITE_TOOLS;
  return context ? [...tools] : tools.filter((name) => name !== 'Skill');
}

// The auto-compact window of every query (docs/03-agent-sdk-migration.md 2.4 item 1: the threshold is
// the window minus 33,000 tokens, so 267,000). The user decided 300000 for serve (2026-12-12, card k64);
// tui, ask and attach take the same value (P2b section).
export const ENGINE_AUTO_COMPACT_WINDOW = 300_000;

// What the engine's config folder links to in the user's ~/.claude. settings.json and plugins/ are
// left out on purpose: they would run the user's hooks and plugins on every query (2.4, item 4).
// CLAUDE.md names rules/code-style.md (loaded by its paths frontmatter) and skills, so those follow.
export const CONFIG_DIR_LINKS = Object.freeze(['CLAUDE.md', 'rules', 'skills']);

// 'user' reads CLAUDE_CONFIG_DIR/CLAUDE.md, 'project' the CLAUDE.md of the working folder and its
// ancestors (2.4, item 2) and the folder's .claude/settings.json. Claude Code in SDK mode ran that
// file's hooks whether or not the folder was trusted (2.5, item 10), so the engine judges trust itself
// the way 0.2.2 did (src/conventions.mjs isTrustedFolder) and reads nothing of an untrusted project.
export const ENGINE_SETTING_SOURCES = Object.freeze(['user', 'project']);
export const UNTRUSTED_SETTING_SOURCES = Object.freeze(['user']);

export function settingSourcesFor(cwd, homeDir = os.homedir()) {
  return [...(isTrustedFolder(cwd, homeDir) ? ENGINE_SETTING_SOURCES : UNTRUSTED_SETTING_SOURCES)];
}

// The user's auto memory folder of the project that holds cwd (the main repository for a worktree),
// named as 0.2.2 named it (src/conventions.mjs memoryDirFor). Null when the folder does not exist, so
// Claude Code is never pointed at a folder it would create in the user's ~/.claude.
export function projectMemoryDir(cwd, homeDir = os.homedir()) {
  const dir = memoryDirFor(resolveProjectRoot(cwd), homeDir);
  return fs.existsSync(dir) ? dir : null;
}

// The input fields that name a path, by tool. Glob and Grep search `path` (cwd when absent); a
// `pattern` (Glob) or `glob` (Grep) names a folder too: its part before the first wildcard, taken
// from that search folder when it is relative.
const READ_PATH_FIELDS = Object.freeze({ Read: ['file_path'], Glob: ['path'], Grep: ['path'], NotebookRead: ['notebook_path'] });
const READ_PATTERN_FIELDS = Object.freeze({ Glob: ['pattern'], Grep: ['glob'] });
const WRITE_PATH_FIELDS = Object.freeze({ Write: ['file_path'], Edit: ['file_path'], MultiEdit: ['file_path'], NotebookEdit: ['notebook_path'] });

// The folder a pattern searches from, or null for no pattern. base is the search folder.
function patternFolder(pattern, base) {
  if (typeof pattern !== 'string' || !pattern) return null;
  const wildcard = pattern.search(/[*?[{]/);
  const fixed = wildcard < 0 ? pattern : path.dirname(pattern.slice(0, wildcard + 1));
  if (path.isAbsolute(fixed) || fixed === '~' || fixed.startsWith('~/')) return fixed;
  return path.join(base, fixed);
}

// A `..` segment after a wildcard (`*/../../x`) is not in the part patternFolder judges, so a
// pattern with any `..` segment is refused.
const hasParentSegment = (pattern) => typeof pattern === 'string' && pattern.split(/[\\/]/).includes('..');

// The path limits of 0.2.2 (its src/tools.mjs createToolset): reading tools read inside cwd and in the
// convention context's read-only folders (~/.claude/skills, ~/.claude/plugins/cache, ~/.claude/memory,
// ~/wiki, ~/.claude/projects/*/memory, judged by real path, src/conventions.mjs createReadOnlyFolderCheck), writing
// tools write inside cwd only and never in a memory folder. Returns (toolName, input) => null when the
// call may go ahead, or the reason it may not. Bash is not judged: like 0.2.2's run_command it runs
// any command in cwd (docs/03-agent-sdk-migration.md 2.5, item 9). Without the convention context
// (context false) the read-only folders are left out too, as 0.2.2 read only inside cwd then.
export function createPathGuard({ cwd, homeDir = os.homedir(), memoryDir = null, context = true }) {
  const cwdReal = fs.existsSync(cwd) ? fs.realpathSync(cwd) : path.resolve(cwd);
  const inReadOnlyFolder = context ? createReadOnlyFolderCheck({ cwd, homeDir }) : null;
  const memoryReal = memoryDir && fs.existsSync(memoryDir) ? fs.realpathSync(memoryDir) : memoryDir;
  const readable = (target) => {
    let real;
    try {
      real = resolveSafePath(cwdReal, target, { allowOutsideCwd: true });
    } catch (error) {
      return error.message;
    }
    if (isPathInside(cwdReal, real) || inReadOnlyFolder?.(real)) return null;
    return `"${target}" is outside the working folder ${cwdReal} and the read-only folders`;
  };
  const writable = (target) => {
    let real;
    try {
      real = resolveSafePath(cwdReal, target);
    } catch (error) {
      return error.message;
    }
    if (memoryReal && isPathInside(memoryReal, real)) return `"${target}" is in the auto memory folder, which is read-only`;
    return null;
  };
  return (toolName, input = {}) => {
    for (const field of WRITE_PATH_FIELDS[toolName] ?? []) {
      if (input[field] !== undefined) {
        const reason = writable(input[field]);
        if (reason) return reason;
      }
    }
    for (const field of READ_PATH_FIELDS[toolName] ?? []) {
      if (input[field] !== undefined) {
        const reason = readable(input[field]);
        if (reason) return reason;
      }
    }
    for (const field of READ_PATTERN_FIELDS[toolName] ?? []) {
      if (hasParentSegment(input[field])) return `"${input[field]}" has a ".." segment`;
      const folder = patternFolder(input[field], input.path ?? cwdReal);
      if (folder) {
        const reason = readable(folder);
        if (reason) return reason;
      }
    }
    return null;
  };
}

// The guard as an SDK PreToolUse hook. A code hook runs for every tool call, also one allowedTools
// approves (2.5, item 9), and its deny wins over that approval. onFailure 'block': if the guard
// throws, the call does not run.
function pathGuardHooks(guard) {
  const preToolUse = async (input) => {
    const reason = guard(input.tool_name, input.tool_input ?? {});
    if (!reason) return {};
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
  };
  return { PreToolUse: [{ hooks: [preToolUse], onFailure: 'block' }] };
}

// The SDK session file of a query, as Claude Code names it: every hook input carries it as
// transcript_path (sdk.d.ts BaseHookInput). UserPromptSubmit runs once at the start of each query,
// before the model is asked, so the path is known while the query runs. Claude Code picks the folder
// name from the working folder itself (long paths get a hash), so the path is taken and not worked out.
function transcriptPathHooks(record) {
  const userPromptSubmit = async (input) => {
    if (input.transcript_path) record(input.transcript_path);
    return {};
  };
  return { UserPromptSubmit: [{ hooks: [userPromptSubmit] }] };
}

// The hook lists of several hook objects, joined by event.
function joinHooks(...parts) {
  const hooks = {};
  for (const part of parts) {
    for (const [event, matchers] of Object.entries(part)) hooks[event] = [...(hooks[event] ?? []), ...matchers];
  }
  return hooks;
}

// ---------------------------------------------------------------------------
// AGENTS.md (docs/03-agent-sdk-migration.md 2.11). Claude Code loads a project's AGENTS.md through its
// AGENTS.md mod or a CLAUDE.md `@AGENTS.md` import. In the engine's session Claude Code 2.1.341's mod
// loaded none (it counted ~/.claude/CLAUDE.md as a project file, as the config folder is not ~/.claude),
// 2.1.349's did, and the mod is a server feature flag that can change any day. So what Claude Code loaded is asked while the query runs
// (getContextUsage().memoryFiles, which lists the files of the mod and of imports; detail 'summary'
// answers without the token-count requests 'full' sends) and claude-peer adds
// the rest of the files the mod would load (src/conventions.mjs agentsMdAtStart, nestedAgentsMd) as hook
// additionalContext: once per session at the first prompt, again after a compaction (SessionStart
// 'compact'), and a folder's files after a Read in it. A hook's text stays in the session's transcript,
// so a resumed session that already holds a file (after its last compaction) does not get it again.

const AGENTS_MD_HEADER = /^Contents of (.+) \(project instructions from AGENTS\.md, added by claude-peer, sha256 ([0-9a-f]{12})\):$/gm;

function realPathOf(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

// { key, text } of one file for additionalContext, null when it cannot be read. The key holds the
// content's hash, so a file changed since the session got it is added again.
function agentsMdEntry(file) {
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
  return {
    key: `${file}#${hash}`,
    text: `Contents of ${file} (project instructions from AGENTS.md, added by claude-peer, sha256 ${hash}):\n\n${content.trimEnd()}`,
  };
}

// The keys of the AGENTS.md text a session transcript holds after its last compaction: the
// hook_additional_context attachments Claude Code wrote for claude-peer's hooks.
function agentsMdInTranscript(file) {
  const keys = new Set();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return keys;
  }
  for (const line of text.split('\n')) {
    if (!line.includes('compact_boundary') && !line.includes('added by claude-peer')) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.type === 'system' && row.subtype === 'compact_boundary') keys.clear();
    if (row.type !== 'attachment' || row.attachment?.type !== 'hook_additional_context') continue;
    for (const part of [].concat(row.attachment.content ?? [])) {
      for (const m of String(part).matchAll(AGENTS_MD_HEADER)) keys.add(`${m[1]}#${m[2]}`);
    }
  }
  return keys;
}

// Who gives a session in cwd each AGENTS.md. loaded is the set of real paths Claude Code reports as
// loaded (getContextUsage().memoryFiles), null when it could not be asked. Returns
//   { claudeMd, files: [{ path, by }], nested }
//   claudeMd   the CLAUDE file that keeps the mod from loading any AGENTS.md, or null
//   by         'claude-code' (the mod or an import loaded it), 'claude-peer' (claude-peer adds it), or
//              'unknown' (Claude Code could not be asked: not added, as its mod might load it)
//   nested     whether claude-peer adds the files of folders the session reads: only when Claude Code
//              loaded none of the start files, which shows its mod does not load AGENTS.md in this
//              session. With no start file nothing shows it, and none is added.
function judgeAgentsMd({ cwd, homeDir = os.homedir(), loaded }) {
  const start = agentsMdAtStart(cwd, homeDir);
  const byOf = (file) => (loaded ? (loaded.has(file) ? 'claude-code' : 'claude-peer') : 'unknown');
  const files = start.files.map((file) => ({ path: file, by: byOf(file) }));
  for (const file of loaded ?? []) {
    if (path.basename(file) === 'AGENTS.md' && !start.files.includes(file)) files.push({ path: file, by: 'claude-code' });
  }
  const nested = Boolean(loaded) && !start.claudeMd && start.files.length > 0 && !start.files.some((file) => loaded.has(file));
  return { claudeMd: start.claudeMd, files, nested };
}

async function loadedMemoryFiles(contextUsage) {
  try {
    const usage = await contextUsage();
    return new Set((usage?.memoryFiles ?? []).map((m) => realPathOf(m.path)));
  } catch {
    return null;
  }
}

// The hooks that add the AGENTS.md files. contextUsage asks the query's Claude Code (getContextUsage);
// onJudgement gets judgeAgentsMd's result each time it is made.
function agentsMdHooks({ cwd, homeDir, contextUsage, onJudgement }) {
  let judgement = null;
  const injected = new Set();
  const textOf = (files) => {
    const parts = [];
    for (const file of files) {
      const entry = agentsMdEntry(file);
      if (!entry || injected.has(entry.key)) continue;
      injected.add(entry.key);
      parts.push(entry.text);
    }
    if (!parts.length) return null;
    return `Codebase instructions from AGENTS.md are shown below. Be sure to adhere to these instructions.\n\n${parts.join('\n\n')}`;
  };
  const judge = async () => {
    judgement = judgeAgentsMd({ cwd, homeDir, loaded: await loadedMemoryFiles(contextUsage) });
    if (onJudgement) onJudgement(judgement);
    return judgement.files.filter((f) => f.by === 'claude-peer').map((f) => f.path);
  };
  const output = (hookEventName, text) => (text ? { hookSpecificOutput: { hookEventName, additionalContext: text } } : {});
  const userPromptSubmit = async (input) => {
    for (const key of agentsMdInTranscript(input.transcript_path)) injected.add(key);
    return output('UserPromptSubmit', textOf(await judge()));
  };
  // Claude Code runs SessionStart code hooks after a compaction ('compact'), not at a query's start.
  // What this query's UserPromptSubmit added is kept after the compaction boundary, so the transcript
  // is read again instead of starting from nothing.
  const sessionStart = async (input) => {
    if (input.source !== 'compact') return {};
    injected.clear();
    for (const key of agentsMdInTranscript(input.transcript_path)) injected.add(key);
    return output('SessionStart', textOf(await judge()));
  };
  const postToolUse = async (input) => {
    if (input.tool_name !== 'Read' || !judgement?.nested) return {};
    return output('PostToolUse', textOf(nestedAgentsMd(cwd, input.tool_input?.file_path ?? '', homeDir)));
  };
  return {
    UserPromptSubmit: [{ hooks: [userPromptSubmit] }],
    SessionStart: [{ hooks: [sessionStart] }],
    PostToolUse: [{ hooks: [postToolUse] }],
  };
}

// The ask mode's canUseTool (docs/04-improvement-plan.md E3). The query gets no allowedTools, so every
// call Claude Code would ask about comes here: a bare allowedTools name approves the whole tool before
// canUseTool is consulted, and SDK 0.3.349 writes one CLAUDE_SDK_CAN_USE_TOOL_SHADOWED warning per
// query naming them (measured, card k77). The read-only tools of `tools` and the MCP tools are
// approved here as allowedTools approved them in the other two modes; every other tool goes to
// askPermission. The path guard's PreToolUse hook runs first, and its deny is final. Measured with SDK
// 0.3.349: with no allowedTools, Read inside cwd and `echo` in Bash were not asked about at all.
function askingCanUseTool({ tools, mcpTools, askPermission }) {
  const approved = new Set([...tools.filter((name) => READ_ONLY_TOOLS.includes(name)), ...mcpTools]);
  return async (toolName, input, options) => {
    if (approved.has(toolName)) return { behavior: 'allow' };
    return askPermission(
      {
        toolName,
        input,
        title: options.title ?? null,
        description: options.description ?? null,
        decisionReason: options.decisionReason ?? null,
        blockedPath: options.blockedPath ?? null,
        // the ask must not offer "allow the same request in this session"
        oneTimeOnly: Boolean(options.suppressAlwaysAllowRule),
      },
      options.signal,
    );
  };
}

// 'default': a tool outside allowedTools asks for permission, and with no canUseTool to answer, the
// SDK refuses it (a permission_denials entry). 'dontAsk' is not used: with CLAUDE_CODE_SUBPROCESS_ENV_SCRUB
// set, Claude Code 2.1.341 runs it as 'default' anyway and writes "Permission mode forced to default"
// to stderr on every query (docs/03-agent-sdk-migration.md 2.5).
export const ENGINE_PERMISSION_MODE = 'default';

// How the inline `settings` (engineSettings) reach Claude Code (SDK option settingsDelivery, 0.3.345 and
// later). 'initialize' sends them over stdin; 'argv' puts them on Claude Code's command line, where other
// users of the machine can read them. Unset, SDK 0.3.349 takes 'argv' and, when pathToClaudeCodeExecutable
// is given, writes one DeprecationWarning per process; a later SDK defaults to 'initialize'. Both values
// gave the same convention context, the same five context boundaries and the same AGENTS.md judgement
// (docs/03-agent-sdk-migration.md 2.13). 'initialize' needs Claude Code 2.1.327 or newer: a configured
// older executable (claudeExecutable) exits at startup with an unknown-option error.
const ENGINE_SETTINGS_DELIVERY = 'initialize';

// The Claude Code executable a query runs. With `configured` (CLAUDE_PEER_CLAUDE_EXECUTABLE or
// config.json claudeExecutable, src/config.mjs) that path is passed as pathToClaudeCodeExecutable.
// Without it the SDK takes the binary of its platform package, looked up from the SDK the way SDK
// 0.3.349 looks it up (the same as 0.3.341) (sdk.mjs: @anthropic-ai/claude-agent-sdk-<platform>-<arch>/claude, on Linux the
// -musl package first when Node runs without glibc). Returns { path, source }, path null when the
// platform package is not installed.
const SDK_PACKAGE = '@anthropic-ai/claude-agent-sdk';

export function resolveClaudeExecutable({ configured = null } = {}) {
  if (configured) return { path: configured, source: 'configured' };
  const { platform, arch } = process;
  const prefix = `${SDK_PACKAGE}-${platform}-${arch}`;
  const musl = platform === 'linux' && process.report?.getReport?.().header?.glibcVersionRuntime === undefined;
  const packages =
    platform === 'android'
      ? [`${SDK_PACKAGE}-linux-${arch}-android`]
      : platform === 'linux'
        ? musl
          ? [`${prefix}-musl`, prefix]
          : [prefix, `${prefix}-musl`]
        : [prefix];
  const requireFromSdk = createRequire(fileURLToPath(import.meta.resolve(SDK_PACKAGE)));
  const suffix = platform === 'win32' ? '.exe' : '';
  for (const name of packages) {
    try {
      const file = requireFromSdk.resolve(`${name}/claude${suffix}`);
      if (fs.existsSync(file)) return { path: file, source: name };
    } catch {
      // that platform package is not installed
    }
  }
  return { path: null, source: null };
}

// Runs `<file> --version` and returns { ok, version, error }. version is the first word of stdout
// ("2.1.341" from "2.1.341 (Claude Code)"). A file that is missing or does not run gives ok false.
export function claudeExecutableVersion(file, { timeoutMs = 20_000 } = {}) {
  if (!file) return { ok: false, version: null, error: 'no Claude Code executable: the SDK platform package is not installed' };
  const run = spawnSync(file, ['--version'], {
    encoding: 'utf8',
    timeout: timeoutMs,
    env: dropParentSessionEnv(buildSanitizedCommandEnv(process.env)),
  });
  if (run.error) return { ok: false, version: null, error: run.error.message };
  if (run.status !== 0) {
    const detail = String(run.stderr || run.stdout || '').trim().split('\n')[0];
    return { ok: false, version: null, error: `exit ${run.status ?? run.signal}${detail ? `: ${detail}` : ''}` };
  }
  const version = String(run.stdout).trim().split(/\s+/)[0] || null;
  return { ok: Boolean(version), version, error: version ? null : 'empty --version output' };
}

// Next to the card state (~/.claude-peer/cards, src/card.mjs), so all of claude-peer's state stays
// in one folder the user can find, back up or delete.
export function defaultEngineConfigDir(home = os.homedir()) {
  return path.join(home, '.claude-peer', 'claude-config');
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Creates dir (mode 700) and points dir/<name> at <claudeHome>/<name> for each CONFIG_DIR_LINKS name.
// A name the user does not have gets no link, and a link left from an earlier run is removed. A real
// file or folder under that name is not claude-peer's, so it is left alone and reported.
// Returns { dir, linked: [names], skipped: [names the user lacks], kept: [real entries left alone] }.
export function prepareEngineConfigDir({ dir = defaultEngineConfigDir(), claudeHome = path.join(os.homedir(), '.claude') } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const linked = [];
  const skipped = [];
  const kept = [];
  for (const name of CONFIG_DIR_LINKS) {
    const target = path.join(claudeHome, name);
    const link = path.join(dir, name);
    const current = lstatOrNull(link);
    if (current && !current.isSymbolicLink()) {
      kept.push(name);
      continue;
    }
    if (!lstatOrNull(target)) {
      if (current) fs.unlinkSync(link);
      skipped.push(name);
      continue;
    }
    linked.push(name);
    if (current && fs.readlinkSync(link) === target) continue;
    if (current) fs.unlinkSync(link);
    fs.symlinkSync(target, link);
  }
  return { dir, linked, skipped, kept };
}

// Variables that keep the commands of the engine's Bash tool from waiting on a prompt, a pager or an
// editor (docs/04-improvement-plan.md 6, E2). Those commands have no terminal and an stdin at EOF, so a
// terminal prompt fails at once already; with these git says "terminal prompts disabled" instead of
// "could not read Username", and Git Credential Manager and gh do not open a prompt of their own.
// GIT_ASKPASS, SSH_ASKPASS and GIT_EDITOR are not set: CLAUDE_CODE_SUBPROCESS_ENV_SCRUB removes the
// first two from the Bash child whatever their value, and Claude Code sets GIT_EDITOR=true itself.
const ENGINE_NONINTERACTIVE_ENV = Object.freeze({
  GIT_TERMINAL_PROMPT: '0',
  GH_PROMPT_DISABLED: '1',
  GCM_INTERACTIVE: 'never',
  PAGER: 'cat',
  GIT_PAGER: 'cat',
  GH_PAGER: 'cat',
  EDITOR: 'false',
  VISUAL: 'false',
  DEBIAN_FRONTEND: 'noninteractive',
});

// The whole environment of the SDK's `claude` child (the SDK's `env` replaces it). Later layers win:
//   1. base without the parent Claude Code session's variables, claude-peer's own settings and
//      Anthropic credentials. The user's shell and a card's --env-json come in here.
//   2. ENGINE_NONINTERACTIVE_ENV, over base: a user's EDITOR=vim or PAGER=less would make a Bash command
//      wait or fail in another way, so the user's value of these nine names is not used.
//   3. extra, the caller's own values (EngineTaskRunner: base URL, output tokens, network limits).
//   4. the API key, the config folder, and CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1 so the child's Bash
//      commands do not see the key (2.2, env scrub).
export function buildEngineEnv({ apiKey, configDir, base = process.env, extra = {} } = {}) {
  if (!apiKey) throw new Error('buildEngineEnv requires "apiKey"');
  if (!configDir) throw new Error('buildEngineEnv requires "configDir"');
  const env = dropParentSessionEnv(buildSanitizedCommandEnv(base));
  return {
    ...env,
    ...ENGINE_NONINTERACTIVE_ENV,
    ...extra,
    ANTHROPIC_API_KEY: apiKey,
    CLAUDE_CONFIG_DIR: configDir,
    CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
  };
}

// The `resume` / `sessionId` / `forkSession` options of one query. The CLI refuses a new session id
// on a resumed session unless it forks (2.4, item 10: "--session-id with --continue or --resume also
// needs --fork-session."), so that combination is refused here before a process starts.
export function sessionOptions({ resume, sessionId, forkSession = false } = {}) {
  if (forkSession && !resume) throw new Error('forkSession needs "resume": there is no session to fork');
  if (resume && sessionId && !forkSession) {
    throw new Error('a new "sessionId" on a resumed session needs "forkSession: true"');
  }
  const options = {};
  if (resume) options.resume = resume;
  if (sessionId) options.sessionId = sessionId;
  if (forkSession) options.forkSession = true;
  return options;
}

// The SDK `settings` option of one query: flag settings, above every settings file, so a value here is
// the one in force. They are set here and not in a settings.json of the engine's config folder because
// that folder holds only links to the user's ~/.claude (prepareEngineConfigDir).
//   autoCompactWindow       ENGINE_AUTO_COMPACT_WINDOW, every query
//   autoMemoryDirectory     the user's project memory, read-only: Claude Code reads its MEMORY.md and
//                           the path guard refuses Write and Edit in it (2.5, item 11)
//   autoMemoryEnabled false, includeGitInstructions false   without the convention context: no auto
//                           memory, no git status or git workflow text in the system prompt
//   includeGitInstructions false   also in a folder that is not trusted (isTrustedFolder): 0.2.2 read the
//                           git status only in a trusted folder. Claude Code 2.1.341 ran `git status`,
//                           `git log`, `git config --list` and `git rev-parse` there with the repository's
//                           fsmonitor and hooks turned off; with this value it ran none of them and only
//                           `git ls-files` and `git remote` remained (docs/03-agent-sdk-migration.md 2.9)
export function engineSettings({ context = true, memoryDir = null, trusted = true } = {}) {
  const settings = { autoCompactWindow: ENGINE_AUTO_COMPACT_WINDOW };
  if (!context) return { ...settings, autoMemoryEnabled: false, includeGitInstructions: false };
  if (memoryDir) settings.autoMemoryDirectory = memoryDir;
  if (!trusted) settings.includeGitInstructions = false;
  return settings;
}

// Why a turn ended. 'budget' and 'max_turns' are the card's exitReason values. 'interrupted' is a turn
// stopped by interrupt(), 'replaced' one a 'now' input ended (measured with SDK 0.3.349: the replaced
// turn ends with subtype success, no text and terminal_reason aborted_tools; the interrupted one with
// error_during_execution).
function endReason(result, { interrupted = false, replaced = false } = {}) {
  if (!result) return 'error';
  if (interrupted) return 'interrupted';
  if (replaced) return 'replaced';
  if (result.subtype === 'error_max_budget_usd') return 'budget';
  if (result.subtype === 'error_max_turns') return 'max_turns';
  if (result.is_error || result.subtype !== 'success') return 'error';
  return 'success';
}

// The priority of an input to a running query, by how it is delivered (docs/04-improvement-plan.md 5,
// measured again with SDK 0.3.349 by card k76): steer goes into the running turn's next model call,
// queue runs as a new turn after it, replace ends it and runs as a new turn. With no turn running all
// three start a turn.
const INPUT_PRIORITY = Object.freeze({ steer: 'next', queue: 'later', replace: 'now' });

// The SDK options of a query (openEngineQuery), with the hooks that report back through record.
function engineQueryOptions({
  cwd,
  env,
  tools,
  mcpServers,
  mcpTools,
  maxBudgetUsd,
  maxTurns,
  session,
  model,
  effort,
  systemPromptAppend,
  title,
  includePartialMessages,
  abortController,
  pathToClaudeCodeExecutable,
  homeDir,
  context,
  askPermission,
  record,
}) {
  const memoryDir = context ? projectMemoryDir(cwd, homeDir) : null;
  const settingSources = context ? settingSourcesFor(cwd, homeDir) : [];
  const trusted = settingSources.includes('project');
  const options = {
    cwd,
    env,
    tools: [...tools],
    allowedTools: askPermission ? [] : [...tools, ...mcpTools],
    ...(askPermission ? { canUseTool: askingCanUseTool({ tools, mcpTools, askPermission }) } : {}),
    permissionMode: ENGINE_PERMISSION_MODE,
    settingSources,
    systemPrompt: { type: 'preset', preset: 'claude_code', ...(systemPromptAppend ? { append: systemPromptAppend } : {}) },
    hooks: joinHooks(
      pathGuardHooks(createPathGuard({ cwd, homeDir, memoryDir, context })),
      transcriptPathHooks(record.transcriptPath),
      context && trusted
        ? agentsMdHooks({ cwd, homeDir, contextUsage: record.contextUsage, onJudgement: record.agentsMd })
        : {},
    ),
    includeHookEvents: true,
    strictMcpConfig: true,
    settings: engineSettings({ context, memoryDir, trusted }),
    settingsDelivery: ENGINE_SETTINGS_DELIVERY,
    stderr: record.stderr,
    ...sessionOptions(session),
  };
  if (mcpServers) options.mcpServers = mcpServers;
  if (maxBudgetUsd !== undefined) options.maxBudgetUsd = maxBudgetUsd;
  if (maxTurns !== undefined) options.maxTurns = maxTurns;
  if (model) options.model = model;
  if (effort) options.effort = effort;
  if (includePartialMessages) options.includePartialMessages = true;
  if (title) options.title = title;
  if (abortController) options.abortController = abortController;
  if (pathToClaudeCodeExecutable) options.pathToClaudeCodeExecutable = pathToClaudeCodeExecutable;
  return options;
}

// Starts one SDK query whose prompt is an input stream, and keeps it until its input is closed. Each
// input is one SDK user message with its own uuid; the result message of a turn names the uuids of the
// inputs it answered (user_message_uuids: the one that started it and the ones steered into it), so
// every input gets the result of its own turn. A result that names none of them is a turn Claude Code
// started by itself: after a Bash command it moved to the background (its timeout, 120 s by default)
// ends, a task_notification comes and a turn answers it (measured with SDK 0.3.349, card k76). Such a
// result goes to onBackgroundResult and answers no input.
//   cwd, env, tools, mcpServers, mcpTools, model, effort, systemPromptAppend, title,
//   includePartialMessages, pathToClaudeCodeExecutable, homeDir, context   as runEngineQuery
//   maxBudgetUsd     Claude Code counts it over the whole query, every turn together (measured: after
//                    one turn used it up, the next ended at once with error_max_budget_usd)
//   maxTurns         Claude Code counts it per turn (measured: a turn that hit it did not stop the next)
//   session          { resume, sessionId, forkSession } (sessionOptions)
//   onMessage        every SDK message as it arrives
//   onTranscriptPath the query's SDK session file, once, when the first turn starts
//   onTurnStart      ({ background }) when a turn starts; background when no input waits for it
//   onResult         (outcome, { background }) for every result before the inputs get it; what it
//                    returns is added to the outcome as `task`
//   onStateChange    () after anything that can change busy or backgroundTasks
//   askPermission    the ask mode (docs/04-improvement-plan.md E3): (request, signal) resolving to the
//                    SDK's PermissionResult, { behavior: 'allow' } or { behavior: 'deny', message }, for
//                    each tool call Claude Code asks about that is not a read-only tool of `tools` or an
//                    MCP tool (askingCanUseTool). request is { toolName, input, title, description,
//                    decisionReason, blockedPath, oneTimeOnly }; signal aborts when the turn is stopped.
//                    Without it the tools of `tools` run without asking (allowedTools)
//   recallLateSteers a steer that the turn it was sent into did not take (the turn's result does not name
//                    it) is taken back instead of running as a turn of its own: an interrupt with
//                    cancel_queued drops it from Claude Code's queue, or ends the turn it already
//                    started. Its input gets an outcome with recalled true (and, when it never ran,
//                    reason 'recalled' and no result). A card uses it, whose loop starts every turn
//                    (src/card.mjs, card k79)
// Returns an object:
//   send(text, delivery)   'steer' | 'queue' | 'replace' (INPUT_PRIORITY); returns { uuid, done }, done
//                          resolving to the outcome (runEngineQuery's fields and userMessageUuids, task)
//   interrupt()            ends the running turn; its inputs get reason 'interrupted'. After endInput
//                          the interrupt request cannot reach Claude Code (measured with the mock API:
//                          the SDK's interrupt() returned only once the background turn's response
//                          ended, card k85), so the `claude` child is stopped as close() does and the
//                          turn that answers a background command ends without a turn.end
//   contextUsage()         Claude Code's getContextUsage({ detail: 'summary' }): the context window use
//                          from the last response's usage, without a token-count request
//   setModel(name), setEffort(level)   the model and the effort of the next model calls, in the same
//                          `claude` child (SDK setModel, applyFlagSettings({ effortLevel }))
//   endInput()             no more input: Claude Code ends once its turns and background commands end
//                          (measured: it waited for the background command and its turn)
//   close()                stops the `claude` child now
//   ended                  resolves to { thrown, stderr } once the query has ended. Inputs still
//                          waiting then get reason 'error' with thrown
//   busy, backgroundTasks, sessionId, transcriptPath, inputEnded, spentUsd (total_cost_usd of the last
//   result: what this query has spent plus, on a resumed session, what the session carried)
export function openEngineQuery({
  cwd,
  env,
  tools = READ_ONLY_TOOLS,
  mcpServers,
  mcpTools = [],
  maxBudgetUsd,
  maxTurns,
  session,
  model,
  effort,
  systemPromptAppend,
  title,
  includePartialMessages = false,
  onMessage,
  onTranscriptPath,
  onTurnStart,
  onResult,
  onStateChange,
  abortController = new AbortController(),
  pathToClaudeCodeExecutable,
  homeDir = os.homedir(),
  context = true,
  askPermission,
  recallLateSteers = false,
} = {}) {
  if (!cwd) throw new Error('openEngineQuery requires "cwd"');
  if (!env?.CLAUDE_CONFIG_DIR || !env.ANTHROPIC_API_KEY) throw new Error('openEngineQuery requires "env" from buildEngineEnv');
  const stderrLines = [];
  let running = null;
  const state = {
    transcriptPath: null,
    agentsMd: null,
    sessionId: session?.sessionId ?? null,
    apiError: null,
    turnRunning: false,
    backgroundTurn: false,
    backgroundTasks: 0,
    interrupting: false,
    replacing: null,
    inputEnded: false,
    spentUsd: null,
    thrown: null,
  };
  const record = {
    transcriptPath: (file) => {
      if (state.transcriptPath === file) return;
      state.transcriptPath = file;
      if (onTranscriptPath) onTranscriptPath(file);
    },
    contextUsage: () => running.getContextUsage({ detail: 'summary' }),
    agentsMd: (judgement) => {
      state.agentsMd = judgement;
    },
    stderr: (text) => {
      stderrLines.push(String(text));
      if (stderrLines.length > 50) stderrLines.shift();
    },
  };
  const options = engineQueryOptions({
    cwd, env, tools, mcpServers, mcpTools, maxBudgetUsd, maxTurns, session, model, effort, systemPromptAppend,
    title, includePartialMessages, abortController, pathToClaudeCodeExecutable, homeDir, context, askPermission, record,
  });

  // The input stream: messages pushed by send, until endInput.
  const pending = [];
  let wake = null;
  const input = async function* () {
    for (;;) {
      while (pending.length) yield pending.shift();
      if (state.inputEnded) return;
      await new Promise((resolve) => {
        wake = resolve;
      });
    }
  };
  const nudge = () => {
    wake?.();
    wake = null;
  };
  // uuid -> resolve of the input's done promise
  const waiters = new Map();
  // uuids of the steer inputs still waiting, and of the ones being taken back (recallLateSteers)
  const steers = new Set();
  const recalling = new Set();
  const changed = () => onStateChange?.();

  const outcomeOf = (result, extra = {}) => ({
    reason: endReason(result, extra),
    result: result?.result ?? null,
    isError: result ? Boolean(result.is_error) || Boolean(extra.interrupted) || Boolean(extra.replaced) : true,
    subtype: result?.subtype ?? null,
    terminalReason: result?.terminal_reason ?? null,
    totalCostUsd: result?.total_cost_usd ?? 0,
    numTurns: result?.num_turns ?? 0,
    usage: result?.usage ?? null,
    sessionId: state.sessionId,
    transcriptPath: state.transcriptPath,
    errors: result?.errors ?? [],
    permissionDenials: result?.permission_denials ?? [],
    apiError: state.apiError,
    thrown: state.thrown ? String(state.thrown.message ?? state.thrown) : null,
    stderr: stderrLines.join('').trim(),
    agentsMd: state.agentsMd,
    userMessageUuids: result?.user_message_uuids ?? (result?.user_message_uuid ? [result.user_message_uuid] : []),
  });

  const onResultMessage = (message) => {
    state.turnRunning = false;
    state.backgroundTurn = false;
    if (typeof message.total_cost_usd === 'number') state.spentUsd = message.total_cost_usd;
    const uuids = message.user_message_uuids ?? (message.user_message_uuid ? [message.user_message_uuid] : []);
    const answered = uuids.filter((uuid) => waiters.has(uuid));
    const interrupted = state.interrupting;
    // A 'now' input ends the running turn: that turn's result does not name the replacing input.
    const replaced = Boolean(state.replacing) && !uuids.includes(state.replacing);
    state.interrupting = false;
    if (!replaced) state.replacing = null;
    const outcome = outcomeOf(message, { interrupted, replaced });
    if (answered.some((uuid) => recalling.has(uuid))) outcome.recalled = true;
    const background = answered.length === 0;
    outcome.task = onResult?.(outcome, { background }) ?? null;
    for (const uuid of answered) {
      const resolve = waiters.get(uuid);
      waiters.delete(uuid);
      steers.delete(uuid);
      recalling.delete(uuid);
      resolve(outcome);
    }
    state.apiError = null;
    if (recallLateSteers && !background && !outcome.recalled) recallSteers();
    changed();
  };

  // The steers still waiting once a turn they were sent into has ended (recallLateSteers). The interrupt
  // is sent at once: Claude Code starts the next queued input as soon as it has written the result.
  // Its response lists the inputs it dropped; an input it did not drop ran as a turn, which the
  // interrupt ended (that turn's result names it, onResultMessage).
  const recallSteers = async () => {
    const late = [...steers].filter((uuid) => waiters.has(uuid) && !recalling.has(uuid));
    if (late.length === 0) return;
    for (const uuid of late) recalling.add(uuid);
    state.interrupting = true;
    let cancelled = [];
    try {
      cancelled = (await running.interrupt({ cancelQueued: true }))?.cancelled ?? [];
    } catch {
      // the query ended: its inputs get reason 'error' (ended)
    }
    for (const uuid of late) {
      if (!cancelled.includes(uuid) || !waiters.has(uuid)) continue;
      const resolve = waiters.get(uuid);
      waiters.delete(uuid);
      steers.delete(uuid);
      recalling.delete(uuid);
      resolve({ ...outcomeOf(null), reason: 'recalled', isError: false, recalled: true, task: null });
    }
    // Nothing ran for the interrupt to end: the next result is not an interrupted one.
    if (![...recalling].some((uuid) => waiters.has(uuid))) state.interrupting = false;
    changed();
  };

  running = query({ prompt: input(), options });
  const ended = (async () => {
    try {
      for await (const message of running) {
        if (message.session_id) state.sessionId = message.session_id;
        if (message.type === 'system' && message.subtype === 'init') {
          state.turnRunning = true;
          state.backgroundTurn = waiters.size === 0;
          onTurnStart?.({ background: state.backgroundTurn });
          changed();
        }
        if (message.type === 'system' && message.subtype === 'background_tasks_changed') {
          state.backgroundTasks = Array.isArray(message.tasks) ? message.tasks.length : 0;
          changed();
        }
        // A refused key comes as an assistant message with error 'authentication_failed' and the text
        // "Invalid API key · Fix external API key", then a result with subtype success (measured, P2b).
        if (message.type === 'assistant' && !message.parent_tool_use_id && message.error) state.apiError = message.error;
        if (onMessage) onMessage(message);
        if (message.type === 'result') onResultMessage(message);
      }
    } catch (error) {
      state.thrown = error;
    }
    state.inputEnded = true;
    state.turnRunning = false;
    state.backgroundTasks = 0;
    const left = outcomeOf(null);
    for (const resolve of waiters.values()) resolve(left);
    waiters.clear();
    changed();
    return { thrown: left.thrown, stderr: left.stderr };
  })();

  return {
    send(text, delivery = 'queue') {
      if (typeof text !== 'string' || !text) throw new Error('send requires a text');
      if (state.inputEnded) throw new Error('the query takes no more input');
      const priority = INPUT_PRIORITY[delivery];
      if (!priority) throw new Error(`unknown delivery "${delivery}"`);
      const uuid = crypto.randomUUID();
      const done = new Promise((resolve) => waiters.set(uuid, resolve));
      if (delivery === 'steer') steers.add(uuid);
      if (delivery === 'replace' && (state.turnRunning || waiters.size > 1)) state.replacing = uuid;
      pending.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, uuid, priority, session_id: '' });
      nudge();
      changed();
      return { uuid, done };
    },
    async interrupt() {
      if (!state.turnRunning) return false;
      if (state.inputEnded) {
        running.close();
        return true;
      }
      state.interrupting = true;
      await running.interrupt();
      return true;
    },
    contextUsage() {
      return record.contextUsage();
    },
    // The model and effort of the turns after this one, in the running `claude` child (SDK setModel,
    // applyFlagSettings effortLevel): the query is not closed and resumed. null effort is the model's
    // default.
    setModel(name) {
      return running.setModel(name);
    },
    setEffort(level) {
      return running.applyFlagSettings({ effortLevel: level ?? null });
    },
    endInput() {
      state.inputEnded = true;
      nudge();
    },
    close() {
      state.inputEnded = true;
      nudge();
      running.close();
    },
    ended,
    get busy() {
      return state.turnRunning || waiters.size > 0;
    },
    get backgroundTasks() {
      return state.backgroundTasks;
    },
    get sessionId() {
      return state.sessionId;
    },
    get transcriptPath() {
      return state.transcriptPath;
    },
    get inputEnded() {
      return state.inputEnded;
    },
    get spentUsd() {
      return state.spentUsd;
    },
  };
}

// Runs one prompt as one query and returns the outcome of its turn. It never throws for a failed
// query: an Error from the SDK's iterator (it throws one after an error result, 2.2) becomes reason
// 'error'. The query ends once Claude Code has ended, so a Bash command the turn moved to the
// background is waited for; the turns Claude Code ran for such commands are in `background`, apart
// from the answer (before card k76 the last of them replaced it).
//   prompt           the user message
//   cwd              working folder of the query
//   env              the whole child environment (buildEngineEnv)
//   tools            built-in tool names (READ_ONLY_TOOLS or WRITE_TOOLS)
//   mcpServers       SDK MCP servers by name ({ peers: createSdkMcpServer(...) }), optional
//   mcpTools         full names of the MCP tools to allow (mcp__peers__peer_send), optional
//   maxBudgetUsd, maxTurns   limits of this one query
//   session          { resume, sessionId, forkSession } (sessionOptions)
//   model, effort, systemPromptAppend, title   optional
//   includePartialMessages   also pass the SDK's stream_event messages to onMessage (text as it streams)
//   onMessage        called with every SDK message as it arrives (the attach screen, P2)
//   onTranscriptPath called once with the query's SDK session file when the query starts (the card's
//                    transcriptPath, P3)
//   abortController, pathToClaudeCodeExecutable   passed to the SDK when given
//   homeDir          the user's home: trust (~/.claude.json), the read-only folders and the project
//                    memory folder are read from it (os.homedir() unless given)
//   context          the convention context (--context / --no-context). false reads no settings file
//                    or CLAUDE.md (settingSources []), no auto memory, and leaves the git status and git
//                    instructions out of the system prompt, as 0.2.2 left out its whole context block.
//                    With it on in a trusted folder the project's AGENTS.md files Claude Code did not load
//                    are added (agentsMdHooks)
// Returns { reason: 'success' | 'error' | 'max_turns' | 'budget', result, isError, subtype,
//   terminalReason, totalCostUsd, numTurns, usage, sessionId, transcriptPath, errors, permissionDenials,
//   apiError, thrown, stderr, agentsMd, background }. agentsMd is judgeAgentsMd's last result, null when the
//   AGENTS.md hooks were not set or never ran. transcriptPath is null when the query ended before Claude Code took
//   the prompt. apiError is the SDK's error kind of the last failed API response
//   ('authentication_failed' for a key the API refused), null when no response failed. background holds
//   { result, totalCostUsd } of each turn Claude Code started for a background command.
// totalCostUsd is the SDK's total_cost_usd: on a resumed or forked session it carries the cost the
// session's transcript saved before this query too (sdk.d.ts SDKResultError.total_cost_usd).
export async function runEngineQuery({ prompt, ...rest } = {}) {
  if (typeof prompt !== 'string' || !prompt) throw new Error('runEngineQuery requires a "prompt"');
  if (!rest.cwd) throw new Error('runEngineQuery requires "cwd"');
  if (!rest.env?.CLAUDE_CONFIG_DIR || !rest.env.ANTHROPIC_API_KEY) throw new Error('runEngineQuery requires "env" from buildEngineEnv');
  const background = [];
  const live = openEngineQuery({
    ...rest,
    onResult: (outcome, { background: unasked }) => {
      if (unasked) background.push({ result: outcome.result, totalCostUsd: outcome.totalCostUsd });
    },
  });
  const { done } = live.send(prompt);
  live.endInput();
  const outcome = await done;
  const { thrown, stderr } = await live.ended;
  const { task, userMessageUuids, ...out } = outcome;
  return { ...out, thrown: out.thrown ?? thrown, stderr, background };
}

// What a query in cwd would get of the project's AGENTS.md, for `claude-peer doctor --context`. It
// starts the query's Claude Code with the query's options but sends no prompt, asks it what it loaded
// (getContextUsage with detail 'summary', which sends no token-count request) and closes it. Returns { state, claudeMd, files: [{ path, by }] }:
//   state 'off'        the convention context is off: nothing is added
//         'untrusted'  the folder is not trusted: nothing is added (files have by 'none')
//         'checked'    files as judgeAgentsMd gives them; by 'unknown' when Claude Code did not answer
export async function inspectAgentsMd({ cwd, env, homeDir = os.homedir(), context = true, pathToClaudeCodeExecutable } = {}) {
  if (!context) return { state: 'off', claudeMd: null, files: [] };
  const settingSources = settingSourcesFor(cwd, homeDir);
  if (!settingSources.includes('project')) {
    return { state: 'untrusted', claudeMd: null, files: agentsMdAtStart(cwd, homeDir).files.map((file) => ({ path: file, by: 'none' })) };
  }
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const input = async function* () {
    await held;
  };
  const memoryDir = projectMemoryDir(cwd, homeDir);
  const options = {
    cwd,
    env,
    tools: [],
    permissionMode: ENGINE_PERMISSION_MODE,
    settingSources,
    strictMcpConfig: true,
    persistSession: false,
    settings: engineSettings({ context, memoryDir, trusted: true }),
    settingsDelivery: ENGINE_SETTINGS_DELIVERY,
  };
  if (pathToClaudeCodeExecutable) options.pathToClaudeCodeExecutable = pathToClaudeCodeExecutable;
  const q = query({ prompt: input(), options });
  const drained = (async () => {
    try {
      for await (const message of q) void message;
    } catch {
      // the query is closed below
    }
  })();
  try {
    const loaded = await loadedMemoryFiles(() => q.getContextUsage({ detail: 'summary' }));
    return { state: 'checked', ...judgeAgentsMd({ cwd, homeDir, loaded }) };
  } finally {
    release();
    q.close();
    await drained;
  }
}
