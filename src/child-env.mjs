// The environment claude-peer gives the processes it starts: the SDK's `claude` child
// (src/engine.mjs buildEngineEnv), the card worker and the --between-turns command (src/card.mjs).
// Moved from 0.2.2's src/tools.mjs unchanged (docs/03-agent-sdk-migration.md, P4).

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
// calls it before any command runs, so the engine's `claude` child, the
// --between-turns command and the card worker all start from the same environment.
export function dropParentSessionEnv(env = process.env) {
  for (const name of PARENT_SESSION_ENV) delete env[name];
  return env;
}

// Environment for the SDK's `claude` child (src/engine.mjs buildEngineEnv): claude-peer's own settings
// (CLAUDE_PEER_*) and Anthropic credentials are removed; the engine then sets the one key it means.
export function buildSanitizedCommandEnv(baseEnv = process.env) {
  const clean = Object.fromEntries(Object.entries(baseEnv).filter(([k]) => !k.startsWith('CLAUDE_PEER_')));
  delete clean.ANTHROPIC_API_KEY;
  delete clean.ANTHROPIC_AUTH_TOKEN;
  return clean;
}
