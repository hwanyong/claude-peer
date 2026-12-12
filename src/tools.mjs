import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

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

// Variables Claude Code puts in the environment of the commands it runs. Each names the Claude Code
// session that started claude-peer (its id, process id, socket or folders), gives that session's
// authority (tokens), or states that the process runs inside such a session. claude-peer is its own
// session (cp_... or the card's session id), so none of them describes it. The variables every
// Claude Code session gets alike and that name no session stay: CLAUDE_CODE_EXECPATH, the settings
// CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS, CLAUDE_CODE_HOST_SHORT_TEMP_DIRS and
// CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS.
export const PARENT_SESSION_ENV = Object.freeze([
  // names the session
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_REMOTE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_PID',
  'CLAUDE_JOB_DIR',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  // gives the session's authority
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
  'CLAUDE_CODE_SESSION_IDENTITY_TOKEN',
  'CLAUDE_SESSION_IDENTITY_TOKEN_FILE',
  'CLAUDE_SESSION_INGRESS_TOKEN_FILE',
  'CLAUDE_CODE_SESSIONS_OAUTH_TOKEN',
  // the session's own state
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_EFFORT',
  // states that the process runs inside a Claude Code session
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'AI_AGENT',
]);

// Deletes PARENT_SESSION_ENV from env (process.env unless given) and returns env. bin/claude-peer.mjs
// calls it before any command runs, so run_command, SessionStart and PreToolUse hooks, the
// --between-turns command and the card worker all start from the same environment.
export function dropParentSessionEnv(env = process.env) {
  for (const name of PARENT_SESSION_ENV) delete env[name];
  return env;
}

// Environment for commands claude-peer starts (run_command, SessionStart hooks): claude-peer's own
// settings (CLAUDE_PEER_*) and Anthropic credentials are removed.
export function buildSanitizedCommandEnv(baseEnv = process.env) {
  const clean = Object.fromEntries(Object.entries(baseEnv).filter(([k]) => !k.startsWith('CLAUDE_PEER_')));
  delete clean.ANTHROPIC_API_KEY;
  delete clean.ANTHROPIC_AUTH_TOKEN;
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

// Offered only with the convention context on (src/context.mjs lists the skills it can run).
const SKILL_DEF = Object.freeze({
  name: 'Skill',
  description:
    'Run a skill from the skill list in the context: returns the skill\'s base directory and its instructions, which you then follow. Use the name as listed ("name" or "plugin:name").',
  input_schema: {
    type: 'object',
    properties: {
      skill: { type: 'string', description: 'Skill name as listed, e.g. "uhd-kanban:delegate".' },
      args: { type: 'string', description: 'Optional arguments for the skill.' },
    },
    required: ['skill'],
  },
});

// Exported for the engine's peers MCP server (src/engine-runner.mjs), which shows the model the same text.
export const PEER_SEND_DEF = Object.freeze({
  name: 'peer_send',
  description:
    'Send a message to another peer-bridge agent (e.g. agy:lead, cc:reviewer). Set expect_reply to true when you need ' +
    "an answer: the receiver's final answer comes back as a reply. In a task from a peer, that reply continues the " +
    'conversation you are in now; otherwise this conversation does not receive it. Without expect_reply the receiver ' +
    'answers only if it calls peer_send itself, and your final answer to such a message reaches no one. To send one long ' +
    'message in parts, pass the thread_id this tool returned for the first part, so the receiver reads them in one ' +
    'history. peer-bridge blocks a send on a thread whose last message came from another peer without reply_expected, ' +
    'and any send past max_hops (hop_count/max_hops in the result); send again without thread_id then.',
  input_schema: {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'Target peer handle or name.' },
      message: { type: 'string', description: 'Message content to send.' },
      thread_id: {
        type: 'string',
        description: 'Thread to add to, such as the one returned for the first part of a message. Omit to start a new thread.',
      },
      expect_reply: {
        type: 'boolean',
        description: "Send the receiver's final answer back to you as a reply (default false).",
      },
    },
    required: ['to', 'message'],
  },
});

// One peer_send call: checks the model's arguments and passes them to handler (PeerBridgeWorker.sendPeerMessage).
// localThread is the thread of the task that called it. Returns { content, is_error } as a tool result.
// The old toolset and the engine's peers MCP server (src/engine-runner.mjs) both call it.
export async function callPeerSend(handler, args = {}, localThread = null) {
  if (typeof handler !== 'function') {
    return { content: 'Error: peer_send is unavailable (not connected to peer-bridge).', is_error: true };
  }
  const to = String(args.to || '').trim();
  const message = String(args.message || '').trim();
  if (!to || !message) {
    return { content: 'Error: peer_send requires non-empty "to" and "message".', is_error: true };
  }
  const threadId = String(args.thread_id || '').trim() || null;
  const out = await handler({ to, message, threadId, expectReply: args.expect_reply === true, localThread });
  return { content: typeof out === 'string' ? out : JSON.stringify(out), is_error: false };
}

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

  // readOnly is the local user's setting. A task's own readOnly can only narrow it:
  // a peer task that is not allowed to write stays read-only whatever the local setting is.
  function isReadOnlyFor(taskReadOnly) {
    return readOnly || taskReadOnly === true;
  }

  // `conventions` is the thread's convention tools object (src/context.mjs createConventionTools),
  // given only when the convention context is on.
  function getDefinitions({ readOnly: taskReadOnly = false, conventions = null } = {}) {
    const defs = [READ_FILE_DEF, LIST_FILES_DEF];
    if (conventions) defs.push(SKILL_DEF);
    if (!isReadOnlyFor(taskReadOnly)) {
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

  // Reading tools may also read the convention context's read-only folders outside the workspace,
  // judged by real path. Writing tools stay inside the workspace.
  function resolveReadPath(target, conventions) {
    if (allowOutsideCwd || !conventions) return resolveSafePath(workspaceCwd, target, { allowOutsideCwd });
    const real = resolveSafePath(workspaceCwd, target, { allowOutsideCwd: true });
    const rootReal = fs.existsSync(workspaceCwd) ? fs.realpathSync(workspaceCwd) : workspaceCwd;
    if (isPathInside(rootReal, real) || conventions.canReadOutsideWorkspace(real)) return real;
    throw new Error(
      `Path "${String(target).trim()}" is outside workspace root "${rootReal}" and the read-only folders: ${[...conventions.readOnlyFolders.roots, path.join(conventions.readOnlyFolders.projectsDir, '*', 'memory')].join(', ')}`,
    );
  }

  // With the convention context on, `paths` rules and subfolder CLAUDE.md files that apply to
  // the file follow the tool result, each once per thread.
  function withFileConventions(result, filePath, conventions) {
    if (!conventions || result.is_error) return result;
    const extra = conventions.afterFileTool(filePath);
    return extra ? { ...result, content: `${result.content}\n\n${extra}` } : result;
  }

  async function execute(
    name,
    input = {},
    { readOnly: taskReadOnly = false, conventions = null, toolUseId = '', threadId: localThread = null } = {},
  ) {
    try {
      const args = input && typeof input === 'object' ? input : {};
      const writeDisabled = isReadOnlyFor(taskReadOnly);
      if (name === 'read_file') {
        const filePath = resolveReadPath(args.path, conventions);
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
        const result = {
          content: truncateOutput(`${header}\n${slice.join('\n')}`, {
            maxLines: maxReadLines + 5,
            maxChars: maxOutputChars,
          }),
          is_error: false,
        };
        return withFileConventions(result, filePath, conventions);
      }

      if (name === 'list_files') {
        const dirPath = resolveReadPath(args.path ?? '.', conventions);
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
        if (writeDisabled) {
          return { content: 'Error: write_file is disabled in read-only mode.', is_error: true };
        }
        if (typeof args.content !== 'string') {
          return { content: 'Error: "content" must be a string.', is_error: true };
        }
        const filePath = resolveSafePath(workspaceCwd, args.path, { allowOutsideCwd });
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, args.content, 'utf8');
        const result = {
          content: `Wrote ${Buffer.byteLength(args.content, 'utf8')} bytes to ${path.relative(workspaceCwd, filePath) || args.path}`,
          is_error: false,
        };
        return withFileConventions(result, filePath, conventions);
      }

      if (name === 'edit_file') {
        if (writeDisabled) {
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
        const result = {
          content: `Edited ${path.relative(workspaceCwd, filePath) || args.path} (replaced ${matches} ${matches === 1 ? 'match' : 'matches'})`,
          is_error: false,
        };
        return withFileConventions(result, filePath, conventions);
      }

      if (name === 'run_command') {
        if (writeDisabled) {
          return { content: 'Error: run_command is disabled in read-only mode.', is_error: true };
        }
        let command = String(args.command || '').trim();
        if (!command) {
          return { content: 'Error: "command" must be a non-empty string.', is_error: true };
        }
        const rawTimeout = Number(args.timeout_ms ?? 30_000);
        const timeoutMs = Number.isFinite(rawTimeout)
          ? Math.max(1000, Math.min(120_000, Math.floor(rawTimeout)))
          : 30_000;
        if (conventions) {
          // PreToolUse hooks see run_command as Claude Code's Bash tool and can block it.
          const gate = await conventions.beforeRunCommand({ command, timeoutMs, toolUseId });
          if (gate.blocked) {
            return { content: `Error: PreToolUse:Bash hook blocked this command:\n${gate.reason}`, is_error: true };
          }
          command = gate.command;
        }
        const res = await runShellNonInteractive(command, { cwd: workspaceCwd, timeoutMs });
        const parts = [`exit_code: ${res.exitCode}${res.killed ? ' (timed out)' : ''}`];
        if (res.stdout) parts.push(`stdout:\n${res.stdout}`);
        if (res.stderr) parts.push(`stderr:\n${res.stderr}`);
        const output = truncateOutput(parts.join('\n'), {
          maxLines: maxOutputLines,
          maxChars: maxOutputChars,
        });
        return {
          content: output,
          is_error: res.exitCode !== 0,
        };
      }

      if (name === 'Skill') {
        if (!conventions) {
          return { content: 'Error: Skill is available only with the convention context on (--context).', is_error: true };
        }
        return conventions.invokeSkill(args);
      }

      if (name === 'peer_send') return await callPeerSend(peerSendHandler, args, localThread);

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
