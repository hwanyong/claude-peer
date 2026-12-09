# 01. `claude-peer` 기획 및 `peer-bridge` 연동 설계 명세

## 1. 프로젝트 개요 및 기획 배경

### 목적
**`claude-peer`**는 Anthropic Messages API(`/v1/messages`)를 직접 호출하는 **초경량·저비용 최소 에이전트 런타임**이다. 로컬 `peer-bridge`(`pbridged`)에 네이티브 피어(`custom:<name>`)로 직결되어 Claude Code(`cc`), Antigravity(`agy`), Codex(`codex`), Gemini(`gemini`), Paseo(`paseo`) 등과 즉각 협업할 수 있도록 설계한다.

### 왜 `Claude Code(cc)` 대신 별도 최소 에이전트인가?
1. **토큰 및 비용 최적화 (월 한도 `US$50` / 크레딧 `US$197.13` 보호)**
   - 기존 `Claude Code`를 API 키에 연결하면 방대한 기본 시스템 프롬프트·훅·스킬·MCP 스키마로 인해 단일 턴에도 수만 토큰이 소모된다.
   - `claude-peer`는 **~400 토큰 이하의 슬림 시스템 프롬프트 + 최소 도구 5종 + Anthropic Prompt Caching(`cache_control: { type: "ephemeral" }`) 기본 활성화**로 반복 턴의 입력 비용을 최대 90%까지 절감한다.
2. **API 키 격리 (`switch_claude_code_api` 및 구독 세션 충돌 방지)**
   - 전역 `ANTHROPIC_API_KEY` 환경변수는 기존 Claude Code 설정(`~/.claude/settings.json`)과 충돌할 수 있다.
   - 전용 키 **`CLAUDE_PEER_API_KEY`**(프로젝트 로컬 `.env` 또는 `~/.config/claude-peer/config.json`)를 최우선으로 읽고, `ANTHROPIC_API_KEY`는 fallback으로만 참조한다. `CLAUDE_PEER_BASE_URL`로 Anthropic 호환 엔드포인트 전환도 지원한다.
3. **Zero-Dependency & 일관된 기술 스택**
   - `peer-bridge`와 100% 동일한 철학을 따른다: **Node.js `>= 22.13.0` ESM (`.mjs`), 외부 npm 의존성 0개** (내장 `fetch`, `node:net`, `node:fs`, `node:child_process`, `node:test`만 사용).

---

## 2. 시스템 아키텍처 및 `peer-bridge` 연동 토폴로지

```mermaid
flowchart LR
    subgraph PEERS["협업 피어 세션"]
        OTHER["cc / agy / codex / gemini / paseo / pbridge CLI"]
    end

    subgraph BROKER["peer-bridge 로컬 브로커"]
        SOCK["Unix Socket (~/.peer-bridge/broker.sock)"]
        DAEMON["pbridged (Router / Task / Workflow / TUI)"]
        SOCK <--> DAEMON
    end

    subgraph AGENT["claude-peer (runtime: custom)"]
        BRIDGE["bridge.mjs (register / channel.subscribe / heartbeat / task.complete)"]
        LOOP["agent.mjs (ReAct Loop / Thread Context / Budget Guard)"]
        TOOLS["tools.mjs (5 Minimal Tools)"]
        API["anthropic.mjs (/v1/messages + Prompt Caching + Cost Tracker)"]
        BRIDGE <--> LOOP
        LOOP <--> TOOLS
        LOOP <--> API
    end

    subgraph CLOUD["Anthropic API"]
        ANTH["POST /v1/messages"]
    end

    OTHER <--> SOCK
    SOCK <--> BRIDGE
    API <--> ANTH
```

### `peer-bridge` 무수정(Zero-Patch) 연동 프로토콜
`peer-bridge` 코드베이스(`src/protocol.mjs`, `src/daemon/broker.mjs`) 검증 결과, `RUNTIMES`에 이미 `'custom'`이 포함되어 있어 **`peer-bridge` 수정 0줄**로 아래 4단계 연동이 즉시 동작한다.

1. **피어 등록 (`peer.register`)**
   - 기동 시 `daemon.ping`으로 브로커 생존을 확인하고 `peer.register` 호출:
     - `runtime: "custom"`, `name: "<역할명>"`, `origin: "attached"` (또는 `"spawned"`), `exec_mode: "headless"`, `state: "idle"`, `cwd`, `model`, `pid`
   - 브로커에 `custom:<name>` 핸들로 등록되어 모든 피어 및 `pbridge` CLI에서 주소 해석 가능.
2. **실시간 푸시 구독 (`channel.subscribe`)**
   - 영구 Unix Domain Socket(Windows Named Pipe 호환) 연결로 `channel.push` (`{ event: "message", envelope, formatted_xml }`)를 즉시 수신.
   - **폴링 0회, 유휴 시 토큰 소모 0**.
3. **실시간 상태 및 비용 중계 (`peer.heartbeat`)**
   - 작업 시작 시 `state: "busy"`, 완료 시 `state: "idle"`로 전환하며 `metadata.summary`에 `"완료 요약 ($0.0042)"` 형식으로 누적 API 비용을 기록.
   - **`pbridge peers` 및 `pbridge tui`에서 0-토큰으로 실시간 상태와 누적 비용을 즉시 모니터링 가능**.
   - 종료(`SIGINT` / `SIGTERM`) 시 `peer.close`로 정상 정리.
4. **협업 패턴별 응답 규칙 및 엣지 케이스 방어**
   - **패턴 A — 구조화 태스크 위임 및 멀티 워크플로우**
     - 대상: `pbridge task delegate custom:<name> "..." --artifact ... --wait`, `pbridge workflow cross-review`, `pbridge workflow fanout`
     - `envelope.contract.request_id` 감지 시 `expected_artifacts`와 `acceptance_criteria`를 프롬프트에 주입해 수행한 뒤 **`task.complete({ request_id, status: "completed" | "failed", summary })`** 호출.
     - 브로커가 디스크 산출물 검증(`verifyArtifacts`)을 자동 실행하고 `--wait` 및 다음 워크플로우 라운드를 즉시 해제한다.
     - `cross-review` 리뷰어 역할일 경우 마지막 줄에 `VERDICT: APPROVED` 또는 `VERDICT: CHANGES_REQUESTED` 출력 규약을 준수한다.
   - **패턴 B — 피어 간 양방향 메시지 (`pbridge send custom:<name> "..." --from agy:lead`)**
     - `thread_id` 단위로 대화 히스토리를 유지.
     - `envelope.reply_expected === true`이고 발신자가 수신 가능한 피어(`envelope.from.id` 존재 또는 `from.runtime !== "cli"`)일 때 `message.send({ to, from: peerId, thread_id, kind: "reply", reply_expected: false, body })`로 자동 회신.
   - **엣지 케이스 방어**
     - **단발 CLI 발신(`cli:external`)**: `envelope.from.id === null`이거나 `from.runtime === "cli"`인 경우 브로커에 등록된 수신 대상이 없으므로 역전송 에러를 피하기 위해 `message.send`를 생략하고 로컬 로그 + `heartbeat` 요약으로 결과를 남긴다.
     - **`send --wait-reply` vs `task delegate --wait` 차이**: `peer-bridge` v0.8.0 브로커에서 `send --wait-reply`는 브로커가 직접 spawn한 `StreamWorker` 전용이며, `channel.subscribe` 피어에는 즉시 `delivered`를 반환한다. 따라서 동기 완료 대기가 필요할 때는 **`pbridge task delegate custom:<name> "..." --wait`**을 표준으로 사용한다. (추후 Phase 3에서 `--stream-json` stdio 모드를 추가하면 `StreamWorker` 동기 모드까지 확장 가능.)

---

## 3. 최소 핵심 기능 (MVP 4대 모듈 & 필수 도구 5종)

### 모듈 1: Anthropic API & 비용 엔진 (`src/anthropic.mjs`)
- `POST /v1/messages` 호출 (`anthropic-version: 2023-06-01`), 일반 JSON 및 SSE 스트리밍 지원.
- **Prompt Caching 자동 주입**: 시스템 프롬프트, 마지막 도구 정의, 직전 대화 턴에 `cache_control: { type: "ephemeral" }` 설정.
- **Usage & Cost 트래커**: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`를 모델 단가표와 매핑해 실시간 USD 비용 계산.
- **기본 모델 티어**:
  - 경량·고속 워커: `claude-haiku-4-5`
  - 코딩·코드 리뷰: `claude-sonnet-4-5` (또는 `--model`로 임의 모델 지정)
- **안정성**: `429` / `529` 응답 시 `retry-after` 헤더 기반 지수 백오프 재시도.

### 모듈 2: ReAct 에이전트 루프 & 가드레일 (`src/agent.mjs`)
- `stop_reason === "tool_use"` 동안 도구를 실행하고 `tool_result`를 반환하는 간결한 에이전트 루프.
- **필수 가드레일**:
  - `maxTurns` (기본 12턴)
  - `maxTokens` (기본 4096)
  - `maxBudgetUsd` (태스크/세션당 USD 상한, 예: `$0.50` / `$2.00` — 초과 시 안전 중단 및 보고)
  - `thread_id`별 슬라이딩 히스토리 관리 (오래된 대량 `tool_result` 축약으로 컨텍스트 폭발 방지)

### 모듈 3: 최소 필수 도구 5종 (`src/tools.mjs`)
과도한 도구 스키마를 배제하고 코딩·분석·협업에 꼭 필요한 5개 도구만 제공한다. 모든 파일/명령 도구는 지정된 `cwd` 워크스페이스 범위와 출력 길이 하드 캡을 적용한다.

| # | 도구명 | 인자 | 역할 및 안전장치 |
| :---: | :--- | :--- | :--- |
| 1 | `read_file` | `path`, `start_line`, `end_line` | 지정 줄 범위만 읽기 (최대 200줄 캡으로 컨텍스트 보호) |
| 2 | `write_file` | `path`, `content` | 파일 생성 및 덮어쓰기 (`--artifact` 산출물 생성 대응) |
| 3 | `edit_file` | `path`, `target`, `replacement` | 정확한 문자열 치환 기반 부분 수정 |
| 4 | `run_command` | `command`, `timeout_ms` | 비대화형(non-TTY) 셸/검색/테스트 실행 (stdout·stderr 바이트/줄 수 캡) |
| 5 | `peer_send` | `to`, `message` | 작업 중 다른 `peer-bridge` 피어(`agy`, `cc`, `codex`, `gemini`)에게 협업 질의 전송 |

- **권한 모드**: `--read-only` 플래그 활성화 시 `write_file`, `edit_file`, `run_command`(또는 쓰기 명령)를 차단하여 리뷰어/분석가 역할을 안전하게 격리.

### 모듈 4: CLI 인터페이스 (`bin/claude-peer.mjs`)
- `claude-peer serve --name <role> [--model <id>] [--cwd <dir>] [--read-only] [--max-budget-usd <usd>] [--max-turns <n>]`
  - `peer-bridge`에 `custom:<role>`로 상주 등록 및 실시간 메시지/태스크 처리.
- `claude-peer ask "<prompt>" [--model <id>] [--cwd <dir>] [--max-budget-usd <usd>]`
  - 브로커 없이 로컬에서 단발 실행 (초기 디버깅 및 파이프라인 테스트용).
- `claude-peer doctor`
  - API 키 로드 소스(격리 여부), Anthropic API 연결, `pbridged` 소켓 상태 일괄 점검.

---

## 4. 계획된 디렉터리 구조

```text
claude-peer/
├── package.json          # Node >=22.13, type: "module", zero dependencies
├── .gitignore            # .env, node_modules, *.log 등 제외
├── .env.example          # CLAUDE_PEER_API_KEY, CLAUDE_PEER_MODEL, CLAUDE_PEER_BASE_URL 예시
├── README.md             # 빠른 시작 및 peer-bridge 연동 예시
├── bin/
│   └── claude-peer.mjs   # CLI 엔트리포인트 (serve / ask / doctor)
├── src/
│   ├── config.mjs        # 키 격리 환경변수/설정 로드 및 모델 단가표
│   ├── anthropic.mjs     # Anthropic /v1/messages 클라이언트 + Prompt Caching + 비용 집계
│   ├── tools.mjs         # 최소 도구 5종 (read_file, write_file, edit_file, run_command, peer_send)
│   ├── agent.mjs         # ReAct tool_use 루프, 턴/예산 가드레일, 스레드 세션 관리
│   └── bridge.mjs        # pbridged UDS JSON-RPC 클라이언트 (register, subscribe, heartbeat, task.complete)
├── docs/
│   └── 01-plan.md        # 본 기획 및 아키텍처 명세서
└── test/
    ├── agent.test.mjs    # Mock API 기반 에이전트 루프·도구·예산 가드레일 단위 테스트
    └── bridge.test.mjs   # pbridged 연동(send / task delegate / cross-review) 통합 테스트
```

---

## 5. 단계별 구현 로드맵

| 단계 | 범위 | 완료 기준 |
| :---: | :--- | :--- |
| **Phase 1: Core Agent** | `package.json`, `config.mjs`, `anthropic.mjs`, `tools.mjs`, `agent.mjs`, `claude-peer ask` | 로컬에서 API 호출, Prompt Caching, 5종 도구 루프, USD 비용/턴 가드레일 단위 테스트 통과 |
| **Phase 2: `peer-bridge` 연동** | `bridge.mjs`, `claude-peer serve`, `claude-peer doctor`, 통합 테스트 | `pbridge peers`/`tui` 노출, `pbridge task delegate custom:<name> --wait` 및 `cross-review` 실전 통과 |
| **Phase 3: 선택 확장** | `--stream-json` stdio 호환 모드, 스레드 컨텍스트 자동 요약(Compaction) | `StreamWorker` 동기 `send --wait-reply` 호환 및 장기 스레드 토큰 절감 |
