# claude-peer

**English** | [한국어](#한국어)

A zero-dependency, ultra-lightweight coding agent runtime built on the Anthropic Messages API (`/v1/messages`). It connects natively to a local [`peer-bridge`](../peer-bridge) broker (`pbridged`) as a `custom:<name>` peer, and features a **real-time streaming TUI with live settings input (`tui` / `attach`)** and **`uhd-kanban` card profiles (`--card`)**.

## Highlights

- **Zero-dependency ESM**: Uses only built-in Node.js APIs (`Node.js >= 22.13.0`, zero external npm packages).
- **All 14 Claude API models + `effort` + official 2026 pricing**:
  - `fable`/`top` (`claude-fable-5-2`), `opus`/`deep` (`claude-opus-5-5`), `sonnet`/`standard` (`claude-sonnet-5-5`), `haiku`/`fast` (`claude-haiku-5-5`), plus all 14 models from `/v1/models`.
  - Supports `output_config.effort` (`low` | `medium` | `high` | `xhigh` | `max`) with automatic 400 fallback for legacy models.
- **Real-time streaming TUI with live settings (`tui` / `attach`)**:
  - SSE token streaming, tool-execution timeline, and incoming `peer-bridge` tasks on a single screen.
  - Change **model (including live `/v1/models` lookup), effort, API key (masked input), base URL, read-only mode, and budget/turn/token limits** instantly via `Ctrl+S` or `/settings`; saved to `.env` (`0600`) or `~/.config/claude-peer/config.json` (`0600`).
  - Background `serve` workers automatically open a session socket, so you can join in real time anytime with `claude-peer attach` or `[Enter]` in `pbridge tui`.
- **API key isolation & 6 minimal tools**:
  - Keys are loaded in strict order: `CLI flag → CLAUDE_PEER_API_KEY env → local .env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY (fallback)`.
  - Tools: `read_file`, `list_files` (allowed in read-only mode), `write_file`, `edit_file`, `run_command` (strips API-key env vars automatically), `peer_send`.
- **Native `uhd-kanban` integration**:
  - Via the `--card k10` flag or a `[kanban:k10]` tag in a `peer-bridge` message, automatically applies `.uhd-kanban/profiles.json` and the card's `model:` / `effort:` tags.

## Quick Start

### 1. Set up your API key (CLI or directly in the TUI)

```bash
# Option A: write a .env file
cp .env.example .env   # CLAUDE_PEER_API_KEY=sk-ant-...

# Option B: run the TUI without a key → the settings modal opens automatically
# so you can enter and save your key and model
node ./bin/claude-peer.mjs tui
```

### 2. List available models & run diagnostics

```bash
node ./bin/claude-peer.mjs models          # Query live models, tiers, and official pricing from the API
node ./bin/claude-peer.mjs models --probe  # Verify every model with a real call
node ./bin/claude-peer.mjs doctor --card k10
```

### 3. Run `peer-bridge` workers and watch/interact via the live TUI (`serve` / `attach`)

```bash
# Start a worker following kanban card tags (model:deep, effort:medium, etc.)
node ./bin/claude-peer.mjs serve --name cp-deep --card k11

# Or specify the tier directly
node ./bin/claude-peer.mjs serve --name coder --model opus --effort medium --max-budget-usd 1.50
node ./bin/claude-peer.mjs serve --name reviewer --model sonnet --effort high --read-only

# List running sessions and connect with a bidirectional TUI (also [Enter] in pbridge tui)
node ./bin/claude-peer.mjs sessions
node ./bin/claude-peer.mjs attach coder
```

### 4. Main TUI shortcuts and slash commands

- `Ctrl+S` / `/settings`: Open the settings modal (`↑`/`↓` to move, `m` to cycle models, `e` to cycle effort, `Enter` to edit/apply/save, `Esc` to close)
- `/models`: Fetch the latest model list live from Anthropic `/v1/models`
- `/model <alias|id>`, `/effort <level|off>`, `/key <sk-...>`, `/readonly <on|off>`, `/budget <usd>`, `/save <dotenv|user>`, `/quit`

## Docs & Tests

- Plan: [docs/01-plan.md](docs/01-plan.md)
- Dogfooding evaluation report: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- Run tests: `npm test`

---

## 한국어

Anthropic Messages API(`/v1/messages`) 기반의 초경량·Zero-Dependency 코딩 에이전트 런타임으로, 로컬 [`peer-bridge`](../peer-bridge) 브로커(`pbridged`)에 네이티브 `custom:<name>` 피어로 직결되며 **실시간 스트리밍 & 직접 세팅 입력 TUI(`tui` / `attach`)**와 **`uhd-kanban` 카드 프로필(`--card`)**을 지원한다.

### 핵심 특징

- **Zero-Dependency ESM**: `Node.js >= 22.13.0` 내장 API만 사용 (외부 npm 패키지 0개).
- **전체 14종 Claude API 모델 + `effort` + 2026 공식 단가표**:
  - `fable`/`top`(`claude-fable-5-2`), `opus`/`deep`(`claude-opus-5-5`), `sonnet`/`standard`(`claude-sonnet-5-5`), `haiku`/`fast`(`claude-haiku-5-5`) 및 `/v1/models` 전체 14종 모델 선택 지원.
  - `output_config.effort` (`low` | `medium` | `high` | `xhigh` | `max`) 지원 및 레거시 모델 400 자동 폴백.
- **실시간 스트리밍 & 직접 세팅 입력 TUI (`tui` / `attach`)**:
  - SSE 토큰 스트리밍, 도구 실행 타임라인, `peer-bridge` 수신 태스크를 한 화면에 표시.
  - `Ctrl+S` 또는 `/settings`로 **모델(라이브 `/v1/models` 조회 포함), Effort, API 키(마스킹 입력), Base URL, Read-Only, 예산/턴/토큰 상한**을 즉시 변경하고 `.env`(`0600`) 또는 `~/.config/claude-peer/config.json`(`0600`)에 저장.
  - 백그라운드 `serve` 워커도 자동으로 세션 소켓을 열어 `claude-peer attach` 및 `pbridge tui` `[Enter]`로 언제든 실시간 접속 가능.
- **API 키 격리 & 최소 도구 6종**:
  - `CLI 옵션 → 환경변수 CLAUDE_PEER_API_KEY → 로컬 .env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY(fallback)` 순으로 격리 로드.
  - `read_file`, `list_files`(read-only 허용), `write_file`, `edit_file`, `run_command`(API 키 env 자동 제거), `peer_send`.
- **`uhd-kanban` 네이티브 연동**:
  - `--card k10` 플래그 또는 `peer-bridge` 메시지 내 `[kanban:k10]` 태그를 통해 `.uhd-kanban/profiles.json`과 카드의 `model:`/`effort:` 태그를 자동 적용.

### 빠른 시작

```bash
# 1. API 키 설정 (.env 작성 또는 TUI에서 직접 입력)
cp .env.example .env   # CLAUDE_PEER_API_KEY=sk-ant-...
node ./bin/claude-peer.mjs tui   # 키 없이 실행하면 설정 모달이 자동으로 열림

# 2. 모델 확인 & 진단
node ./bin/claude-peer.mjs models
node ./bin/claude-peer.mjs models --probe
node ./bin/claude-peer.mjs doctor --card k10

# 3. peer-bridge 워커 실행 및 실시간 TUI 접속
node ./bin/claude-peer.mjs serve --name cp-deep --card k11
node ./bin/claude-peer.mjs sessions
node ./bin/claude-peer.mjs attach coder
```

### TUI 단축키 및 슬래시 명령

- `Ctrl+S` / `/settings` : 설정 모달 열기 (`↑`/`↓` 이동, `m` 모델 순환, `e` Effort 순환, `Enter` 편집/적용/저장, `Esc` 닫기)
- `/models` : Anthropic `/v1/models`에서 최신 모델 목록 실시간 불러오기
- `/model <alias|id>`, `/effort <level|off>`, `/key <sk-...>`, `/readonly <on|off>`, `/budget <usd>`, `/save <dotenv|user>`, `/quit`

### 문서 및 테스트

- 기획서: [docs/01-plan.md](docs/01-plan.md)
- 실전 도그푸딩 평가 보고서: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- 테스트 실행: `npm test`

## License

[MIT](LICENSE)