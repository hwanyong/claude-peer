// What the engine reads of the user's and the project's Claude Code files, judged the way 0.2.2's
// convention context judged it (docs/03-agent-sdk-migration.md, P4; README, Convention context):
//   isTrustedFolder        whether the project's settings may be read (src/engine.mjs settingSourcesFor)
//   resolveProjectRoot, memoryDirFor   the project's auto memory folder (src/engine.mjs projectMemoryDir)
//   createReadOnlyFolderCheck          the folders outside the working folder the path guard lets the
//                          reading tools read (src/engine.mjs createPathGuard)
// Moved from 0.2.2's src/context.mjs. The functions keep their behavior; the plugin branches of
// collectSkills and readOnlyFolders are gone because the engine never gave them plugins.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPathInside } from './paths.mjs';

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

function parseFrontmatter(text) {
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

// ---------------------------------------------------------------------------
// Trust

// A folder is trusted when Claude Code's trust dialog was accepted for it or a parent
// (~/.claude.json projects[<path>].hasTrustDialogAccepted).
export function isTrustedFolder(dir, homeDir = os.homedir()) {
  const projects = readJson(path.join(homeDir, '.claude.json'))?.projects || {};
  return dirsRootToCwd(dir).some((d) => projects[d]?.hasTrustDialogAccepted === true);
}

// ---------------------------------------------------------------------------
// Skills: their folders are read-only folders of the path guard.

// A skill's name is its frontmatter `name` or its folder name; baseDir is its folder. A skill with
// disable-model-invocation is not one the model loads, so its folder is not read-only-readable.
function skillEntryFromFile(file, fallbackName) {
  const text = readText(file);
  if (text === null) return null;
  const { data } = parseFrontmatter(text);
  if (String(data['disable-model-invocation']).toLowerCase() === 'true') return null;
  const name = String(data.name || fallbackName).trim();
  return { name, path: file, baseDir: path.dirname(file) };
}

function skillsInDir(dir, excluded = null) {
  if (isFile(path.join(dir, 'SKILL.md'))) {
    const e = skillEntryFromFile(path.join(dir, 'SKILL.md'), path.basename(dir));
    return e ? [e] : [];
  }
  const out = [];
  for (const ent of listDir(dir)) {
    if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
    if (excluded?.has(ent.name)) continue;
    const file = path.join(dir, ent.name, 'SKILL.md');
    if (!isFile(file)) continue;
    const e = skillEntryFromFile(file, ent.name);
    if (e) out.push(e);
  }
  return out;
}

// The user's skills (~/.claude/skills) and the skills of the working folder and its ancestors
// (.claude/skills), the first of each name kept.
function collectSkills({ cwd, homeDir = os.homedir() }) {
  const entries = [];
  const seenDirs = new Set();
  const addDir = (dir, excluded = null) => {
    if (!isDir(dir)) return;
    const key = realKey(dir);
    if (seenDirs.has(key)) return;
    seenDirs.add(key);
    entries.push(...skillsInDir(dir, excluded));
  };
  addDir(path.join(homeDir, '.claude', 'skills'), EXCLUDED_USER_SKILL_DIRS);
  for (const dir of dirsRootToCwd(cwd)) addDir(path.join(dir, '.claude', 'skills'));
  const seenNames = new Set();
  return entries.filter((e) => (seenNames.has(e.name) ? false : seenNames.add(e.name)));
}

// ---------------------------------------------------------------------------
// Read-only folders

// Folders outside the workspace that the reading tools may read. Compared by real path, so a symlink
// inside them that points elsewhere is not followed out. A listed skill's own folder is included
// because ~/.claude/skills entries can be symlinks to folders elsewhere.
function readOnlyFolders({ homeDir = os.homedir(), skills = [] }) {
  const claudeDir = path.join(homeDir, '.claude');
  const folders = [
    path.join(claudeDir, 'skills'),
    path.join(claudeDir, 'plugins', 'cache'),
    path.join(claudeDir, 'memory'),
    path.join(homeDir, 'wiki'),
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

// (realPath) => true when realPath is in a read-only folder of a session in cwd: the folders of
// readOnlyFolders, with the skill folders collectSkills finds for cwd. The folders are read once.
export function createReadOnlyFolderCheck({ cwd, homeDir = os.homedir() }) {
  const folders = readOnlyFolders({ homeDir, skills: collectSkills({ cwd, homeDir }) });
  return (real) => isReadOnlyFolderPath(folders, real);
}
