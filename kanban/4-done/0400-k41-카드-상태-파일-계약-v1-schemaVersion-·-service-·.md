---
id: 41
type: task
title: "카드 상태 파일 계약 v1: schemaVersion · service · serviceSessionId, exitReason 값 목록"
priority: high
tags: [model:standard, effort:medium]
depends_on: [40]
collection: [27]
created_at: 2026-12-11T04:14:56Z
updated_at: 2026-12-11T04:18:19Z
completed_at: 2026-12-11T04:18:19Z
status_history: [2026-12-11T04:14:56Z to-do, 2026-12-11T04:15:02Z in-progress, 2026-12-11T04:17:56Z in-review, 2026-12-11T04:18:19Z done]
session: a8a781b4-43b9-4459-92e9-39dd95f18756
session_started_at: 2026-12-11T04:15:01Z
---

## 목표

`claude-peer card` 의 상태 파일 `<sessionId>.json` 과 `cards --json` 항목을 실행기 상태 파일 계약 초안 v1 에 맞춘다. 계약의 원본 문서는 skill-kanban 이 갖고 아직 확정 전이다. 이 카드는 아래 초안을 구현하고, 문서가 확정되면 메인 세션이 차이를 새 카드로 낸다.

## 연동 원칙 (2026-12-10, 사용자 결정을 peer-bridge 세션 「프로젝트 구조」가 전달)

peer-bridge · uhd-kanban · claude-peer 는 각자 단독으로 동작하고, 연동은 CLI(`--json`)와 형식 버전이 있는 데이터 파일로만 한다. 남의 모듈 import · 남의 내부 파일 직접 읽기를 하지 않는다. 연동 대상이 없으면 명시적으로 실패한다.

## 초안 v1 (k35 필드에 더하는 것)

| 필드 | 값 |
|---|---|
| `schemaVersion` | `1` (수) |
| `executor` | `'claude-peer'` (지금도 있다. 그대로) |
| `service` | `'claude-peer'` |
| `serviceSessionId` | claude-peer 는 `sessionId` 와 같은 값 |

나머지 필드(sessionId · shortId · name · cwd · pid · state · status · startedAt · endedAt · exitReason · model · effort · transcriptPath · resumedFrom · costUsd)와 JSONL 줄 모양은 그대로 둔다. 지금 더 있는 필드(detail · maxBudgetUsd · maxTurns · baseUrl · ukPath · inboxLast)도 그대로 둔다.

`exitReason` 값은 `null | 'budget' | 'turns' | 'error' | 'stopped' | 'idle_timeout' | 'rate_limited'` 중 하나로 한다. 지금 코드와 다른 자리(`src/card.mjs` 의 `finalState` · `listCards`):

| 지금 | 바꿀 값 |
|---|---|
| `done` 의 `'end_turn'` 등 응답의 stop_reason | `null` |
| `failed` 의 `result.stopReason`(API 오류 종류) | API 가 429 로 끝났으면 `'rate_limited'`, 그 밖은 `'error'`. 원래 값은 `detail` 에 둔다 |
| `cards` 가 만드는 `'process_gone'` | `'error'`, `detail` 에 `process_gone` |

`idle_timeout` 은 claude-peer 가 idle 로 남지 않으므로(k36 c7 결정 A) 쓰지 않는다. 429 를 가려낼 수 있는지는 `src/anthropic.mjs` 의 오류 객체를 읽어 정하고, 가려낼 수 없으면 `'error'` 로 두고 `[result]` 에 적는다.

## 범위

`src/card.mjs`, `README.md` 의 상태 파일 필드 목록(영어 · 한국어). 429 판정에 오류 객체의 필드가 모자라면 `src/anthropic.mjs` 에서 그 필드를 내보내는 데까지만 고친다.

## 끝난 판정

1. 가짜 API(`--base-url` 로컬 서버)로 `card` 를 돌려 상태 파일에 `schemaVersion: 1` · `service` · `serviceSessionId` 가 있고, `done` 의 `exitReason` 이 `null` 이다. `cards --json --all` 항목에도 네 필드가 있다.
2. 가짜 API 가 429 를 주면 `failed` 와 `'rate_limited'`(또는 위 사정으로 `'error'`), 500 이면 `'error'` 이고 `detail` 에 원래 값이 있다. 예산 · 턴 상한 · stop 은 지금처럼 `budget` · `turns` · `stopped` 다. worker 를 `kill -9` 하면 `cards` 가 `failed` · `'error'` · `detail` process_gone 이다.
3. 일부러 깨 본 확인 한 번, 되돌린다.
4. `npm test` 종료 코드 0.

## 참고

k35 · k36 · k38 · k39 · k40 카드(`kanban/4-done/`).

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고, 사용자 허용(2026-12-09)에 따라 Bash 의 `git apply` 로 공유 작업 트리에 적용한다. 적용 전 `git apply --check` 가 통과하고 대상 파일이 기준 사본과 같은지 확인한다(다르면 멈추고 `[question]`). 적용 뒤 공유 트리에서 확인과 `npm test` 를 다시 돌린다. worktree 는 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. zero-dependency 를 지킨다(npm 패키지를 더하지 않는다).
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k41 at=2026-12-11T04:15:02Z

claude --bg 로 시작했다. session=a8a781b4-43b9-4459-92e9-39dd95f18756 model=sonnet(model:standard) effort=medium

### c2 [result] from=k41 to=main at=2026-12-11T04:17:55Z

상태 파일 계약 초안 v1 을 `src/card.mjs` 와 `README.md`(영어 · 한국어)에 적용했다. 끝난 판정 1~3 은 통과했고, 4(`npm test` 종료 코드 0)는 통과하지 못했다. 실패 1건은 이 카드 범위 밖의 peer-bridge 변경 때문이다. 커밋하지 않았다.

바꾼 것
- 상태 파일에 `schemaVersion: 1` · `service` · `serviceSessionId` 추가. `executor` 는 그대로.
- `done` 의 `exitReason` 은 `null`. 스레드 오류는 `rate_limited`(`err.status === 429` 또는 `rate_limit_error` 이벤트), 그 밖은 `error`. `detail` 은 `<errorType> (HTTP <status>): <message>` 꼴. `max_tokens` · `process_gone` 은 `error` + `detail`.
- 429 는 `AnthropicApiError` 의 `status` · `errorType` 으로 가려지므로 `src/anthropic.mjs` 는 고치지 않았다.
- 이 변경 전에 만든 상태 파일은 고치지 않는다. 그 항목에는 `schemaVersion` · `service` · `serviceSessionId` 가 없고 `exitReason` 이 옛 값이다.

확인(가짜 API 로컬 서버, 격리한 HOME · 카드 폴더, 공유 작업 트리에서 실행. 실제 API 비용 $0)
- ok → done · null / 429 → failed · rate_limited / 500 → failed · error · `api_error (HTTP 500): boom` / HTTP 200 스트림의 rate_limit_error → rate_limited / max_tokens → error · max_tokens
- --max-turns → blocked · turns / 예산 → blocked · budget / stop → stopped · stopped / kill -9 → failed · error · process_gone
- 모든 항목의 `cards --json --all` 에 네 필드가 있다.
- 일부러 깨 본 확인: `rateLimited = false` 로 바꾸면 429 두 항목이 `error` 로 나왔다. 되돌렸다.

`npm test`: 35개 중 34개 통과, 1개 실패(`test/tui-session.test.mjs:346` returns metadata.open_command for claude-peer peers). 이 테스트는 `../peer-bridge/src/tui/viewer.mjs` 를 직접 import 한다. 그 파일은 2026-12-10 21:17 에 수정됐고(커밋 전), 지금은 `metadata.open_command` 를 읽지 않는다. 그 테스트를 `--test-skip-pattern` 으로 빼면 34/34 통과, 종료 코드 0.

메인이 정할 것
- claude-peer 는 `open_command` 를 `metadata` 안에 등록한다(`src/bridge.mjs:300`). peer-bridge 작업 트리의 코드는 최상위 `open_command` 만 읽는다. peer-bridge 세션에 의도한 제거인지 확인하고 후속 카드를 낼 것을 권한다. 이 테스트의 직접 import 도 연동 원칙(2026-12-10)에 어긋난다.

worktree `k41-state-contract` 와 브랜치는 `--force` 없이 지웠다.
