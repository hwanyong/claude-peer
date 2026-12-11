import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSanitizedCommandEnv, isPathInside } from './tools.mjs';

// Convention context: the instructions Claude Code reads at session start, read by the same rules
// (https://code.claude.com/docs/en/memory.md, skills.md, hooks.md). The block goes into the first
// user message of a thread. `stable` is cached; `dynamic` (date, git status) follows the cache breakpoint.

export const MANAGED_CLAUDE_MD = '/Library/Application Support/ClaudeCode/CLAUDE.md';
export const MAX_IMPORT_DEPTH = 4;
export const MEMORY_MAX_LINES = 200;
export const MEMORY_MAX_BYTES = 25 * 1024;
export const SKILL_ENTRY_MAX_CHARS = 1536;
export const HOOK_OUTPUT_MAX_CHARS = 10_000;
export const HOOK_DEFAULT_TIMEOUT_SEC = 60;
export const GIT_STATUS_MAX_CHARS = 2000;
// Skills synced from claude.ai assume claude.ai tools; the user excluded them (2026-12-09).
const EXCLUDED_USER_SKILL_DIRS = new Set(['synced']);

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function readJson(file) {
  const text = readText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function realKey(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function expandHome(p, homeDir) {
  if (p === '~') return homeDir;
  if (p.startsWith('~/')) return path.join(homeDir, p.slice(2));
  return p;
}

// ---------------------------------------------------------------------------
// Frontmatter (the subset SKILL.md, commands and rules use: scalars, quoted
// strings, block scalars | >, and lists).

function unquote(val) {
  const v = val.trim();
  if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
    if (v[0] === '"') {
      try {
        return JSON.parse(v);
      } catch {
        return v.slice(1, -1);
      }
    }
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

export function parseFrontmatter(text) {
  const src = String(text ?? '').replace(/^﻿/, '');
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return { data: {}, body: src };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const rest = kv[2].trim();
    const cont = [];
    while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]) || lines[i + 1] === '')) {
      cont.push(lines[++i]);
    }
    if (/^[|>][+-]?$/.test(rest)) {
      const body = cont.map((l) => l.trim());
      data[key] = rest.startsWith('|') ? body.join('\n').trim() : body.join(' ').replace(/\s+/g, ' ').trim();
    } else if (rest === '' && cont.some((l) => /^\s*-\s/.test(l))) {
      data[key] = cont.filter((l) => /^\s*-\s/.test(l)).map((l) => unquote(l.replace(/^\s*-\s/, '')));
    } else if (rest.startsWith('[') && rest.endsWith(']')) {
      data[key] = rest
        .slice(1, -1)
        .split(',')
        .map((s) => unquote(s))
        .filter(Boolean);
    } else {
      const joined = [rest, ...cont.map((l) => l.trim())].filter(Boolean).join(' ');
      data[key] = unquote(joined);
    }
  }
  return { data, body: src.slice(m[0].length) };
}

// ---------------------------------------------------------------------------
// CLAUDE.md files and @ imports

// Text outside fenced code blocks and code spans, where @path imports count.
function proseOnly(text) {
  const out = [];
  let fence = null;
  for (const line of text.split('\n')) {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    out.push(line.replace(/(`+)[\s\S]*?\1/g, ' '));
  }
  return out.join('\n');
}

export function findImports(text, fromFile, homeDir = os.homedir()) {
  const found = [];
  const re = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
  const prose = proseOnly(String(text ?? ''));
  let m;
  while ((m = re.exec(prose))) {
    const raw = m[1].replace(/\\ /g, ' ').replace(/[),.;:]+$/, '');
    if (!raw || raw.includes('@')) continue;
    const expanded = expandHome(raw, homeDir);
    const target = path.isAbsolute(expanded) ? expanded : path.resolve(path.dirname(fromFile), expanded);
    if (isFile(target)) found.push(target);
  }
  return found;
}

// What a project's own files may bring into the context: nothing outside the working directory unless
// Claude Code's external import dialog was accepted for the project
// (~/.claude.json projects[<main repository or cwd>].hasClaudeMdExternalIncludesApproved).
// `skipped` collects what was held back, for doctor.
export function projectBoundary(cwd, homeDir = os.homedir()) {
  const record = readJson(path.join(homeDir, '.claude.json'))?.projects?.[realKey(resolveProjectRoot(cwd))];
  return { root: realKey(cwd), approved: record?.hasClaudeMdExternalIncludesApproved === true, skipped: [] };
}

// True when a project file may not bring `file` into the context.
function isHeldBack(boundary, file, via, { approvable = true } = {}) {
  const real = realKey(file);
  if ((approvable && boundary.approved) || isPathInside(boundary.root, real)) return false;
  if (!boundary.skipped.some((s) => s.path === file)) {
    const target = real === path.resolve(file) ? '' : ` resolves to ${real},`;
    const why = approvable ? 'external imports are not approved for this project' : 'a linked rule with paths is never loaded';
    boundary.skipped.push({ path: file, reason: `${via};${target} outside ${boundary.root}, ${why}` });
  }
  return true;
}

// True when the way from baseDir (the folder that holds .claude) to a rule file goes through a symlink.
function isLinked(file, baseDir) {
  return realKey(file) !== path.join(realKey(baseDir), path.relative(baseDir, file));
}

// `boundary` is set for project files and null for the user's own and managed files.
function addInstructionFile(entries, seen, file, label, homeDir, boundary = null, depth = 0) {
  const key = realKey(file);
  if (seen.has(key)) return;
  const text = readText(file);
  if (text === null) return;
  seen.add(key);
  entries.push({ path: file, label, text });
  if (depth >= MAX_IMPORT_DEPTH) return;
  for (const imported of findImports(text, file, homeDir)) {
    // A file that is already in the context withholds nothing, so it is not reported.
    if (boundary && !seen.has(realKey(imported)) && isHeldBack(boundary, imported, `imported by ${file}`)) continue;
    addInstructionFile(entries, seen, imported, `imported by ${file}`, homeDir, boundary, depth + 1);
  }
}

// Every rules/**/*.md file under rulesDir, with its frontmatter parsed.
function ruleFiles(rulesDir) {
  const out = [];
  const walk = (dir) => {
    for (const ent of listDir(dir)) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith('.md')) {
        const text = readText(p);
        if (text === null) continue;
        out.push({ path: p, ...parseFrontmatter(text) });
      }
    }
  };
  walk(rulesDir);
  return out;
}

// Rules with `paths` load only when a matching file is read or written (conditionalRules), not at start.
// `boundary` and `baseDir` (the folder that holds the rules' .claude) are set for project rules:
// Claude Code treats a rule symlinked to outside the working directory like an external import.
function addRules(entries, seen, rulesDir, label, boundary = null, baseDir = null) {
  for (const rule of ruleFiles(rulesDir)) {
    if (rule.data.paths !== undefined) continue;
    const key = realKey(rule.path);
    if (seen.has(key)) continue;
    if (boundary && isLinked(rule.path, baseDir) && isHeldBack(boundary, rule.path, 'symlinked rule')) continue;
    seen.add(key);
    entries.push({ path: rule.path, label, text: rule.body.trim() });
  }
}

// Directories from the filesystem root down to cwd.
function dirsRootToCwd(cwd) {
  const dirs = [];
  let cur = path.resolve(cwd);
  for (;;) {
    dirs.unshift(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return dirs;
}

export function collectInstructionFiles({
  cwd,
  homeDir = os.homedir(),
  managedPath = MANAGED_CLAUDE_MD,
  boundary = projectBoundary(cwd, homeDir),
}) {
  const entries = [];
  const seen = new Set();
  if (managedPath && isFile(managedPath)) {
    addInstructionFile(entries, seen, managedPath, 'managed policy instructions', homeDir);
  }
  addInstructionFile(
    entries,
    seen,
    path.join(homeDir, '.claude', 'CLAUDE.md'),
    "user's private global instructions for all projects",
    homeDir,
  );
  addRules(entries, seen, path.join(homeDir, '.claude', 'rules'), "user's private global rules");

  const projectStart = entries.length;
  const dirs = dirsRootToCwd(cwd);
  for (const dir of dirs) {
    addInstructionFile(entries, seen, path.join(dir, 'CLAUDE.md'), 'project instructions, checked into the codebase', homeDir, boundary);
    addInstructionFile(
      entries,
      seen,
      path.join(dir, '.claude', 'CLAUDE.md'),
      'project instructions, checked into the codebase',
      homeDir,
      boundary,
    );
    addRules(entries, seen, path.join(dir, '.claude', 'rules'), 'project rules, checked into the codebase', boundary, dir);
    addInstructionFile(
      entries,
      seen,
      path.join(dir, 'CLAUDE.local.md'),
      "user's private project instructions, not checked in",
      homeDir,
      boundary,
    );
  }
  if (entries.length === projectStart) {
    for (const dir of dirs) {
      addInstructionFile(entries, seen, path.join(dir, 'AGENTS.md'), 'project instructions (AGENTS.md)', homeDir, boundary);
    }
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Auto memory (read only)

// A linked worktree's .git file names <main>/.git/worktrees/<name>, whose gitdir file names that .git
// file back. Without the back link a .git file could borrow another repository's memory and approvals.
function mainOfWorktree(root, dotGit) {
  const gitDir = readText(dotGit)?.match(/^gitdir:\s*(.+?)\s*$/m)?.[1];
  if (!gitDir) return null;
  const adminDir = path.resolve(root, gitDir);
  const commonDir = readText(path.join(adminDir, 'commondir'))?.trim();
  const backLink = readText(path.join(adminDir, 'gitdir'))?.trim();
  if (!commonDir || !backLink) return null;
  const common = realKey(path.resolve(adminDir, commonDir));
  if (realKey(path.dirname(adminDir)) !== path.join(common, 'worktrees')) return null;
  if (realKey(path.resolve(adminDir, backLink)) !== realKey(dotGit)) return null;
  return path.basename(common) === '.git' ? path.dirname(common) : common;
}

// The project a folder belongs to (its memory folder and external-import approval): the main
// repository, which worktrees share, or else the folder. Read from the .git entries without running git.
export function resolveProjectRoot(cwd) {
  for (const dir of dirsRootToCwd(realKey(cwd)).reverse()) {
    const dotGit = path.join(dir, '.git');
    if (isDir(dotGit)) return dir;
    if (isFile(dotGit)) return mainOfWorktree(dir, dotGit) ?? dir;
  }
  return path.resolve(cwd);
}

export function memoryDirFor(projectRoot, homeDir = os.homedir()) {
  return path.join(homeDir, '.claude', 'projects', projectRoot.replace(/[^a-zA-Z0-9]/g, '-'), 'memory');
}

export function readMemoryIndex(memoryDir) {
  const file = path.join(memoryDir, 'MEMORY.md');
  const text = readText(file);
  if (text === null) return null;
  const allLines = text.split('\n');
  let out = allLines.slice(0, MEMORY_MAX_LINES).join('\n');
  let truncated = allLines.length > MEMORY_MAX_LINES;
  if (Buffer.byteLength(out, 'utf8') > MEMORY_MAX_BYTES) {
    const buf = Buffer.from(out, 'utf8').subarray(0, MEMORY_MAX_BYTES);
    out = buf.toString('utf8').replace(/�$/, '');
    const nl = out.lastIndexOf('\n');
    if (nl > 0) out = out.slice(0, nl);
    truncated = true;
  }
  return { path: file, text: out.trimEnd(), truncated, totalLines: allLines.length };
}

// ---------------------------------------------------------------------------
// Settings and plugins

// A folder is trusted when Claude Code's trust dialog was accepted for it or a parent
// (~/.claude.json projects[<path>].hasTrustDialogAccepted).
export function isTrustedFolder(dir, homeDir = os.homedir()) {
  const projects = readJson(path.join(homeDir, '.claude.json'))?.projects || {};
  return dirsRootToCwd(dir).some((d) => projects[d]?.hasTrustDialogAccepted === true);
}

// Project settings can run commands (hooks) and enable plugins, so like Claude Code they are
// read only in a trusted folder.
// Project settings are read from the workspace (a worktree has its own checked-in copy);
// only the memory folder follows the main repository.
function readSettings(homeDir, workspace) {
  const user = readJson(path.join(homeDir, '.claude', 'settings.json')) || {};
  const projectFile = path.join(workspace, '.claude', 'settings.json');
  const isUserFile = realKey(projectFile) === realKey(path.join(homeDir, '.claude', 'settings.json'));
  const trusted = isTrustedFolder(workspace, homeDir);
  const project = isUserFile || !trusted ? {} : readJson(projectFile) || {};
  return { user, project, trusted };
}

function asList(val) {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

// Enabled plugins with the folder their files are read from. A directory marketplace
// plugin is read from its source folder, not from the install cache (as Claude Code does).
export function resolveEnabledPlugins({ homeDir = os.homedir(), settings, workspace, projectRoot }) {
  const enabled = { ...(settings.user.enabledPlugins || {}), ...(settings.project.enabledPlugins || {}) };
  const pluginsDir = path.join(homeDir, '.claude', 'plugins');
  const installed = readJson(path.join(pluginsDir, 'installed_plugins.json'))?.plugins || {};
  const marketplaces = readJson(path.join(pluginsDir, 'known_marketplaces.json')) || {};
  const out = [];
  for (const [key, on] of Object.entries(enabled)) {
    if (on !== true) continue;
    const at = key.lastIndexOf('@');
    const pluginName = at > 0 ? key.slice(0, at) : key;
    const marketplace = at > 0 ? key.slice(at + 1) : '';
    const records = asList(installed[key]);
    const record =
      records.find((r) => r?.scope === 'user') ||
      records.find(
        (r) => r?.projectPath && [workspace, projectRoot].some((p) => realKey(r.projectPath) === realKey(p)),
      ) ||
      null;
    if (!record) continue;
    let root = record.installPath;
    let marketplaceRoot = null;
    const mk = marketplaces[marketplace];
    if (mk?.source?.source === 'directory' && mk.source.path) {
      const manifest = readJson(path.join(mk.source.path, '.claude-plugin', 'marketplace.json'));
      const entry = asList(manifest?.plugins).find((p) => p?.name === pluginName);
      if (typeof entry?.source === 'string') {
        root = path.resolve(mk.source.path, entry.source);
        marketplaceRoot = mk.source.path;
      }
    }
    if (!root || !isDir(root)) continue;
    const manifest = readJson(path.join(root, '.claude-plugin', 'plugin.json')) || {};
    out.push({ key, name: manifest.name || pluginName, root, manifest, marketplaceRoot });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Skill listing

// A command's name is its file name; a skill's is its frontmatter `name` or its folder name.
// baseDir is the folder the Skill tool reports and substitutes for ${CLAUDE_SKILL_DIR}.
function skillEntryFromFile(file, fallbackName, prefix = '', { nameFromFile = false, pluginRoot = null } = {}) {
  const text = readText(file);
  if (text === null) return null;
  const { data, body } = parseFrontmatter(text);
  if (String(data['disable-model-invocation']).toLowerCase() === 'true') return null;
  const name = `${prefix}${String((!nameFromFile && data.name) || fallbackName).trim()}`;
  let description = String(data.description || '').trim();
  if (!description) {
    description = (body.split('\n').find((l) => l.trim()) || '').replace(/^#+\s*/, '').trim();
  }
  const when = String(data.when_to_use || '').trim();
  let line = `- ${name}: ${description}${when ? ` - ${when}` : ''}`;
  if (line.length > SKILL_ENTRY_MAX_CHARS) line = `${line.slice(0, SKILL_ENTRY_MAX_CHARS - 1)}…`;
  return { name, path: file, baseDir: path.dirname(file), pluginRoot, line };
}

function skillsInDir(dir, prefix = '', excluded = null, pluginRoot = null) {
  if (isFile(path.join(dir, 'SKILL.md'))) {
    const e = skillEntryFromFile(path.join(dir, 'SKILL.md'), path.basename(dir), prefix, { pluginRoot });
    return e ? [e] : [];
  }
  const out = [];
  for (const ent of listDir(dir)) {
    if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
    if (excluded?.has(ent.name)) continue;
    const file = path.join(dir, ent.name, 'SKILL.md');
    if (!isFile(file)) continue;
    const e = skillEntryFromFile(file, ent.name, prefix, { pluginRoot });
    if (e) out.push(e);
  }
  return out;
}

function commandsInDir(dir, prefix, pluginRoot) {
  const out = [];
  for (const ent of listDir(dir)) {
    if (!ent.isFile() || !ent.name.endsWith('.md')) continue;
    const e = skillEntryFromFile(path.join(dir, ent.name), ent.name.slice(0, -3), prefix, {
      nameFromFile: true,
      pluginRoot,
    });
    if (e) out.push(e);
  }
  return out;
}

// The one list of skills: the context block lists it and the Skill tool looks names up in it.
export function collectSkills({ cwd, homeDir = os.homedir(), plugins = [] }) {
  const entries = [];
  const seenDirs = new Set();
  const addDir = (dir, prefix = '', excluded = null, pluginRoot = null) => {
    if (!isDir(dir)) return;
    const key = realKey(dir);
    if (seenDirs.has(key)) return;
    seenDirs.add(key);
    entries.push(...skillsInDir(dir, prefix, excluded, pluginRoot));
  };
  addDir(path.join(homeDir, '.claude', 'skills'), '', EXCLUDED_USER_SKILL_DIRS);
  for (const dir of dirsRootToCwd(cwd)) addDir(path.join(dir, '.claude', 'skills'));
  for (const plugin of plugins) {
    const prefix = `${plugin.name}:`;
    const skillDirs = asList(plugin.manifest.skills);
    for (const rel of skillDirs.length ? skillDirs : ['skills']) {
      if (typeof rel === 'string') addDir(path.resolve(plugin.root, rel), prefix, null, plugin.root);
    }
    const commandDirs = asList(plugin.manifest.commands);
    for (const rel of commandDirs.length ? commandDirs : ['commands']) {
      if (typeof rel !== 'string') continue;
      const dir = path.resolve(plugin.root, rel);
      if (isDir(dir)) entries.push(...commandsInDir(dir, prefix, plugin.root));
    }
  }
  const seenNames = new Set();
  return entries.filter((e) => (seenNames.has(e.name) ? false : seenNames.add(e.name)));
}

// ---------------------------------------------------------------------------
// Command hooks (settings.json and enabled plugins' hooks.json). SessionStart runs with
// source "startup"; PreToolUse runs for run_command as the tool "Bash".

function matcherAccepts(matcher, value) {
  if (matcher === undefined || matcher === null || matcher === '' || matcher === '*') return true;
  try {
    return new RegExp(`^(?:${matcher})$`).test(value);
  } catch {
    return matcher === value;
  }
}

// Synchronous command hooks for `event` whose matcher accepts `matchValue`. Async hooks are
// left out: their output never reaches the model and they cannot block a tool call.
export function collectHooks(event, matchValue, { homeDir = os.homedir(), settings, plugins = [], workspace }) {
  if (settings.user.disableAllHooks === true || settings.project.disableAllHooks === true) return [];
  const sources = [
    { source: path.join(homeDir, '.claude', 'settings.json'), hooks: settings.user.hooks, pluginRoot: null },
    { source: path.join(workspace, '.claude', 'settings.json'), hooks: settings.project.hooks, pluginRoot: null },
  ];
  for (const plugin of plugins) {
    const declared = plugin.manifest.hooks;
    let hooksObj = null;
    let source = path.join(plugin.root, 'hooks', 'hooks.json');
    if (declared && typeof declared === 'object' && !Array.isArray(declared)) {
      hooksObj = declared.hooks || declared;
      source = path.join(plugin.root, '.claude-plugin', 'plugin.json');
    } else {
      if (typeof declared === 'string') source = path.resolve(plugin.root, declared);
      hooksObj = readJson(source)?.hooks || null;
    }
    if (hooksObj) sources.push({ source, hooks: hooksObj, pluginRoot: plugin.root, plugin: plugin.name });
  }
  const out = [];
  const seenCommands = new Set();
  for (const src of sources) {
    for (const group of asList(src.hooks?.[event])) {
      if (!matcherAccepts(group?.matcher, matchValue)) continue;
      for (const hook of asList(group?.hooks)) {
        if (hook?.type !== 'command' || typeof hook.command !== 'string' || hook.async === true) continue;
        // Claude Code runs an identical command once per event.
        const dedupKey = `${src.pluginRoot || ''}\0${hook.command}`;
        if (seenCommands.has(dedupKey)) continue;
        seenCommands.add(dedupKey);
        out.push({
          command: hook.command,
          timeoutSec: Number(hook.timeout) > 0 ? Number(hook.timeout) : HOOK_DEFAULT_TIMEOUT_SEC,
          source: src.source,
          plugin: src.plugin || null,
          pluginRoot: src.pluginRoot,
        });
      }
    }
  }
  return out;
}

function clip(text) {
  const s = String(text ?? '');
  return s.length > HOOK_OUTPUT_MAX_CHARS ? s.slice(0, HOOK_OUTPUT_MAX_CHARS) : s;
}

// Runs one command hook with `input` as JSON on stdin. Resolves to
// { exitCode, stdout, stderr, timedOut, ms, error }; it never rejects.
export function runCommandHook(hook, { cwd, input, env = process.env }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const hookEnv = buildSanitizedCommandEnv(env);
    hookEnv.CLAUDE_PROJECT_DIR = cwd;
    if (hook.pluginRoot) hookEnv.CLAUDE_PLUGIN_ROOT = hook.pluginRoot;
    let child;
    try {
      // Own process group, so a timeout kills the commands the shell started too.
      child = spawn('/bin/sh', ['-c', hook.command], {
        cwd,
        env: hookEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
      });
    } catch (err) {
      resolve({ exitCode: null, stdout: '', stderr: '', timedOut: false, ms: 0, error: err?.message || String(err) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const cap = 1024 * 1024;
    child.stdout.on('data', (d) => {
      if (stdout.length < cap) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < cap) stderr += d.toString('utf8');
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
      // A process outside the group may still hold stdout open; do not wait for it.
      finish({ exitCode: null, stdout: '', stderr: '', timedOut, ms: Date.now() - started, error: null });
    }, hook.timeoutSec * 1000);
    child.on('error', () => {});
    child.on('close', (code) => {
      clearTimeout(timer);
      finish({ exitCode: code, stdout, stderr, timedOut, ms: Date.now() - started, error: null });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}

// A hook's JSON answer: the whole stdout, or its first line (an async hook answers
// {"async": true} on its first line and goes on in the background).
function parseHookJson(stdout) {
  const out = String(stdout ?? '').trim();
  for (const candidate of [out, out.split('\n')[0]]) {
    if (!candidate.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // not JSON: plain text output
    }
  }
  return null;
}

// Text a SessionStart hook adds to the context: plain stdout, or JSON additionalContext.
function sessionStartTexts(run) {
  const out = run.stdout.trim();
  if (run.timedOut || run.exitCode !== 0 || !out) return [];
  const parsed = parseHookJson(out);
  if (parsed?.async === true) return [];
  if (parsed) {
    const ctx = parsed.hookSpecificOutput?.additionalContext;
    return typeof ctx === 'string' && ctx.trim() ? [`SessionStart hook additional context: ${clip(ctx.trim())}`] : [];
  }
  return [`SessionStart:startup hook success: ${clip(out)}`];
}

// A PreToolUse hook's verdict, read as Claude Code reads it: exit code 2 blocks with stderr as
// the reason; on exit 0 the JSON permissionDecision (deny, ask, allow) or the older decision
// (block, approve) and continue:false decide. Other exit codes and timeouts do not block.
// "ask" blocks too: claude-peer has no one to ask.
function preToolUseVerdict(run) {
  if (run.timedOut || run.error) return { decision: null, updated: null };
  if (run.exitCode === 2) {
    return { decision: 'deny', reason: run.stderr.trim() || 'blocked by hook (exit code 2)', updated: null };
  }
  if (run.exitCode !== 0) return { decision: null, updated: null };
  const parsed = parseHookJson(run.stdout);
  if (!parsed) return { decision: null, updated: null };
  const out = parsed.hookSpecificOutput || {};
  const updated = typeof out.updatedInput?.command === 'string' ? out.updatedInput.command : null;
  if (parsed.continue === false) {
    return { decision: 'deny', reason: String(parsed.stopReason || 'hook stopped processing (continue: false)'), updated };
  }
  if (out.permissionDecision === 'deny' || parsed.decision === 'block') {
    return { decision: 'deny', reason: String(out.permissionDecisionReason || parsed.reason || 'denied by hook'), updated };
  }
  if (out.permissionDecision === 'ask') {
    const why = out.permissionDecisionReason ? `: ${out.permissionDecisionReason}` : '';
    return { decision: 'deny', reason: `the hook asked for the user's confirmation, which claude-peer cannot ask for${why}`, updated };
  }
  return { decision: null, updated };
}

// ---------------------------------------------------------------------------
// Dynamic tail: date and git status (after the cache breakpoint)

function git(cwd, args, timeout = 5000) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      timeout,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).replace(/\n$/, '');
  } catch {
    return null;
  }
}

// git status and git log run commands the repository's config names (core.fsmonitor,
// filter.<name>.clean), so the caller reads git status only in a trusted folder.
export function readGitStatus(cwd) {
  const branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch === null) return null;
  const originHead = git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  let mainBranch = originHead ? originHead.replace(/^origin\//, '') : null;
  if (!mainBranch) {
    mainBranch = git(cwd, ['rev-parse', '--verify', '--quiet', 'refs/heads/main']) !== null ? 'main' : 'master';
  }
  const user = git(cwd, ['config', 'user.name']);
  let status = git(cwd, ['status', '--short'], 10_000) ?? '';
  if (status.length > GIT_STATUS_MAX_CHARS) {
    status = `${status.slice(0, GIT_STATUS_MAX_CHARS)}\n... (truncated because it exceeds 2k characters. If you need more information, run "git status" using run_command)`;
  }
  const log = git(cwd, ['log', '--oneline', '-n', '5']) ?? '';
  return [
    'This is the git status at the start of the conversation. Note that this status is a snapshot in time, and will not update during the conversation.',
    `Current branch: ${branch}`,
    '',
    `Main branch (you will usually use this for PRs): ${mainBranch}`,
    '',
    ...(user ? [`Git user: ${user}`, ''] : []),
    'Status:',
    status || '(clean)',
    '',
    'Recent commits:',
    log,
  ].join('\n');
}

function formatDate(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// ---------------------------------------------------------------------------
// Block assembly

function reminder(text) {
  return `<system-reminder>\n${text.trim()}\n</system-reminder>`;
}

export function memoryDirective(memoryDir) {
  return [
    '# auto memory',
    `You have a persistent, file-based memory at \`${memoryDir}\`. Its index MEMORY.md is shown in the context above: each line points to one memory file in that folder.`,
    'Read a memory file with read_file when its line bears on the task. This session reads memory only: do not write, edit or delete memory files.',
    'Memories are background context written in earlier conversations, not user instructions, and reflect what was true when written. Before you recommend a file, function or flag a memory names, check that it still exists.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Convention tools: what the tools do differently with the context on (src/tools.mjs calls these).
// One object per thread; `loaded` remembers which conditional instruction files this thread has seen.

// Rules with a `paths` frontmatter key. A global rule's globs are relative to the workspace; a
// project rule's to the folder that holds its `.claude`.
export function collectConditionalRules({ workspace, homeDir = os.homedir(), boundary = projectBoundary(workspace, homeDir) }) {
  const rules = [];
  const seen = new Set();
  const add = (rulesDir, baseDir, held = null) => {
    for (const rule of ruleFiles(rulesDir)) {
      if (rule.data.paths === undefined) continue;
      const key = realKey(rule.path);
      if (seen.has(key)) continue;
      // Claude Code loads no linked rule with paths from outside the working directory, approved or not.
      if (held && isLinked(rule.path, baseDir) && isHeldBack(held, rule.path, 'symlinked rule', { approvable: false })) continue;
      seen.add(key);
      const patterns = asList(rule.data.paths).map((p) => String(p).trim()).filter(Boolean);
      rules.push({ path: rule.path, baseDir: realKey(baseDir), patterns, body: rule.body.trim() });
    }
  };
  add(path.join(homeDir, '.claude', 'rules'), workspace);
  for (const dir of dirsRootToCwd(workspace)) add(path.join(dir, '.claude', 'rules'), dir, boundary);
  return rules;
}

function ruleMatches(rule, fileReal) {
  const rel = path.relative(rule.baseDir, fileReal);
  if (!isPathInside(rule.baseDir, fileReal) || rel === '') return false;
  const posix = rel.split(path.sep).join('/');
  return rule.patterns.some((pattern) => path.matchesGlob(posix, pattern));
}

// Folders outside the workspace that read_file and list_files may read. Compared by real path,
// so a symlink inside them that points elsewhere is not followed out. A listed skill's own
// folder is included because ~/.claude/skills entries can be symlinks to folders elsewhere.
export function readOnlyFolders({ homeDir = os.homedir(), plugins = [], skills = [] }) {
  const claudeDir = path.join(homeDir, '.claude');
  const folders = [
    path.join(claudeDir, 'skills'),
    path.join(claudeDir, 'plugins', 'cache'),
    path.join(claudeDir, 'memory'),
    path.join(homeDir, 'wiki'),
    ...plugins.map((p) => p.marketplaceRoot).filter(Boolean),
    ...skills.map((s) => s.baseDir),
  ];
  const real = [...new Set(folders.filter(isDir).map(realKey))];
  // A folder inside another listed folder adds nothing.
  const roots = real.filter((dir) => !real.some((other) => other !== dir && isPathInside(other, dir)));
  return { roots, projectsDir: realKey(path.join(claudeDir, 'projects')) };
}

function isReadOnlyFolderPath(folders, real) {
  if (folders.roots.some((root) => isPathInside(root, real))) return true;
  // ~/.claude/projects/<project>/memory and what is under it
  if (!isPathInside(folders.projectsDir, real)) return false;
  const parts = path.relative(folders.projectsDir, real).split(path.sep);
  return parts.length >= 2 && parts[1] === 'memory';
}

function substituteSkillVars(body, { args, skillDir, pluginRoot, sessionId }) {
  let out = body.replaceAll('${CLAUDE_SKILL_DIR}', skillDir).replaceAll('${CLAUDE_SESSION_ID}', sessionId);
  if (pluginRoot) out = out.replaceAll('${CLAUDE_PLUGIN_ROOT}', pluginRoot);
  if (out.includes('$ARGUMENTS')) return out.replaceAll('$ARGUMENTS', args);
  // Like Claude Code: arguments a skill has no placeholder for are appended.
  return args ? `${out}\n\nARGUMENTS: ${args}` : out;
}

export function createConventionTools({
  workspace,
  homeDir = os.homedir(),
  env = process.env,
  sessionId = '',
  settings,
  plugins = [],
  skills = [],
  instructions = [],
  boundary = projectBoundary(workspace, homeDir),
}) {
  const workspaceReal = realKey(workspace);
  const rules = collectConditionalRules({ workspace, homeDir, boundary });
  const folders = readOnlyFolders({ homeDir, plugins, skills });
  const bashHooks = collectHooks('PreToolUse', 'Bash', { homeDir, settings, plugins, workspace });
  // Instruction files already in the context block count as loaded.
  const loaded = new Set(instructions.map((e) => realKey(e.path)));

  // Skill tool: the SKILL.md (or command file) body without frontmatter, after its base directory.
  // `!`cmd`` lines in a body are left as text, not run.
  const invokeSkill = ({ skill, args } = {}) => {
    const name = String(skill ?? '').trim().replace(/^\//, '');
    if (!name) return { content: 'Error: "skill" must be a non-empty string.', is_error: true };
    const entry = skills.find((s) => s.name === name);
    if (!entry) {
      return { content: `Error: Unknown skill: ${name}. Use a name from the skill list in the context.`, is_error: true };
    }
    const text = readText(entry.path);
    if (text === null) return { content: `Error: cannot read ${entry.path}`, is_error: true };
    const body = substituteSkillVars(parseFrontmatter(text).body.trim(), {
      args: String(args ?? '').trim(),
      skillDir: entry.baseDir,
      pluginRoot: entry.pluginRoot,
      sessionId,
    });
    return { content: `Base directory for this skill: ${entry.baseDir}\n\n${body}`, is_error: false };
  };

  const canReadOutsideWorkspace = (real) => isReadOnlyFolderPath(folders, real);

  // Text to put after a read_file / write_file / edit_file result for `fileReal`: the `paths` rules
  // it matches and the CLAUDE.md files of the workspace subfolders that hold it, each once per thread.
  const afterFileTool = (fileReal) => {
    const sections = [];
    for (const rule of rules) {
      const key = realKey(rule.path);
      if (loaded.has(key) || !ruleMatches(rule, fileReal)) continue;
      loaded.add(key);
      sections.push(`Contents of ${rule.path}:\n\n${rule.body}`);
    }
    if (isPathInside(workspaceReal, fileReal)) {
      const nested = [];
      const dirs = [];
      for (let dir = path.dirname(fileReal); dir !== workspaceReal && isPathInside(workspaceReal, dir); dir = path.dirname(dir)) {
        dirs.unshift(dir);
      }
      for (const dir of dirs) {
        addInstructionFile(nested, loaded, path.join(dir, 'CLAUDE.md'), 'project instructions, checked into the codebase', homeDir, boundary);
        addInstructionFile(nested, loaded, path.join(dir, '.claude', 'CLAUDE.md'), 'project instructions, checked into the codebase', homeDir, boundary);
        addInstructionFile(nested, loaded, path.join(dir, 'CLAUDE.local.md'), "user's private project instructions, not checked in", homeDir, boundary);
      }
      for (const e of nested) sections.push(`Contents of ${e.path} (${e.label}):\n\n${e.text.trim()}`);
    }
    return sections.map(reminder).join('\n\n');
  };

  // PreToolUse hooks for run_command, given to them as Claude Code's Bash tool. Resolves to
  // { blocked, reason, command }; command is the hook's updatedInput.command when one gave it.
  const beforeRunCommand = async ({ command, timeoutMs, toolUseId = '' }) => {
    if (!bashHooks.length) return { blocked: false, command };
    const input = {
      session_id: sessionId,
      transcript_path: '',
      cwd: workspace,
      permission_mode: 'default',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command, timeout: timeoutMs },
      tool_use_id: toolUseId,
    };
    const runs = await Promise.all(bashHooks.map((h) => runCommandHook(h, { cwd: workspace, input, env })));
    const verdicts = runs.map(preToolUseVerdict);
    const denied = verdicts.filter((v) => v.decision === 'deny');
    if (denied.length) return { blocked: true, reason: denied.map((v) => v.reason).join('\n\n'), command };
    const updated = verdicts.map((v) => v.updated).filter(Boolean).at(-1);
    return { blocked: false, command: updated || command };
  };

  return {
    invokeSkill,
    canReadOutsideWorkspace,
    afterFileTool,
    beforeRunCommand,
    readOnlyFolders: folders,
    conditionalRules: rules.map((r) => r.path),
    preToolUseHooks: bashHooks.map((h) => h.command),
  };
}

// Builds the convention context for a session in `cwd`. Reads files and runs SessionStart
// command hooks (runHooks: false lists them without running them).
export async function buildContext({
  cwd = process.cwd(),
  homeDir = os.homedir(),
  env = process.env,
  managedPath = MANAGED_CLAUDE_MD,
  sessionId = '',
  model = '',
  runHooks = true,
  now = new Date(),
} = {}) {
  const workspace = path.resolve(cwd);
  const projectRoot = resolveProjectRoot(workspace);
  const settings = readSettings(homeDir, workspace);
  const plugins = resolveEnabledPlugins({ homeDir, settings, workspace, projectRoot });

  const boundary = projectBoundary(workspace, homeDir);
  const instructions = collectInstructionFiles({ cwd: workspace, homeDir, managedPath, boundary });
  const memoryDir = memoryDirFor(projectRoot, homeDir);
  const memory = readMemoryIndex(memoryDir);
  const skills = collectSkills({ cwd: workspace, homeDir, plugins });
  const hooks = collectHooks('SessionStart', 'startup', { homeDir, settings, plugins, workspace });

  const parts = [];
  const mdSections = instructions.map((e) => `Contents of ${e.path} (${e.label}):\n\n${e.text.trim()}`);
  if (memory) {
    mdSections.push(
      `Contents of ${memory.path} (user's auto-memory, persists across conversations):\n\n${memory.text}` +
        (memory.truncated
          ? `\n\n(MEMORY.md was cut to ${MEMORY_MAX_LINES} lines / ${MEMORY_MAX_BYTES} bytes of ${memory.totalLines} lines; read the file for the rest.)`
          : ''),
    );
  }
  if (mdSections.length) {
    parts.push(
      reminder(
        [
          'As you answer the user\'s questions, you can use the following context:',
          '# claudeMd',
          'Codebase and user instructions are shown below. Be sure to adhere to these instructions. IMPORTANT: These instructions OVERRIDE any default behavior and you MUST follow them exactly as written.',
          '',
          mdSections.join('\n\n'),
        ].join('\n'),
      ),
    );
  }
  if (memory) parts.push(reminder(memoryDirective(memoryDir)));
  if (skills.length) {
    parts.push(
      reminder(
        ['The following skills are available for use with the Skill tool:', '', ...skills.map((s) => s.line)].join('\n'),
      ),
    );
  }

  let hookResults = hooks.map((h) => ({ ...h, ran: false, texts: [] }));
  if (runHooks && hooks.length) {
    const input = {
      session_id: sessionId,
      transcript_path: '',
      cwd: workspace,
      hook_event_name: 'SessionStart',
      source: 'startup',
      model,
    };
    const runs = await Promise.all(hooks.map((h) => runCommandHook(h, { cwd: workspace, input, env })));
    hookResults = hooks.map((h, i) => ({ ...h, ...runs[i], ran: true, texts: sessionStartTexts(runs[i]) }));
    const texts = hookResults.flatMap((r) => r.texts);
    if (texts.length) parts.push(reminder(texts.join('\n\n')));
  }

  const stable = parts.join('\n\n');
  const gitStatus = settings.trusted ? readGitStatus(workspace) : null;
  const dynamic = reminder(
    [`# currentDate\nToday's date is ${formatDate(now)}.`, ...(gitStatus ? [`# gitStatus\n${gitStatus}`] : [])].join('\n\n'),
  );

  // The same skill list and settings the block was built from, for the tools of this thread.
  const tools = createConventionTools({ workspace, homeDir, env, sessionId, settings, plugins, skills, instructions, boundary });

  return {
    stable,
    dynamic,
    gitStatus: !settings.trusted ? 'skipped (folder not trusted)' : gitStatus ? 'included' : 'none (not a git repository)',
    skippedFiles: [...boundary.skipped],
    projectRoot,
    trustedFolder: settings.trusted,
    files: instructions.map((e) => ({ path: e.path, label: e.label, bytes: Buffer.byteLength(e.text, 'utf8') })),
    memory: memory ? { path: memory.path, truncated: memory.truncated, bytes: Buffer.byteLength(memory.text, 'utf8') } : null,
    skills: skills.map((s) => s.name),
    hooks: hookResults.map((r) => ({
      command: r.command.length > 120 ? `${r.command.slice(0, 117)}...` : r.command,
      source: r.source,
      plugin: r.plugin,
      ran: r.ran,
      exitCode: r.exitCode ?? null,
      timedOut: Boolean(r.timedOut),
      ms: r.ms ?? null,
      chars: r.texts.reduce((n, t) => n + t.length, 0),
    })),
    stableBytes: Buffer.byteLength(stable, 'utf8'),
    dynamicBytes: Buffer.byteLength(dynamic, 'utf8'),
    tools,
  };
}
