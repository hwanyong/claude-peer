# claude-peer 실행 계약: `ask` 의 종료 이유 · 종료 코드 · `usage` 와 세션 소켓 이벤트

이 문서는 claude-peer 가 원본을 갖는 명령 계약을 적는다. 카드 세션의 상태 계약(실행기 상태 계약 1 v1: `cards --json` 의 기존 필드, `state` · `exitReason`, between-turns 명령의 종료 코드)의 원본은 skill-kanban 저장소의 `docs/executor-contract.md` 이고 이 문서는 기존 필드 · 값 · 종료 코드를 바꾸지 않는다. 2026-12-16 카드 k77 이 `docs/04-improvement-plan.md` 6절 H2 로 종료 이유 · 종료 코드를 정했고, 카드 k80 이 6절 H4 로 `usage` 보고를, 카드 k78 이 6절 H1 로 세션 소켓 이벤트와 `ask --output-format stream-json` 을, 카드 k79 가 6절 H3 으로 카드의 세션 소켓(8절)을 더했다.

## 1. `finish_reason`

`ask` 가 작업 하나를 끝낸 이유다. 값은 카드의 `exitReason` 과 같은 낱말을 쓰고, 카드에 없는 두 가지(`interrupted` · `denied`)를 더했다. 판정은 `src/engine-runner.mjs` 의 `finishReason` 한 곳에서 하고, 카드의 `finalState`(`src/card.mjs`)도 같은 함수를 쓴다.

| `finish_reason` | 언제 | `stopReason` | 카드의 `state` · `exitReason` |
|---|---|---|---|
| `finished` | 모델이 턴을 끝냈고 거부된 도구 호출이 없다 | `end_turn` | `done` · `finished` |
| `denied` | 모델이 턴을 끝냈고, 그 턴에서 경로 검사 hook 또는 사용자가 도구 호출을 1번 이상 거부했다(`denials` 가 1 이상) | `end_turn` | `done` · `finished` |
| `budget` | `--max-budget-usd` 를 넘었다 | `budget_exceeded` | `blocked` · `budget` |
| `turns` | `--max-turns` 에 이르렀다 | `max_turns` | `blocked` · `turns` |
| `interrupted` | SIGINT 또는 SIGTERM 으로 멈췄다. 세션 소켓의 `session.interrupt` · `session.replace` 로 멈춘 턴도 이 값이다 | `interrupted` · `replaced` | `failed` · `error` |
| `rate_limited` | Claude Code 가 재시도한 뒤에도 API 가 429 로 거절했다(SDK 의 `error` 가 `rate_limit`) | `error` | `failed` · `rate_limited` |
| `error` | 그 밖의 실패: API 오류, query 가 결과 없이 끝남, API 키 없음 | `error` | `failed` · `error` |

카드의 `exitReason` 에는 `interrupted` · `denied` 가 없다. uk 가 그 필드를 읽으므로 카드는 두 값을 위 표의 오른쪽 열로 바꿔 적는다. 카드의 상태 파일 · `cards --json` 의 필드와 종료 코드는 k77 전과 같다.

## 2. `ask` 의 종료 코드

| 종료 코드 | `finish_reason` | stdout | stderr |
|---|---|---|---|
| 0 | `finished` | 답 | 요약 줄 |
| 1 | `error` | 없음 | 오류 메시지 |
| 2 | 사용법 오류(작업을 시작하기 전): prompt 없음, 모르는 옵션, 옵션 값 오류 | 없음 | 오류 메시지 |
| 3 | `budget` | `Stopped: task budget limit ($<상한>) exceeded.` | 요약 줄 |
| 4 | `turns` | `Stopped: reached max_turns limit (<n>).` | 요약 줄 |
| 5 | `rate_limited` | 없음 | 오류 메시지 |
| 6 | `denied` | 답 | 요약 줄 |
| 130 | `interrupted` | `Stopped: interrupted.` | 요약 줄 |

- 요약 줄은 `[claude-peer] turns=<n> stop=<stopReason> cost=$<비용> finish=<finish_reason> denials=<n> cache=<비율>` 이다. `cache` 는 **그 턴**의 `cache_hit_ratio` 를 소수 첫째 자리 백분율로 나타낸 값(예: `90.0%`)이고, 분모가 0 이면 `-` 다. 백그라운드 알림 턴의 요약 줄(`[claude-peer] background ...`)도 그 알림 턴의 `cache=<비율>` 을 붙인다(실행 전체 비율은 `--json` 의 `usage_total.cache_hit_ratio`). 카드 worker 의 종료 요약 줄(`[claude-peer card] ...`)은 카드 전체 누계의 `cache=<비율>` 을 붙인다.
- `--json` 이면 stdout 은 결과 객체 하나이고 `finish_reason` · `denials`(그 턴에서 거부된 도구 호출 수) · `usage_total`(실행 전체의 토큰 누계와 `cache_hit_ratio`, 5절)를 갖는다. 기존 `usage`(그 턴의 값, `turns` 포함)와 `background[]` 안의 `usage` 는 바뀌지 않는다. 종료 코드는 `--json` 이 없을 때와 같다. 1 · 5 에서는 지금처럼 stdout 에 아무것도 내지 않는다.
- SIGINT · SIGTERM 을 받으면 진행 중인 턴을 멈추고 종료 코드 130 으로 끝난다. 턴이 아직 시작되지 않았으면 query 를 닫는다. 두 번째 신호를 받으면 기다리지 않고 130 으로 끝난다. 작업의 턴이 끝난 뒤 백그라운드 명령이나 그 알림 턴을 기다리는 동안 받은 신호도 첫 번째에 130 · `finish_reason` `interrupted` 로 끝난다(k85 전에는 기다리는 동안은 종료 코드 0, 알림 턴이 도는 동안은 그 턴의 응답이 끝날 때까지 끝나지 않았다). 알림 턴 중에는 `claude` 자식의 입력이 이미 닫혀 있어 SDK 의 interrupt 요청이 전달되지 않으므로 `claude` 자식을 바로 멈춘다(`src/engine.mjs` `openEngineQuery` 의 `interrupt()`).
- 130 은 SIGINT 의 셸 관례(128 + 2)이고 `serve` 가 SIGINT 에서 쓰는 값과 같다. 3 ~ 6 은 이 표에서만 쓰는 값이다.
- k77 전에는 `finished` · `denied` 가 0, 나머지가 1 이었고, SIGINT 는 처리하지 않아 프로세스가 신호로 끝났다.

## 3. 거부 수(`denials`)

`denials` 는 그 턴의 SDK result 의 `permission_denials` 개수다. 2026-12-16 SDK 0.3.349 로 잰 결과, 경로 검사 hook(PreToolUse)의 거부와 `canUseTool` 의 거부가 둘 다 이 목록에 들어갔고, 오래 사는 query 에서도 턴마다 따로 셌다(앞 턴의 거부가 다음 턴의 수에 더해지지 않았다). 거부 사유는 모델이 tool_result(`is_error: true`)로 받는다. 경로 검사 hook 의 사유는 Claude Code 가 앞에 `PreToolUse:<도구> hook error: ` 를 붙여 보낸다.

## 4. 묻기 모드(E3)

`tui` 의 세션만 켤 수 있다(`session.configure` 의 `ask: true`). `serve` · `card` · `ask` 는 묻기 모드를 쓰지 않으므로 위 표의 종료 이유가 사용자 응답을 기다리는 일로 늦어지지 않는다. 이벤트와 응답 메서드는 `README.md` 의 「Ask mode」 절에 있다.

## 5. 토큰 누계와 캐시 적중률(`usage`)

한 `card` 또는 한 `ask` 실행 안에서 일어난 모든 SDK `result` 메시지(`--between-turns` 의 후속 턴과 백그라운드 Bash 명령의 알림 턴 포함, k76)의 `usage` 를 턴마다 더한다. 계산은 `src/engine-runner.mjs` 의 `summarizeUsage` 한 곳에 두고, `EngineTaskRunner.getUsageSummary()` · 카드 상태 파일 · `cards --json`(`usage`) · `ask --json`(`usage_total`)이 모두 같은 함수를 쓴다.

### 필드

| 필드 | 뜻 |
|---|---|
| `input_tokens` | 캐시되지 않은 입력 토큰 누계 |
| `output_tokens` | 출력 토큰 누계 |
| `cache_read_input_tokens` | 프롬프트 캐시에서 읽은 입력 토큰 누계 |
| `cache_creation_input_tokens` | 프롬프트 캐시를 새로 쓰는 데 든 입력 토큰 누계 |
| `cache_hit_ratio` | 전체 입력 토큰 가운데 캐시에서 읽은 비율(`0` ~ `1`), 분모가 0 이면 `null` |

### `cache_hit_ratio` 식과 근거

```text
total_input = input_tokens + cache_read_input_tokens + cache_creation_input_tokens
cache_hit_ratio = total_input > 0 ? cache_read_input_tokens / total_input : null
```

Anthropic Messages API 의 프롬프트 캐싱 문서(Prompt caching · `usage` 필드 정의)에 따르면, 프롬프트 캐싱이 켜진 요청에서 `input_tokens` 는 전체 입력이 아니라 **마지막 캐시 breakpoint 뒤의 캐시되지 않은 입력 토큰**만 센다. 캐시에 새로 적힌 입력 토큰은 `cache_creation_input_tokens` 에, 기존 캐시에서 읽은 입력 토큰은 `cache_read_input_tokens` 에 따로 나뉘어 보고된다. 따라서 요청이 처리한 전체 입력 토큰은 세 필드의 합(`input_tokens + cache_read_input_tokens + cache_creation_input_tokens`)이며, 캐시 적중률은 그 합에 대한 `cache_read_input_tokens` 의 비율로 정의한다. 입력 토큰이 하나도 없는 경우(분모 0)에는 0 으로 나누지 않고 `null` 을 낸다.

### 출력 위치와 계약 유지

- **카드 상태 파일 · `cards --json`**: 기존 21개 필드(차례 · 값 · 종료 코드 포함)를 그대로 두고 끝에 `usage` 객체만 더한다. `usage` 가 없는 이전 버전의 상태 파일은 `cards --json` 에서 `usage: null` 로 낸다.
- **`ask --json`**: 기존 `usage`(그 턴의 값, `turns` 포함, 키 차례)와 `background[]` 안의 `usage` 를 그대로 두고, 실행 전체(백그라운드 알림 턴 포함)를 합친 같은 5필드 객체를 새 키 `usage_total` 로 더한다. 다른 키 · 값과 종료 코드는 그대로다.
- **`ask --output-format stream-json`**: `result` 이벤트의 `usage` 는 그 턴의 값이고 `ask --json` 의 `usage` 와 같은 뜻이다. `usage_total` 은 내지 않는다(7절).
- **사람이 읽는 요약 줄**: `ask` 본 턴 요약 줄과 백그라운드 알림 턴 요약 줄의 stderr 끝에 붙는 `cache=<비율>`(`formatCacheHitRatio`: 소수 첫째 자리 백분율 또는 `-`)은 각각 **그 줄의 턴** 값이다. 실행 전체의 캐시 적중률은 `--json` 의 `usage_total.cache_hit_ratio` 를 본다. 카드 worker 의 종료 요약 줄(`[claude-peer card] ...`)은 카드 전체 누계 `usage.cache_hit_ratio` 를 낸다.

## 6. 세션 소켓 이벤트

세션 소켓(`serve` · `tui` · `card` 의 `SessionHost`, `src/session.mjs`)은 이벤트 하나를 JSON-RPC 알림 `session.event` 하나로 보낸다(`params` 가 이벤트). 이벤트의 이름과 필드는 `src/events.mjs` 한 곳에 정의되어 있다. 내는 쪽은 `makeEvent` 로 만들고 읽는 쪽은 `EVENTS` 의 이름과 비교한다. `makeEvent` 는 아래 표의 필드만 남긴다. 2026-12-16 카드 k78 이 `docs/04-improvement-plan.md` 6절 H1 로 정했다.

- 모든 이벤트에 `protocol`(세션 소켓 프로토콜 판, 지금 `2`)과 `type` 이 있다. `session.snapshot` 의 결과에도 `protocol` 이 있다. 판 1 은 k76 전의 프로토콜이고(`protocol` 필드가 없다), 판 2 는 k76 · k77 이 더한 RPC(`session.steer` · `session.queue` · `session.replace` · `session.interrupt` · `session.permission`)와 이벤트(`turn.input` · `query.*` · `permission.*`), k78 의 `protocol` · `turn.end` 의 `finish_reason`, k90 의 `session.snapshot` 확장 필드(`kind` · `threadId` · `configurable` · `busy` · `activeThreads` · `createdAt` · `lastActivityAt` · `lastTurn`)와 목록 폴링용 매개변수 `{ summary: true }`(`recentEvents` · `lastTurn` 생략)를 갖는다. `lastTurn` 은 `{ threadId, origin, prompt, steers, text, tools: [{ id, name, target, state, isError }], running, finishReason, isError, error, startedAt, endedAt }` 모양이며 `src/turn-state.mjs` 에서 UTF-8 2 MiB(`text`), 도구 200개, 도구 `target` UTF-8 1 KiB 로 제한한다.
- `ts` 는 낸 시각이다. `src/engine-runner.mjs` 가 낸 것과 `result`(`resultEvent` 가 `Date.now()` 로 채운다)는 ms 수, `src/bridge.mjs` 가 낸 것은 ISO 8601 문자열이다.

| `type` | 필드 | 내는 곳 | 언제 |
|---|---|---|---|
| `turn.start` | `threadId` · `prompt` · `delivery` · `origin` | `src/engine-runner.mjs` `_runTask` · `_ensureLive`(`onTurnStart`) | 턴이 시작했다. `origin: "background"` 는 백그라운드로 옮긴 Bash 명령이 끝나 Claude Code 가 시작한 턴이다 |
| `turn.input` | `threadId` · `prompt` · `delivery` | `src/engine-runner.mjs` `_runTask` | steer 한 입력이 진행 중인 턴에 들어갔다 |
| `text.delta` | `threadId` · `turn` · `text` | `src/engine-runner.mjs` `createEventMapper` | 모델의 답 텍스트 조각. `turn` 은 그 query 안에서 모델 응답의 순번이다 |
| `tool.start` | `threadId` · `turn` · `id` · `name` · `input` | `src/engine-runner.mjs` `createEventMapper` | 도구 호출 |
| `tool.end` | `threadId` · `turn` · `id` · `name` · `isError` · `content` | `src/engine-runner.mjs` `createEventMapper` | 도구 결과 |
| `turn.end` | `threadId` · `origin` · `finish_reason` · `text` · `isError` · `denials` · `authFailed` · `apiError` · `turns` · `stopReason` · `usage` · `costUsd` · `totalCostUsd` · `sessionCostUsd` · `sessionId` · `transcriptPath` · `turnId` · `background` · `delivered` · `error` | `src/engine-runner.mjs` `_turnResult` · `_runTask`(API 키 없음) | 턴이 끝났다. `finish_reason` 은 1절의 값이다 |
| `permission.request` | `threadId` · `requestId` · `toolName` · `input` · `title` · `description` · `decisionReason` · `blockedPath` · `decisions` | `src/engine-runner.mjs` `_askPermission` | 묻기 모드의 도구 호출이 답을 기다린다(4절) |
| `permission.resolved` | `threadId` · `requestId` · `decision` | `src/engine-runner.mjs` `answerPermission` | 그 요청에 답했다 |
| `query.opened` | `threadId` · `resumed` | `src/engine-runner.mjs` `_ensureLive` | 스레드의 SDK query 를 열었다 |
| `query.closed` | `threadId` · `reason` · `idleSec` · `forThread` | `src/engine-runner.mjs` `_closeQuiet` · `_settle` · `_acquireQuery` · `_ensureLive` | query 를 닫았다. `reason` 은 `idle` · `max_queries` · `budget` · `settings` |
| `query.waiting` | `threadId` · `maxQueries` | `src/engine-runner.mjs` `_acquireQuery` | `--max-queries` 에 이르러 작업이 기다린다 |
| `config.updated` | `changed` · `settings` | `src/engine-runner.mjs` `updateSettings` | `session.configure` 로 설정이 바뀌었다 |
| `peer.inbound` | `from` · `senderHandle` · `threadId` · `hasContract` · `preview` | `src/bridge.mjs` `_processEnvelope` | peer 메시지를 받았다 |
| `peer.rejected` | `from` · `senderHandle` · `threadId` · `requestId` · `reason` | `src/bridge.mjs` `_rejectEnvelope` | `--accept-from` 에 없는 peer 의 메시지를 거절했다 |
| `result` | `threadId` · `origin` · `finish_reason` · `text` · `is_error` · `turns` · `denials` · `usage` · `cost_usd` · `session_id` | `bin/claude-peer.mjs` `runAsk` | `ask --output-format stream-json` 에만 있다(7절) |

읽는 곳: `src/chat-tui.mjs` `applyEvent`(대화 화면), `src/turn-state.mjs` `applyEventToTurn`(세션 목록의 peek · `claude-peer peek`), `src/bridge.mjs`(`config.updated` · 백그라운드 `turn.end`), `src/card.mjs`(`turn.end` 의 `sessionCostUsd`), `bin/claude-peer.mjs` `runAsk`.

## 7. `ask --output-format stream-json`

`--output-format` 은 `text`(기본) · `json`(`--json` 과 같다) · `stream-json` 이다. 다른 값과, `--json` 에 `json` 이 아닌 `--output-format` 을 함께 주는 것은 사용법 오류(종료 코드 2)다.

- stdout 은 한 줄에 이벤트 하나(JSON Lines)다. 이벤트는 6절의 정의를 쓰고 SDK 메시지를 그대로 내지 않는다.
- 턴의 이벤트(`turn.start` · `turn.input` · `text.delta` · `tool.start` · `tool.end` · `turn.end` · `permission.*`, `src/events.mjs` `TURN_EVENTS`)만 낸다. 세션의 이벤트(`query.*` · `config.updated` · `peer.*`)는 내지 않는다.
- `turn.end` 마다 바로 뒤에 그 턴의 `result` 를 낸다. 마지막 줄은 늘 `result` 다.
- 작업의 턴의 `result` 의 `finish_reason` 은 `ask` 가 끝나는 이유이고 종료 코드는 2절의 표대로다. 턴이 시작하기 전에 신호를 받아 query 를 닫았으면 `turn.end` 의 `finish_reason` 과 다를 수 있고, 그때 `result` 는 `interrupted` 다(종료 코드 130).
- 백그라운드로 옮긴 Bash 명령이 있으면 `ask` 는 그 명령이 끝나 Claude Code 가 도는 턴까지 기다린다(k76 결정 A). 그 턴은 `turn.start`(`origin: "background"`) ~ `turn.end` 와 `result`(`origin: "background"`)를 이어 내고, 마지막 줄은 그 턴의 `result` 다. 종료 코드는 작업의 턴의 `finish_reason` 으로 정한다.
- stderr 는 `text` 와 같다: 요약 줄, 또는 `error` · `rate_limited` 의 오류 메시지. 백그라운드 턴의 요약 줄은 내지 않는다(그 턴의 `result` 에 있다).
- API 키가 없으면(종료 코드 1) 작업을 시작하지 않으므로 stdout 에 아무것도 내지 않는다. 사용법 오류(종료 코드 2)도 같다. 두 번째 신호로 바로 끝나면(130) `result` 를 내지 못한다. 작업의 턴이 끝난 뒤 신호를 받아 알림 턴의 `result` 없이 끝나면(알림 턴이 `turn.end` 를 내기 전에 `claude` 자식을 멈춘 경우 포함) 마지막 줄에 `origin: "background"` · `finish_reason: "interrupted"` · `text: "Stopped: interrupted."` 인 `result` 를 한 줄 더 낸다.

`result` 의 필드:

| 필드 | 값 |
|---|---|
| `finish_reason` | 1절의 값 |
| `text` | 턴의 답, 한도로 멈췄으면 `Stopped: …` 문장, 실패했으면 `Error: …`. 턴 중에 SIGINT · SIGTERM 을 받아 멈췄으면 `Stopped: interrupted.`, 턴이 시작하기 전에 신호를 받아 query 를 닫았으면 `Error: the query ended without a result`(`finish_reason` 은 `interrupted`) |
| `is_error` | 턴이 실패 · 한도로 끝났으면 `true` |
| `turns` | 그 턴의 모델 호출 수(SDK result 의 `num_turns`) |
| `denials` | 그 턴에서 거부된 도구 호출 수(3절) |
| `usage` | 그 턴의 값: `turns` · `input_tokens` · `output_tokens` · `cache_creation_input_tokens` · `cache_read_input_tokens`. `ask --json` 의 `usage` · `background[].usage` 와 같은 뜻 · 모양이다. 실행 전체의 누계(`usage_total`)는 내지 않으므로 호출자가 `result` 줄의 `usage` 를 더한다 |
| `cost_usd` | 그 턴의 비용(USD) |
| `session_id` | SDK 세션 id |
| `threadId` · `origin` | `default`, 백그라운드 턴이면 `origin: "background"` |

## 8. 카드의 세션 소켓

2026-12-17 카드 k79 가 `docs/04-improvement-plan.md` 6절 H3 으로 정했고, 같은 날 검토 카드 k87 의 결과로 고쳤다. 카드 worker(`claude-peer card-worker`, `src/card.mjs` `runCardWorker`)는 `serve` · `tui` 와 같은 `SessionHost` 를 띄운다. 이벤트는 6절과 같고 `threadId` 는 `card` 다.

### 경로와 수명

- 소켓은 세션 폴더(`CLAUDE_PEER_SESSION_DIR`, 없으면 `/tmp/claude-peer-<uid>`)의 `<카드 sessionId>.sock` 이다. 세션 메타데이터 `<카드 sessionId>.json` 의 `name` 은 카드의 `--name` 이므로 `claude-peer attach <카드 이름 또는 카드 sessionId>` 로 붙는다. `claude-peer sessions` 에도 보인다.
- 카드 상태 파일에 `sockPath` 필드를 더했다. worker 가 소켓을 연 뒤 그 경로를 적는다. 카드가 끝날 때(`done` · `failed` · `blocked` · `stopped`) 소켓 · 메타데이터 · 이벤트 로그를 지운 뒤 마지막 상태와 함께 `null` 로 적는다. 그래서 상태가 마지막 값이면 소켓 파일은 없다.
- `claude-peer stop` 이 SIGTERM 에 끝나지 않은 worker 에 SIGKILL 을 보냈으면, `stop` 이 그 세션의 파일을 지우고 `sockPath` 를 `null` 로 적는다. 그 밖의 이유로 SIGKILL 된 worker 는 `sockPath` 를 남기고, 파일은 다음에 `SessionHost` 를 여는 프로세스가 지운다(pid 가 없는 메타데이터). 그 사이 `attach` 는 pid 가 없는 세션을 고르지 않으므로 `No active session matching` 으로 끝난다.
- 소켓을 열지 못하면 카드는 소켓 없이 지금처럼 돌고, worker 로그에 `[claude-peer card] <shortId> session socket not opened: <사유>` 를 적는다. 상태 파일에는 `sockPath` 키가 없다. 사유는 세 가지를 따로 낸다: 소켓 경로가 그 OS 의 unix 소켓 경로 한도(macOS 103 바이트, Linux 107 바이트)를 넘음(`CLAUDE_PEER_SESSION_DIR` 를 짧은 폴더로 주라는 문장을 붙인다), 살아 있는 다른 프로세스가 같은 session id 의 세션을 열고 있음(`already served by pid <n>`), 세션 폴더를 쓸 수 없음.
- `SessionHost` 는 파일 이름으로 쓸 수 없는 session id(`/` 가 들어 있거나 `.` 으로 시작함)를 거절한다.
- `cards --json` 은 바꾸지 않았다. 필드 22개의 차례 · 값이 k79 전과 같고 `sockPath` 는 내지 않는다. 세션 목록(P4)은 세션 폴더의 메타데이터를 읽는다.

### 입력

카드의 턴은 카드의 반복(`runCardWorker`)만 시작한다. 그래서 소켓의 입력은 스스로 턴을 시작하지 않는다.

| RPC | 카드 작업의 턴이 진행 중일 때 | 진행 중인 턴이 없을 때(between-turns 명령 · idle) |
|---|---|---|
| `session.steer` | 그 턴에 들어간다(`turn.input`). 답은 그 턴의 결과다(`delivered: "steered"`, 같은 `turnId`). 그 턴이 받지 않았으면 대기열의 맨 앞에 넣는다(아래 「턴이 받지 않은 steer」) | 대기열에 넣는다. idle 이면 기다림을 바로 끝낸다 |
| `session.queue` · `session.prompt` | 대기열에 넣는다 | 대기열에 넣는다. idle 이면 기다림을 바로 끝낸다 |
| `session.replace` | 거절(-32602). `session.interrupt` 뒤 `session.queue` 를 쓴다 | 거절 |
| `session.interrupt` | 진행 중인 턴을 멈춘다. 1절 `interrupted` 줄대로 카드는 `failed` · `error`, `detail` 은 `Stopped: interrupted.` | `{ interrupted: false }` |
| `session.configure` | 거절(-32601). 카드의 설정 · 한도는 `card` 의 인자로 정한다 | 거절 |

- 대기열의 입력은 지금 작업이 `done` 으로 끝나면 다음 작업으로 하나씩 돈다. between-turns 명령을 다시 돌리기 전에 돈다. `--between-turns` 가 없는 카드도 대기열이 빌 때까지 돈 뒤 끝난다. 그 RPC 의 답은 그 작업의 결과다.
- between-turns 명령이 출력 없이 0 으로 끝났을 때(idle)만 대기열의 입력이 다음 작업이 된다. 명령이 4 · 그 밖의 종료 코드 · 신호 · timeout 으로 끝났으면 대기열과 상관없이 skill-kanban 계약대로 카드를 끝낸다(4: `done` · `finished`, 그 밖: `failed` · `error`).
- 다음 작업을 시작하려는데 한도가 남지 않았으면, 그 작업이 대기열의 입력이면 그 RPC 는 `card session <shortId> is blocked: <turns|budget>`(-32000)으로 끝난다.
- 카드가 끝나기로 정해지면 그 순간부터 새 입력과 대기열에 남은 입력은 `card session <shortId> ended: <state>`(-32000)로 끝난다. query 를 닫는 동안(백그라운드 명령을 기다리는 동안 포함) 온 입력도 같다. 소켓은 이 오류 응답을 클라이언트에 쓴 뒤 닫는다(`SessionHost.stop` 이 각 연결을 `end()` 하고 1초까지 기다린다).
- 묻기 모드는 켜지지 않는다(4절). 카드의 엔진은 `askAllowed` 가 없다.
- 옛 TUI(`attach`)는 `/steer <문장>` · `/queue <문장>` · `/interrupt` 를 보낸다. Enter 는 `session.prompt` 다. 들어간 steer 는 `You (steer) > <문장>` 으로 그린다(`turn.input`).
- `attach` 머리 줄의 예산(`$<쓴 값>/$<한도>`)의 한도는 지금 작업의 남은 예산이다. 카드는 작업마다 남은 한도로 엔진 설정을 바꾸고(`config.updated`), 머리 줄은 그 값을 보인다. 카드 전체의 한도는 상태 파일의 `maxBudgetUsd` · `maxTurns` 다.

### 턴이 받지 않은 steer

Claude Code 는 steer 를 진행 중인 턴의 다음 모델 호출에 넣는다. 그 턴의 마지막 응답이 도착하는 중에 온 steer 는 넣을 다음 호출이 없어, 그대로 두면 같은 query 에서 따로 턴을 돈다. 그 턴은 query 를 연 작업의 `maxTurns` 를 새로 세므로 카드 전체 한도를 넘을 수 있다(k87 재현: `--max-turns 1` 에 API 요청 2번).

그래서 카드의 엔진은 `recallLateSteers` 로 연다(`src/engine.mjs` `openEngineQuery`). 턴의 결과가 그 턴에 보낸 steer 를 받았다고 하지 않으면, 엔진은 바로 `interrupt({ cancelQueued: true })` 를 보낸다. Claude Code 는 대기열의 그 입력을 버리고 응답의 `cancelled` 에 적는다. 이미 그 입력으로 턴을 시작했으면 그 턴을 멈춘다. 어느 쪽이든 그 steer 의 작업 결과는 `delivered: "recalled"` 이고, 카드는 그 문장을 대기열의 맨 앞에 넣어 다음 작업으로 돌린다. 그 RPC 의 답은 그 작업의 결과다.

### 턴 수 셈

카드의 `maxTurns` · `maxBudgetUsd` 는 그 카드의 모든 작업을 합친 한도이고, 작업마다 남은 값을 그 작업의 query 한도로 준다(k76).

- 턴에 들어간 steer 는 따로 세지 않는다. 그 입력이 부른 모델 호출은 그 작업의 결과 `turns`(SDK `num_turns`)에 들어가고, 그 작업의 남은 `maxTurns` 안에서 돈다.
- 대기열의 입력과 턴이 받지 않은 steer 는 다른 작업과 같다. 시작 전에 남은 한도를 보고, 다 썼으면 `blocked` 로 끝난다. 그 결과 `turns` 를 카드의 셈에 더한다.
- 작업이 끝나면 카드는 그 작업에 보낸 steer 가 모두 답을 받을 때까지(턴에 들어감 · 거둬들임 · 따로 돈 턴의 끝) 기다린 뒤 한도를 계산하고 끝낼지 정한다. 엔진의 interrupt 가 멈춘 턴의 `turns` · 비용도 카드의 셈에 더한다.
- Claude Code 가 `cancel_queued` 를 모르는 판이라 steer 가 따로 턴을 돌았으면(`delivered: "started"`) 그 턴의 `turns` 와 비용을 카드의 셈에 더한다. 그 턴이 `done` 이 아닌 상태로 끝났으면(오류 · 한도) 카드는 그 상태로 끝난다. 이 경우 그 턴 하나가 남은 `maxTurns` 를 넘을 수 있다.
- uk 계약(상태 파일 · `cards --json` 의 기존 필드와 값, `exitReason`, between-turns 명령의 종료 코드)은 바뀌지 않는다. 소켓으로 멈춘 턴은 SIGTERM 이 아니므로 `stopped` 가 아니라 1절 표의 `failed` · `error` 다.
