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
- Follow **`uhd-kanban` card profiles** (`--card k10`) for model/effort presets per task card.

## Key facts

| | |
|---|---|
| **Runtime** | Node.js >= 22.13.0 (ESM, zero external dependencies) |
| **API** | Anthropic Messages API `/v1/messages` (SSE streaming) |
| **Models** | All 14 Claude models: fable/top, opus/deep, sonnet/standard, haiku/fast + full `/v1/models` list |
| **Effort levels** | `low` \| `medium` \| `high` \| `xhigh` \| `max` (with legacy-model auto-fallback) |
| **Tools** | `read_file`, `list_files`, `write_file`, `edit_file`, `run_command`, `peer_send` |
| **Safety** | `serve` read-only by default, sender allow list (`--accept-from`), per-run budget/turn/token limits, API-key isolation, env stripping in spawned commands |
| **Config** | `.env` or `~/.config/claude-peer/config.json`, both written with `0600` permissions |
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
# Option A: .env file
cp .env.example .env   # CLAUDE_PEER_API_KEY=sk-ant-...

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
# Worker following kanban card tags (model:deep, effort:medium, ...)
claude-peer serve --name cp-deep --card k11

# Or specify the tier directly
claude-peer serve --name coder --model opus --effort medium --max-budget-usd 1.50 --allow-write --accept-from cc:lead
claude-peer serve --name reviewer --model sonnet --effort high   # read-only by default

# Inspect and join running sessions in real time
claude-peer sessions
claude-peer attach coder
```

### 4. Diagnostics

```bash
claude-peer models          # live models, tiers, and official 2026 pricing
claude-peer models --probe  # verify every model with a real API call
claude-peer doctor --card k10
```

## Features in detail

### Zero-dependency design

claude-peer uses only Node.js built-ins. There is no `node_modules`, no supply-chain surface, and no install-time risk — the package you audit is the package you run.

### API key isolation

Keys are loaded in strict precedence order and never leak into spawned processes:

```
CLI flag → CLAUDE_PEER_API_KEY → local .env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY (fallback)
```

`run_command` strips all API-key environment variables from child processes automatically, and key input in the TUI is masked.

### Peer access control (`serve`)

`serve` runs tasks sent by other peers, so it starts read-only: the model is offered only `read_file`, `list_files`, and `peer_send`. The write tools (`write_file`, `edit_file`, `run_command`) are enabled only with `--allow-write`, and `--allow-write` requires a sender allow list.

| Option | Env / `.env` | `config.json` key | Default | Commands |
|---|---|---|---|---|
| `--read-only` | - | `readOnly` | `false` for `tui` and `ask`; `serve` is read-only unless write is allowed | `serve`, `tui`, `ask` |
| `--allow-write` | `CLAUDE_PEER_ALLOW_WRITE` (`1`, `true`, `yes`, `on`) | `allowWrite` | `false` | `serve` |
| `--accept-from <handles>` | `CLAUDE_PEER_ACCEPT_FROM` (comma-separated) | `acceptFrom` (array) | empty: every peer is accepted | `serve`, `tui` |

Precedence: CLI flag, then environment variable, then `.env`, then `~/.config/claude-peer/config.json`.

- A handle is `<runtime>:<name>`, built from the `from` field of the message envelope (e.g. `cc:lead`, `custom:planner`). `peer_id` is not compared because it changes per session.
- A message from a peer not in the list is not passed to the model. A contract task ends with `task.complete` and `status: "failed"`; a message with `reply_expected` gets the rejection reason as a `reply`. The session log records a `peer.rejected` event.
- `serve --allow-write` with an empty list exits with code 2. `serve --read-only --allow-write` exits with code 2.
- The broker takes `from` from the sending client, so the list filters local peers. It is not authentication.

```bash
claude-peer serve --name coder --allow-write --accept-from cc:lead,custom:planner
claude-peer doctor --json   # read_only, allow_write, accept_from
```

### Real-time streaming TUI

SSE token streaming, a tool-execution timeline, and incoming peer-bridge tasks render on one screen. Background `serve` workers open a session socket automatically, so `claude-peer attach` (or `[Enter]` in `pbridge tui`) reconnects you at any time.

### Kanban-driven agent profiles

Pass `--card k10` or tag a peer-bridge message with `[kanban:k10]`; claude-peer reads `.uhd-kanban/profiles.json` and the card's `model:` / `effort:` tags to configure itself per task.

## FAQ

**Does claude-peer require any npm dependencies?**
No. It is 100% zero-dependency: only built-in Node.js APIs (>= 22.13.0) are used.

**Which Claude models does claude-peer support?**
All models exposed by the Anthropic `/v1/models` endpoint (14 as of 2026), including tier aliases: `fable`/`top`, `opus`/`deep`, `sonnet`/`standard`, `haiku`/`fast`.

**Can claude-peer run without an API key configured up front?**
Yes. Running `claude-peer tui` without a key opens the settings modal, where you can enter the key, pick a model, and save to `.env` or the user config.

**How do I keep claude-peer from modifying files?**
`serve` is read-only unless started with `--allow-write`. For `tui` and `ask`, start with `--read-only` (or toggle `/readonly on` in the TUI). Only `read_file`, `list_files`, and (when registered on peer-bridge) `peer_send` remain available.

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
- **칸반 프로필**: `uhd-kanban` 카드(`--card k10`)의 `model:`/`effort:` 태그 자동 적용

### 빠른 시작

```bash
npm install -g claude-peer

# API 키 설정: .env 작성 또는 키 없이 TUI 실행(설정 모달이 자동으로 열림)
cp .env.example .env    # CLAUDE_PEER_API_KEY=sk-ant-...
claude-peer tui

# 모델 확인 & 진단
claude-peer models
claude-peer models --probe
claude-peer doctor --card k10

# peer-bridge 워커 실행 및 실시간 TUI 접속
claude-peer serve --name cp-deep --card k11
claude-peer sessions
claude-peer attach coder
```

### TUI 단축키 및 슬래시 명령

- `Ctrl+S` / `/settings` : 설정 모달 열기 (`↑`/`↓` 이동, `m` 모델 순환, `e` Effort 순환, `Enter` 편집/적용/저장, `Esc` 닫기)
- `/models` : Anthropic `/v1/models`에서 최신 모델 목록 실시간 불러오기
- `/model <alias|id>`, `/effort <level|off>`, `/key <sk-...>`, `/readonly <on|off>`, `/budget <usd>`, `/save <dotenv|user>`, `/quit`

### 지원 모델 & 단가

`fable`/`top`(`claude-fable-5-2`), `opus`/`deep`(`claude-opus-5-5`), `sonnet`/`standard`(`claude-sonnet-5-5`), `haiku`/`fast`(`claude-haiku-5-5`) 및 `/v1/models` 전체 14종. `output_config.effort`(`low`|`medium`|`high`|`xhigh`|`max`) 지원, 레거시 모델 400 자동 폴백, 2026 공식 단가표 내장.

### API 키 격리

`CLI 옵션 → 환경변수 CLAUDE_PEER_API_KEY → 로컬 .env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY(fallback)` 순으로 격리 로드. `run_command`는 자식 프로세스에서 API 키 환경변수를 자동 제거하며, 설정 파일은 `0600` 권한으로 저장된다.

### peer 접근 제어(`serve`)

`serve` 는 다른 peer 가 보낸 작업을 실행하므로 read-only 로 시작한다. 모델에 주는 도구는 `read_file` · `list_files` · `peer_send` 뿐이다. 쓰기 도구(`write_file` · `edit_file` · `run_command`)는 `--allow-write` 를 줄 때만 켜지고, `--allow-write` 는 보낸 쪽 허용 목록을 함께 요구한다.

| 옵션 | 환경 변수 · `.env` | `config.json` 키 | 기본값 | 명령 |
|---|---|---|---|---|
| `--read-only` | - | `readOnly` | `tui` · `ask` 는 `false`. `serve` 는 쓰기를 허용하지 않으면 read-only | `serve` · `tui` · `ask` |
| `--allow-write` | `CLAUDE_PEER_ALLOW_WRITE`(`1` · `true` · `yes` · `on`) | `allowWrite` | `false` | `serve` |
| `--accept-from <handles>` | `CLAUDE_PEER_ACCEPT_FROM`(쉼표 구분) | `acceptFrom`(배열) | 비어 있음: 모든 peer 를 받는다 | `serve` · `tui` |

우선순위: CLI 옵션 → 환경 변수 → `.env` → `~/.config/claude-peer/config.json`.

- handle 은 메시지 envelope 의 `from` 으로 만든 `<runtime>:<name>` 이다(예: `cc:lead`, `custom:planner`). `peer_id` 는 세션마다 바뀌므로 비교하지 않는다.
- 목록에 없는 peer 의 메시지는 모델에 전달하지 않는다. contract 작업은 `task.complete` 를 `status: "failed"` 로 보내 끝내고, `reply_expected` 메시지에는 거부 이유를 `reply` 로 보낸다. 세션 로그에 `peer.rejected` 이벤트를 남긴다.
- 허용 목록이 비어 있는 `serve --allow-write` 는 종료 코드 2 로 끝난다. `serve --read-only --allow-write` 도 종료 코드 2 로 끝난다.
- broker 는 `from` 을 보내는 클라이언트가 적은 값으로 받는다. 그래서 이 목록은 로컬 peer 를 고르는 필터이고 인증이 아니다.

```bash
claude-peer serve --name coder --allow-write --accept-from cc:lead,custom:planner
claude-peer doctor --json   # read_only, allow_write, accept_from
```

### 문서 및 테스트

- 기획서: [docs/01-plan.md](docs/01-plan.md)
- 실전 도그푸딩 평가 보고서: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- 테스트 실행: `npm test`

### 라이선스

[MIT](LICENSE)