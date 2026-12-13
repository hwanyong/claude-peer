// The execution engine on the Claude Agent SDK (docs/03-agent-sdk-migration.md, P1). runEngineQuery
// wraps one SDK query(): one prompt, run to its result message. prepareEngineConfigDir makes the
// CLAUDE_CONFIG_DIR that claude-peer gives every query (section 7.1, choice ①: the user's global
// CLAUDE.md, rules and skills through symbolic links, none of the user's settings.json or plugins).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { buildSanitizedCommandEnv, dropParentSessionEnv } from './child-env.mjs';
import { createReadOnlyFolderCheck, isTrustedFolder, memoryDirFor, resolveProjectRoot } from './conventions.mjs';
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

// 'default': a tool outside allowedTools asks for permission, and with no canUseTool to answer, the
// SDK refuses it (a permission_denials entry). 'dontAsk' is not used: with CLAUDE_CODE_SUBPROCESS_ENV_SCRUB
// set, Claude Code 2.1.341 runs it as 'default' anyway and writes "Permission mode forced to default"
// to stderr on every query (docs/03-agent-sdk-migration.md 2.5).
export const ENGINE_PERMISSION_MODE = 'default';

// The Claude Code executable a query runs. With `configured` (CLAUDE_PEER_CLAUDE_EXECUTABLE or
// config.json claudeExecutable, src/config.mjs) that path is passed as pathToClaudeCodeExecutable.
// Without it the SDK takes the binary of its platform package, looked up from the SDK the way SDK
// 0.3.341 looks it up (sdk.mjs: @anthropic-ai/claude-agent-sdk-<platform>-<arch>/claude, on Linux the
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

// The whole environment of the SDK's `claude` child (the SDK's `env` replaces it). Starts from base
// without the parent Claude Code session's variables, claude-peer's own settings and Anthropic
// credentials, then sets the API key, the config folder, and CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1 so
// the child's Bash commands do not see the key (2.2, env scrub). extra is added last.
export function buildEngineEnv({ apiKey, configDir, base = process.env, extra = {} } = {}) {
  if (!apiKey) throw new Error('buildEngineEnv requires "apiKey"');
  if (!configDir) throw new Error('buildEngineEnv requires "configDir"');
  const env = dropParentSessionEnv(buildSanitizedCommandEnv(base));
  return {
    ...env,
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

// Why a query ended. 'budget' and 'max_turns' are the card's exitReason values.
function endReason(result) {
  if (!result) return 'error';
  if (result.subtype === 'error_max_budget_usd') return 'budget';
  if (result.subtype === 'error_max_turns') return 'max_turns';
  if (result.is_error || result.subtype !== 'success') return 'error';
  return 'success';
}

// Runs one SDK query to its end and returns its outcome. It never throws for a failed query: an
// Error from the SDK's iterator (it throws one after an error result, 2.2) becomes reason 'error'.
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
//                    instructions out of the system prompt, as 0.2.2 left out its whole context block
// Returns { reason: 'success' | 'error' | 'max_turns' | 'budget', result, isError, subtype,
//   terminalReason, totalCostUsd, numTurns, usage, sessionId, transcriptPath, errors, permissionDenials,
//   apiError, thrown, stderr }. transcriptPath is null when the query ended before Claude Code took
//   the prompt. apiError is the SDK's error kind of the last failed API response
//   ('authentication_failed' for a key the API refused), null when no response failed.
// totalCostUsd is the SDK's total_cost_usd: on a resumed or forked session it carries the cost the
// session's transcript saved before this query too (sdk.d.ts SDKResultError.total_cost_usd).
export async function runEngineQuery({
  prompt,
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
  abortController,
  pathToClaudeCodeExecutable,
  homeDir = os.homedir(),
  context = true,
} = {}) {
  if (typeof prompt !== 'string' || !prompt) throw new Error('runEngineQuery requires a "prompt"');
  if (!cwd) throw new Error('runEngineQuery requires "cwd"');
  if (!env?.CLAUDE_CONFIG_DIR || !env.ANTHROPIC_API_KEY) throw new Error('runEngineQuery requires "env" from buildEngineEnv');
  const memoryDir = context ? projectMemoryDir(cwd, homeDir) : null;
  const settingSources = context ? settingSourcesFor(cwd, homeDir) : [];
  let transcriptPath = null;
  const recordTranscriptPath = (file) => {
    if (transcriptPath === file) return;
    transcriptPath = file;
    if (onTranscriptPath) onTranscriptPath(file);
  };
  const options = {
    cwd,
    env,
    tools: [...tools],
    allowedTools: [...tools, ...mcpTools],
    permissionMode: ENGINE_PERMISSION_MODE,
    settingSources,
    systemPrompt: { type: 'preset', preset: 'claude_code', ...(systemPromptAppend ? { append: systemPromptAppend } : {}) },
    hooks: {
      ...pathGuardHooks(createPathGuard({ cwd, homeDir, memoryDir, context })),
      ...transcriptPathHooks(recordTranscriptPath),
    },
    includeHookEvents: true,
    strictMcpConfig: true,
    settings: engineSettings({ context, memoryDir, trusted: settingSources.includes('project') }),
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
  const stderrLines = [];
  options.stderr = (text) => {
    stderrLines.push(String(text));
    if (stderrLines.length > 50) stderrLines.shift();
  };

  let result = null;
  let sessionId = options.sessionId ?? null;
  let apiError = null;
  let thrown = null;
  try {
    for await (const message of query({ prompt, options })) {
      if (message.session_id) sessionId = message.session_id;
      if (message.type === 'result') result = message;
      // A refused key comes as an assistant message with error 'authentication_failed' and the text
      // "Invalid API key · Fix external API key", then a result with subtype success (measured, P2b).
      if (message.type === 'assistant' && !message.parent_tool_use_id && message.error) apiError = message.error;
      if (onMessage) onMessage(message);
    }
  } catch (error) {
    thrown = error;
  }
  return {
    reason: endReason(result),
    result: result?.result ?? null,
    isError: result ? Boolean(result.is_error) : true,
    subtype: result?.subtype ?? null,
    terminalReason: result?.terminal_reason ?? null,
    totalCostUsd: result?.total_cost_usd ?? 0,
    numTurns: result?.num_turns ?? 0,
    usage: result?.usage ?? null,
    sessionId,
    transcriptPath,
    errors: result?.errors ?? [],
    permissionDenials: result?.permission_denials ?? [],
    apiError,
    thrown: thrown ? String(thrown.message ?? thrown) : null,
    stderr: stderrLines.join('').trim(),
  };
}
