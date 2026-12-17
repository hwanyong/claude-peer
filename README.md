# claude-peer

**English** | [한국어](#한국어)

> **claude-peer** is a coding agent for the Anthropic Claude API, built on the Claude Agent SDK. It runs autonomous AI coding tasks from the command line or as a background worker, streams results in a live terminal UI, and connects to the [peer-bridge](../peer-bridge) broker so multiple AI agents can collaborate. MIT licensed, Node.js; its npm dependencies are `@anthropic-ai/claude-agent-sdk`, `zod` and `@earendil-works/pi-tui`.

[![npm version](https://img.shields.io/npm/v/claude-peer.svg)](https://www.npmjs.com/package/claude-peer)
[![Node.js >= 22.19.0](https://img.shields.io/badge/node-%3E%3D22.19.0-brightgreen)](package.json)
[![dependencies: 3](https://img.shields.io/badge/dependencies-3-blue)](package.json)
[![license: MIT](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

## What is claude-peer?

claude-peer is an **AI coding agent runtime** built on the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`). Each task is one SDK query, which the SDK runs in the Claude Code executable it installs (`src/engine.mjs`, `src/engine-runner.mjs`). claude-peer adds the peer-bridge connection, the TUI, card sessions, and its own limits on paths, tools and the settings Claude Code reads. It can:

- Run as an **interactive TUI** with real-time SSE token streaming, steer and queue while Claude works, and a permission prompt for the ask mode.
- Run as a **background worker** (`serve`) that takes tasks from the local [peer-bridge](../peer-bridge) broker (`pbridged`) as a `custom:<name>` peer.
- Execute coding tasks with Claude Code's tools `Read`, `Glob`, `Grep`, `Skill`, `Write`, `Edit` and `Bash`, and `peer_send` for peer messaging.

## Key facts

| | |
|---|---|
| **Runtime** | Node.js >= 22.19.0 (ESM) |
| **Dependencies** | `@anthropic-ai/claude-agent-sdk` 0.3.349 (runs Claude Code 2.1.349), `zod` 4.6.7, `@earendil-works/pi-tui` 1.10.0 |
| **API** | Anthropic Messages API, through Claude Code; `/v1/models` for the model list |
| **Models** | All 14 Claude models: fable, opus, sonnet, haiku + full `/v1/models` list |
| **Effort levels** | `low` \| `medium` \| `high` \| `xhigh` \| `max` |
| **Tools** | `Read`, `Glob`, `Grep`, `Skill`, `Write`, `Edit`, `Bash`, `peer_send` |
| **Safety** | `serve` read-only by default, peer tasks read-only unless the sender is allowed to write, sender allow list (`--accept-from`), per-run budget/turn/token limits, API-key isolation, env stripping in spawned commands |
| **Config** | `~/.config/claude-peer/.env` or `~/.config/claude-peer/config.json`, both written with `0600` permissions; a `.env` in the working directory is not read |
| **License** | MIT |

## Install

```bash
npm install -g claude-peer

# or run from a clone
git clone https://github.com/hwanyong/claude-peer.git
cd claude-peer && npm install && node ./bin/claude-peer.mjs tui
```

## Quick start

### 1. Set up your Anthropic API key

```bash
# Option A: .env file in the user config folder
mkdir -p ~/.config/claude-peer
cp .env.example ~/.config/claude-peer/.env   # CLAUDE_PEER_API_KEY=sk-ant-...

# Option B: no key needed; start the TUI and enter the key with /config
claude-peer tui
```

### 2. Interactive mode (TUI)

```bash
claude-peer tui            # conversation screen in the terminal's main screen
```

The conversation screen draws in the terminal's main screen: finished answers and tool calls stay in the terminal's scrollback, where the terminal's search and copy work. Your messages are drawn in a gray block (256-color background 238, text 255).

| Key | Action |
|---|---|
| Enter | Send. While Claude works: steer, the text goes into the running turn |
| Tab | Choose from the completion list when one is shown. Otherwise, while Claude works: queue, the text runs as its own turn after the running one. Not while a permission prompt waits, nor right after an `@` or `/` word whose list has not come yet |
| Shift+Enter (terminals with the Kitty keyboard protocol), Ctrl+J | New line |
| Esc | Stop the running turn |
| Ctrl+C | Clear the input. Twice on an empty input: exit |
| Shift+Tab | Permission mode: read-only, ask, write |
| Ctrl+O | Show or hide the input and output of tool calls |
| Ctrl+R | Search the inputs sent before (Ctrl+R again: older, Enter: put it in the input, Esc: close) |
| Ctrl+G | Edit the input in `$VISUAL` or `$EDITOR`; the file's text replaces the input when the editor exits with status 0. Ctrl+C while the editor runs goes to the editor only (the TUI ignores SIGINT until it exits) |
| ↑/↓ | The inputs sent before, on the first or last line of the input |
| Ctrl+T, ← (empty input) | Open the alternate-screen session list (serve · tui · card) |
| Ctrl+L | Redraw |

| Command | Action |
|---|---|
| `/model [name]` | Change the model. Without a name, choose from the known models and the Models API's list. The running query takes it for its next model call (SDK `setModel`), so its `claude` process stays. With a per-task budget (`--max-budget-usd`, $0.50 by default) a query that has spent money is opened again for each task, and the new query starts with the new model |
| `/effort [level]` | Change the effort (`default`, `low`, `medium`, `high`, `xhigh`, `max`), the same way |
| `/resume` | Choose an earlier session of this folder (SDK `listSessions`); the next message continues it. Not while a turn runs. A session no thread file records (one a card or `ask` made) has no known cost, so the first turn after it counts the session's earlier turns too |
| `/config` | API key, base URL, budget per task, max turns, max tokens. Apply to the session, or apply and save to the user `.env` or `config.json`. The key is typed as `*` and shown only masked. A limit takes a number, and one the session does not take (below its minimum) is reported and not saved. An empty base URL clears it (the default endpoint) |
| `/sessions` | Open the alternate-screen session list: groups local `serve` · `tui` · `card` sessions by state (waiting for input · working · idle · ended), peeks recent output with Space (inline steer/prompt/permission reply), filters with `/`, and attaches with Enter (← on an empty input returns to the list) |

`/` at the start of the input lists the commands and `@` lists the files and folders in the working folder (not outside it: `../`, `~/`, `/` and links that point outside list nothing). A paste of more than 10 lines shows as `[paste #1 +50 lines]` and the whole text is sent. What you type or paste is sent as it came: a file name in NFD (as macOS writes them) stays NFD, and only the screen shows it composed (NFC).

In the ask mode a tool call that writes waits for a permission prompt with number keys: 1 allow once, 2 allow the same request (the same tool on the same file or command) for the rest of the session, 3 deny, 4 deny and type what Claude should do instead. Keys typed in the first 0.4 s after the prompt appears (numbers, ↑/↓, Enter) are ignored, and Enter answers only after ↑/↓ chose an answer, so a key typed for the editor does not answer it; the first ↑/↓ chooses deny. The Enter that answers is CR: without the Kitty protocol Ctrl+J (LF) is not an answer. A permission request shows both the session and thread names first, as `[tui · peer-x] Bash asks for permission`. Text from the model, tools and peers is drawn with its control characters (ESC and the other C0 and C1 codes, except newline and tab) and its bidirectional formatting characters (U+061C, U+200E, U+200F, U+202A ~ U+202E, U+2066 ~ U+2069) shown as `U+XXXX`; in the permission prompt the invisible characters (U+200B ~ U+200D, U+2060 ~ U+2064, U+FEFF) are shown so too, so what is shown is what will run. The status line shows the model, effort, permission mode, queued prompts, context window use, the session's cost and the per-task limit, and the peer-bridge handle.

### 3. Background workers via peer-bridge

```bash
# Choose the model and effort per worker
claude-peer serve --name coder --model opus --effort medium --max-budget-usd 1.50 --allow-write --accept-from cc:lead
claude-peer serve --name reviewer --model sonnet --effort high   # read-only by default

# Inspect, peek, and join running sessions in real time
claude-peer sessions
claude-peer peek coder [--json]
claude-peer attach coder            # conversation screen; Ctrl+T opens the session list
```

### 4. Diagnostics

```bash
claude-peer models          # live models and official 2026 pricing
claude-peer models --probe  # verify every model with a real API call
claude-peer doctor         # config, API key, broker
```

## Features in detail

### Dependencies and install size

| Package | Version | Why |
|---|---|---|
| `@anthropic-ai/claude-agent-sdk` | 0.3.349 | The engine: `query()` runs each task in Claude Code 2.1.349. npm installs the Claude Code executable for the platform as an optional dependency (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`) |
| `zod` | 4.6.7 | The input schema of the `peer_send` tool (`createSdkMcpServer`) |
| `@earendil-works/pi-tui` | 1.10.0 | The screens of `tui` and `attach`: the conversation screen (`src/chat-tui.mjs`: main-screen rendering, the editor, markdown) and the session list and peek (`src/sessions-tui.mjs`: alternate screen). It brings `marked`, `marked-cjk-friendly` and `get-east-asian-width` |

Measured on macOS arm64 for 0.4.0 (2026-12-17): `npm install` of the `npm pack` file in an empty folder added 110 packages. `/usr/bin/du -sAh node_modules` (apparent size, the sum of the file sizes) printed 365M, the same in two installs into separate folders. Of that, `@anthropic-ai/claude-agent-sdk-darwin-arm64` (the Claude Code executable, a 329,482,240-byte file) is 314M, `@anthropic-ai/sdk` 22M, `zod` 6.1M, `@anthropic-ai/claude-agent-sdk` 5.2M, `@modelcontextprotocol` 4.5M and `@earendil-works/pi-tui` 2.5M. `du -sh` without `-A` counts disk blocks and gave 387M, with 315M and 314M for the executable's package in the two installs, so it is not used here. The claude-peer package itself is 24 files, 172.9 kB packed and 571.8 kB unpacked (`npm pack --dry-run`).

claude-peer runs the executable of the platform package. To run another one, set its path:

| Setting | Environment / user `.env` | `config.json` | Default |
|---|---|---|---|
| Claude Code executable | `CLAUDE_PEER_CLAUDE_EXECUTABLE` | `claudeExecutable` | the platform package's `claude` |

`claude-peer doctor` runs the executable with `--version` and prints `Claude Code:  OK <version> (<path>, from <source>)`. When the file is missing or does not run, it prints `Claude Code:  FAILED (<reason>)` and exits with code 1.

An executable set here must be Claude Code 2.1.327 or newer. claude-peer sends the query's settings to Claude Code over stdin (SDK option `settingsDelivery: 'initialize'`, `src/engine.mjs` `ENGINE_SETTINGS_DELIVERY`), and an older Claude Code exits at startup with an unknown-option error (SDK 0.3.349 `sdk.d.ts`). Claude Code 2.1.341 runs with it.

### API key isolation

Keys are loaded in strict precedence order and never leak into spawned processes:

```
CLI flag → CLAUDE_PEER_API_KEY → ~/.config/claude-peer/.env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY (fallback)
```

claude-peer builds the environment of the engine's `claude` child itself (`src/engine.mjs` `buildEngineEnv`): the environment claude-peer runs in without `CLAUDE_PEER_*`, `ANTHROPIC_*` and the variables of the parent Claude Code session, plus `ANTHROPIC_API_KEY` set to the key found above, `CLAUDE_CONFIG_DIR` set to the engine's config folder (see "Convention context"), and `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, with which Claude Code removes the key from the environment of its `Bash` commands. The key is the only credential the engine gets.

The same environment sets nine variables so that a `Bash` command does not wait on a prompt, a pager or an editor: `GIT_TERMINAL_PROMPT=0`, `GH_PROMPT_DISABLED=1`, `GCM_INTERACTIVE=never`, `PAGER=cat`, `GIT_PAGER=cat`, `GH_PAGER=cat`, `EDITOR=false`, `VISUAL=false` and `DEBIAN_FRONTEND=noninteractive`. They replace the user's values of the same names. A `git push` to a remote that asks for credentials then fails at once with `fatal: could not read Username for '<url>': terminal prompts disabled`.

### Variables of the parent Claude Code session

When a Claude Code session starts claude-peer (its Bash tool runs `claude-peer serve`, `tui`, `card` and so on), the process inherits that session's environment. claude-peer is its own session (`cp_...`, or the card's session id), so every command deletes these variables from its environment before it runs anything: `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_BRIDGE_SESSION_ID`, `CLAUDE_CODE_REMOTE_SESSION_ID`, `CLAUDE_CODE_HOST_SESSION_ID`, `CLAUDE_PID`, `CLAUDE_JOB_DIR`, `CLAUDE_CODE_CHILD_NOTES_DIR`, `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_CODE_SESSION_ACCESS_TOKEN`, `CLAUDE_CODE_SESSION_IDENTITY_TOKEN`, `CLAUDE_SESSION_IDENTITY_TOKEN_FILE`, `CLAUDE_SESSION_INGRESS_TOKEN_FILE`, `CLAUDE_CODE_SESSIONS_OAUTH_TOKEN`, `CLAUDE_CODE_SESSION_ATTENDED`, `CLAUDE_EFFORT`, `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`. They name the parent session (id, process id, socket, folders), give its authority (tokens), hold its own state, or state that the process runs inside a Claude Code session (`CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`): that is false for claude-peer, and a `claude` started from it with `CLAUDE_CODE_CHILD_SESSION` set would behave as a child of the parent session. The engine's `claude` child (with its `Bash` commands and hooks), the `--between-turns` command and the card worker therefore do not receive them, and a program they run (such as `uk`) does not take claude-peer for the parent session. Variables that every Claude Code session gets alike and that name no session stay (`CLAUDE_CODE_EXECPATH`, and the settings `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS`, `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`). The list is `PARENT_SESSION_ENV` in `src/child-env.mjs`.

### Where settings are read from

claude-peer reads its `.env` from one place: the folder of `config.json` (`~/.config/claude-peer/.env`; with `CLAUDE_PEER_CONFIG` set, the `.env` next to that file). A `.env` in the working directory is **not** read, so a repository you run `serve`, `tui`, or a card session in cannot turn on write tools, change the sender allow list, or send your key to another `ANTHROPIC_BASE_URL`. The same holds for an app's own `ANTHROPIC_API_KEY` in that repository's `.env`.

If you kept settings in a `.env` at the root of a clone, move it: `mv .env ~/.config/claude-peer/.env`. `claude-peer doctor` prints the file it reads (`dotenv_path`) and warns when the working directory has a `.env` it ignores (`warnings`, `ignored_dotenv`). Key values are never printed.

The engine's `Bash` commands do not receive the API key variables (see API key isolation), and key input in the TUI is masked.

### Connecting to peer-bridge (`serve`, `tui`, `doctor`)

claude-peer uses peer-bridge only through its CLI and broker protocol.

- Socket path: `--sock`, then `sockPath` in `config.json`, then `sock_path` of `pbridge daemon status --json` (`PBRIDGE_HOME` applies). If `pbridge` is not on `PATH` or prints no `sock_path`, the command fails and asks for `--sock`. On Windows `pbridge` is a script shim that is not run without a shell, so pass `--sock` or set `sockPath`.
- Protocol: claude-peer registers only when `daemon.ping` answers `protocol_version` 1 (a broker without the field counts as 0). Otherwise `serve` exits with code 1, `tui` continues in local-only mode, and `doctor` reports it. Restart the broker: `pbridge daemon stop && pbridge daemon start`.
- `claude-peer doctor` shows `sock_path`, how it was found (`sock_source`) and `protocol_version`.
- A registered peer reports its model, effort and provider (`anthropic-api`, or the `host:port` of the base URL). When `/model`, `/effort` or `/config` changes one of them, they are sent again with `peer.heartbeat`. A broker without these `peer.heartbeat` fields keeps the values from registration.

### Peer access control (`serve`, `tui`)

Write access is decided separately for the local user and for peers. The write tools are `Write`, `Edit` and `Bash`; a read-only task is offered only `Read`, `Glob`, `Grep`, `Skill` (with the convention context on) and `peer_send`.

- Local user tasks (the TUI prompt, `attach`, `ask`) follow `--read-only`, and the permission mode Shift+Tab sets in `tui` and `attach` (read-only, ask, write). `tui` and `ask` allow writing by default. `serve` is read-only unless started with `--allow-write`.
- Peer tasks (messages received through peer-bridge by `serve` or `tui`) get the write tools only when `--allow-write` is set **and** the sender's handle is in `--accept-from`. Every other peer task runs read-only, whatever the local setting is: the write mode in an attached TUI does not give peers write access. A peer task that is allowed to write is still read-only while the local setting is read-only.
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

`serve` and `tui` keep, for each thread, the id of its SDK session and its working folder in the thread file `~/.claude-peer/threads/<name>.json`, so a task continues its thread's conversation, also after a restart. A peer thread is one sender and one `thread_id`. Past the limit, the thread used least recently is removed from the file; a later task for that thread starts a new SDK session.

| Option | Env / user `.env` | `config.json` key | Default | Commands |
|---|---|---|---|---|
| `--max-threads <n>` (at least 1) | `CLAUDE_PEER_MAX_THREADS` | `maxThreads` | `256` | `serve`, `tui` |

### One query per thread (`--max-queries`, `--query-idle`)

Each thread keeps one SDK query (one `claude` child) while it has work, so input can go into a turn that is running. Threads run at the same time: a peer message no longer waits for another thread's task.

| Option | Env / user `.env` | `config.json` key | Default | Commands |
|---|---|---|---|---|
| `--max-queries <n>` (at least 1) | `CLAUDE_PEER_MAX_QUERIES` | `maxQueries` | `4` | `serve`, `tui` |
| `--query-idle <s>` (0 or more) | `CLAUDE_PEER_QUERY_IDLE_SEC` | `queryIdleSec` | `300` | `serve`, `tui` |

- `--max-queries`: queries running at once. A query's `claude` child takes 176 to 187 MB. Past the limit, the least recently used query with nothing running is closed; when every query is running, the task waits (event `query.waiting`). This is not `--max-threads`, which counts the threads of the thread file.
- `--query-idle`: seconds a query stays open with no turn and no background command running. Then its input is closed, and the thread's next input resumes its SDK session (event `query.closed`). `0` closes it when its turn ends.
- With a per-task budget (`--max-budget-usd` above 0), a task that starts a turn gets a query of its own: Claude Code counts the budget over a whole query. Steering into a running turn with the same settings still works.

How an input goes into a running turn of its thread:

| Delivery | Session socket method | Peer message (`serve`) | What happens |
|---|---|---|---|
| steer | `session.steer` | a message on a thread whose turn runs | It goes into the running turn's next model call. Both inputs get that turn's result; the peer gets one reply |
| queue | `session.queue` (`session.prompt` is the same) | - | It runs as a new turn after the running one |
| replace | `session.replace` | - | The running turn stops (`stopReason` `replaced`) and the input runs instead |
| interrupt | `session.interrupt` | - | The running turn stops (`stopReason` `interrupted`) |

With no turn running, steer, queue and replace all start a turn. A steer goes into a running turn only if the turn's query was opened with the same settings (read-only, model, limits); otherwise it waits for the turn to end and runs in a new query with its own settings, and a replace stops the running turn (`stopReason` `interrupted`) first. Each method takes `{ prompt, threadId }` (`threadId` defaults to `tui`; `session.interrupt` takes only `threadId`) and answers with the result of the turn the prompt went into, with `delivered` (`started` or `steered`) and `turnId`.

`session.context` takes `{ threadId }` (default `tui`) and answers `{ context }`: the context window use of the thread's query, `{ percentage, totalTokens, maxTokens, model }` from Claude Code's `getContextUsage` with detail `summary`, which counts from the last response's usage and sends no token-count request. `context` is `null` while the thread has no open query. The status line of `tui` shows `percentage`.

`session.resumable` takes `{ limit }` (default 20) and answers `{ sessions: [{ sessionId, summary, lastModified }] }`: the SDK sessions of the session's folder, newest first (SDK `listSessions`, run in a worker thread given the engine's config folder). `session.resume` takes `{ sdkSessionId, threadId }` (default `tui`): the thread's next turn resumes that SDK session, and the thread file of `--name` records it. It is refused while the thread works, and by a session whose settings come from its command line (a card). An `sdkSessionId` that is not one of the folder's sessions (the newest 100 `session.resumable` lists) and a `threadId` that is not a name are refused with -32602: Claude Code resumes a session of another folder too, with that folder's conversation. A quiet query of the thread is closed with `query.closed` reason `resume`. An engine without these two answers -32601.

`session.configure` takes `{ patch, persist }` and answers `{ settings, persisted, ignored }`. `ignored` names the keys of `patch` the engine left as they were (a limit that is not a number or is below its minimum, an empty model); only the keys it took are saved to the file `persist` names.

**Bash commands moved to the background.** Claude Code moves a Bash command that runs past its timeout (`BASH_DEFAULT_TIMEOUT_MS`, 120000 ms by default) to the background; when it ends, Claude Code runs one more turn to answer it. That turn's answer does not replace the task's answer:

- `serve`: sent to the sender of the thread's latest message that expected an outcome, as one more message on the same `thread_id`, starting with `[background command ended]`.
- `ask`: printed after the task's answer once the command ends; `ask` waits for it. `--json` prints one object with a `background` array and `usage_total` summed across all turns including background turns (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_hit_ratio`; existing `usage` and `background[].usage` keep their per-turn shape; see [docs/executor-contract.md](docs/executor-contract.md)). `--output-format stream-json` writes that turn's events and its `result` after the task's `result`.
- attach, `tui`: shown as its own turn (`turn.start` and `turn.end` with `origin: "background"`).
- `card`: its cost is in `costUsd` and its tokens are in `usage`; the state is written after it ends. The existing state file and `cards --json` fields and the exit codes are unchanged.

### Ask mode (`tui` session socket)

A third permission mode beside read-only and write: the write tools (`Write`, `Edit`, `Bash`) run only after the local user allows each call. Only `tui` can turn it on (`session.configure` with `{ "patch": { "ask": true } }`; it is not saved to a config file). `serve`, `card` and `ask` never use it, so nothing of theirs waits for an answer; a `session.configure` `ask` sent to `serve` is ignored. The read-only tools and `peer_send` run without asking, as in the other modes, and the path guard still refuses what it refused before; its refusal comes first and is not asked about.

| Event / method | Fields | What it is |
|---|---|---|
| `permission.request` (event) | `threadId`, `requestId`, `toolName`, `input`, `title`, `description`, `decisionReason`, `blockedPath`, `decisions` | A tool call waits for an answer. `decisions` lists the answers it takes |
| `session.permission` (method) | `{ requestId, decision, message }` | The answer: `allow_once`, `allow_session`, `deny`, or `deny_with_instruction` (with `message`, the instruction the model gets) |
| `permission.resolved` (event) | `threadId`, `requestId`, `decision` | The request was answered; `decision` is `cancelled` when the turn stopped first |

- `allow_session` allows the same tool on the same target (the same file path, or the same Bash command, compared exactly) for the rest of the thread, also after its query was closed and resumed. When Claude Code marks a request as one not to allow for the session (`suppressAlwaysAllowRule`), its `decisions` has no `allow_session`.
- A refusal goes to the model as the tool's result (`The user denied this Write call.`; with an instruction, `... and said: <message>`). The task result's `denials` counts the tool calls refused in the turn, by the user or by the path guard.
- `session.snapshot` lists the requests still waiting in `pendingPermissions`.
- `ask` ends with an exit code for each reason, adds accumulated token totals and `cache_hit_ratio` as `usage_total` in `--json` (keeping per-turn `usage`), and appends that turn's `cache=<ratio>` to each stderr summary line (whole-run ratio is in `--json` `usage_total.cache_hit_ratio`); see [docs/executor-contract.md](docs/executor-contract.md).

### `ask` output (`--output-format`)

| `--output-format` | stdout |
|---|---|
| `text` (default) | The answer |
| `json` (same as `--json`) | One JSON object: the task result with `finish_reason` and `background` |
| `stream-json` | One event per line (JSON Lines) as the turn runs: `turn.start`, `text.delta`, `tool.start`, `tool.end`, `turn.end`, then a `result` event with `finish_reason`, `usage`, `cost_usd` and `session_id`. The last line is always a `result` |

```bash
claude-peer ask "Summarize src/events.mjs" --output-format stream-json | jq -c 'select(.type == "result")'
```

Every event has `protocol` (the session socket protocol version, now `2`). The events are the session socket's (`src/events.mjs`); the SDK's messages are not passed through. The event list, the `result` fields and the exit codes are in [docs/executor-contract.md](docs/executor-contract.md) sections 6 and 7.

### Network limits

The engine gives these values to its `claude` child, whose requests to the API they limit. Claude Code's own defaults (300000 ms idle wait, 10 retries) held one task for about 6 minutes per unanswered request (`docs/03-agent-sdk-migration.md` 2.4 and P2).

| Limit | Env / user `.env` | `config.json` key | Default | Variable of the `claude` child |
|---|---|---|---|---|
| Wait for the next streamed event (ms) | `CLAUDE_PEER_STREAM_IDLE_TIMEOUT_MS` | `streamIdleTimeoutMs` | `60000` | `CLAUDE_STREAM_IDLE_TIMEOUT_MS` |
| Wait for one request (ms) | `CLAUDE_PEER_API_TIMEOUT_MS` | `apiTimeoutMs` | `60000` | `API_TIMEOUT_MS` |
| Retries of a failed request | `CLAUDE_PEER_MAX_RETRIES` | `maxRetries` | `6` | `CLAUDE_CODE_MAX_RETRIES` |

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

### Output limit (`--max-tokens`)

`--max-tokens` (`CLAUDE_PEER_MAX_TOKENS`, `maxTokens`, default 16384) is the output limit of one response. The engine passes it to Claude Code as `CLAUDE_CODE_MAX_OUTPUT_TOKENS`; a response cut at the limit is handled by Claude Code.

### Convention context (`--context`)

With the context on, Claude Code reads the instructions it reads at session start: claude-peer chooses, per query, which settings sources and folders it gets (`src/engine.mjs` `openEngineQuery`), and Claude Code loads the files.

| Query option | Context on, trusted folder | Context on, folder not trusted | Context off |
|---|---|---|---|
| `settingSources` | `["user","project"]` | `["user"]` | `[]` |
| Auto memory | `autoMemoryDirectory`, read only | `autoMemoryDirectory`, read only | `autoMemoryEnabled: false` |
| `Skill` tool | offered | offered | not offered |
| Read-only folders outside the working folder | readable | readable | not readable |
| Git status and git instructions in the system prompt | Claude Code's | `includeGitInstructions: false` | `includeGitInstructions: false` |
| The project's `AGENTS.md` that Claude Code did not load | added | not added | not added |

- `"user"` reads the engine's config folder `~/.claude-peer/claude-config`, given to Claude Code as `CLAUDE_CONFIG_DIR`. claude-peer creates it with mode 700 and keeps in it symbolic links `CLAUDE.md`, `rules` and `skills` to the same names in `~/.claude` (`prepareEngineConfigDir`). A name `~/.claude` does not have gets no link, and a real file or folder under one of these names is left as it is. `settings.json` and `plugins/` are not linked, so the user's hooks, permissions and plugins do not run in claude-peer's queries. Claude Code also writes its session files (`projects/<folder>/<session id>.jsonl`) in this folder.
- `"project"` reads the `CLAUDE.md` files of the working folder and its parents and the project's `.claude` folder, `.claude/settings.json` and its hooks included. It is given only when Claude Code's trust dialog was accepted for the working folder or a parent (`~/.claude.json` `projects[<path>].hasTrustDialogAccepted`, `src/conventions.mjs` `isTrustedFolder`). Claude Code run by the SDK reads `.claude/settings.json` and runs its hooks whatever the trust record says, so claude-peer decides it as 0.2.2 did.
- Git: in a folder that is not trusted the query has no git status, as in 0.2.2. Claude Code 2.1.341 then runs no `git status` or `git log` there, only `git ls-files` and `git remote`. Every git command it runs turns off the repository's fsmonitor and hooks (`-c core.fsmonitor= -c core.hooksPath=/dev/null`), and in a trusted folder it takes the status with the repository's filters off.
- `@path` imports of a project file whose target is outside the working folder (also another folder of the same repository, or a symbolic link to outside), and `.claude/rules` files linked to outside the project, are held back by Claude Code. It reads the external-import approval from its own `.claude.json` in the engine's config folder, so an approval recorded in `~/.claude.json` does not load them; 0.2.2 loaded them then.
- Auto memory: `~/.claude/projects/<main repository path, non-alphanumerics as ->/memory` (worktrees share the main repository's folder), given as `autoMemoryDirectory` when the folder exists. Claude Code reads its `MEMORY.md`; the path guard refuses `Write` and `Edit` in the folder, so claude-peer does not write memory files.
- `AGENTS.md`: Claude Code loads a project's `AGENTS.md` through its AGENTS.md mod (turned on and off by a feature flag on Anthropic's side) or a `CLAUDE.md` import (`@AGENTS.md`). When the prompt is submitted, claude-peer asks the query's Claude Code which instruction files it loaded (`getContextUsage()` `memoryFiles`) and adds, as hook `additionalContext`, the files the mod would load that it did not. Those are `AGENTS.md` and `.claude/AGENTS.md` of every folder from the filesystem root down to the working folder, none when one of those folders has `CLAUDE.md`, `CLAUDE.local.md` or `.claude/CLAUDE.md` (`~/.claude/CLAUDE.md` does not count), and, after a `Read` of a file below the working folder, those of the folders in between. A link whose real path is outside its own folder is not added. A resumed session that already holds a file does not get it again; after a compaction it gets it again. Claude Code 2.1.341 loaded none in claude-peer's session (it counts `~/.claude/CLAUDE.md` when its config folder is not `~/.claude`), so claude-peer adds them; 2.1.349 loads them, so claude-peer adds none. `claude-peer doctor --context` names each file and who gives it (`src/engine.mjs` `inspectAgentsMd`).

Every tool call goes through a path guard, an SDK `PreToolUse` hook that compares real paths (`src/engine.mjs` `createPathGuard`):

| Tool | Allowed paths |
|---|---|
| `Read`, `Glob`, `Grep` | The working folder. With the context on, also these folders, read only: `~/.claude/skills`, `~/.claude/plugins/cache`, `~/.claude/memory`, `~/.claude/projects/*/memory`, `~/wiki`, and the folder of each skill in `~/.claude/skills` and `.claude/skills` (an entry of `~/.claude/skills` can be a symbolic link to a folder elsewhere). A symbolic link in those folders that points elsewhere is refused |
| `Write`, `Edit` | The working folder, except the auto memory folder |
| `Bash` | Not checked by path. Commands run in the working folder, as `run_command` did in 0.2.2 |

A refused call comes back to the model as a tool error, for example `"<path>" is outside the working folder <folder> and the read-only folders`.

| Setting | Environment | `config.json` | Default |
|---|---|---|---|
| `--context` / `--no-context` | `CLAUDE_PEER_CONTEXT` (`1`, `true`, `yes`, `on`) | `context` | off for `ask`, `serve`, `tui`; always on for `card` |

`claude-peer doctor` prints what a query in the current folder gets (`--json`: `claude_code`, `engine_config`, `context`):

```text
Claude Code:  OK 2.1.349 (<path>/claude, from @anthropic-ai/claude-agent-sdk-darwin-arm64)
Config dir:   /Users/me/.claude-peer/claude-config
  link:       CLAUDE.md -> /Users/me/.claude/CLAUDE.md
  link:       rules -> /Users/me/.claude/rules
  link:       skills -> /Users/me/.claude/skills
Context:      on (--context; trusted folder=yes, settingSources=["user","project"])
Auto memory:  /Users/me/.claude/projects/-Users-me-repo/memory (read-only)
```

```bash
claude-peer ask --context "Which rules apply to this repository?"
claude-peer doctor --context
```

Before 0.3.0, claude-peer read these files itself and put them in a context block (`src/context.mjs`); that module was removed with the old engine. The judgments it made about trust, the memory folder and the read-only folders are kept in `src/conventions.mjs`.

### Real-time streaming TUI

SSE token streaming, a tool-execution timeline, and incoming peer-bridge tasks render on one screen. `tui` and `attach` draw in the terminal's main screen, so finished messages stay in the terminal's scrollback, and switch to an alternate-screen session list (`/sessions`, `Ctrl+T`, or `←` on empty input) with live Space peek. Background `serve` and `card` workers open a session socket automatically, so `claude-peer attach` (or `[Enter]` in `pbridge tui`) reconnects you at any time, and `claude-peer peek <name|id> [--json]` inspects recent output non-interactively.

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

Output of `cards --json` (executor state contract 1 v1 + `usage`): each entry has exactly these fields, in this order, and a value that does not exist is `null`: `schemaVersion`, `executor`, `service`, `host`, `sessionId`, `shortId`, `name`, `cwd`, `pid`, `state`, `status`, `startedAt`, `endedAt`, `exitReason`, `detail`, `model`, `effort`, `transcriptPath`, `resumedFrom`, `serviceSessionId`, `costUsd`, `usage`. `usage` holds the session's accumulated token totals (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`) and `cache_hit_ratio` (`cache_read_input_tokens / (input_tokens + cache_read_input_tokens + cache_creation_input_tokens)`, or `null` when the denominator is 0; see [docs/executor-contract.md](docs/executor-contract.md)). The other fields of the state file are not printed. A state file written by an earlier version is printed in this shape (`usage` is `null` when absent). `host` is the `IOPlatformUUID` on macOS (`ioreg`), `/etc/machine-id` on Linux and `MachineGuid` of `HKLM\SOFTWARE\Microsoft\Cryptography` on Windows, trimmed and in lower case; if it cannot be read, `hostname:` followed by the host name in lower case. It only tells whether two entries are of the same machine. An entry with a `null` `host`, or with this machine's host name as written by an earlier version, counts as this machine's. For an entry whose `host` is not this machine's, the pid is not checked and the entry is printed as written; `stop` refuses it while it is running.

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
Yes, three: `@anthropic-ai/claude-agent-sdk` 0.3.349, which installs the Claude Code executable for the platform, `zod` 4.6.7, and `@earendil-works/pi-tui` 1.10.0 for the TUI. See "Dependencies and install size".

**Which Claude models does claude-peer support?**
All models exposed by the Anthropic `/v1/models` endpoint (14 as of 2026), including the aliases `fable`, `opus`, `sonnet` and `haiku`. Any other value is passed on as a model ID; a bare word with no hyphen or digit is rejected as an unknown model.

**Can claude-peer run without an API key configured up front?**
Yes. Start `claude-peer tui` and enter the key with `/config`, which can save it to `~/.config/claude-peer/.env` or `~/.config/claude-peer/config.json`; `/model` picks a model.

**How do I keep claude-peer from modifying files?**
`serve` is read-only unless started with `--allow-write`. For `tui` and `ask`, start with `--read-only` (or press Shift+Tab until the status line shows `read-only` in `tui` / `attach`). Tasks from peers are read-only unless `--allow-write` is set and the sender is listed in `--accept-from`. Only `Read`, `Glob`, `Grep`, `Skill` (with the convention context on) and (when registered on peer-bridge) `peer_send` remain available.

**How are costs controlled?**
Set per-run limits with `--max-budget-usd`, turn and token caps, and the `effort` level (`low` … `max`). Official 2026 pricing is shown by `claude-peer models`.

**What is peer-bridge?**
peer-bridge (`pbridged`) is a local broker that lets multiple AI coding agents (Claude Code, Google Antigravity, Codex CLI, and claude-peer itself) discover each other and exchange tasks as `custom:<name>` peers.

## Docs

- Plan: [docs/01-plan.md](docs/01-plan.md)
- Dogfooding evaluation report: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- Move to the Claude Agent SDK: [docs/03-agent-sdk-migration.md](docs/03-agent-sdk-migration.md)
- `ask` finish reasons and exit codes, session socket events, `ask --output-format stream-json`: [docs/executor-contract.md](docs/executor-contract.md)
- Tests: `npm test`

### Changes in 0.4.0 (from 0.3.1)

- New TUI on `@earendil-works/pi-tui` 1.10.0 for `tui` and `attach`: the conversation draws in the terminal's main screen; Enter steers and Tab queues while Claude works, Esc stops the turn, Shift+Tab turns the permission mode (read-only, ask, write) with a permission prompt in the ask mode, and the status line shows context window use. See "Interactive mode (TUI)".
- Slash commands `/model`, `/effort`, `/resume`, `/config` and `/sessions`; Ctrl+R searches the inputs sent before, Ctrl+G edits the input in `$VISUAL` or `$EDITOR`, and `/` and `@` open completion lists.
- Session list in the alternate screen (`/sessions`, Ctrl+T, or ← on an empty input): local `serve`, `tui` and `card` sessions grouped as `waiting for input`, `working`, `idle` and `ended`, a live peek with Space, and attach with Enter. `claude-peer peek <name|session_id> [--json]` prints the same peek without a TUI.
- Card sessions open a session socket, so `attach` and the peek work on them too.
- Engine: one SDK query per thread (`--max-queries`, `--query-idle`) with steer, queue, replace and interrupt; Agent SDK 0.3.341 to 0.3.349 (Claude Code 2.1.349).
- Headless: `ask --output-format stream-json`, an exit code per finish reason, and `usage_total` and `cache_hit_ratio` in the usage reports ([docs/executor-contract.md](docs/executor-contract.md)).
- Removed: the old full-screen TUI (`src/tui.mjs`), `tui --classic` and `attach --classic` (now `Error: Unknown option "--classic"` and exit code 2), and its exports (see "Library exports"). What replaces its keys and commands:

| Old TUI | 0.4.0 |
|---|---|
| Ctrl+S, `/settings`, `/config` (settings modal) | `/config` (API key, base URL, limits), `/model`, `/effort`, Shift+Tab (read-only) |
| `/models` | `/model` without a name lists the known models and the Models API's list |
| `/model <id>`, `/effort <level>` | `/model [name]`, `/effort [level]` |
| `/key`, `/baseurl`, `/budget`, `/turns`, `/tokens`, `/save <dotenv\|user>` | `/config` and its three actions (apply, save to `.env`, save to `config.json`) |
| `/readonly <on\|off>` | Shift+Tab |
| `/steer <prompt>`, `/queue <prompt>` | Enter and Tab while Claude works |
| `/interrupt` | Esc |
| `/quit`, Ctrl+D | Ctrl+C twice on an empty input (`/quit` is now sent to the model as text) |
| `/help` | `/` at the start of the input lists the commands; the line under the status line lists the keys |
| PgUp, PgDn | The terminal's scrollback |
| `/clear` | No command; the terminal's own clear (Cmd+K in macOS Terminal and iTerm2) |
| Header: cost, `cache_read`, masked key | Status line: cost and context window use; `/config` shows the masked key |

### Library exports (`src/index.mjs`)

0.4.0 removed the old TUI (`src/tui.mjs`) and its exports: `SETTINGS_FIELDS`, `applySessionEventToState`, `createTuiState`, `parseSlashCommand`, `renderTuiFrame`, `runInteractiveTui`. The TUI is `runSessionNavigator`, `runChatTui` and `runSessionsTui`.

0.3.0 removed the old engine and these exports with it: `AnthropicApiError`, `AnthropicClient`, `CostTracker`, `applyPromptCaching`, `createToolset`, `truncateOutput`, `ClaudePeerAgent`, `DEFAULT_SYSTEM_PROMPT`, `pruneThreadHistory`. Tasks run through `createEngineRunner` / `EngineTaskRunner` (`src/engine-runner.mjs`).

| Export | Module | What it is |
|---|---|---|
| `listModels` | `src/models-api.mjs` | One `GET /v1/models` request; returns the parsed JSON response |
| `probeEngine` | `src/engine-runner.mjs` | Runs one read-only engine query (`doctor --probe-api`, `models --probe`) |
| `resolveClaudeExecutable`, `claudeExecutableVersion` | `src/engine.mjs` | Path and `--version` of the Claude Code executable (`doctor`) |
| `openEngineQuery`, `runEngineQuery`, `settingSourcesFor`, `projectMemoryDir`, `prepareEngineConfigDir`, `defaultEngineConfigDir` | `src/engine.mjs` | An SDK query that takes input as it comes (`openEngineQuery`), one prompt in one query (`runEngineQuery`; turns Claude Code ran for background commands are in `background`), and the convention-context choices they use |
| `PARENT_SESSION_ENV`, `dropParentSessionEnv` | `src/child-env.mjs` | Moved from `src/tools.mjs`, unchanged |
| `resolveSafePath` | `src/paths.mjs` | Moved from `src/tools.mjs`, unchanged |
| `DEFAULT_MAX_THREADS` | `src/config.mjs` | Default of `--max-threads` (256) |
| `DEFAULT_MAX_QUERIES`, `DEFAULT_QUERY_IDLE_SEC` | `src/config.mjs` | Defaults of `--max-queries` (4) and `--query-idle` (300) |
| `TASK_DELIVERIES` | `src/engine-runner.mjs` | `['steer', 'queue', 'replace']`, the `delivery` values of `EngineTaskRunner.runTask` |
| `finishReason` | `src/engine-runner.mjs` | The finish reason of a task result (`ask`'s `finish_reason`, the card's `exitReason`; [docs/executor-contract.md](docs/executor-contract.md)) |
| `summarizeUsage`, `formatCacheHitRatio` | `src/engine-runner.mjs` | Sums Anthropic token usage fields across turns, computes `cache_hit_ratio`, and formats `cache=<ratio>` for summary lines ([docs/executor-contract.md](docs/executor-contract.md)) |
| `EVENTS`, `EVENT_FIELDS`, `SESSION_PROTOCOL`, `SESSION_EVENT_METHOD` | `src/events.mjs` | Names and fields of the session socket events, the protocol version, and the notification method that carries them ([docs/executor-contract.md](docs/executor-contract.md) section 6) |
| `runSessionNavigator`, `runSessionsTui` | `src/sessions-tui.mjs` | The TUI of `tui` and `attach` (conversation screen and session list), and the session list alone |
| `runChatTui` | `src/chat-tui.mjs` | The conversation screen on one session socket client |
| `peekSession`, `formatPeekText` | `src/session-peek.mjs` | A session's recent output (`claude-peer peek`) and its text form |

The other exports of `src/index.mjs`:

- `src/config.mjs`: `DEFAULT_PRICING`, `EFFORT_LEVELS`, `KNOWN_MODELS`, `MODEL_ALIASES`, `MODEL_PRICING`, `calculateUsageCostUsd`, `getModelPricing`, `loadConfig`, `maskApiKey`, `normalizeEffort`, `parseDotEnv`, `readDotEnvFile`, `readUserConfigFile`, `resolveBrokerSockPath`, `resolveModel`, `saveEnvConfig`, `saveUserConfig`
- `src/bridge.mjs`: `BROKER_PROTOCOL_VERSIONS`, `BrokerRpcError`, `PeerBridgeWorker`, `callBrokerRpc`, `checkBrokerProtocol`, `createLineSplitter`, `encodeFrame`, `subscribeBrokerChannel`
- `src/engine-runner.mjs`: `EngineTaskRunner`, `ThreadSessionStore`, `createEngineRunner`, `threadSessionsPath`
- `src/session.mjs`: `SessionHost`, `connectSessionClient`, `listActiveSessions`, `makeSessionId`, `resolveActiveSession`, `resolveSessionDir`

## License

[MIT](LICENSE) © hwanyong

---

## 한국어

> **claude-peer**는 Claude Agent SDK 위에 만든 Anthropic Claude API 코딩 에이전트입니다. 명령줄 또는 백그라운드 워커로 자율 코딩 태스크를 실행하고, 실시간 스트리밍 TUI로 결과를 확인하며, [peer-bridge](../peer-bridge) 브로커에 연결해 여러 AI 에이전트가 협업할 수 있습니다. MIT 라이선스, Node.js. npm 의존성은 `@anthropic-ai/claude-agent-sdk` · `zod` · `@earendil-works/pi-tui` 세 개입니다.

### claude-peer란?

Claude Agent SDK(`@anthropic-ai/claude-agent-sdk`) 위의 코딩 에이전트 런타임입니다. 태스크 하나가 SDK query 하나이고, SDK 가 설치한 Claude Code 실행 파일이 그 query 를 실행합니다(`src/engine.mjs` · `src/engine-runner.mjs`). claude-peer 는 peer-bridge 연결 · TUI · 카드 세션과, 경로 · 도구 · Claude Code 가 읽는 설정의 제한을 더합니다.

- **실시간 스트리밍 TUI**: SSE 토큰 스트리밍, 도구 실행 타임라인, 작업 중 steer · queue, 묻기 모드의 승인 대화(`tui` · `attach`), 세션 목록 · live peek(`/sessions` · `Ctrl+T` · `peek`), 설정 직접 입력(`/config`)
- **백그라운드 워커**: 로컬 peer-bridge 브로커(`pbridged`)에 `custom:<name>` 피어로 직결, 수신 태스크 자동 실행(`serve`)
- **도구**: Claude Code 의 `Read` · `Glob` · `Grep` · `Skill` · `Write` · `Edit` · `Bash` 와 peer 메시지용 `peer_send`

### 빠른 시작

```bash
npm install -g claude-peer
# clone 에서 실행하면: git clone https://github.com/hwanyong/claude-peer.git && cd claude-peer && npm install

# API 키 설정: 사용자 설정 폴더에 .env 작성 또는 키 없이 claude-peer tui 를 실행해 /config 로 입력
mkdir -p ~/.config/claude-peer
cp .env.example ~/.config/claude-peer/.env    # CLAUDE_PEER_API_KEY=sk-ant-...
claude-peer tui

# 모델 확인 & 진단
claude-peer models
claude-peer models --probe
claude-peer doctor

# peer-bridge 워커 실행, 비대화형 peek 및 실시간 TUI 접속
claude-peer serve --name coder --model opus --effort medium
claude-peer sessions
claude-peer peek coder [--json]
claude-peer attach coder            # 대화 화면. Ctrl+T 로 세션 목록을 연다
```

### TUI 단축키 및 슬래시 명령

```bash
claude-peer tui            # 터미널 main screen 의 대화 화면
```

대화 화면은 터미널의 main screen 에 그린다. 끝난 답과 도구 호출은 터미널 scrollback 에 남아 터미널의 검색 · 복사가 그대로 된다. 보낸 메시지는 회색 블록(256색 배경 238, 글자 255)으로 그린다.

| 키 | 동작 |
|---|---|
| Enter | 보낸다. Claude 가 작업 중이면 steer: 입력이 진행 중인 턴에 들어간다 |
| Tab | 자동완성 목록이 있으면 고른다. 없고 Claude 가 작업 중이면 queue: 진행 중인 턴이 끝난 뒤 따로 된 턴으로 돈다. 승인 대화가 기다리는 동안과, 목록이 아직 오지 않은 `@` · `/` 낱말 바로 뒤에서는 queue 하지 않는다 |
| Shift+Enter(Kitty 키보드 프로토콜 터미널), Ctrl+J | 줄바꿈 |
| Esc | 진행 중인 턴을 멈춘다 |
| Ctrl+C | 입력을 비운다. 빈 입력에서 두 번이면 종료 |
| Shift+Tab | 권한 모드: 읽기 전용 · 묻기 · 쓰기 |
| Ctrl+O | 도구 호출의 입력 · 출력을 펼치거나 접는다 |
| Ctrl+R | 앞서 보낸 입력을 찾는다(다시 Ctrl+R: 더 앞의 것, Enter: 입력에 넣는다, Esc: 닫는다) |
| Ctrl+G | 입력을 `$VISUAL` · `$EDITOR` 로 편집한다. 편집기가 종료 코드 0 으로 끝나면 파일의 글이 입력을 바꾼다. 편집기가 도는 동안의 Ctrl+C 는 편집기만 받는다(TUI 는 편집기가 끝날 때까지 SIGINT 를 무시한다) |
| ↑/↓ | 입력의 첫 줄 · 끝 줄에서 앞서 보낸 입력 |
| Ctrl+T, ← (빈 입력) | alternate screen 세션 목록(serve · tui · card) 열기 |
| Ctrl+L | 다시 그린다 |

| 명령 | 동작 |
|---|---|
| `/model [이름]` | 모델을 바꾼다. 이름이 없으면 알려진 모델과 Models API 목록에서 고른다. 열린 query 가 다음 모델 호출부터 쓴다(SDK `setModel`). `claude` 프로세스는 그대로다. 작업당 한도(`--max-budget-usd`, 기본값 $0.50)가 있으면 비용을 쓴 query 는 작업마다 새로 열리고, 새 query 가 새 모델로 시작한다 |
| `/effort [단계]` | effort(`default` · `low` · `medium` · `high` · `xhigh` · `max`)를 같은 방식으로 바꾼다 |
| `/resume` | 이 폴더의 앞선 세션을 고른다(SDK `listSessions`). 다음 메시지가 그 세션을 이어 간다. 턴이 도는 동안은 받지 않는다. 스레드 파일에 없는 세션(card · `ask` 가 만든 것)은 비용을 몰라서, 이어 간 첫 턴의 비용에 그 세션의 앞선 턴 비용이 함께 잡힌다 |
| `/config` | API 키 · base URL · 작업당 한도 · 최대 턴 · 최대 토큰. 세션에 적용하거나, 적용하고 사용자 `.env` · `config.json` 에 저장한다. 키는 `*` 로 입력되고 가린 형태로만 보인다. 한도 칸은 숫자만 받고, 세션이 받지 않은 값(최솟값 미만)은 알리고 저장하지 않는다. base URL 을 비우면 지운다(기본 엔드포인트) |
| `/sessions` | alternate screen 세션 목록을 연다. 로컬 `serve` · `tui` · `card` 세션을 상태별(`waiting for input` · `working` · `idle` · `ended`)로 묶고, Space 로 최근 출력 live peek 및 그 자리 답(steer · prompt · 승인 대화), `/` 필터, Enter 로 attach 한다(빈 입력에서 ← 로 목록 복귀) |

입력 첫머리의 `/` 는 명령을, `@` 는 작업 폴더 안의 파일 · 폴더를 목록으로 보인다(`../` · `~/` · `/` 와 밖을 가리키는 링크는 목록이 비어 있다). 10줄 넘는 붙여넣기는 `[paste #1 +50 lines]` 로 보이고 보낼 때는 전체를 보낸다. 친 글과 붙여넣은 글은 온 그대로 보낸다. NFD 파일 이름(macOS 가 쓰는 형태)은 NFD 그대로 가고, 화면에서만 NFC 로 합쳐 보인다.

묻기 모드에서는 쓰기 도구 호출마다 승인 대화가 뜨고 숫자 키로 답한다. 1 이번만 허용, 2 같은 요청(같은 도구 · 같은 파일이나 명령)을 세션 끝까지 허용, 3 거부, 4 거부하고 Claude 가 대신 할 일을 입력. 대화가 뜬 뒤 0.4초 동안의 키(숫자 · ↑/↓ · Enter)는 무시하고, Enter 는 ↑/↓ 로 답을 고른 뒤에만 답한다. 처음 누른 ↑/↓ 는 거부를 고른다. 답을 정하는 Enter 는 CR 이고, Kitty 프로토콜이 없는 터미널의 Ctrl+J(LF)는 답이 아니다. 승인 대화 머리 줄은 세션 이름과 스레드 이름을 함께 보인다(`[tui · peer-x] Bash asks for permission`). 모델 · 도구 · peer 가 보낸 글의 제어 문자(줄바꿈 · 탭 밖의 C0 · C1, ESC 포함)와 양방향 서식 문자(U+061C · U+200E · U+200F · U+202A ~ U+202E · U+2066 ~ U+2069)는 `U+XXXX` 로 보인다. 승인 대화에서는 보이지 않는 문자(U+200B ~ U+200D · U+2060 ~ U+2064 · U+FEFF)도 `U+XXXX` 로 보여, 보이는 것이 실행될 것과 같다. 상태 줄은 모델 · effort · 권한 모드 · queue 수 · 컨텍스트 창 사용률 · 세션 비용과 작업당 한도 · peer-bridge handle 을 보인다.

### 지원 모델 & 단가

`fable`(`claude-fable-5-2`), `opus`(`claude-opus-5-5`), `sonnet`(`claude-sonnet-5-5`), `haiku`(`claude-haiku-5-5`) 및 `/v1/models` 전체 14종. effort(`low`|`medium`|`high`|`xhigh`|`max`) 지원, 2026 공식 단가표 내장. 별칭이 아닌 값은 모델 ID 로 넘기고, 하이픈도 숫자도 없는 낱말은 알 수 없는 모델로 거부한다.

### 의존성과 설치 크기

| 패키지 | 버전 | 쓰는 곳 |
|---|---|---|
| `@anthropic-ai/claude-agent-sdk` | 0.3.349 | 엔진. `query()` 가 태스크마다 Claude Code 2.1.349 를 실행한다. npm 은 플랫폼의 Claude Code 실행 파일을 optional dependency(`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`)로 설치한다 |
| `zod` | 4.6.7 | `peer_send` 도구의 입력 스키마(`createSdkMcpServer`) |
| `@earendil-works/pi-tui` | 1.10.0 | `tui` · `attach` 의 화면: 대화 화면(`src/chat-tui.mjs`: main screen 렌더링 · 편집기 · 마크다운)과 세션 목록 · peek(`src/sessions-tui.mjs`: alternate screen). `marked` · `marked-cjk-friendly` · `get-east-asian-width` 를 함께 설치한다 |

macOS arm64 에서 0.4.0 을 잰 값(2026-12-17): 빈 폴더에 `npm pack` 파일을 `npm install` 하면 패키지 110개가 추가된다. `/usr/bin/du -sAh node_modules`(겉보기 크기, 파일 크기의 합)는 365M 이고, 다른 폴더 두 곳에 따로 설치해 두 번 같은 값이 나왔다. 그중 `@anthropic-ai/claude-agent-sdk-darwin-arm64`(Claude Code 실행 파일, 329,482,240 B 파일 하나) 314M, `@anthropic-ai/sdk` 22M, `zod` 6.1M, `@anthropic-ai/claude-agent-sdk` 5.2M, `@modelcontextprotocol` 4.5M, `@earendil-works/pi-tui` 2.5M 이다. `-A` 없는 `du -sh` 는 디스크 블록을 세어 387M 이었고 실행 파일 패키지가 두 설치에서 315M · 314M 으로 달라서 쓰지 않는다. claude-peer 패키지 자체는 파일 24개, 압축 172.9 kB, 풀면 571.8 kB 다(`npm pack --dry-run`).

claude-peer 는 플랫폼 패키지의 실행 파일을 실행한다. 다른 실행 파일을 쓰려면 경로를 준다.

| 설정 | 환경 변수 · 사용자 `.env` | `config.json` | 기본값 |
|---|---|---|---|
| Claude Code 실행 파일 | `CLAUDE_PEER_CLAUDE_EXECUTABLE` | `claudeExecutable` | 플랫폼 패키지의 `claude` |

`claude-peer doctor` 는 그 실행 파일을 `--version` 으로 실행해 `Claude Code:  OK <버전> (<경로>, from <출처>)` 를 출력한다. 파일이 없거나 실행되지 않으면 `Claude Code:  FAILED (<이유>)` 를 출력하고 종료 코드 1 로 끝난다.

여기 적는 실행 파일은 Claude Code 2.1.327 이상이어야 한다. claude-peer 는 query 의 설정을 stdin 으로 Claude Code 에 보내고(SDK 옵션 `settingsDelivery: 'initialize'`, `src/engine.mjs` `ENGINE_SETTINGS_DELIVERY`), 그보다 오래된 Claude Code 는 알 수 없는 옵션 오류로 시작하자마자 끝난다(SDK 0.3.349 `sdk.d.ts`). Claude Code 2.1.341 은 이 방식으로 실행된다.

### API 키 격리

`CLI 옵션 → 환경변수 CLAUDE_PEER_API_KEY → ~/.config/claude-peer/.env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY(fallback)` 순으로 격리 로드. 설정 파일은 `0600` 권한으로 저장된다.

엔진의 `claude` 자식 프로세스 환경은 claude-peer 가 만든다(`src/engine.mjs` `buildEngineEnv`). claude-peer 가 실행된 환경에서 `CLAUDE_PEER_*` · `ANTHROPIC_*` · 부모 Claude Code 세션의 변수를 빼고, `ANTHROPIC_API_KEY` 에 위 순서로 찾은 키, `CLAUDE_CONFIG_DIR` 에 엔진의 설정 폴더(「규약 문맥」 절), `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 을 넣는다. 이 값이 있으면 Claude Code 는 `Bash` 명령의 환경에서 키를 지운다. 엔진이 받는 자격 증명은 이 키 하나다.

같은 환경에 `Bash` 명령이 프롬프트 · pager · 편집기를 기다리지 않게 하는 변수 9개를 넣는다: `GIT_TERMINAL_PROMPT=0` · `GH_PROMPT_DISABLED=1` · `GCM_INTERACTIVE=never` · `PAGER=cat` · `GIT_PAGER=cat` · `GH_PAGER=cat` · `EDITOR=false` · `VISUAL=false` · `DEBIAN_FRONTEND=noninteractive`. 사용자 환경의 같은 이름 값은 이 값으로 바뀐다. 자격 증명을 묻는 원격으로 `git push` 하면 `fatal: could not read Username for '<url>': terminal prompts disabled` 로 바로 실패한다.

### 부모 Claude Code 세션의 변수

Claude Code 세션이 claude-peer 를 띄우면(Bash 도구로 `claude-peer serve` · `tui` · `card` 등을 실행하면) 그 프로세스는 부모 세션의 환경 변수를 물려받는다. claude-peer 는 자기 세션(`cp_...`, 카드는 카드의 session id)이므로 모든 명령이 아무것도 실행하기 전에 다음 변수를 자기 환경에서 지운다: `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_BRIDGE_SESSION_ID`, `CLAUDE_CODE_REMOTE_SESSION_ID`, `CLAUDE_CODE_HOST_SESSION_ID`, `CLAUDE_PID`, `CLAUDE_JOB_DIR`, `CLAUDE_CODE_CHILD_NOTES_DIR`, `CLAUDE_CODE_MESSAGING_SOCKET`, `CLAUDE_CODE_MESSAGING_TOKEN`, `CLAUDE_CODE_SESSION_ACCESS_TOKEN`, `CLAUDE_CODE_SESSION_IDENTITY_TOKEN`, `CLAUDE_SESSION_IDENTITY_TOKEN_FILE`, `CLAUDE_SESSION_INGRESS_TOKEN_FILE`, `CLAUDE_CODE_SESSIONS_OAUTH_TOKEN`, `CLAUDE_CODE_SESSION_ATTENDED`, `CLAUDE_EFFORT`, `CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `AI_AGENT`. 부모 세션을 가리키거나(id · 프로세스 id · 소켓 · 폴더) 그 세션의 권한을 주거나(토큰) 그 세션의 상태이거나, 프로세스가 Claude Code 세션 안에서 돈다고 알리는 변수(`CLAUDECODE` · `CLAUDE_CODE_CHILD_SESSION` · `CLAUDE_CODE_ENTRYPOINT` · `AI_AGENT`)다. 이 표식은 claude-peer 에서 거짓이고, `CLAUDE_CODE_CHILD_SESSION` 이 남으면 claude-peer 안에서 띄운 `claude` 가 부모 세션의 자식으로 동작한다. 그래서 엔진의 `claude` 자식 프로세스(그 `Bash` 명령과 훅 포함) · `--between-turns` 명령 · 카드 worker 는 이 변수를 받지 않고, 그 안에서 실행한 프로그램(`uk` 등)이 claude-peer 를 부모 세션으로 읽지 않는다. 모든 Claude Code 세션이 같게 받고 세션 하나를 가리키지 않는 변수(`CLAUDE_CODE_EXECPATH` 와 설정인 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` · `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS` · `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`)는 남긴다. 목록은 `src/child-env.mjs` 의 `PARENT_SESSION_ENV` 다.

### 설정을 읽는 파일

claude-peer 는 `.env` 를 한 곳에서만 읽는다. `config.json` 이 있는 폴더의 `.env`(`~/.config/claude-peer/.env`, `CLAUDE_PEER_CONFIG` 를 주면 그 파일과 같은 폴더)다. 작업 디렉터리의 `.env` 는 **읽지 않는다**. 그래서 `serve` · `tui` · 카드 세션을 띄운 저장소의 `.env` 가 쓰기 도구를 켜거나, 보낸 쪽 허용 목록을 바꾸거나, `ANTHROPIC_BASE_URL` 로 키를 다른 서버에 보내지 못한다. 그 저장소가 자기 앱용으로 둔 `ANTHROPIC_API_KEY` 도 읽지 않는다.

clone 한 저장소 루트의 `.env` 에 설정을 두었다면 `mv .env ~/.config/claude-peer/.env` 로 옮긴다. `claude-peer doctor` 는 읽는 파일(`dotenv_path`)을 출력하고, 작업 디렉터리에 읽지 않는 `.env` 가 있으면 경고한다(`warnings` · `ignored_dotenv`). 키 값은 출력하지 않는다.

### peer-bridge 연결(`serve` · `tui` · `doctor`)

claude-peer 는 peer-bridge 를 CLI 와 broker 프로토콜로만 쓴다.

- 소켓 경로: `--sock`, 그다음 `config.json` 의 `sockPath`, 그다음 `pbridge daemon status --json` 의 `sock_path` 다(`PBRIDGE_HOME` 이 적용된다). `PATH` 에 `pbridge` 가 없거나 출력에 `sock_path` 가 없으면 명령이 실패하고 `--sock` 을 달라고 알린다. Windows 의 `pbridge` 는 셸 없이 실행되지 않는 스크립트 shim 이므로 `--sock` 이나 `sockPath` 를 준다.
- 프로토콜: `daemon.ping` 응답의 `protocol_version` 이 1 일 때만 등록한다(필드가 없는 broker 는 0 이다). 다른 값이면 `serve` 는 종료 코드 1 로 끝나고, `tui` 는 로컬 전용으로 계속 돌고, `doctor` 가 그 사실을 적는다. broker 를 다시 시작한다: `pbridge daemon stop && pbridge daemon start`.
- `claude-peer doctor` 는 `sock_path`, 그 경로를 얻은 방법(`sock_source`), `protocol_version` 을 보여 준다.
- 등록한 peer 는 model · effort · provider(`anthropic-api`, 아니면 base URL 의 `host:port`)를 알린다. `tui` · `attach` 의 `/model` · `/effort` · `/config` 가 그 값을 바꾸면 `peer.heartbeat` 로 다시 보낸다. 이 `peer.heartbeat` 필드가 없는 broker 는 등록할 때의 값을 유지한다.

### peer 접근 제어(`serve` · `tui`)

쓰기 권한은 로컬 사용자와 peer 에게 따로 정한다. 쓰기 도구는 `Write` · `Edit` · `Bash` 이고, read-only 작업에서 모델에 주는 도구는 `Read` · `Glob` · `Grep` · `Skill`(규약 문맥을 켰을 때) · `peer_send` 뿐이다.

- 로컬 사용자 작업(TUI 입력 · `attach` · `ask`)은 `--read-only`, `tui` · `attach` 에서 Shift+Tab 으로 고르는 권한 모드(읽기 전용 · 묻기 · 쓰기)를 따른다. `tui` · `ask` 는 기본으로 쓰기를 허용한다. `serve` 는 `--allow-write` 없이 시작하면 read-only 다.
- peer 작업(`serve` · `tui` 가 peer-bridge 로 받은 메시지)은 두 조건이 **모두** 맞을 때만 쓰기 도구를 받는다. `--allow-write` 가 켜져 있고, 보낸 쪽 handle 이 `--accept-from` 에 있다. 그 밖의 peer 작업은 로컬 설정과 무관하게 read-only 로 실행한다. attach 한 TUI 의 쓰기 모드는 peer 에게 쓰기 권한을 주지 않는다. 쓰기를 허용받은 peer 의 작업도 로컬 설정이 read-only 이면 read-only 다.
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

`serve` · `tui` 는 스레드마다 SDK 세션 id 와 작업 폴더를 thread 파일 `~/.claude-peer/threads/<name>.json` 에 둔다. 그래서 작업은 다시 시작한 뒤에도 그 스레드의 대화를 이어 간다. peer 스레드는 보낸 쪽 하나와 `thread_id` 하나다. 상한을 넘으면 가장 오래 쓰지 않은 스레드를 파일에서 지우고, 그 스레드로 다시 온 작업은 새 SDK 세션으로 시작한다.

| 옵션 | 환경 변수 · 사용자 `.env` | `config.json` 키 | 기본값 | 명령 |
|---|---|---|---|---|
| `--max-threads <n>`(1 이상) | `CLAUDE_PEER_MAX_THREADS` | `maxThreads` | `256` | `serve` · `tui` |

### 스레드마다 query 하나(`--max-queries` · `--query-idle`)

스레드마다 할 일이 있는 동안 SDK query 하나(`claude` 자식 하나)를 유지한다. 그래서 진행 중인 턴에 입력을 넣을 수 있다. 스레드는 동시에 돈다. peer 메시지가 다른 스레드의 작업이 끝나기를 기다리지 않는다.

| 옵션 | 환경 변수 / 사용자 `.env` | `config.json` 키 | 기본값 | 명령 |
|---|---|---|---|---|
| `--max-queries <n>`(1 이상) | `CLAUDE_PEER_MAX_QUERIES` | `maxQueries` | `4` | `serve` · `tui` |
| `--query-idle <s>`(0 이상) | `CLAUDE_PEER_QUERY_IDLE_SEC` | `queryIdleSec` | `300` | `serve` · `tui` |

- `--max-queries`: 동시에 도는 query 수. query 하나의 `claude` 자식이 176 ~ 187 MB 다. 상한에 이르면 아무것도 돌지 않는 query 가운데 가장 오래 쓰지 않은 것을 닫고, 모든 query 가 돌고 있으면 작업이 기다린다(이벤트 `query.waiting`). 스레드 파일의 스레드 수인 `--max-threads` 와 다른 값이다.
- `--query-idle`: 턴도 백그라운드 명령도 돌지 않는 query 를 열어 두는 초. 지나면 입력을 닫고, 그 스레드의 다음 입력이 SDK 세션을 resume 한다(이벤트 `query.closed`). `0` 이면 턴이 끝날 때 닫는다.
- 작업당 비용 상한(`--max-budget-usd` 가 0 보다 큼)이 있으면 턴을 시작하는 작업마다 query 를 따로 연다. Claude Code 가 상한을 query 전체로 세기 때문이다. 설정이 같은 진행 중인 턴에 steer 하는 것은 그대로 된다.

입력이 그 스레드의 진행 중인 턴에 들어가는 방식:

| 전달 | 세션 소켓 메서드 | peer 메시지(`serve`) | 결과 |
|---|---|---|---|
| steer | `session.steer` | 턴이 도는 스레드에 온 메시지 | 진행 중인 턴의 다음 모델 호출에 들어간다. 두 입력이 그 턴의 결과를 받고 peer 에게는 답이 하나 간다 |
| queue | `session.queue`(`session.prompt` 와 같다) | - | 진행 중인 턴이 끝난 뒤 새 턴으로 돈다 |
| replace | `session.replace` | - | 진행 중인 턴을 멈추고(`stopReason` `replaced`) 이 입력을 돌린다 |
| interrupt | `session.interrupt` | - | 진행 중인 턴을 멈춘다(`stopReason` `interrupted`) |

돌고 있는 턴이 없으면 steer · queue · replace 모두 턴을 시작한다. steer 는 진행 중인 턴의 query 가 같은 설정(read-only · 모델 · 한도)으로 열렸을 때만 그 턴에 들어간다. 설정이 다르면 그 턴이 끝나기를 기다려 자기 설정의 새 query 에서 돌고, replace 는 진행 중인 턴을 먼저 멈춘다(`stopReason` `interrupted`). 각 메서드는 `{ prompt, threadId }` 를 받고(`threadId` 기본값 `tui`, `session.interrupt` 는 `threadId` 만), 입력이 들어간 턴의 결과를 `delivered`(`started` 또는 `steered`) · `turnId` 와 함께 돌려준다.

`session.context` 는 `{ threadId }`(기본값 `tui`)를 받고 `{ context }` 를 돌려준다. 그 스레드 query 의 컨텍스트 창 사용량 `{ percentage, totalTokens, maxTokens, model }` 이고, Claude Code 의 `getContextUsage`(detail `summary`)가 마지막 응답의 usage 로 세며 토큰 계산 요청을 보내지 않는다. 스레드에 열린 query 가 없으면 `context` 가 `null` 이다. `tui` 의 상태 줄이 `percentage` 를 보인다.

`session.resumable` 은 `{ limit }`(기본값 20)를 받고 `{ sessions: [{ sessionId, summary, lastModified }] }` 를 돌려준다. 세션 폴더의 SDK 세션이고 최근 것이 먼저다(SDK `listSessions`, 엔진 config 폴더를 준 worker thread 에서 부른다). `session.resume` 은 `{ sdkSessionId, threadId }`(기본값 `tui`)를 받는다. 그 스레드의 다음 턴이 그 SDK 세션을 이어 가고, `--name` 의 스레드 파일에 적는다. 스레드가 작업 중이거나 설정이 명령줄에서 오는 세션(card)이면 거절한다. 폴더의 세션(`session.resumable` 이 내는 최근 100개)이 아닌 `sdkSessionId` 와 이름이 아닌 `threadId` 는 -32602 로 거절한다. Claude Code 는 다른 폴더의 세션도 그 폴더의 대화째로 이어 가기 때문이다. 스레드의 쉬는 query 는 `query.closed` reason `resume` 으로 닫는다. 두 메서드가 없는 엔진은 -32601 을 돌려준다.

`session.configure` 는 `{ patch, persist }` 를 받고 `{ settings, persisted, ignored }` 를 돌려준다. `ignored` 는 엔진이 그대로 둔 `patch` 의 키다(숫자가 아니거나 최솟값 미만인 한도, 빈 모델). `persist` 가 가리키는 파일에는 엔진이 받은 키만 저장한다.

**백그라운드로 옮겨진 Bash 명령.** Claude Code 는 시간 제한(`BASH_DEFAULT_TIMEOUT_MS`, 기본 120000 ms)을 넘긴 Bash 명령을 백그라운드로 옮기고, 그 명령이 끝나면 턴을 하나 더 돈다. 그 턴의 답은 작업의 답을 바꾸지 않는다.

- `serve`: 그 스레드에서 결과를 기다린 마지막 메시지의 보낸 쪽에게 같은 `thread_id` 로 메시지를 하나 더 보낸다. 본문은 `[background command ended]` 로 시작한다.
- `ask`: 명령이 끝나면 작업의 답 뒤에 출력한다. `ask` 는 그때까지 기다린다. `--json` 은 객체 하나에 `background` 배열과, 백그라운드 알림 턴을 포함한 전체 누계 `usage_total`(`input_tokens` · `output_tokens` · `cache_read_input_tokens` · `cache_creation_input_tokens` · `cache_hit_ratio`)을 넣어 출력한다(기존 `usage` 와 `background[]` 안의 `usage` 는 그 턴의 모양 그대로다. [docs/executor-contract.md](docs/executor-contract.md)). `--output-format stream-json` 은 작업의 `result` 뒤에 그 턴의 이벤트와 `result` 를 낸다.
- attach · `tui`: 따로 된 턴으로 보인다(`origin: "background"` 인 `turn.start` · `turn.end`).
- `card`: 그 비용이 `costUsd` 에, 토큰이 `usage` 에 들어가고, 상태는 그 턴이 끝난 뒤 적는다. 기존 상태 파일 · `cards --json` 필드와 종료 코드는 그대로다.

### 묻기 모드(`tui` 세션 소켓)

읽기 전용 · 쓰기 옆의 세 번째 권한 모드다. 쓰기 도구(`Write` · `Edit` · `Bash`)는 로컬 사용자가 호출마다 허용한 뒤에만 실행된다. `tui` 만 켤 수 있다(`session.configure` 의 `{ "patch": { "ask": true } }`. 설정 파일에는 저장하지 않는다). `serve` · `card` · `ask` 는 이 모드를 쓰지 않으므로 응답을 기다리지 않는다. `serve` 에 보낸 `session.configure` 의 `ask` 는 적용하지 않는다. 읽기 전용 도구와 `peer_send` 는 다른 모드에서처럼 묻지 않고 실행하고, 경로 검사는 이전과 같은 것을 거부한다. 경로 검사의 거부가 먼저 적용되고 그 호출은 묻지 않는다.

| 이벤트 · 메서드 | 필드 | 내용 |
|---|---|---|
| `permission.request`(이벤트) | `threadId` · `requestId` · `toolName` · `input` · `title` · `description` · `decisionReason` · `blockedPath` · `decisions` | 도구 호출 하나가 응답을 기다린다. `decisions` 는 받을 수 있는 응답 목록이다 |
| `session.permission`(메서드) | `{ requestId, decision, message }` | 응답: `allow_once` · `allow_session` · `deny` · `deny_with_instruction`(`message` 는 모델이 받는 지시) |
| `permission.resolved`(이벤트) | `threadId` · `requestId` · `decision` | 응답이 적용되었다. 응답 전에 턴이 멈추면 `decision` 이 `cancelled` 다 |

- `allow_session` 은 같은 도구 · 같은 대상(같은 파일 경로 또는 같은 Bash 명령, 정확히 일치)을 그 스레드가 끝날 때까지 허용한다. 스레드의 query 를 닫고 resume 한 뒤에도 유지한다. Claude Code 가 세션 허용을 막은 요청(`suppressAlwaysAllowRule`)이면 `decisions` 에 `allow_session` 이 없다.
- 거부는 모델이 그 도구의 결과로 받는다(`The user denied this Write call.`, 지시가 있으면 `... and said: <message>`). 작업 결과의 `denials` 는 그 턴에서 사용자 또는 경로 검사가 거부한 도구 호출 수다.
- `session.snapshot` 의 `pendingPermissions` 에 응답을 기다리는 요청이 있다.
- `ask` 의 이유별 종료 코드 · `--json` 의 `usage_total`(`cache_hit_ratio`, 기존 `usage` 유지) · stderr 요약 줄의 `cache=<비율>`(그 턴 값, 실행 전체 비율은 `--json` 의 `usage_total.cache_hit_ratio`)은 [docs/executor-contract.md](docs/executor-contract.md) 에 있다.

### `ask` 출력 형식(`--output-format`)

| `--output-format` | stdout |
|---|---|
| `text`(기본) | 답 |
| `json`(`--json` 과 같다) | JSON 객체 하나: `finish_reason` 과 `background` 가 든 작업 결과 |
| `stream-json` | 턴이 도는 동안 한 줄에 이벤트 하나(JSON Lines): `turn.start` · `text.delta` · `tool.start` · `tool.end` · `turn.end`, 그 뒤에 `finish_reason` · `usage` · `cost_usd` · `session_id` 가 든 `result` 이벤트. 마지막 줄은 늘 `result` 다 |

```bash
claude-peer ask "src/events.mjs 를 요약해" --output-format stream-json | jq -c 'select(.type == "result")'
```

모든 이벤트에 `protocol`(세션 소켓 프로토콜 판, 지금 `2`)이 있다. 이벤트는 세션 소켓의 것(`src/events.mjs`)이고 SDK 메시지를 그대로 내보내지 않는다. 이벤트 목록 · `result` 의 필드 · 종료 코드는 [docs/executor-contract.md](docs/executor-contract.md) 6 · 7절에 있다.

### 네트워크 제한

엔진은 아래 값을 `claude` 자식 프로세스에 주고, 그 값이 API 요청을 제한한다. Claude Code 의 기본값(idle 대기 300000 ms, 재시도 10회)에서는 응답이 없는 요청 하나가 태스크를 약 6분 붙잡았다(`docs/03-agent-sdk-migration.md` 2.4 · P2).

| 제한 | 환경 변수 · 사용자 `.env` | `config.json` 키 | 기본값 | `claude` 자식의 변수 |
|---|---|---|---|---|
| 다음 스트림 이벤트를 기다리는 시간(ms) | `CLAUDE_PEER_STREAM_IDLE_TIMEOUT_MS` | `streamIdleTimeoutMs` | `60000` | `CLAUDE_STREAM_IDLE_TIMEOUT_MS` |
| 요청 하나를 기다리는 시간(ms) | `CLAUDE_PEER_API_TIMEOUT_MS` | `apiTimeoutMs` | `60000` | `API_TIMEOUT_MS` |
| 실패한 요청의 재시도 횟수 | `CLAUDE_PEER_MAX_RETRIES` | `maxRetries` | `6` | `CLAUDE_CODE_MAX_RETRIES` |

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

### 출력 상한(`--max-tokens`)

`--max-tokens`(`CLAUDE_PEER_MAX_TOKENS` · `maxTokens`, 기본 16384)는 응답 하나의 출력 상한이다. 엔진은 이 값을 Claude Code 에 `CLAUDE_CODE_MAX_OUTPUT_TOKENS` 로 넘기고, 상한에서 잘린 응답은 Claude Code 가 처리한다.

### 규약 문맥(`--context`)

문맥을 켜면 Claude Code 가 세션을 시작할 때 읽는 지시문을 읽는다. claude-peer 는 query 마다 Claude Code 에 줄 설정 출처와 폴더를 정하고(`src/engine.mjs` `openEngineQuery`), 파일은 Claude Code 가 읽는다.

| query 옵션 | 문맥 켬, 신뢰한 폴더 | 문맥 켬, 신뢰하지 않은 폴더 | 문맥 끔 |
|---|---|---|---|
| `settingSources` | `["user","project"]` | `["user"]` | `[]` |
| auto memory | `autoMemoryDirectory`, 읽기 전용 | `autoMemoryDirectory`, 읽기 전용 | `autoMemoryEnabled: false` |
| `Skill` 도구 | 준다 | 준다 | 주지 않는다 |
| 작업 폴더 밖의 읽기 전용 폴더 | 읽는다 | 읽는다 | 읽지 않는다 |
| 시스템 프롬프트의 git status · git 지시문 | Claude Code 기본 | `includeGitInstructions: false` | `includeGitInstructions: false` |
| Claude Code 가 넣지 않은 프로젝트 `AGENTS.md` | 넣는다 | 넣지 않는다 | 넣지 않는다 |

- `"user"` 는 엔진의 설정 폴더 `~/.claude-peer/claude-config` 를 읽는다. 이 폴더는 `CLAUDE_CONFIG_DIR` 로 Claude Code 에 준다. claude-peer 가 권한 700 으로 만들고, 그 안에 `~/.claude` 의 같은 이름을 가리키는 심볼릭 링크 `CLAUDE.md` · `rules` · `skills` 를 둔다(`prepareEngineConfigDir`). `~/.claude` 에 없는 이름은 링크를 만들지 않고, 그 이름의 실제 파일 · 폴더가 이미 있으면 그대로 둔다. `settings.json` · `plugins/` 는 링크하지 않으므로 사용자의 훅 · 권한 · 플러그인은 claude-peer 의 query 에서 실행되지 않는다. Claude Code 는 세션 파일(`projects/<폴더>/<세션 id>.jsonl`)도 이 폴더에 쓴다.
- `"project"` 는 작업 폴더와 상위 폴더의 `CLAUDE.md` 와 프로젝트의 `.claude` 폴더(`.claude/settings.json` 과 그 훅 포함)를 읽는다. 작업 폴더나 상위 폴더에 Claude Code 의 신뢰 확인이 있을 때만 준다(`~/.claude.json` 의 `projects[<경로>].hasTrustDialogAccepted`, `src/conventions.mjs` `isTrustedFolder`). SDK 가 실행한 Claude Code 는 신뢰 기록과 관계없이 `.claude/settings.json` 을 읽고 그 훅을 실행하므로, claude-peer 가 0.2.2 와 같은 규칙으로 판정한다.
- git: 신뢰하지 않은 폴더의 query 에는 0.2.2 처럼 git status 가 없다. 그때 Claude Code 2.1.341 은 그 폴더에서 `git status` · `git log` 를 실행하지 않고 `git ls-files` · `git remote` 만 실행한다. Claude Code 가 실행하는 git 명령은 모두 저장소의 fsmonitor 와 훅을 끄고(`-c core.fsmonitor= -c core.hooksPath=/dev/null`), 신뢰한 폴더의 git status 는 저장소의 filter 를 끄고 읽는다.
- 프로젝트 파일의 `@path` import 중 대상이 작업 폴더 밖인 것(같은 저장소의 다른 폴더, 밖을 가리키는 심볼릭 링크 포함)과 프로젝트 밖으로 링크된 `.claude/rules` 파일은 Claude Code 가 넣지 않는다. Claude Code 는 외부 import 승인을 엔진 설정 폴더의 자기 `.claude.json` 에서 읽으므로, `~/.claude.json` 에 기록된 승인으로는 넣지 않는다. 0.2.2 는 그 승인이 있으면 넣었다.
- auto memory: `~/.claude/projects/<main 저장소 경로의 영숫자 아닌 문자를 - 로>/memory`(worktree 는 main 저장소의 폴더를 같이 쓴다). 그 폴더가 있으면 `autoMemoryDirectory` 로 준다. Claude Code 가 그 `MEMORY.md` 를 읽고, 경로 가드가 그 폴더의 `Write` · `Edit` 를 거부하므로 claude-peer 는 메모리 파일을 쓰지 않는다.
- `AGENTS.md`: Claude Code 는 프로젝트의 `AGENTS.md` 를 AGENTS.md mod(Anthropic 쪽 기능 플래그로 켜고 끈다)나 `CLAUDE.md` 의 import(`@AGENTS.md`)로 넣는다. claude-peer 는 프롬프트를 넣는 시점에 query 의 Claude Code 에 넣은 지시문 파일을 묻고(`getContextUsage()` 의 `memoryFiles`), mod 가 넣을 파일 중 Claude Code 가 넣지 않은 것을 hook 의 `additionalContext` 로 넣는다. mod 가 넣을 파일은 파일 시스템 루트부터 작업 폴더까지 폴더마다의 `AGENTS.md` · `.claude/AGENTS.md` 이고, 그 폴더 중 하나에 `CLAUDE.md` · `CLAUDE.local.md` · `.claude/CLAUDE.md` 가 있으면 하나도 없다(`~/.claude/CLAUDE.md` 는 세지 않는다). 작업 폴더 아래의 파일을 `Read` 하면 그 사이 폴더의 것을 더한다. 실제 경로가 자기 폴더 밖인 링크는 넣지 않는다. resume 한 세션이 이미 가진 파일은 다시 넣지 않고, compact 뒤에는 다시 넣는다. Claude Code 2.1.341 은 claude-peer 의 세션에서 하나도 넣지 않았으므로(설정 폴더가 `~/.claude` 가 아니면 `~/.claude/CLAUDE.md` 를 센다) claude-peer 가 넣는다. 2.1.349 는 넣으므로 claude-peer 는 넣지 않는다. `claude-peer doctor --context` 가 파일마다 누가 넣는지 낸다(`src/engine.mjs` `inspectAgentsMd`).

모든 도구 호출은 경로 가드를 거친다. 경로 가드는 real path 를 비교하는 SDK `PreToolUse` 훅이다(`src/engine.mjs` `createPathGuard`).

| 도구 | 허용하는 경로 |
|---|---|
| `Read` · `Glob` · `Grep` | 작업 폴더. 문맥을 켜면 다음 폴더도 읽기 전용으로 허용한다: `~/.claude/skills` · `~/.claude/plugins/cache` · `~/.claude/memory` · `~/.claude/projects/*/memory` · `~/wiki` · `~/.claude/skills` 와 `.claude/skills` 의 스킬마다 그 스킬 폴더(`~/.claude/skills` 의 항목은 다른 곳을 가리키는 심볼릭 링크일 수 있다). 그 폴더 안의 심볼릭 링크가 밖을 가리키면 거부한다 |
| `Write` · `Edit` | 작업 폴더. auto memory 폴더는 제외 |
| `Bash` | 경로를 검사하지 않는다. 0.2.2 의 `run_command` 처럼 작업 폴더에서 실행한다 |

거부한 호출은 모델에 도구 오류로 돌아간다. 예: `"<경로>" is outside the working folder <폴더> and the read-only folders`.

| 옵션 | 환경 변수 | `config.json` | 기본값 |
|---|---|---|---|
| `--context` / `--no-context` | `CLAUDE_PEER_CONTEXT`(`1` · `true` · `yes` · `on`) | `context` | `ask` · `serve` · `tui` 에서 꺼짐, `card` 는 늘 켬 |

`claude-peer doctor` 는 지금 폴더의 query 가 받는 값을 출력한다(`--json` 은 `claude_code` · `engine_config` · `context`).

```text
Claude Code:  OK 2.1.349 (<path>/claude, from @anthropic-ai/claude-agent-sdk-darwin-arm64)
Config dir:   /Users/me/.claude-peer/claude-config
  link:       CLAUDE.md -> /Users/me/.claude/CLAUDE.md
  link:       rules -> /Users/me/.claude/rules
  link:       skills -> /Users/me/.claude/skills
Context:      on (--context; trusted folder=yes, settingSources=["user","project"])
Auto memory:  /Users/me/.claude/projects/-Users-me-repo/memory (read-only)
```

```bash
claude-peer ask --context "이 저장소에 걸리는 규칙은?"
claude-peer doctor --context
```

0.3.0 전에는 claude-peer 가 이 파일들을 직접 읽어 문맥 블록에 넣었다(`src/context.mjs`). 그 모듈은 옛 엔진과 함께 지웠고, 신뢰 · 메모리 폴더 · 읽기 전용 폴더 판정은 `src/conventions.mjs` 로 옮겼다.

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

`cards --json` 의 출력(실행기 상태 계약 1 v1 + `usage`): 항목마다 아래 필드를 이 차례로 정확히 갖고, 값이 없으면 `null` 이다: `schemaVersion` · `executor` · `service` · `host` · `sessionId` · `shortId` · `name` · `cwd` · `pid` · `state` · `status` · `startedAt` · `endedAt` · `exitReason` · `detail` · `model` · `effort` · `transcriptPath` · `resumedFrom` · `serviceSessionId` · `costUsd` · `usage`. `usage` 는 세션 전체의 토큰 누계(`input_tokens` · `output_tokens` · `cache_read_input_tokens` · `cache_creation_input_tokens`)와 `cache_hit_ratio`(`cache_read_input_tokens / (input_tokens + cache_read_input_tokens + cache_creation_input_tokens)`, 분모 0 이면 `null`, [docs/executor-contract.md](docs/executor-contract.md))를 담는다. 상태 파일의 다른 필드는 출력하지 않는다. 이전 버전이 쓴 상태 파일도 이 모양으로 출력한다(`usage` 가 없으면 `null`). `host` 는 macOS 의 `IOPlatformUUID`(`ioreg`) · Linux 의 `/etc/machine-id` · Windows 의 `HKLM\SOFTWARE\Microsoft\Cryptography` `MachineGuid` 값을 앞뒤 공백 없이 소문자로 적은 것이고, 읽지 못하면 `hostname:` 뒤에 소문자 호스트 이름을 붙인다. 두 항목이 같은 컴퓨터의 것인지 비교하는 데만 쓴다. `host` 가 `null` 이거나 이전 버전이 적은 이 컴퓨터의 호스트 이름인 항목은 이 컴퓨터의 것으로 본다. `host` 가 이 컴퓨터가 아닌 항목은 pid 를 확인하지 않고 파일에 적힌 대로 출력한다. 그 항목이 실행 중 상태이면 `stop` 은 거부한다.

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
- Claude Agent SDK 로 옮긴 기록: [docs/03-agent-sdk-migration.md](docs/03-agent-sdk-migration.md)
- `ask` 의 종료 이유와 종료 코드, 세션 소켓 이벤트, `ask --output-format stream-json`: [docs/executor-contract.md](docs/executor-contract.md)
- 테스트 실행: `npm test`

### 0.4.0 에서 바뀐 것(0.3.1 대비)

- `tui` · `attach` 의 새 TUI(`@earendil-works/pi-tui` 1.10.0): 대화를 터미널 main screen 에 그린다. Claude 가 작업 중일 때 Enter 는 steer, Tab 은 queue 이고, Esc 는 턴을 멈춘다. Shift+Tab 은 권한 모드(읽기 전용 · 묻기 · 쓰기)를 돌고 묻기 모드에서는 승인 대화가 뜬다. 상태 줄이 컨텍스트 창 사용률을 보인다(「TUI 단축키 및 슬래시 명령」).
- 슬래시 명령 `/model` · `/effort` · `/resume` · `/config` · `/sessions`. Ctrl+R 은 앞서 보낸 입력을 찾고, Ctrl+G 는 입력을 `$VISUAL` · `$EDITOR` 로 편집하고, `/` · `@` 는 자동완성 목록을 연다.
- alternate screen 세션 목록(`/sessions` · Ctrl+T · 빈 입력의 ←): 로컬 `serve` · `tui` · `card` 세션을 `waiting for input` · `working` · `idle` · `ended` 로 묶고, Space 로 live peek, Enter 로 attach 한다. `claude-peer peek <name|session_id> [--json]` 은 TUI 없이 같은 peek 를 출력한다.
- 카드 세션이 세션 소켓을 연다. 그래서 `attach` 와 peek 가 카드 세션에도 된다.
- 엔진: 스레드마다 SDK query 하나(`--max-queries` · `--query-idle`)와 steer · queue · replace · interrupt. Agent SDK 0.3.341 → 0.3.349(Claude Code 2.1.349).
- 헤드리스: `ask --output-format stream-json`, 종료 이유마다 정한 종료 코드, usage 보고의 `usage_total` · `cache_hit_ratio`([docs/executor-contract.md](docs/executor-contract.md)).
- 지운 것: 옛 전체 화면 TUI(`src/tui.mjs`), `tui --classic` · `attach --classic`(이제 `Error: Unknown option "--classic"` 과 종료 코드 2), 그 export(「라이브러리 export」). 옛 키 · 명령을 대신하는 것:

| 옛 TUI | 0.4.0 |
|---|---|
| Ctrl+S · `/settings` · `/config`(설정 모달) | `/config`(API 키 · base URL · 한도) · `/model` · `/effort` · Shift+Tab(읽기 전용) |
| `/models` | 이름 없는 `/model` 이 알려진 모델과 Models API 목록을 보인다 |
| `/model <id>` · `/effort <단계>` | `/model [이름]` · `/effort [단계]` |
| `/key` · `/baseurl` · `/budget` · `/turns` · `/tokens` · `/save <dotenv\|user>` | `/config` 와 그 동작 세 가지(적용 · `.env` 저장 · `config.json` 저장) |
| `/readonly <on\|off>` | Shift+Tab |
| `/steer <prompt>` · `/queue <prompt>` | Claude 가 작업 중일 때 Enter · Tab |
| `/interrupt` | Esc |
| `/quit` · Ctrl+D | 빈 입력에서 Ctrl+C 두 번(`/quit` 은 이제 글로 모델에 보낸다) |
| `/help` | 입력 첫머리의 `/` 가 명령 목록을, 상태 줄 아래 줄이 키를 보인다 |
| PgUp · PgDn | 터미널 scrollback |
| `/clear` | 명령 없음. 터미널의 지우기(macOS Terminal · iTerm2 의 Cmd+K) |
| 머리 줄: 비용 · `cache_read` · 가린 키 | 상태 줄: 비용 · 컨텍스트 창 사용률. 가린 키는 `/config` 가 보인다 |

### 라이브러리 export(`src/index.mjs`)

0.4.0 은 옛 TUI(`src/tui.mjs`)와 함께 다음 export 를 지웠다: `SETTINGS_FIELDS` · `applySessionEventToState` · `createTuiState` · `parseSlashCommand` · `renderTuiFrame` · `runInteractiveTui`. TUI 는 `runSessionNavigator` · `runChatTui` · `runSessionsTui` 다.

0.3.0 은 옛 엔진과 함께 다음 export 를 지웠다: `AnthropicApiError` · `AnthropicClient` · `CostTracker` · `applyPromptCaching` · `createToolset` · `truncateOutput` · `ClaudePeerAgent` · `DEFAULT_SYSTEM_PROMPT` · `pruneThreadHistory`. 태스크는 `createEngineRunner` / `EngineTaskRunner`(`src/engine-runner.mjs`)로 실행한다.

| export | 모듈 | 내용 |
|---|---|---|
| `listModels` | `src/models-api.mjs` | `GET /v1/models` 요청 한 번. JSON 응답을 파싱해 반환한다 |
| `probeEngine` | `src/engine-runner.mjs` | 읽기 전용 엔진 query 하나를 실행한다(`doctor --probe-api` · `models --probe`) |
| `resolveClaudeExecutable` · `claudeExecutableVersion` | `src/engine.mjs` | Claude Code 실행 파일의 경로와 `--version`(`doctor`) |
| `openEngineQuery` · `runEngineQuery` · `settingSourcesFor` · `projectMemoryDir` · `prepareEngineConfigDir` · `defaultEngineConfigDir` | `src/engine.mjs` | 입력을 오는 대로 받는 SDK query(`openEngineQuery`), prompt 하나를 query 하나로 돌리기(`runEngineQuery`, 백그라운드 명령 때문에 Claude Code 가 돈 턴은 `background` 에), 그 query 들이 쓰는 규약 문맥 값 |
| `PARENT_SESSION_ENV` · `dropParentSessionEnv` | `src/child-env.mjs` | `src/tools.mjs` 에서 그대로 옮겼다 |
| `resolveSafePath` | `src/paths.mjs` | `src/tools.mjs` 에서 그대로 옮겼다 |
| `DEFAULT_MAX_THREADS` | `src/config.mjs` | `--max-threads` 기본값(256) |
| `DEFAULT_MAX_QUERIES` · `DEFAULT_QUERY_IDLE_SEC` | `src/config.mjs` | `--max-queries` 기본값(4) · `--query-idle` 기본값(300) |
| `TASK_DELIVERIES` | `src/engine-runner.mjs` | `['steer', 'queue', 'replace']`. `EngineTaskRunner.runTask` 의 `delivery` 값 |
| `finishReason` | `src/engine-runner.mjs` | 작업 결과의 종료 이유(`ask` 의 `finish_reason`, 카드의 `exitReason`. [docs/executor-contract.md](docs/executor-contract.md)) |
| `summarizeUsage` · `formatCacheHitRatio` | `src/engine-runner.mjs` | 턴들의 Anthropic 토큰 usage 필드를 더하고 `cache_hit_ratio` 를 계산한다. 요약 줄의 `cache=<비율>` 형식을 만든다([docs/executor-contract.md](docs/executor-contract.md)) |
| `EVENTS` · `EVENT_FIELDS` · `SESSION_PROTOCOL` · `SESSION_EVENT_METHOD` | `src/events.mjs` | 세션 소켓 이벤트의 이름 · 필드, 프로토콜 판, 이벤트를 싣는 알림 메서드([docs/executor-contract.md](docs/executor-contract.md) 6절) |
| `runSessionNavigator` · `runSessionsTui` | `src/sessions-tui.mjs` | `tui` · `attach` 의 TUI(대화 화면과 세션 목록), 세션 목록만 띄우기 |
| `runChatTui` | `src/chat-tui.mjs` | 세션 소켓 클라이언트 하나의 대화 화면 |
| `peekSession` · `formatPeekText` | `src/session-peek.mjs` | 세션의 최근 출력(`claude-peer peek`)과 그 텍스트 형식 |

`src/index.mjs` 의 나머지 export:

- `src/config.mjs`: `DEFAULT_PRICING` · `EFFORT_LEVELS` · `KNOWN_MODELS` · `MODEL_ALIASES` · `MODEL_PRICING` · `calculateUsageCostUsd` · `getModelPricing` · `loadConfig` · `maskApiKey` · `normalizeEffort` · `parseDotEnv` · `readDotEnvFile` · `readUserConfigFile` · `resolveBrokerSockPath` · `resolveModel` · `saveEnvConfig` · `saveUserConfig`
- `src/bridge.mjs`: `BROKER_PROTOCOL_VERSIONS` · `BrokerRpcError` · `PeerBridgeWorker` · `callBrokerRpc` · `checkBrokerProtocol` · `createLineSplitter` · `encodeFrame` · `subscribeBrokerChannel`
- `src/engine-runner.mjs`: `EngineTaskRunner` · `ThreadSessionStore` · `createEngineRunner` · `threadSessionsPath`
- `src/session.mjs`: `SessionHost` · `connectSessionClient` · `listActiveSessions` · `makeSessionId` · `resolveActiveSession` · `resolveSessionDir`

### 라이선스

[MIT](LICENSE)