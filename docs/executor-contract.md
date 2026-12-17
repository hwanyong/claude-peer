# claude-peer 실행 계약: `ask` 의 종료 이유 · 종료 코드 · `usage`

이 문서는 claude-peer 가 원본을 갖는 명령 계약을 적는다. 카드 세션의 상태 계약(실행기 상태 계약 1 v1: `cards --json` 의 기존 필드, `state` · `exitReason`, between-turns 명령의 종료 코드)의 원본은 skill-kanban 저장소의 `docs/executor-contract.md` 이고 이 문서는 기존 필드 · 값 · 종료 코드를 바꾸지 않는다. 2026-12-16 카드 k77 이 `docs/04-improvement-plan.md` 6절 H2 로 종료 이유 · 종료 코드를 정했고, 카드 k80 이 6절 H4 로 `usage` 보고를 더했다.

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
- SIGINT · SIGTERM 을 받으면 진행 중인 턴을 멈추고 종료 코드 130 으로 끝난다. 턴이 아직 시작되지 않았으면 query 를 닫는다. 두 번째 신호를 받으면 기다리지 않고 130 으로 끝난다.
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
- **사람이 읽는 요약 줄**: `ask` 본 턴 요약 줄과 백그라운드 알림 턴 요약 줄의 stderr 끝에 붙는 `cache=<비율>`(`formatCacheHitRatio`: 소수 첫째 자리 백분율 또는 `-`)은 각각 **그 줄의 턴** 값이다. 실행 전체의 캐시 적중률은 `--json` 의 `usage_total.cache_hit_ratio` 를 본다. 카드 worker 의 종료 요약 줄(`[claude-peer card] ...`)은 카드 전체 누계 `usage.cache_hit_ratio` 를 낸다.
