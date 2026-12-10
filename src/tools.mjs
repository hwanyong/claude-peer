import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

function normalizeInsideCheck(rootReal, candidatePath) {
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

export function resolveSafePath(cwd, targetPath, { allowOutsideCwd = false } = {}) {
  const raw = String(targetPath ?? '').trim();
  if (!raw) {
    throw new Error('Path is required');
  }
  const resolvedRoot = fs.existsSync(cwd) ? fs.realpathSync(cwd) : path.resolve(cwd);
  const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(resolvedRoot, raw);
  const effectiveCandidate = realpathClosestExisting(candidate);

  if (!allowOutsideCwd && !normalizeInsideCheck(resolvedRoot, effectiveCandidate)) {
    throw new Error(`Path "${raw}" escapes workspace root "${resolvedRoot}"`);
  }
  return effectiveCandidate;
}

export function truncateOutput(text, { maxLines = 150, maxChars = 8000 } = {}) {
  const str = String(text ?? '');
  if (!str) return '';
  const allLines = str.split(/\r?\n/);
  let truncated = false;
  let out = str;

  if (allLines.length > maxLines) {
    out = allLines.slice(0, maxLines).join('\n');
    truncated = true;
  }
  if (out.length > maxChars) {
    out = out.slice(0, maxChars);
    truncated = true;
  }
  if (truncated) {
    return `${out}\n...[truncated: total ${allLines.length} lines / ${str.length} chars]`;
  }
  return out;
}

function buildSanitizedCommandEnv(baseEnv = process.env) {
  const clean = { ...baseEnv };
  delete clean.CLAUDE_PEER_API_KEY;
  delete clean.ANTHROPIC_API_KEY;
  return clean;
}

function runShellNonInteractive(command, { cwd, timeoutMs }) {
  const isWin = process.platform === 'win32';
  const bin = isWin ? 'cmd.exe' : '/bin/sh';
  const args = isWin ? ['/d', '/s', '/c', command] : ['-c', command];
  return new Promise((resolve) => {
    const child = execFile(
      bin,
      args,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        env: buildSanitizedCommandEnv(process.env),
      },
      (err, stdout, stderr) => {
        const exitCode =
          err && typeof err.code === 'number'
            ? err.code
            : err?.killed
              ? 124
              : err
                ? 1
                : 0;
        resolve({
          exitCode,
          killed: Boolean(err?.killed),
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          errorMessage: err && exitCode === 0 ? err.message : null,
        });
      },
    );
    if (child.stdin) child.stdin.end();
  });
}

const READ_FILE_DEF = Object.freeze({
  name: 'read_file',
  description: 'Read a UTF-8 text file with 1-based line numbers (clamped to max lines).',
  input_schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Relative or absolute file path within workspace.' },
      start_line: { type: 'integer', description: '1-based start line (optional).' },
      end_line: { type: 'integer', description: '1-based inclusive end line (optional).' },
    },
    required: ['path'],
  },
});

const LIST_FILES_DEF = Object.freeze({
  name: 'list_files',
  description: 'List files and directories at a path within the workspace (non-recursive).',
  input_schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Directory path (default ".").' },
      max_entries: { type: 'integer', description: 'Max entries to return (default 200).' },
    },
  },
});

const WRITE_FILE_DEF = Object.freeze({
  name: 'write_file',
  description: 'Create or overwrite a UTF-8 file, creating parent directories if needed.',
  input_schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Target file path within workspace.' },
      content: { type: 'string', description: 'Full file contents to write.' },
    },
    required: ['path', 'content'],
  },
});

const EDIT_FILE_DEF = Object.freeze({
  name: 'edit_file',
  description:
    'Replace exact matching target text in an existing file. The target must match exactly one place unless replace_all is true.',
  input_schema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Target file path within workspace.' },
      target: { type: 'string', description: 'Exact existing text to replace.' },
      replacement: { type: 'string', description: 'Replacement text.' },
      replace_all: { type: 'boolean', description: 'Replace every match of target (default false).' },
    },
    required: ['path', 'target', 'replacement'],
  },
});

const RUN_COMMAND_DEF = Object.freeze({
  name: 'run_command',
  description: 'Run a non-interactive shell command in workspace cwd with bounded output.',
  input_schema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'Non-interactive shell command to run.' },
      timeout_ms: { type: 'integer', description: 'Timeout in ms (default 30000, max 120000).' },
    },
    required: ['command'],
  },
});

const PEER_SEND_DEF = Object.freeze({
  name: 'peer_send',
  description: 'Send a message to another peer-bridge agent (e.g. agy:lead, cc:reviewer).',
  input_schema: {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'Target peer handle or name.' },
      message: { type: 'string', description: 'Message content to send.' },
    },
    required: ['to', 'message'],
  },
});

export function createToolset({
  cwd = process.cwd(),
  readOnly: initialReadOnly = false,
  maxReadLines = 200,
  maxOutputChars = 8000,
  maxOutputLines = 150,
  allowOutsideCwd = false,
  onPeerSend = null,
} = {}) {
  let readOnly = Boolean(initialReadOnly);
  let peerSendHandler = typeof onPeerSend === 'function' ? onPeerSend : null;
  const workspaceCwd = path.resolve(cwd);

  function getDefinitions() {
    const defs = [READ_FILE_DEF, LIST_FILES_DEF];
    if (!readOnly) {
      defs.push(WRITE_FILE_DEF, EDIT_FILE_DEF, RUN_COMMAND_DEF);
    }
    if (peerSendHandler) {
      defs.push(PEER_SEND_DEF);
    }
    return defs;
  }

  function setReadOnly(flag) {
    readOnly = Boolean(flag);
    return readOnly;
  }

  function getReadOnly() {
    return readOnly;
  }

  function setPeerSendHandler(fn) {
    peerSendHandler = typeof fn === 'function' ? fn : null;
  }

  async function execute(name, input = {}) {
    try {
      const args = input && typeof input === 'object' ? input : {};
      if (name === 'read_file') {
        const filePath = resolveSafePath(workspaceCwd, args.path, { allowOutsideCwd });
        const raw = fs.readFileSync(filePath, 'utf8');
        const lines = raw.split(/\r?\n/);
        const start = Math.max(1, Number.isInteger(args.start_line) ? args.start_line : 1);
        const requestedEnd = Number.isInteger(args.end_line)
          ? Math.min(lines.length, args.end_line)
          : lines.length;
        const clampedEnd = Math.min(requestedEnd, start + maxReadLines - 1, lines.length);
        const slice = [];
        for (let i = start; i <= clampedEnd; i++) {
          slice.push(`${i}: ${lines[i - 1]}`);
        }
        let header = `Showing lines ${start}-${Math.max(start - 1, clampedEnd)} of ${lines.length}`;
        if (clampedEnd < requestedEnd) {
          header += ` (clamped to max ${maxReadLines} lines)`;
        }
        return {
          content: truncateOutput(`${header}\n${slice.join('\n')}`, {
            maxLines: maxReadLines + 5,
            maxChars: maxOutputChars,
          }),
          is_error: false,
        };
      }

      if (name === 'list_files') {
        const dirPath = resolveSafePath(workspaceCwd, args.path ?? '.', { allowOutsideCwd });
        const rawMax = Number(args.max_entries ?? 200);
        const maxEntries = Number.isFinite(rawMax) ? Math.max(1, Math.floor(rawMax)) : 200;
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        const rows = entries.map((ent) => {
          let isDir = ent.isDirectory();
          let size = 0;
          try {
            const st = fs.statSync(path.join(dirPath, ent.name));
            isDir = st.isDirectory();
            size = st.size;
          } catch {
            // broken symlink etc.
          }
          return { name: ent.name, isDir, size };
        });
        rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        const shown = rows.slice(0, maxEntries).map((r) =>
          r.isDir ? `[dir] ${r.name}/` : `[file] ${r.name} (${r.size}B)`,
        );
        let out = shown.join('\n');
        if (rows.length > maxEntries) {
          out += `${out ? '\n' : ''}...[truncated: showing ${maxEntries} of ${rows.length} entries]`;
        }
        return {
          content: truncateOutput(out || '(empty directory)', {
            maxLines: maxEntries + 5,
            maxChars: maxOutputChars,
          }),
          is_error: false,
        };
      }

      if (name === 'write_file') {
        if (readOnly) {
          return { content: 'Error: write_file is disabled in read-only mode.', is_error: true };
        }
        if (typeof args.content !== 'string') {
          return { content: 'Error: "content" must be a string.', is_error: true };
        }
        const filePath = resolveSafePath(workspaceCwd, args.path, { allowOutsideCwd });
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, args.content, 'utf8');
        return {
          content: `Wrote ${Buffer.byteLength(args.content, 'utf8')} bytes to ${path.relative(workspaceCwd, filePath) || args.path}`,
          is_error: false,
        };
      }

      if (name === 'edit_file') {
        if (readOnly) {
          return { content: 'Error: edit_file is disabled in read-only mode.', is_error: true };
        }
        const target = typeof args.target === 'string' ? args.target : '';
        const replacement = typeof args.replacement === 'string' ? args.replacement : null;
        if (!target) {
          return { content: 'Error: "target" must be a non-empty string.', is_error: true };
        }
        if (replacement === null) {
          return { content: 'Error: "replacement" must be a string.', is_error: true };
        }
        const filePath = resolveSafePath(workspaceCwd, args.path, { allowOutsideCwd });
        const existing = fs.readFileSync(filePath, 'utf8');
        const matches = existing.split(target).length - 1;
        if (matches === 0) {
          return { content: `Error: target text not found in ${args.path}`, is_error: true };
        }
        if (matches > 1 && args.replace_all !== true) {
          return {
            content: `Error: target text matches ${matches} places in ${args.path}. Use a longer target that matches exactly one place, or set replace_all to true.`,
            is_error: true,
          };
        }
        const updated = existing.replaceAll(target, () => replacement);
        fs.writeFileSync(filePath, updated, 'utf8');
        return {
          content: `Edited ${path.relative(workspaceCwd, filePath) || args.path} (replaced ${matches} ${matches === 1 ? 'match' : 'matches'})`,
          is_error: false,
        };
      }

      if (name === 'run_command') {
        if (readOnly) {
          return { content: 'Error: run_command is disabled in read-only mode.', is_error: true };
        }
        const command = String(args.command || '').trim();
        if (!command) {
          return { content: 'Error: "command" must be a non-empty string.', is_error: true };
        }
        const rawTimeout = Number(args.timeout_ms ?? 30_000);
        const timeoutMs = Number.isFinite(rawTimeout)
          ? Math.max(1000, Math.min(120_000, Math.floor(rawTimeout)))
          : 30_000;
        const res = await runShellNonInteractive(command, { cwd: workspaceCwd, timeoutMs });
        const parts = [`exit_code: ${res.exitCode}${res.killed ? ' (timed out)' : ''}`];
        if (res.stdout) parts.push(`stdout:\n${res.stdout}`);
        if (res.stderr) parts.push(`stderr:\n${res.stderr}`);
        return {
          content: truncateOutput(parts.join('\n'), {
            maxLines: maxOutputLines,
            maxChars: maxOutputChars,
          }),
          is_error: res.exitCode !== 0,
        };
      }

      if (name === 'peer_send') {
        if (!peerSendHandler) {
          return { content: 'Error: peer_send is unavailable (not connected to peer-bridge).', is_error: true };
        }
        const to = String(args.to || '').trim();
        const message = String(args.message || '').trim();
        if (!to || !message) {
          return { content: 'Error: peer_send requires non-empty "to" and "message".', is_error: true };
        }
        const out = await peerSendHandler({ to, message });
        return {
          content: typeof out === 'string' ? out : JSON.stringify(out),
          is_error: false,
        };
      }

      return { content: `Error: unknown tool "${name}"`, is_error: true };
    } catch (err) {
      return { content: `Error: ${err?.message || String(err)}`, is_error: true };
    }
  }

  return {
    get definitions() {
      return getDefinitions();
    },
    getDefinitions,
    setReadOnly,
    getReadOnly,
    setPeerSendHandler,
    execute,
  };
}
