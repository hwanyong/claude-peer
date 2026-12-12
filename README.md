# claude-peer

**English** | [한국어](#한국어)

> **claude-peer** is a zero-dependency coding agent for the Anthropic Claude API. It runs autonomous AI coding tasks from the command line or as a background worker, streams results in a live terminal UI, and connects to the [peer-bridge](../peer-bridge) broker so multiple AI agents can collaborate. MIT licensed, Node.js only, no external npm packages.

[![npm version](https://img.shields.io/npm/v/claude-peer.svg)](https://www.npmjs.com/package/claude-peer)
[![Node.js >= 22.13.0](https://img.shields.io/badge/node-%3E%3D22.13.0-brightgreen)](package.json)
[![dependencies: 0](https://img.shields.io/badge/dependencies-0-blue)](package.json)
[![license: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

## What is claude-peer?

claude-peer is a minimal, self-contained **AI coding agent runtime** built directly on the Anthropic Messages API (`/v1/messages`). Unlike heavyweight agent frameworks, it has **zero external dependencies** — only built-in Node.js APIs (>= 22.13.0). It can:

- Run as an **interactive TUI** with real-time SSE token streaming and live settings editing.
- Run as a **background worker** (`serve`) that takes tasks from the local [peer-bridge](../peer-bridge) broker (`pbridged`) as a `custom:<name>` peer.
- Execute coding tasks with **6 minimal tools**: read, list, write, edit, run commands, and peer messaging.

## Key facts

| | |
|---|---|
| **Runtime** | Node.js >= 22.13.0 (ESM, zero external dependencies) |
| **API** | Anthropic Messages API `/v1/messages` (SSE streaming) |
| **Models** | All 14 Claude models: fable, opus, sonnet, haiku + full `/v1/models` list |
| **Effort levels** | `low` \| `medium` \| `high` \| `xhigh` \| `max` (with legacy-model auto-fallback) |
| **Tools** | `read_file`, `list_files`, `write_file`, `edit_file`, `run_command`, `peer_send` |
| **Safety** | `serve` read-only by default, peer tasks read-only unless the sender is allowed to write, sender allow list (`--accept-from`), per-run budget/turn/token limits, API-key isolation, env stripping in spawned commands |
| **Config** | `~/.config/claude-peer/.env` or `~/.config/claude-peer/config.json`, both written with `0600` permissions; a `.env` in the working directory is not read |
| **License** | MIT |

## Install

```bash
npm install -g claude-peer

# or run from a clone (no install step needed — zero dependencies)
git clone https://github.com/hwanyong/claude-peer.git
cd claude-peer && node ./bin/claude-peer.mjs tui
```

## Quick start

### 1. Set up your Anthropic API key

```bash
# Option A: .env file in the user config folder
mkdir -p ~/.config/claude-peer
cp .env.example ~/.config/claude-peer/.env   # CLAUDE_PEER_API_KEY=sk-ant-...

# Option B: no key needed — the TUI opens the settings modal automatically
claude-peer tui
```

### 2. Interactive mode (TUI)

```bash
claude-peer tui        # streaming chat + tool timeline + live settings
```

- `Ctrl+S` / `/settings` — settings modal (model, effort, API key, base URL, read-only, budgets)
- `/models` — fetch the live model list from Anthropic `/v1/models`
- `/model <alias|id>`, `/effort <level|off>`, `/key <sk-...>`, `/readonly <on|off>`, `/budget <usd>`, `/save <dotenv|user>`, `/quit`

### 3. Background workers via peer-bridge

```bash
# Choose the model and effort per worker
claude-peer serve --name coder --model opus --effort medium --max-budget-usd 1.50 --allow-write --accept-from cc:lead
claude-peer serve --name reviewer --model sonnet --effort high   # read-only by default

# Inspect and join running sessions in real time
claude-peer sessions
claude-peer attach coder
```

### 4. Diagnostics

```bash
claude-peer models          # live models and official 2026 pricing
claude-peer models --probe  # verify every model with a real API call
claude-peer doctor         # config, API key, broker
```

## Features in detail

### Zero-dependency design

claude-peer uses only Node.js built-ins. There is no `node_modules`, no supply-chain surface, and no install-time risk — the package you audit is the package you run.

### API key isolation

Keys are loaded in strict precedence order and never leak into spawned processes:

```
CLI flag → CLAUDE_PEER_API_KEY → ~/.config/claude-peer/.env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY (fallback)
```

### Variables of the parent Claude Code session

When a Claude Code session starts claude-peer (its Bash tool runs `claude-peer serve`, `tui`, `card` and so on), the process inherits that session's environment. claude-peer is its own session (`cp_...`, or the card's session id), so every command deletes these variables from its environment before it runs anything: `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_BRIDGE_SESSION_ID`, `CLAUDE_CODE_REMOTE_SESSION_ID`, `CLAUDE_CODE_HOST_SESSION_ID`, `CLAUDE_PID`, `CLAUDE_JOB_DIR`, `CLAUDE_CODE_CHILD_NOTES_DIR`, `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_CODE_SESSION_ACCESS_TOKEN`, `CLAUDE_CODE_SESSION_IDENTITY_TOKEN`, `CLAUDE_SESSION_IDENTITY_TOKEN_FILE`, `CLAUDE_SESSION_INGRESS_TOKEN_FILE`, `CLAUDE_CODE_SESSIONS_OAUTH_TOKEN`, `CLAUDE_CODE_SESSION_ATTENDED`, `CLAUDE_EFFORT`, `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`. They name the parent session (id, process id, socket, folders), give its authority (tokens), hold its own state, or state that the process runs inside a Claude Code session (`CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`): that is false for claude-peer, and a `claude` started from it with `CLAUDE_CODE_CHILD_SESSION` set would behave as a child of the parent session. `run_command`, SessionStart and PreToolUse hooks, the `--between-turns` command and the card worker therefore do not receive them, and a program they run (such as `uk`) does not take claude-peer for the parent session. Variables that every Claude Code session gets alike and that name no session stay (`CLAUDE_CODE_EXECPATH`, and the settings `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS`, `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`). The list is `PARENT_SESSION_ENV` in `src/tools.mjs`.

### Where settings are read from

claude-peer reads its `.env` from one place: the folder of `config.json` (`~/.config/claude-peer/.env`; with `CLAUDE_PEER_CONFIG` set, the `.env` next to that file). A `.env` in the working directory is **not** read, so a repository you run `serve`, `tui`, or a card session in cannot turn on write tools, change the sender allow list, or send your key to another `ANTHROPIC_BASE_URL`. The same holds for an app's own `ANTHROPIC_API_KEY` in that repository's `.env`.

If you kept settings in a `.env` at the root of a clone, move it: `mv .env ~/.config/claude-peer/.env`. `claude-peer doctor` prints the file it reads (`dotenv_path`) and warns when the working directory has a `.env` it ignores (`warnings`, `ignored_dotenv`). Key values are never printed.

`run_command` strips all API-key environment variables from child processes automatically, and key input in the TUI is masked.

### Connecting to peer-bridge (`serve`, `tui`, `doctor`)

claude-peer uses peer-bridge only through its CLI and broker protocol.

- Socket path: `--sock`, then `sockPath` in `config.json`, then `sock_path` of `pbridge daemon status --json` (`PBRIDGE_HOME` applies). If `pbridge` is not on `PATH` or prints no `sock_path`, the command fails and asks for `--sock`. On Windows `pbridge` is a script shim that is not run without a shell, so pass `--sock` or set `sockPath`.
- Protocol: claude-peer registers only when `daemon.ping` answers `protocol_version` 1 (a broker without the field counts as 0). Otherwise `serve` exits with code 1, `tui` continues in local-only mode, and `doctor` reports it. Restart the broker: `pbridge daemon stop && pbridge daemon start`.
- `claude-peer doctor` shows `sock_path`, how it was found (`sock_source`) and `protocol_version`.
- A registered peer reports its model, effort and provider (`anthropic-api`, or the `host:port` of the base URL). When `/model`, `/effort`, `/baseurl` or the settings modal (in `tui` or `attach`) changes one of them, they are sent again with `peer.heartbeat`. A broker without these `peer.heartbeat` fields keeps the values from registration.

### Peer access control (`serve`, `tui`)

Write access is decided separately for the local user and for peers. The write tools are `write_file`, `edit_file`, and `run_command`; a read-only task is offered only `read_file`, `list_files`, and `peer_send`.

- Local user tasks (the TUI prompt, `attach`, `ask`) follow `--read-only` and `/readonly <on|off>`. `tui` and `ask` allow writing by default. `serve` is read-only unless started with `--allow-write`.
- Peer tasks (messages received through peer-bridge by `serve` or `tui`) get the write tools only when `--allow-write` is set **and** the sender's handle is in `--accept-from`. Every other peer task runs read-only, whatever the local setting is: `/readonly off` in an attached TUI does not give peers write access. A peer task that is allowed to write is still read-only while the local setting is read-only.
- `serve --allow-write` requires a sender allow list. `tui` with `allowWrite` and an empty list starts, prints a warning, and runs every peer task read-only.

| Option | Env / user `.env` | `config.json` key | Default | Commands |
|---|---|---|---|---|
| `--read-only` | - | `readOnly` | `false` for `tui` and `ask`; `serve` is read-only unless write is allowed | `serve`, `tui`, `ask` |
| `--allow-write` | `CLAUDE_PEER_ALLOW_WRITE` (`1`, `true`, `yes`, `on`) | `allowWrite` | `false` | `serve` (local user and peer tasks), `tui` (peer tasks) |
| `--accept-from <handles>` | `CLAUDE_PEER_ACCEPT_FROM` (comma-separated) | `acceptFrom` (array) | empty: every peer is accepted, read-only | `serve`, `tui` |

Precedence: CLI flag, then environment variable, then `~/.config/claude-peer/.env`, then `~/.config/claude-peer/config.json`.

- A handle is `<runtime>:<name>`, built from the `from` field of the message envelope (e.g. `cc:lead`, `custom:planner`). `peer_id` is not compared because it changes per session.
- A message from a peer not in the list is not passed to the model. A contract task ends with `task.complete` and `status: "failed"`; a message with `reply_expected` gets the rejection reason as a `reply`. The session log records a `peer.rejected` event.
- `serve --allow-write` with an empty list exits with code 2. `serve --read-only --allow-write` exits with code 2.
- The broker takes `from` from the sending client, so the list filters local peers. It is not authentication.
- Thread names: a peer task runs in the thread `peer:["<runtime>:<name>","<thread_id>"]` (`null` in place of the handle when `from` lacks a runtime or a name). The same sender with the same `thread_id` continues it, as cross-review rounds do. A `thread_id` never opens another sender's history or the local thread `tui`, which `attach` shares. Session events show this name; replies to the broker keep the `thread_id` as received.

```bash
claude-peer serve --name coder --allow-write --accept-from cc:lead,custom:planner
claude-peer doctor --json   # read_only, allow_write, accept_from
```

### Thread limit (`--max-threads`)

Each thread keeps its history in memory; a peer thread is one sender and one `thread_id`. Past the limit, the thread that was used least recently is dropped; a later task for that thread starts with an empty history.

| Option | Env / user `.env` | `config.json` key | Default | Commands |
|---|---|---|---|---|
| `--max-threads <n>` (at least 1) | `CLAUDE_PEER_MAX_THREADS` | `maxThreads` | `32` | `serve`, `tui` |

### Peer messages and `peer_send`

Every peer task starts with two lines that tell the model what the envelope says (`src/bridge.mjs` `buildMessageHeader`):

```text
[peer-bridge message from="custom:review" thread_id="thr_…" hop=1/6 received_at=2026-12-11T10:03:33.680Z]
Your final answer is sent back to custom:review as a reply on this thread.
```

The second line follows the rule that sends the answer (`resolveOutcomeRoute`, used by both), and the two broker rules of `pbridge` `sendMessage` that decide who may send next on the thread:

| Message | Second line |
|---|---|
| Contract task | The final answer is reported with `task.complete` |
| `reply_expected`, sender not a `cli` client | The final answer goes back to the sender as a `reply` on the same thread |
| `kind: "reply"` | It is the sender's reply to a message this peer sent; no answer is expected |
| No `reply_expected`, sender not a `cli` client | The final answer goes nowhere; peer-bridge blocks this peer's messages on the thread (`LOOP_GUARD_NO_REPLY`), so reach the sender with `peer_send` without `thread_id` |
| Sender is a `cli` client | The final answer goes nowhere, and the sender cannot receive messages |

A contract task keeps its `[peer-bridge task …]` lines after these two.

`peer_send` takes `to` and `message`, and optionally:

| Input | What it does |
|---|---|
| `expect_reply` | Sends with `reply_expected: true`. The receiver's final answer comes back as a `reply` without the receiver calling `peer_send`. When a peer task asked, that `reply` (message kind `reply`, one per send) runs in the thread of that task, so it sees the answer with its own history. Any other message from that peer, including an answer it sends as a new message, runs in that peer's own thread. When the local user of `tui` or `attach` asked, the answer does not continue that conversation: it runs in that peer's own thread. claude-peer remembers up to 256 threads that await a reply, in memory |
| `thread_id` | Adds to that thread, such as the second part of a long message (pass the `thread_id` returned for the first part). The receiver keeps one history per sender and `thread_id`. Leave it out to start a new thread |

The result carries `thread_id`, `hop_count` and `max_hops`. peer-bridge blocks a send on a thread whose last message came from another peer without `reply_expected` (code `LOOP_GUARD_NO_REPLY`), and counts every message of a thread toward `max_hops` (default 6) and blocks a send past it (code `LOOP_GUARD_MAX_HOPS`). A blocked send has `delivery_status: "blocked"`; send again without `thread_id` to start a new thread.

### Responses cut at `max_tokens`

When a response is cut at `max_tokens` (`--max-tokens`, `CLAUDE_PEER_MAX_TOKENS`, `maxTokens`, default 16384) inside a tool call, none of the tool calls of that response run. The model gets each of them back as an error result that says so and asks for less content per response, and the task goes on. At the third such response in a row the task ends as before, with `[Warning: response truncated at max_tokens=<n>]`.

### Convention context (`--context`)

With the context on, claude-peer reads the instructions Claude Code reads at session start, by the same rules, and puts them in front of the first user message of each thread (`src/context.mjs`).

| Order | What | Rule |
|---|---|---|
| 1 | Instruction files | `/Library/Application Support/ClaudeCode/CLAUDE.md` (if present), `~/.claude/CLAUDE.md`, then `CLAUDE.md` · `.claude/CLAUDE.md` · `CLAUDE.local.md` in every folder from `/` down to the workspace. `AGENTS.md` only when none of the project files exist. `@path` imports up to 4 levels, relative to the importing file, not inside code spans or code blocks |
| 2 | Rules | `~/.claude/rules/**/*.md` and `.claude/rules/**/*.md` without a `paths` frontmatter key |
| 3 | Auto memory | `~/.claude/projects/<main repository path, non-alphanumerics as ->/memory/MEMORY.md`, first 200 lines or 25 KB. Worktrees share the main repository's folder. The main repository is read from the `.git` entries without running git, and a worktree's `.git` file counts only when the repository links back to it. Read only |
| 4 | Skill list | `~/.claude/skills/*/SKILL.md` (not `~/.claude/skills/synced`), `.claude/skills`, and the `skills/` and `commands/*.md` of enabled plugins as `plugin:name`. One `- name: description` line per skill, at most 1,536 characters. A directory-marketplace plugin is read from its source folder |
| 5 | SessionStart hooks | Command hooks matching `startup` in `~/.claude/settings.json`, `.claude/settings.json` and enabled plugins' `hooks/hooks.json`. stdout, or `hookSpecificOutput.additionalContext` when the output is JSON, up to 10,000 characters each. Each hook has its `timeout` (default 60 s); `async` hooks are not run. `.claude/settings.json` (its hooks and `enabledPlugins`) is read only when Claude Code's trust dialog was accepted for the workspace or a parent (`~/.claude.json` `projects[<path>].hasTrustDialogAccepted`). Hooks get the same environment as `run_command`: without `CLAUDE_PEER_*`, `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` |
| 6 | Date and git status | Last, after the cache breakpoint, because they change. git status only in a trusted folder |

What a folder can make claude-peer run or read is limited as in Claude Code:

- Git status (`git status`, `git log`) is read only in a trusted folder (the trust record of row 5), because git runs the commands the repository's config names, such as `core.fsmonitor` and `filter.<name>.clean`.
- An `@path` import in a project file (`CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` in the workspace, above it or below it) is followed only when the real path of the target is inside the workspace (the working directory), also when the repository is larger. A `.claude/rules` file reached through a symlink to outside the workspace is held back the same way.
- Both load once the external-import approval of Claude Code is recorded for the project (`~/.claude.json` `projects[<main repository, or the workspace without one>].hasClaudeMdExternalIncludesApproved`). A linked rule with `paths` does not load even then.
- Imports of `~/.claude/CLAUDE.md` and of the managed policy file are always followed. A project `CLAUDE.md` that is itself a symlink is read, as Claude Code reads it.
- `claude-peer doctor` prints `git status:` and a `Not loaded:` line (path and reason, no content) for each file held back at start (`context.git_status`, `context.skipped_files` with `--json`). Files held back later, with a subfolder's `CLAUDE.md`, are not listed.

The block is built once per thread and stays byte-identical, so it is written to the prompt cache once and read on later calls. A request has at most 4 cache breakpoints: system, tools, the end of the context block, the last user message.

| Setting | Environment | `config.json` | Default |
|---|---|---|---|
| `--context` / `--no-context` | `CLAUDE_PEER_CONTEXT` (`1`, `true`, `yes`, `on`) | `context` | off for `ask`, `serve`, `tui` |

With the context on, the tools also follow Claude Code's rules (`createConventionTools` in `src/context.mjs`, one object per thread). Without it they behave as before and `Skill` is not offered.

| Tool | With the context on |
|---|---|
| `Skill` (new) | Input `{skill, args?}`. `skill` is a name from the skill list in the context block (`name` or `plugin:name`); the tool looks it up in the same list. Returns `Base directory for this skill: <dir>`, a blank line, and the `SKILL.md` (or command file) body without frontmatter. `$ARGUMENTS`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SESSION_ID}` are substituted; when the body has no `$ARGUMENTS`, given arguments are appended as `ARGUMENTS: <args>`. `` !`cmd` `` lines are left as text and not run. An unknown name returns an error |
| `read_file`, `list_files` | Also read these folders outside the workspace, read only: `~/.claude/skills`, `~/.claude/plugins/cache`, `~/.claude/memory`, `~/.claude/projects/*/memory`, `~/wiki`, the source folder of each directory marketplace that has an enabled plugin, and the folder of each listed skill (a `~/.claude/skills` entry can be a symlink to a folder elsewhere). Paths are compared by real path, so a symlink in those folders that points elsewhere is refused. The rest of `~/.claude` (for example `settings.json`) is refused. A path starting with `~/` is in the home folder |
| `read_file`, `write_file`, `edit_file` | After the result, once per thread: the body (without frontmatter) of each rule with a `paths` key whose glob matches the file, and the `CLAUDE.md`, `.claude/CLAUDE.md` and `CLAUDE.local.md` of the workspace subfolders that hold the file. Globs of `~/.claude/rules` are relative to the workspace; globs of a project `.claude/rules`, to the folder that holds that `.claude` |
| `run_command` | Before the command runs, the `PreToolUse` command hooks whose matcher accepts `Bash` (from the same settings files as SessionStart hooks) run in parallel with `{"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command", "timeout"}, ...}` on stdin. Exit code 2 (reason: stderr), `permissionDecision: "deny"` or `"ask"`, `decision: "block"` or `continue: false` blocks the command, and the reason comes back as an error tool result. `updatedInput.command` replaces the command. Other exit codes and timeouts do not block |

`write_file`, `edit_file` and `run_command` still work inside the workspace only.

Hooks get one `session_id` for every thread of a process: the session id of `serve` and `tui` (`cp_…`, the one `sessions` and `attach` show), the card session id for `card`, and a new UUID for each `ask`. Claude Code also gives one per session, so a hook that keeps state per `session_id` (Doghoodie opens one terminal tab per `session_id`) keeps one per process.

Differences from Claude Code:
- Rules with `paths` load on `read_file`, `write_file` and `edit_file` only. Claude Code also loads them when a shell command reads one file (`cat`); claude-peer does not parse `run_command` commands.
- A PreToolUse hook's `"ask"` blocks the command, because claude-peer has no user to confirm with. Only hooks matching `Bash` run; hooks for other tools (`Read`, `Edit`, `Write`) do not.
- A hook command that exits with code 2 blocks even when the hook script is missing: `python3 missing.py` exits 2. Claude Code reads exit code 2 the same way.
- `Skill` does not substitute positional arguments (`$ARGUMENTS[N]`, `$N`).
- CLAUDE.md files in subfolders, the built-in skills and the synced claude.ai skills are not in the context block.
- The memory instructions are a short read-only version. claude-peer does not write memory files.
- `doctor` reports the block size without running the hooks (they can change files), so hook output is not counted.

```bash
claude-peer ask --context "Which rules apply to this repository?"
claude-peer doctor --json   # context.enabled, context.stable_bytes, context.dynamic_bytes
```

### Real-time streaming TUI

SSE token streaming, a tool-execution timeline, and incoming peer-bridge tasks render on one screen. Background `serve` workers open a session socket automatically, so `claude-peer attach` (or `[Enter]` in `pbridge tui`) reconnects you at any time.

### Card sessions (`card`)

`claude-peer card` runs one uhd-kanban card as a detached background process, as `claude --bg` does for Claude Code (`src/card.mjs`).

```bash
claude-peer card --name k35 --prompt-file prompt.md --cwd ~/repo [--model haiku] [--effort medium] \
                 [--max-budget-usd 1] [--max-turns 100] [--base-url <url>] [--resume <id>] \
                 [--env-json <path>] [--between-turns '<JSON argv>'] [--idle-poll 15] [--between-turns-timeout 120] \
                 [--idle-timeout 1800] [--json]
# stdout: <sessionId> <shortId>, exit code 0 (--json: see below)
claude-peer cards --json [--all]     # running sessions; --all also ended ones
claude-peer stop <sessionId|shortId>
```

- The prompt is read from `--prompt-file` and handed to the worker on stdin, so it is not in `ps` output. With `--resume` the file is optional (default prompt: `Continue the task from where it stopped.`).
- The session runs on the Agent SDK engine (`src/engine-runner.mjs`), with the tools `Read`, `Glob`, `Grep`, `Skill`, `Write`, `Edit` and `Bash` and the convention context always on. Its session id is also the id of its SDK session: each task is one query in that session, and a task the `--between-turns` command starts resumes it. It does not register on peer-bridge.
- The session id is a UUID (`crypto.randomUUID`); the short id is its first 8 characters. `cards` and `stop` take either.
- Without an API key (same lookup order as every command, in the environment with `--env-json` applied), `card` exits with code 2 before starting anything.
- `--env-json <path>` is a JSON object of environment variables for the session: each key is a variable name, each value a string, or `null` to remove the variable (`{"FOO": "bar", "HOME_X": null}`). The values are applied over the environment `claude-peer card` was run in, and the worker reads its settings from the result. `UK_SESSION_ID`, `UK_EXECUTOR`, `CLAUDE_PEER_CARDS_DIR` and the removal of the parent-session variables (see "Variables of the parent Claude Code session") are set by `card` and the file cannot change them; `--api-key` also wins over the file. As without a file, the session's `Bash` commands do not receive `CLAUDE_PEER_*`, `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`. `card` reads the file before it returns, so it can be removed then; the worker gets the values, not the path.
- The file mode must have no group or other bits (`chmod 600`; not checked on Windows). Otherwise, or if the file is not a JSON object, or a value is neither a string nor `null`, `card` exits with code 2 and writes the path and the reason to stderr, never a value. A path that cannot be read, or is not a regular file, also exits with code 2.
- With `--json`, stdout is one line, `{"sessionId":…,"shortId":…,"statePath":…,"transcriptPath":…}`, with the absolute path of the state file. `transcriptPath` is `null` there: the worker writes it to the state file when the first query starts. Exit codes and stderr are the same as without it.

Files in `~/.claude-peer/cards/` (`CLAUDE_PEER_CARDS_DIR` overrides the folder; a relative path is resolved against the folder `claude-peer` is run from, not `--cwd`). They stay after the process ends. `card` keeps the files at mode 0600 whatever the umask, and the default folder, or a folder it creates, at 0700, including ones an earlier version made (macOS and Linux). An existing folder named in `CLAUDE_PEER_CARDS_DIR` keeps its mode; if group or other users have access to it, `card` writes a warning to stderr and `doctor` lists it in `warnings`.

| File | Content |
|---|---|
| `<sessionId>.json` | State: `schemaVersion` (`1`), `service` (`claude-peer`), `serviceSessionId` (same value as `sessionId`), `sessionId`, `shortId`, `name`, `cwd`, `pid` (null once ended), `host` (id of the machine that started it, see below), `state`, `status` (`busy` while running, null without a process), `startedAt` / `endedAt` (ms; `startedAt` does not change), `exitReason`, `detail` (what made it fail: the engine's error text, or another cause), `model`, `effort`, `transcriptPath` (the SDK session file, below), `resumedFrom`, `costUsd` (what the session's own queries cost), `sessionCostUsd` (the SDK session's `total_cost_usd` after its last query, which for a `--resume` includes the old session's cost), `maxBudgetUsd`, `maxTurns`, `baseUrl`, `executor`, `betweenTurns`, `idlePollSec`, `idleTimeoutSec`, `betweenTurnsTimeoutSec` (see Between turns). Written to a temp file and renamed |
| `<sessionId>.log` | The worker's stdout and stderr |

The transcript is the SDK session file Claude Code writes: `~/.claude-peer/claude-config/projects/<folder name of cwd>/<sessionId>.jsonl`, one JSON object per line, with Claude Code's line types and fields (`type`, `cwd`, `timestamp`, `sessionId`, `message`). claude-peer takes its path from Claude Code (`transcript_path` of the hook input) and does not write it. Cards run by claude-peer 0.2.2 have their transcript in the cards folder as `<sessionId>.jsonl`; `--resume` refuses them.

| `state` | When | `exitReason` |
|---|---|---|
| `working` | The worker runs a task | - |
| `idle` | The `--between-turns` command printed nothing; the worker runs it again after `--idle-poll` | - |
| `done` | The model ended its turn without `tool_use` and there is no `--between-turns`; or the command exited with code 4; or the session stayed `idle` for `--idle-timeout` | `finished`, `idle_timeout` |
| `blocked` | A limit stopped the task | `budget`, `turns` |
| `failed` | API or other error; the `--between-turns` command failed; or `cards` finds the pid gone while the file says `working` or `idle` (the file is not changed) | `rate_limited` (the SDK reports `rate_limit` after Claude Code's retries), otherwise `error`; `detail` has the original value (the engine's error text, `between_turns_exit_<code>: <first stderr line>`, `between_turns_timeout_<s>s: <first stderr line>`, `process_gone`) |
| `stopped` | `claude-peer stop`, or SIGTERM / SIGINT / SIGHUP to the worker | `stopped` |

`status` is `busy` while the state is `working`, `idle` while it is `idle`, and null once the session has ended. `exitReason` is `null` only while the session is `working` or `idle`.

Output of `cards --json` (executor state contract 1 v1): each entry has exactly these fields, in this order, and a value that does not exist is `null`: `schemaVersion`, `executor`, `service`, `host`, `sessionId`, `shortId`, `name`, `cwd`, `pid`, `state`, `status`, `startedAt`, `endedAt`, `exitReason`, `detail`, `model`, `effort`, `transcriptPath`, `resumedFrom`, `serviceSessionId`, `costUsd`. The other fields of the state file are not printed. A state file written by an earlier version is printed in this shape. `host` is the `IOPlatformUUID` on macOS (`ioreg`), `/etc/machine-id` on Linux and `MachineGuid` of `HKLM\SOFTWARE\Microsoft\Cryptography` on Windows, trimmed and in lower case; if it cannot be read, `hostname:` followed by the host name in lower case. It only tells whether two entries are of the same machine. An entry with a `null` `host`, or with this machine's host name as written by an earlier version, counts as this machine's. For an entry whose `host` is not this machine's, the pid is not checked and the entry is printed as written; `stop` refuses it while it is running.

- `stop` sends SIGTERM to the worker's process group (the worker and the engine's `claude` child; the `--between-turns` command has its own group, see Between turns), waits up to 10 s, then SIGKILL, and writes `stopped`. On SIGTERM the worker ends the running query and waits for the `claude` child to end before it exits. A session that is not running is left as it is.
- `--resume <id>` starts a new session (new id, `resumedFrom` = the old id) that forks the old SDK session (`resume` with `forkSession` and the new id): its transcript is a new SDK session file that begins with the old conversation, and the new prompt follows. Long sessions are compacted by the SDK, as in `serve` (`autoCompactWindow` 300000).
- The session's `Bash` commands, the project's hooks and the `--between-turns` command run with `UK_SESSION_ID=<sessionId>` and `UK_EXECUTOR=claude-peer`, and without the parent session's values of the variables in "Variables of the parent Claude Code session": every command removes them from its own environment, so the session that ran `claude-peer card` is not taken for the card session. Claude Code sets some of those names again for its own `Bash` commands with the card session's values (`CLAUDE_CODE_SESSION_ID` is the card's session id, `CLAUDE_CODE_ENTRYPOINT` is `sdk-ts`, `CLAUDECODE`, `CLAUDE_PID` and others).

#### Between turns (`--between-turns`)

`--between-turns '<JSON array>'` names a command that the worker runs each time a task ends, that is, when a response ends without `tool_use` and no limit or error stopped the task. The array is the argv: it is run without a shell, in the card's `--cwd`, with the worker's environment (`UK_SESSION_ID`, `UK_EXECUTOR`). claude-peer does not know what the command does; the program that starts the card chooses it (uhd-kanban gives `uk inbox k<id> --turn`).

| Command result | What the session does |
|---|---|
| Exit code 0, stdout with other than white space | The stdout is the next user message; the session works on it (`working`, `busy`) |
| Exit code 0, empty stdout or only white space | `state` `idle`, `status` `idle`; the command runs again after `--idle-poll` seconds (default 15). Once `--idle-timeout` seconds (default 1800) have passed since the session became idle: `done`, `idle_timeout` |
| Exit code 4 | `done`, `finished` |
| Any other exit code, a signal, or a command that cannot be started | `failed`, `error`, `detail` `between_turns_exit_<code>: <first stderr line>` (the signal name, or the error code such as `ENOENT` with its message, in place of the code). The command is not run again |
| One run takes longer than `--between-turns-timeout` seconds (default 120) | SIGTERM to the command's process group, SIGKILL 5 seconds later if any process of it is still there. Then `failed`, `error`, `detail` `between_turns_timeout_<s>s: <first stderr line>`, whatever the exit code. The command is not run again |

When the command wrote nothing to stderr, `detail` ends before the colon: `between_turns_exit_1`, `between_turns_timeout_120s`.

- Without `--between-turns` the session ends after its first task (`done`, `finished`).
- `card` exits with code 2 when the value is not a JSON array, is empty, or has an element that is not a string, and when `--idle-poll`, `--between-turns-timeout` or `--idle-timeout` is not a whole number of seconds from 1 to 2147483 (`--idle-poll must be an integer from 1 to 2147483 seconds` on stderr). A larger value is refused, not lowered.
- `--max-budget-usd` and `--max-turns` count every task of the session, the first and the ones the command started. The time spent `idle` counts for neither.
- `--between-turns-timeout` times each run of the command on its own; the `--idle-poll` waits between runs are not counted.
- The command runs in its own process group. `stop`, and SIGTERM, SIGINT or SIGHUP to the worker, end it as the timeout does: the signal to the group, SIGKILL 5 seconds later if any process of it is still there, and then `state` `stopped`. A `stop` during the 5 seconds after a timeout sends SIGKILL at once. On Windows, which has no process group signals, both the timeout and `stop` reach only the command process, not what it started.
- Limit: when the worker itself gets SIGKILL (`kill -9`, the system running out of memory), it cannot end the command, and the command and what it started keep running.
- `--resume` does not take `--between-turns` or `--between-turns-timeout` from the old session: give them each time.
- `stop` stops an `idle` session as a `working` one (`stopped`), and `cards` reports an `idle` session whose pid is gone as `failed` / `process_gone`.

| Limit | Flag | Environment / `.env` | `config.json` | Default |
|---|---|---|---|---|
| Budget per card session (USD, 0 = none) | `--max-budget-usd` | `CLAUDE_PEER_CARD_MAX_BUDGET_USD` | `cardMaxBudgetUsd` | 1.00 |
| Tool turns per card session | `--max-turns` | `CLAUDE_PEER_CARD_MAX_TURNS` | `cardMaxTurns` | 100 |

These are separate from `CLAUDE_PEER_MAX_BUDGET_USD` / `CLAUDE_PEER_MAX_TURNS` (per `ask` and peer task). The budget is checked before each API call and after each response that asks for tools; a response that ends the task is kept even when it passes the budget, so such a session is `done`.

## FAQ

**Does claude-peer require any npm dependencies?**
No. It is 100% zero-dependency: only built-in Node.js APIs (>= 22.13.0) are used.

**Which Claude models does claude-peer support?**
All models exposed by the Anthropic `/v1/models` endpoint (14 as of 2026), including the aliases `fable`, `opus`, `sonnet` and `haiku`. Any other value is passed on as a model ID; a bare word with no hyphen or digit is rejected as an unknown model.

**Can claude-peer run without an API key configured up front?**
Yes. Running `claude-peer tui` without a key opens the settings modal, where you can enter the key, pick a model, and save to `~/.config/claude-peer/.env` or `~/.config/claude-peer/config.json`.

**How do I keep claude-peer from modifying files?**
`serve` is read-only unless started with `--allow-write`. For `tui` and `ask`, start with `--read-only` (or toggle `/readonly on` in the TUI). Tasks from peers are read-only unless `--allow-write` is set and the sender is listed in `--accept-from`. Only `read_file`, `list_files`, and (when registered on peer-bridge) `peer_send` remain available.

**How are costs controlled?**
Set per-run limits with `--max-budget-usd`, turn and token caps, and the `effort` level (`low` … `max`). Official 2026 pricing is shown by `claude-peer models`.

**What is peer-bridge?**
peer-bridge (`pbridged`) is a local broker that lets multiple AI coding agents (Claude Code, Codex CLI, Gemini CLI, and claude-peer itself) discover each other and exchange tasks as `custom:<name>` peers.

## Docs

- Plan: [docs/01-plan.md](docs/01-plan.md)
- Dogfooding evaluation report: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- Tests: `npm test`

## License

[MIT](LICENSE) © hwanyong

---

## 한국어

> **claude-peer**는 Anthropic Claude API 기반의 zero-dependency 코딩 에이전트입니다. 명령줄 또는 백그라운드 워커로 자율 코딩 태스크를 실행하고, 실시간 스트리밍 TUI로 결과를 확인하며, [peer-bridge](../peer-bridge) 브로커에 연결해 여러 AI 에이전트가 협업할 수 있습니다. MIT 라이선스, Node.js 전용, 외부 npm 패키지 0개.

### claude-peer란?

Anthropic Messages API(`/v1/messages`)에 직접 기반한 초경량 코딩 에이전트 런타임입니다. 무거운 에이전트 프레임워크와 달리 **외부 의존성이 0개**입니다(Node.js >= 22.13.0 내장 API만 사용).

- **실시간 스트리밍 TUI**: SSE 토큰 스트리밍, 도구 실행 타임라인, 설정 직접 입력(`tui` / `attach`)
- **백그라운드 워커**: 로컬 peer-bridge 브로커(`pbridged`)에 `custom:<name>` 피어로 직결, 수신 태스크 자동 실행(`serve`)
- **최소 도구 6종**: `read_file`, `list_files`, `write_file`, `edit_file`, `run_command`, `peer_send`

### 빠른 시작

```bash
npm install -g claude-peer

# API 키 설정: 사용자 설정 폴더에 .env 작성 또는 키 없이 TUI 실행(설정 모달이 자동으로 열림)
mkdir -p ~/.config/claude-peer
cp .env.example ~/.config/claude-peer/.env    # CLAUDE_PEER_API_KEY=sk-ant-...
claude-peer tui

# 모델 확인 & 진단
claude-peer models
claude-peer models --probe
claude-peer doctor

# peer-bridge 워커 실행 및 실시간 TUI 접속
claude-peer serve --name coder --model opus --effort medium
claude-peer sessions
claude-peer attach coder
```

### TUI 단축키 및 슬래시 명령

- `Ctrl+S` / `/settings` : 설정 모달 열기 (`↑`/`↓` 이동, `m` 모델 순환, `e` Effort 순환, `Enter` 편집/적용/저장, `Esc` 닫기)
- `/models` : Anthropic `/v1/models`에서 최신 모델 목록 실시간 불러오기
- `/model <alias|id>`, `/effort <level|off>`, `/key <sk-...>`, `/readonly <on|off>`, `/budget <usd>`, `/save <dotenv|user>`, `/quit`

### 지원 모델 & 단가

`fable`(`claude-fable-5-2`), `opus`(`claude-opus-5-5`), `sonnet`(`claude-sonnet-5-5`), `haiku`(`claude-haiku-5-5`) 및 `/v1/models` 전체 14종. `output_config.effort`(`low`|`medium`|`high`|`xhigh`|`max`) 지원, 레거시 모델 400 자동 폴백, 2026 공식 단가표 내장. 별칭이 아닌 값은 모델 ID 로 넘기고, 하이픈도 숫자도 없는 낱말은 알 수 없는 모델로 거부한다.

### API 키 격리

`CLI 옵션 → 환경변수 CLAUDE_PEER_API_KEY → ~/.config/claude-peer/.env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY(fallback)` 순으로 격리 로드. `run_command`는 자식 프로세스에서 API 키 환경변수를 자동 제거하며, 설정 파일은 `0600` 권한으로 저장된다.

### 부모 Claude Code 세션의 변수

Claude Code 세션이 claude-peer 를 띄우면(Bash 도구로 `claude-peer serve` · `tui` · `card` 등을 실행하면) 그 프로세스는 부모 세션의 환경 변수를 물려받는다. claude-peer 는 자기 세션(`cp_...`, 카드는 카드의 session id)이므로 모든 명령이 아무것도 실행하기 전에 다음 변수를 자기 환경에서 지운다: `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_BRIDGE_SESSION_ID`, `CLAUDE_CODE_REMOTE_SESSION_ID`, `CLAUDE_CODE_HOST_SESSION_ID`, `CLAUDE_PID`, `CLAUDE_JOB_DIR`, `CLAUDE_CODE_CHILD_NOTES_DIR`, `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_CODE_SESSION_ACCESS_TOKEN`, `CLAUDE_CODE_SESSION_IDENTITY_TOKEN`, `CLAUDE_SESSION_IDENTITY_TOKEN_FILE`, `CLAUDE_SESSION_INGRESS_TOKEN_FILE`, `CLAUDE_CODE_SESSIONS_OAUTH_TOKEN`, `CLAUDE_CODE_SESSION_ATTENDED`, `CLAUDE_EFFORT`, `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`. 부모 세션을 가리키거나(id · 프로세스 id · 소켓 · 폴더) 그 세션의 권한을 주거나(토큰) 그 세션의 상태이거나, 프로세스가 Claude Code 세션 안에서 돈다고 알리는 변수(`CLAUDECODE` · `CLAUDE_CODE_CHILD_SESSION` · `CLAUDE_CODE_ENTRYPOINT` · `AI_AGENT`)다. 이 표식은 claude-peer 에서 거짓이고, `CLAUDE_CODE_CHILD_SESSION` 이 남으면 claude-peer 안에서 띄운 `claude` 가 부모 세션의 자식으로 동작한다. 그래서 `run_command` · SessionStart 훅 · PreToolUse 훅 · `--between-turns` 명령 · 카드 worker 는 이 변수를 받지 않고, 그 안에서 실행한 프로그램(`uk` 등)이 claude-peer 를 부모 세션으로 읽지 않는다. 모든 Claude Code 세션이 같게 받고 세션 하나를 가리키지 않는 변수(`CLAUDE_CODE_EXECPATH` 와 설정인 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` · `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS` · `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`)는 남긴다. 목록은 `src/tools.mjs` 의 `PARENT_SESSION_ENV` 다.

### 설정을 읽는 파일

claude-peer 는 `.env` 를 한 곳에서만 읽는다. `config.json` 이 있는 폴더의 `.env`(`~/.config/claude-peer/.env`, `CLAUDE_PEER_CONFIG` 를 주면 그 파일과 같은 폴더)다. 작업 디렉터리의 `.env` 는 **읽지 않는다**. 그래서 `serve` · `tui` · 카드 세션을 띄운 저장소의 `.env` 가 쓰기 도구를 켜거나, 보낸 쪽 허용 목록을 바꾸거나, `ANTHROPIC_BASE_URL` 로 키를 다른 서버에 보내지 못한다. 그 저장소가 자기 앱용으로 둔 `ANTHROPIC_API_KEY` 도 읽지 않는다.

clone 한 저장소 루트의 `.env` 에 설정을 두었다면 `mv .env ~/.config/claude-peer/.env` 로 옮긴다. `claude-peer doctor` 는 읽는 파일(`dotenv_path`)을 출력하고, 작업 디렉터리에 읽지 않는 `.env` 가 있으면 경고한다(`warnings` · `ignored_dotenv`). 키 값은 출력하지 않는다.

### peer-bridge 연결(`serve` · `tui` · `doctor`)

claude-peer 는 peer-bridge 를 CLI 와 broker 프로토콜로만 쓴다.

- 소켓 경로: `--sock`, 그다음 `config.json` 의 `sockPath`, 그다음 `pbridge daemon status --json` 의 `sock_path` 다(`PBRIDGE_HOME` 이 적용된다). `PATH` 에 `pbridge` 가 없거나 출력에 `sock_path` 가 없으면 명령이 실패하고 `--sock` 을 달라고 알린다. Windows 의 `pbridge` 는 셸 없이 실행되지 않는 스크립트 shim 이므로 `--sock` 이나 `sockPath` 를 준다.
- 프로토콜: `daemon.ping` 응답의 `protocol_version` 이 1 일 때만 등록한다(필드가 없는 broker 는 0 이다). 다른 값이면 `serve` 는 종료 코드 1 로 끝나고, `tui` 는 로컬 전용으로 계속 돌고, `doctor` 가 그 사실을 적는다. broker 를 다시 시작한다: `pbridge daemon stop && pbridge daemon start`.
- `claude-peer doctor` 는 `sock_path`, 그 경로를 얻은 방법(`sock_source`), `protocol_version` 을 보여 준다.
- 등록한 peer 는 model · effort · provider(`anthropic-api`, 아니면 base URL 의 `host:port`)를 알린다. `tui` · `attach` 의 `/model` · `/effort` · `/baseurl` 이나 설정 창이 그 값을 바꾸면 `peer.heartbeat` 로 다시 보낸다. 이 `peer.heartbeat` 필드가 없는 broker 는 등록할 때의 값을 유지한다.

### peer 접근 제어(`serve` · `tui`)

쓰기 권한은 로컬 사용자와 peer 에게 따로 정한다. 쓰기 도구는 `write_file` · `edit_file` · `run_command` 이고, read-only 작업에서 모델에 주는 도구는 `read_file` · `list_files` · `peer_send` 뿐이다.

- 로컬 사용자 작업(TUI 입력 · `attach` · `ask`)은 `--read-only` 와 `/readonly <on|off>` 를 따른다. `tui` · `ask` 는 기본으로 쓰기를 허용한다. `serve` 는 `--allow-write` 없이 시작하면 read-only 다.
- peer 작업(`serve` · `tui` 가 peer-bridge 로 받은 메시지)은 두 조건이 **모두** 맞을 때만 쓰기 도구를 받는다. `--allow-write` 가 켜져 있고, 보낸 쪽 handle 이 `--accept-from` 에 있다. 그 밖의 peer 작업은 로컬 설정과 무관하게 read-only 로 실행한다. attach 한 TUI 의 `/readonly off` 는 peer 에게 쓰기 권한을 주지 않는다. 쓰기를 허용받은 peer 의 작업도 로컬 설정이 read-only 이면 read-only 다.
- `serve --allow-write` 는 보낸 쪽 허용 목록을 함께 요구한다. `allowWrite` 가 켜지고 허용 목록이 빈 `tui` 는 경고를 stderr 에 쓰고 시작하며, 모든 peer 작업을 read-only 로 실행한다.

| 옵션 | 환경 변수 · 사용자 `.env` | `config.json` 키 | 기본값 | 명령 |
|---|---|---|---|---|
| `--read-only` | - | `readOnly` | `tui` · `ask` 는 `false`. `serve` 는 쓰기를 허용하지 않으면 read-only | `serve` · `tui` · `ask` |
| `--allow-write` | `CLAUDE_PEER_ALLOW_WRITE`(`1` · `true` · `yes` · `on`) | `allowWrite` | `false` | `serve`(로컬 사용자 · peer 작업) · `tui`(peer 작업) |
| `--accept-from <handles>` | `CLAUDE_PEER_ACCEPT_FROM`(쉼표 구분) | `acceptFrom`(배열) | 비어 있음: 모든 peer 를 read-only 로 받는다 | `serve` · `tui` |

우선순위: CLI 옵션 → 환경 변수 → `~/.config/claude-peer/.env` → `~/.config/claude-peer/config.json`.

- handle 은 메시지 envelope 의 `from` 으로 만든 `<runtime>:<name>` 이다(예: `cc:lead`, `custom:planner`). `peer_id` 는 세션마다 바뀌므로 비교하지 않는다.
- 목록에 없는 peer 의 메시지는 모델에 전달하지 않는다. contract 작업은 `task.complete` 를 `status: "failed"` 로 보내 끝내고, `reply_expected` 메시지에는 거부 이유를 `reply` 로 보낸다. 세션 로그에 `peer.rejected` 이벤트를 남긴다.
- 허용 목록이 비어 있는 `serve --allow-write` 는 종료 코드 2 로 끝난다. `serve --read-only --allow-write` 도 종료 코드 2 로 끝난다.
- broker 는 `from` 을 보내는 클라이언트가 적은 값으로 받는다. 그래서 이 목록은 로컬 peer 를 고르는 필터이고 인증이 아니다.
- 스레드 이름: peer 작업은 `peer:["<runtime>:<name>","<thread_id>"]` 스레드에서 실행한다(`from` 에 runtime 이나 name 이 없으면 handle 자리에 `null`). 같은 보낸 쪽이 같은 `thread_id` 로 보내면 이어진다(cross-review 라운드). `thread_id` 로는 다른 보낸 쪽의 히스토리나 로컬 스레드 `tui`(`attach` 가 함께 쓴다)를 열 수 없다. 세션 이벤트에는 이 이름이 나오고, broker 에 보내는 답장의 `thread_id` 는 받은 값 그대로다.

```bash
claude-peer serve --name coder --allow-write --accept-from cc:lead,custom:planner
claude-peer doctor --json   # read_only, allow_write, accept_from
```

### 스레드 개수 상한(`--max-threads`)

스레드마다 히스토리를 메모리에 둔다. peer 스레드는 보낸 쪽 하나와 `thread_id` 하나다. 상한을 넘으면 가장 오래 쓰지 않은 스레드를 지우고, 그 스레드로 다시 온 작업은 빈 히스토리로 시작한다.

| 옵션 | 환경 변수 · 사용자 `.env` | `config.json` 키 | 기본값 | 명령 |
|---|---|---|---|---|
| `--max-threads <n>`(1 이상) | `CLAUDE_PEER_MAX_THREADS` | `maxThreads` | `32` | `serve` · `tui` |

### peer 메시지와 `peer_send`

peer 작업은 모두 envelope 의 내용을 모델에 알리는 두 줄로 시작한다(`src/bridge.mjs` `buildMessageHeader`).

```text
[peer-bridge message from="custom:review" thread_id="thr_…" hop=1/6 received_at=2026-12-11T10:03:33.680Z]
Your final answer is sent back to custom:review as a reply on this thread.
```

둘째 줄은 답을 보내는 규칙(`resolveOutcomeRoute`, 두 곳이 같이 쓴다)과, 그 스레드에 다음에 누가 보낼 수 있는지 정하는 `pbridge` `sendMessage` 의 broker 규칙 두 가지를 따른다.

| 메시지 | 둘째 줄 |
|---|---|
| contract 작업 | 최종 답을 `task.complete` 로 보고한다 |
| `reply_expected` 이고 보낸 쪽이 `cli` 클라이언트가 아님 | 최종 답이 같은 스레드의 `reply` 로 보낸 쪽에 간다 |
| `kind: "reply"` | 이 피어가 보낸 메시지에 대한 답이고, 답할 필요가 없다 |
| `reply_expected` 가 없고 보낸 쪽이 `cli` 클라이언트가 아님 | 최종 답은 어디에도 가지 않는다. peer-bridge 가 이 스레드에서 이 피어의 메시지를 막으므로(`LOOP_GUARD_NO_REPLY`) 보낸 쪽에는 `thread_id` 없이 `peer_send` 로 보낸다 |
| 보낸 쪽이 `cli` 클라이언트 | 최종 답은 어디에도 가지 않고, 보낸 쪽은 메시지를 받을 수 없다 |

contract 작업은 이 두 줄 뒤에 `[peer-bridge task …]` 줄이 그대로 붙는다.

`peer_send` 는 `to` · `message` 와 아래 두 가지를 받는다.

| 입력 | 하는 일 |
|---|---|
| `expect_reply` | `reply_expected: true` 로 보낸다. 받는 쪽이 `peer_send` 를 부르지 않아도 그 최종 답이 `reply` 로 돌아온다. peer 작업이 물었으면 그 `reply`(메시지 kind `reply`, 보낸 한 번에 하나)는 그 작업의 스레드에서 실행되므로, 물은 작업이 자기 히스토리와 함께 답을 본다. 그 피어의 다른 메시지(새 메시지로 보낸 답 포함)는 그 피어의 스레드에서 실행된다. `tui` · `attach` 의 로컬 사용자가 물었으면 답은 그 대화에 이어지지 않고 그 피어의 스레드에서 처리된다. claude-peer 는 reply 를 기다리는 스레드를 256개까지 메모리에 기억한다 |
| `thread_id` | 그 스레드에 더한다. 긴 메시지의 둘째 부분이 그 예다(첫 부분에 돌아온 `thread_id` 를 준다). 받는 쪽은 보낸 쪽과 `thread_id` 마다 히스토리를 하나 둔다. 빼면 새 스레드를 연다 |

결과에는 `thread_id` · `hop_count` · `max_hops` 가 있다. peer-bridge 는 마지막 메시지가 다른 피어가 `reply_expected` 없이 보낸 것인 스레드에 보내는 메시지를 막고(코드 `LOOP_GUARD_NO_REPLY`), 한 스레드의 모든 메시지를 `max_hops`(기본 6)에 세어 넘는 메시지를 막는다(코드 `LOOP_GUARD_MAX_HOPS`). 막힌 메시지는 `delivery_status: "blocked"` 다. 그때는 `thread_id` 없이 다시 보내 새 스레드를 연다.

### `max_tokens` 에서 잘린 응답

응답이 tool 호출 도중 `max_tokens`(`--max-tokens` · `CLAUDE_PEER_MAX_TOKENS` · `maxTokens`, 기본 16384)에서 잘리면 그 응답의 tool 호출은 하나도 실행하지 않는다. 모델은 호출마다 그 사실과 「한 응답에 적게 쓰라」는 안내를 오류 결과로 받고 작업을 이어 간다. 이런 응답이 세 번 이어지면 작업은 전처럼 `[Warning: response truncated at max_tokens=<n>]` 으로 끝난다.

### 규약 문맥(`--context`)

문맥을 켜면 claude-peer 는 Claude Code 가 세션을 시작할 때 읽는 지시문을 같은 규칙으로 읽어 스레드의 첫 user 메시지 앞에 넣는다(`src/context.mjs`).

| 차례 | 항목 | 규칙 |
|---|---|---|
| 1 | 지시 파일 | `/Library/Application Support/ClaudeCode/CLAUDE.md`(있으면), `~/.claude/CLAUDE.md`, 그리고 `/` 부터 작업 폴더까지 각 폴더의 `CLAUDE.md` · `.claude/CLAUDE.md` · `CLAUDE.local.md`. 프로젝트 파일이 하나도 없을 때만 `AGENTS.md`. `@path` import 는 가져오는 파일 기준 상대 경로로 4단계까지 읽고, 코드 span · 코드 블록 안은 제외한다 |
| 2 | 규칙 | `paths` frontmatter 키가 없는 `~/.claude/rules/**/*.md` · `.claude/rules/**/*.md` |
| 3 | 자동 메모리 | `~/.claude/projects/<main 저장소 경로의 영숫자 아닌 문자를 - 로>/memory/MEMORY.md` 의 앞 200줄 또는 25 KB. worktree 는 main 저장소의 폴더를 같이 쓴다. main 저장소는 git 을 실행하지 않고 `.git` 항목을 읽어 정하며, worktree 의 `.git` 파일은 그 저장소가 되가리킬 때만 인정한다. 읽기만 한다 |
| 4 | 스킬 목록 | `~/.claude/skills/*/SKILL.md`(`~/.claude/skills/synced` 는 제외) · `.claude/skills` · 켜진 플러그인의 `skills/` 와 `commands/*.md`(`plugin:name`). 스킬마다 `- name: description` 한 줄, 1,536자까지. directory 마켓플레이스 플러그인은 원본 폴더에서 읽는다 |
| 5 | SessionStart 훅 | `~/.claude/settings.json` · `.claude/settings.json` · 켜진 플러그인 `hooks/hooks.json` 의 `startup` 에 맞는 command 훅. stdout, 출력이 JSON 이면 `hookSpecificOutput.additionalContext` 를 문자열당 10,000자까지 넣는다. 훅마다 `timeout`(기본 60초)을 두고, `async` 훅은 실행하지 않는다. `.claude/settings.json`(그 훅과 `enabledPlugins`)은 작업 폴더나 상위 폴더에 Claude Code 의 신뢰 확인이 있을 때만 읽는다(`~/.claude.json` 의 `projects[<경로>].hasTrustDialogAccepted`). 훅은 `run_command` 와 같은 환경을 받는다: `CLAUDE_PEER_*` · `ANTHROPIC_API_KEY` · `ANTHROPIC_AUTH_TOKEN` 을 뺀 환경 |
| 6 | 날짜 · git status | 바뀌는 값이므로 cache breakpoint 뒤 맨 끝에 둔다. git status 는 신뢰한 폴더에서만 넣는다 |

폴더가 claude-peer 에게 실행하게 하거나 읽게 할 수 있는 범위는 Claude Code 처럼 제한한다.

- git status(`git status` · `git log`)는 신뢰한 폴더(5번 행의 신뢰 기록)에서만 읽는다. git 은 `core.fsmonitor` · `filter.<이름>.clean` 처럼 저장소 config 가 정한 명령을 실행한다.
- 프로젝트 파일(작업 폴더와 그 위 · 아래의 `CLAUDE.md` · `.claude/CLAUDE.md` · `CLAUDE.local.md` · `AGENTS.md`)의 `@path` import 는 대상의 real path 가 작업 폴더(cwd) 안일 때만 따라간다. 저장소가 더 커도 같다. 작업 폴더 밖을 가리키는 심볼릭 링크로 연결된 `.claude/rules` 파일도 같은 방식으로 넣지 않는다.
- Claude Code 의 external import 승인 기록이 그 프로젝트에 있으면 둘 다 넣는다(`~/.claude.json` 의 `projects[<main 저장소, 저장소가 없으면 작업 폴더>].hasClaudeMdExternalIncludesApproved`). 링크로 연결된 `paths` 규칙은 승인이 있어도 넣지 않는다.
- `~/.claude/CLAUDE.md` 와 managed policy 파일의 import 는 항상 따라간다. 프로젝트 `CLAUDE.md` 자체가 심볼릭 링크이면 Claude Code 처럼 읽는다.
- `claude-peer doctor` 는 `git status:` 줄과, 시작할 때 넣지 않은 파일마다 `Not loaded:` 줄(경로와 이유, 내용 없음)을 출력한다(`--json` 은 `context.git_status` · `context.skipped_files`). 나중에 하위 폴더 `CLAUDE.md` 를 읽을 때 넣지 않은 파일은 목록에 없다.

블록은 스레드마다 한 번 만들고 바이트 그대로 다시 쓰므로 prompt cache 에 한 번 쓰고 다음 호출부터 읽는다. 요청 하나의 cache breakpoint 는 system · tools · 규약 블록 끝 · 마지막 user 메시지의 4개 이하다.

| 옵션 | 환경 변수 | `config.json` | 기본값 |
|---|---|---|---|
| `--context` / `--no-context` | `CLAUDE_PEER_CONTEXT`(`1` · `true` · `yes` · `on`) | `context` | `ask` · `serve` · `tui` 에서 꺼짐 |

문맥을 켜면 도구도 Claude Code 의 규칙을 따른다(`src/context.mjs` 의 `createConventionTools`, 스레드마다 객체 하나). 문맥을 끄면 도구는 이전과 같고 `Skill` 도구는 정의에 없다.

| 도구 | 문맥을 켰을 때 |
|---|---|
| `Skill`(새 도구) | 입력 `{skill, args?}`. `skill` 은 규약 블록의 스킬 목록에 있는 이름(`name` 또는 `plugin:name`)이고, 도구는 같은 목록에서 이름을 찾는다. 반환은 `Base directory for this skill: <폴더>`, 빈 줄, frontmatter 를 뺀 `SKILL.md`(또는 command 파일) 본문이다. `$ARGUMENTS` · `${CLAUDE_SKILL_DIR}` · `${CLAUDE_PLUGIN_ROOT}` · `${CLAUDE_SESSION_ID}` 를 치환하고, 본문에 `$ARGUMENTS` 가 없으면 받은 인자를 `ARGUMENTS: <인자>` 줄로 뒤에 붙인다. `` !`cmd` `` 줄은 실행하지 않고 글자 그대로 둔다. 목록에 없는 이름은 오류를 반환한다 |
| `read_file` · `list_files` | 작업 폴더 밖의 다음 폴더도 읽기 전용으로 읽는다: `~/.claude/skills` · `~/.claude/plugins/cache` · `~/.claude/memory` · `~/.claude/projects/*/memory` · `~/wiki` · 켜진 플러그인이 있는 directory 마켓플레이스의 원본 폴더 · 목록에 있는 스킬마다 그 스킬 폴더(`~/.claude/skills` 의 항목은 다른 곳을 가리키는 symlink 일 수 있다). 경로는 realpath 로 비교하므로 그 폴더 안의 symlink 가 밖을 가리키면 거부한다. `~/.claude` 의 나머지(예: `settings.json`)는 거부한다. `~/` 로 시작하는 경로는 홈 폴더 기준이다 |
| `read_file` · `write_file` · `edit_file` | 도구 결과 뒤에 스레드마다 한 번씩 붙인다: glob 이 그 파일에 맞는 `paths` 규칙의 본문(frontmatter 제외), 그 파일을 담은 작업 폴더 하위 폴더들의 `CLAUDE.md` · `.claude/CLAUDE.md` · `CLAUDE.local.md`. `~/.claude/rules` 의 glob 은 작업 폴더 기준, 프로젝트 `.claude/rules` 의 glob 은 그 `.claude` 가 있는 폴더 기준이다 |
| `run_command` | 명령을 실행하기 전에 matcher 가 `Bash` 에 맞는 `PreToolUse` command 훅(SessionStart 훅과 같은 설정 파일)을 병렬로 실행하고, stdin 에 `{"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command", "timeout"}, ...}` 을 준다. 종료 코드 2(이유는 stderr) · `permissionDecision: "deny"` 또는 `"ask"` · `decision: "block"` · `continue: false` 면 명령을 실행하지 않고 그 이유를 오류 도구 결과로 돌려준다. `updatedInput.command` 가 있으면 그 명령으로 바꿔 실행한다. 다른 종료 코드와 시간 초과는 막지 않는다 |

`write_file` · `edit_file` · `run_command` 는 지금처럼 작업 폴더 안에서만 동작한다.

훅은 한 프로세스의 모든 스레드에서 같은 `session_id` 를 받는다. `serve` · `tui` 는 그 세션 id(`cp_…`, `sessions` · `attach` 가 보이는 값), `card` 는 카드 세션 id, `ask` 는 실행마다 새 UUID 다. Claude Code 도 세션마다 하나를 주므로, `session_id` 마다 상태를 두는 훅(Doghoodie 는 `session_id` 마다 터미널 탭을 하나 연다)은 프로세스마다 하나를 둔다.

Claude Code 와 다른 점:
- `paths` 규칙은 `read_file` · `write_file` · `edit_file` 에서만 붙인다. Claude Code 는 셸 명령이 파일 하나를 읽을 때(`cat`)도 붙이지만 claude-peer 는 `run_command` 의 명령 문자열을 해석하지 않는다.
- PreToolUse 훅의 `"ask"` 는 명령을 막는다. claude-peer 에는 확인을 받을 사용자가 없기 때문이다. matcher 가 `Bash` 에 맞는 훅만 실행하고, 다른 도구(`Read` · `Edit` · `Write`)의 훅은 실행하지 않는다.
- 훅 스크립트 파일이 없어도 그 훅 명령이 종료 코드 2 로 끝나면 막는다: `python3 missing.py` 는 종료 코드 2 로 끝난다. Claude Code 도 종료 코드 2 를 같은 뜻으로 읽는다.
- `Skill` 은 위치 인자(`$ARGUMENTS[N]` · `$N`)를 치환하지 않는다.
- 하위 폴더의 CLAUDE.md, 내장 스킬, claude.ai 에서 동기화한 스킬은 규약 블록에 넣지 않는다.
- 메모리 지시문은 읽기 전용으로 줄인 판이다. claude-peer 는 메모리 파일을 쓰지 않는다.
- `doctor` 는 훅을 실행하지 않고(훅이 파일을 바꿀 수 있다) 블록 크기를 적으므로 훅 출력은 크기에 들어가지 않는다.

```bash
claude-peer ask --context "이 저장소에 걸리는 규칙은?"
claude-peer doctor --json   # context.enabled, context.stable_bytes, context.dynamic_bytes
```

### 카드 세션(`card`)

`claude-peer card` 는 uhd-kanban 카드 하나를 detached 백그라운드 프로세스로 실행한다. Claude Code 의 `claude --bg` 에 대응한다(`src/card.mjs`).

```bash
claude-peer card --name k35 --prompt-file prompt.md --cwd ~/repo [--model haiku] [--effort medium] \
                 [--max-budget-usd 1] [--max-turns 100] [--base-url <url>] [--resume <id>] \
                 [--env-json <path>] [--between-turns '<JSON argv>'] [--idle-poll 15] [--between-turns-timeout 120] \
                 [--idle-timeout 1800] [--json]
# stdout: <sessionId> <shortId>, 종료 코드 0 (--json 은 아래)
claude-peer cards --json [--all]     # 실행 중인 세션, --all 이면 끝난 세션도
claude-peer stop <sessionId|shortId>
```

- 프롬프트는 `--prompt-file` 에서 읽어 worker 의 stdin 으로 넘기므로 `ps` 출력에 나오지 않는다. `--resume` 이면 파일을 생략할 수 있다(기본 프롬프트 `Continue the task from where it stopped.`).
- 세션은 Agent SDK 엔진(`src/engine-runner.mjs`)에서 도구 `Read` · `Glob` · `Grep` · `Skill` · `Write` · `Edit` · `Bash` 와 규약 문맥을 늘 켠 채 돈다. 카드의 session id 가 그 SDK 세션의 id 이고, 작업 하나가 그 세션의 query 하나다. `--between-turns` 명령이 시작한 작업은 그 세션을 resume 한다. peer-bridge 에 등록하지 않는다.
- 세션 id 는 UUID(`crypto.randomUUID`)이고 짧은 id 는 그 앞 8자다. `cards` · `stop` 은 둘 다 받는다.
- API 키가 없으면(`--env-json` 을 적용한 환경에서, 다른 명령과 같은 순서로 찾는다) 아무것도 띄우기 전에 종료 코드 2 로 끝난다.
- `--env-json <경로>` 는 세션에 줄 환경 변수를 담은 JSON 객체 하나다. 키는 변수 이름이고, 값은 문자열이거나 그 변수를 지우는 `null` 이다(`{"FOO": "bar", "HOME_X": null}`). `claude-peer card` 를 실행한 환경 위에 이 값을 적용하고, worker 는 그 결과에서 설정을 읽는다. `UK_SESSION_ID` · `UK_EXECUTOR` · `CLAUDE_PEER_CARDS_DIR` 와 부모 세션 변수 삭제(「부모 Claude Code 세션의 변수」 절)는 `card` 가 정하므로 파일이 바꿀 수 없고, `--api-key` 도 파일보다 앞선다. 파일이 없을 때와 같이 세션의 `Bash` 명령은 `CLAUDE_PEER_*` · `ANTHROPIC_API_KEY` · `ANTHROPIC_AUTH_TOKEN` 을 받지 않는다. `card` 는 반환하기 전에 파일을 읽으므로 반환한 뒤에는 지워도 된다. worker 는 파일 경로가 아니라 값을 받는다.
- 파일 권한에는 group · other 비트가 없어야 한다(`chmod 600`. Windows 에서는 검사하지 않는다). 비트가 있거나, 파일이 JSON 객체가 아니거나, 값이 문자열도 `null` 도 아니면 `card` 는 종료 코드 2 로 끝나고 stderr 에 경로와 이유를 적는다. 값은 적지 않는다. 읽을 수 없는 경로와 일반 파일이 아닌 경로도 종료 코드 2 다.
- `--json` 이면 stdout 은 `{"sessionId":…,"shortId":…,"statePath":…,"transcriptPath":…}` 한 줄이고, `statePath` 는 상태 파일의 절대 경로다. `transcriptPath` 는 여기서 `null` 이고, worker 가 첫 query 를 시작할 때 상태 파일에 적는다. 종료 코드와 stderr 는 `--json` 이 없을 때와 같다.

파일은 `~/.claude-peer/cards/` 에 남는다(`CLAUDE_PEER_CARDS_DIR` 로 바꾼다. 상대 경로는 `--cwd` 가 아니라 `claude-peer` 를 실행한 폴더 기준이다). 프로세스가 끝나도 지우지 않는다. `card` 는 umask 와 관계없이 파일을 0600 으로, 기본 폴더와 새로 만드는 폴더를 0700 으로 두고, 이전 버전이 만든 것도 같은 값으로 바꾼다(macOS · Linux). `CLAUDE_PEER_CARDS_DIR` 로 준 이미 있는 폴더는 권한을 바꾸지 않는다. 그 폴더에 group · other 권한 비트가 있으면 `card` 가 stderr 에 경고를 내고 `doctor` 의 `warnings` 에도 넣는다.

| 파일 | 내용 |
|---|---|
| `<sessionId>.json` | 상태: `schemaVersion`(`1`) · `service`(`claude-peer`) · `serviceSessionId`(`sessionId` 와 같은 값) · `sessionId` · `shortId` · `name` · `cwd` · `pid`(끝나면 null) · `host`(시작한 컴퓨터의 ID, 아래 설명) · `state` · `status`(도는 동안 `busy`, 프로세스가 없으면 null) · `startedAt` / `endedAt`(ms, `startedAt` 은 바뀌지 않는다) · `exitReason` · `detail`(실패 원인: 엔진의 오류 문구, 또는 다른 원인) · `model` · `effort` · `transcriptPath`(아래 SDK 세션 파일) · `resumedFrom` · `costUsd`(이 세션의 query 가 쓴 비용) · `sessionCostUsd`(마지막 query 뒤 SDK 세션의 `total_cost_usd`. `--resume` 이면 옛 세션의 비용을 포함한다) · `maxBudgetUsd` · `maxTurns` · `baseUrl` · `executor` · `betweenTurns` · `idlePollSec` · `idleTimeoutSec` · `betweenTurnsTimeoutSec`(아래 「턴 사이 명령」). 임시 파일에 쓰고 rename 한다 |
| `<sessionId>.log` | worker 의 stdout · stderr |

대화 기록은 Claude Code 가 쓰는 SDK 세션 파일이다: `~/.claude-peer/claude-config/projects/<cwd 의 폴더 이름>/<sessionId>.jsonl`. 줄마다 JSON 객체 하나이고 줄 종류와 필드(`type` · `cwd` · `timestamp` · `sessionId` · `message`)는 Claude Code 의 것이다. claude-peer 는 그 경로를 Claude Code 에게서 받고(훅 입력의 `transcript_path`) 파일을 쓰지 않는다. claude-peer 0.2.2 가 돌린 카드의 대화 기록은 카드 폴더의 `<sessionId>.jsonl` 이고, `--resume` 은 그 카드를 거절한다.

| `state` | 조건 | `exitReason` |
|---|---|---|
| `working` | worker 가 작업을 실행한다 | - |
| `idle` | `--between-turns` 명령이 아무것도 출력하지 않았다. worker 가 `--idle-poll` 뒤 다시 실행한다 | - |
| `done` | `--between-turns` 없이 모델이 `tool_use` 없이 턴을 끝냈다. 또는 그 명령이 종료 코드 4 로 끝났다. 또는 `--idle-timeout` 동안 `idle` 이었다 | `finished` · `idle_timeout` |
| `blocked` | 한도로 멈췄다 | `budget` · `turns` |
| `failed` | API 오류 등. `--between-turns` 명령이 실패했다. 또는 파일이 `working` · `idle` 인데 `cards` 가 pid 를 찾지 못했다(파일은 고치지 않는다) | `rate_limited`(Claude Code 의 재시도 뒤 SDK 가 `rate_limit` 을 알렸다), 그 밖은 `error`. 원래 값(엔진의 오류 문구 · `between_turns_exit_<코드>: <stderr 첫 줄>` · `between_turns_timeout_<초>s: <stderr 첫 줄>` · `process_gone`)은 `detail` |
| `stopped` | `claude-peer stop`, 또는 worker 가 SIGTERM · SIGINT · SIGHUP 을 받았다 | `stopped` |

`status` 는 state 가 `working` 인 동안 `busy`, `idle` 인 동안 `idle` 이고, 세션이 끝나면 null 이다. `exitReason` 이 `null` 인 것은 `working` · `idle` 인 동안뿐이다.

`cards --json` 의 출력(실행기 상태 계약 1 v1): 항목마다 아래 필드를 이 차례로 정확히 갖고, 값이 없으면 `null` 이다: `schemaVersion` · `executor` · `service` · `host` · `sessionId` · `shortId` · `name` · `cwd` · `pid` · `state` · `status` · `startedAt` · `endedAt` · `exitReason` · `detail` · `model` · `effort` · `transcriptPath` · `resumedFrom` · `serviceSessionId` · `costUsd`. 상태 파일의 다른 필드는 출력하지 않는다. 이전 버전이 쓴 상태 파일도 이 모양으로 출력한다. `host` 는 macOS 의 `IOPlatformUUID`(`ioreg`) · Linux 의 `/etc/machine-id` · Windows 의 `HKLM\SOFTWARE\Microsoft\Cryptography` `MachineGuid` 값을 앞뒤 공백 없이 소문자로 적은 것이고, 읽지 못하면 `hostname:` 뒤에 소문자 호스트 이름을 붙인다. 두 항목이 같은 컴퓨터의 것인지 비교하는 데만 쓴다. `host` 가 `null` 이거나 이전 버전이 적은 이 컴퓨터의 호스트 이름인 항목은 이 컴퓨터의 것으로 본다. `host` 가 이 컴퓨터가 아닌 항목은 pid 를 확인하지 않고 파일에 적힌 대로 출력한다. 그 항목이 실행 중 상태이면 `stop` 은 거부한다.

- `stop` 은 worker 의 프로세스 그룹(worker 와 엔진의 `claude` 자식. `--between-turns` 명령은 자기 그룹이 있다. 아래 「턴 사이 명령」)에 SIGTERM 을 보내고 10초까지 기다린 뒤 SIGKILL 을 보내고 `stopped` 를 적는다. worker 는 SIGTERM 을 받으면 돌던 query 를 끝내고 `claude` 자식이 끝나기를 기다린 뒤 종료한다. 돌고 있지 않은 세션은 그대로 둔다.
- `--resume <id>` 는 새 세션(새 id, `resumedFrom` 에 옛 id)을 띄우고 옛 SDK 세션을 fork 한다(`resume` · `forkSession` · 새 id). 새 대화 기록은 옛 대화로 시작하는 새 SDK 세션 파일이고, 새 프롬프트가 그 뒤에 붙는다. 긴 세션은 `serve` 처럼 SDK 가 compact 한다(`autoCompactWindow` 300000).
- 세션의 `Bash` 명령 · 프로젝트 훅 · `--between-turns` 명령은 `UK_SESSION_ID=<sessionId>` · `UK_EXECUTOR=claude-peer` 를 받고, 「부모 Claude Code 세션의 변수」 절의 변수를 부모 세션의 값으로 받지 않는다. 모든 명령이 자기 환경에서 지우므로 `claude-peer card` 를 실행한 세션이 카드 세션으로 읽히지 않는다. Claude Code 는 자기 `Bash` 명령에 그 이름 일부를 카드 세션의 값으로 다시 넣는다(`CLAUDE_CODE_SESSION_ID` 는 카드의 session id, `CLAUDE_CODE_ENTRYPOINT` 는 `sdk-ts`, `CLAUDECODE` · `CLAUDE_PID` 등).

#### 턴 사이 명령(`--between-turns`)

`--between-turns '<JSON 배열>'` 은 작업이 끝날 때마다(응답이 `tool_use` 없이 끝났고 한도 · 오류로 멈추지 않았을 때) worker 가 실행할 명령이다. 배열이 argv 이고, 셸 없이 카드의 `--cwd` 에서 worker 와 같은 환경 변수(`UK_SESSION_ID` · `UK_EXECUTOR`)로 실행한다. claude-peer 는 그 명령이 무엇을 하는지 모른다. 카드를 띄우는 프로그램이 정한다(uhd-kanban 은 `uk inbox k<id> --turn` 을 준다).

| 명령 결과 | 세션이 하는 일 |
|---|---|
| 종료 코드 0, 공백 밖의 글자가 있는 stdout | 그 stdout 을 다음 user 메시지로 보내고 작업한다(`working` · `busy`) |
| 종료 코드 0, 빈 stdout 또는 공백만 | `state` `idle` · `status` `idle`. `--idle-poll` 초(기본 15) 뒤 다시 실행한다. 처음 idle 이 된 뒤 `--idle-timeout` 초(기본 1800)가 지나면 `done` · `idle_timeout` |
| 종료 코드 4 | `done` · `finished` |
| 그 밖의 종료 코드, 시그널, 시작할 수 없는 명령 | `failed` · `error` · `detail` `between_turns_exit_<코드>: <stderr 첫 줄>`(코드 자리에 시그널 이름, 또는 `ENOENT` 같은 오류 코드와 그 메시지). 다시 실행하지 않는다 |
| 한 번의 실행이 `--between-turns-timeout` 초(기본 120)보다 오래 걸림 | 명령의 프로세스 그룹에 SIGTERM, 5초 뒤에도 그 그룹의 프로세스가 남아 있으면 SIGKILL. 그다음 종료 코드와 관계없이 `failed` · `error` · `detail` `between_turns_timeout_<초>s: <stderr 첫 줄>`. 다시 실행하지 않는다 |

명령이 stderr 에 아무것도 쓰지 않았으면 `detail` 은 콜론 없이 끝난다: `between_turns_exit_1` · `between_turns_timeout_120s`.

- `--between-turns` 가 없으면 첫 작업이 끝날 때 세션이 끝난다(`done` · `finished`).
- 값이 JSON 배열이 아니거나, 비었거나, 문자열이 아닌 원소가 있으면 `card` 는 종료 코드 2 로 끝난다. `--idle-poll` · `--between-turns-timeout` · `--idle-timeout` 이 1 부터 2147483 까지의 정수 초가 아니어도 종료 코드 2 다(stderr: `--idle-poll must be an integer from 1 to 2147483 seconds`). 더 큰 값은 줄이지 않고 거절한다.
- `--max-budget-usd` · `--max-turns` 는 첫 작업과 명령이 시작한 작업을 모두 합쳐 센다. `idle` 로 기다린 시간은 어느 쪽에도 세지 않는다.
- `--between-turns-timeout` 은 명령의 실행 한 번씩을 따로 잰다. 실행 사이의 `--idle-poll` 대기는 들지 않는다.
- 명령은 자기 프로세스 그룹에서 실행한다. `stop` 과 worker 가 받은 SIGTERM · SIGINT · SIGHUP 은 시간 초과와 같은 단계로 명령을 끝낸다: 그 그룹에 시그널을 보내고, 5초 뒤에도 그룹에 프로세스가 남아 있으면 SIGKILL 을 보낸 다음 `state` 를 `stopped` 로 적는다. 시간 초과 뒤의 5초 동안 `stop` 이 오면 SIGKILL 을 바로 보낸다. Windows 에는 프로세스 그룹 시그널이 없으므로 시간 초과와 `stop` 모두 명령 프로세스에만 보내고, 그 명령이 띄운 프로세스에는 보내지 않는다.
- 한계: worker 자체가 SIGKILL 을 받으면(`kill -9`, 메모리 부족) 명령을 끝낼 수 없어, 명령과 그것이 띄운 프로세스가 계속 실행된다.
- `--resume` 은 이전 세션의 `--between-turns` · `--between-turns-timeout` 을 물려받지 않는다. 띄울 때마다 준다.
- `stop` 은 `idle` 세션도 `working` 세션처럼 멈추고(`stopped`), `cards` 는 pid 가 없어진 `idle` 세션을 `failed` / `process_gone` 으로 보고한다.

| 한도 | 옵션 | 환경 변수 / `.env` | `config.json` | 기본값 |
|---|---|---|---|---|
| 카드 세션당 비용 상한(USD, 0 이면 없음) | `--max-budget-usd` | `CLAUDE_PEER_CARD_MAX_BUDGET_USD` | `cardMaxBudgetUsd` | 1.00 |
| 카드 세션당 도구 턴 | `--max-turns` | `CLAUDE_PEER_CARD_MAX_TURNS` | `cardMaxTurns` | 100 |

이 값은 `CLAUDE_PEER_MAX_BUDGET_USD` · `CLAUDE_PEER_MAX_TURNS`(`ask` · peer 작업 하나당)와 따로 읽는다. 비용은 API 호출 전마다, 그리고 도구를 요청한 응답 뒤마다 검사한다. 작업을 끝내는 응답은 상한을 넘어도 그대로 두므로 그 세션은 `done` 이다.

### 문서 및 테스트

- 기획서: [docs/01-plan.md](docs/01-plan.md)
- 실전 도그푸딩 평가 보고서: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- 테스트 실행: `npm test`

### 라이선스

[MIT](LICENSE)