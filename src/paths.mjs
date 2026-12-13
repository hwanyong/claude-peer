// Path judgment: where a path really points (symbolic links followed) and whether it stays inside a
// folder. The engine's path guard (src/engine.mjs createPathGuard) and the read-only folders of the
// convention context (src/conventions.mjs) judge every path with these two functions. Moved from
// 0.2.2's src/tools.mjs unchanged (docs/03-agent-sdk-migration.md, P4).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function isPathInside(rootReal, candidatePath) {
  const rel = path.relative(rootReal, candidatePath);
  if (rel === '') return true;
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function lstatSafe(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function realpathClosestExisting(targetPath, depth = 0) {
  if (depth > 20) {
    throw new Error(`Too many symlink levels resolving "${targetPath}"`);
  }
  const parts = [];
  let current = path.resolve(targetPath);
  while (true) {
    const lst = lstatSafe(current);
    if (lst) {
      if (lst.isSymbolicLink()) {
        const linkTarget = fs.readlinkSync(current);
        const resolvedLink = path.resolve(path.dirname(current), linkTarget);
        const nextTarget = parts.length > 0 ? path.join(resolvedLink, ...parts) : resolvedLink;
        return realpathClosestExisting(nextTarget, depth + 1);
      }
      const existingReal = fs.realpathSync(current);
      return parts.length > 0 ? path.join(existingReal, ...parts) : existingReal;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    parts.unshift(path.basename(current));
    current = parent;
  }
  return parts.length > 0 ? path.join(current, ...parts) : current;
}

// The real path of targetPath, taken from cwd when it is relative. A path whose real location is
// outside cwd throws unless allowOutsideCwd is set. A part that does not exist yet is kept as given
// after the real path of the part that exists.
export function resolveSafePath(cwd, targetPath, { allowOutsideCwd = false } = {}) {
  const raw = String(targetPath ?? '').trim();
  if (!raw) {
    throw new Error('Path is required');
  }
  const resolvedRoot = fs.existsSync(cwd) ? fs.realpathSync(cwd) : path.resolve(cwd);
  // `~/x` is the home folder, as in a shell, not a folder named `~` in the workspace.
  const expanded = raw === '~' || raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(1)) : raw;
  const candidate = path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(resolvedRoot, expanded);
  const effectiveCandidate = realpathClosestExisting(candidate);

  if (!allowOutsideCwd && !isPathInside(resolvedRoot, effectiveCandidate)) {
    throw new Error(`Path "${raw}" escapes workspace root "${resolvedRoot}"`);
  }
  return effectiveCandidate;
}
