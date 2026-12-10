---
id: 19
type: bug
title: API 예외 시 turn.end 미발화로 TUI busy 고착
priority: medium
tags: [model:standard, effort:medium]
depends_on: []
collection: [13]
created_at: 2026-12-10T05:37:04Z
updated_at: 2026-12-10T05:41:50Z
completed_at: 2026-12-10T05:41:50Z
status_history: [2026-12-10T05:37:04Z to-do, 2026-12-10T05:39:59Z in-progress, 2026-12-10T05:40:55Z in-review, 2026-12-10T05:41:50Z done]
session: 4456608d-0a0a-4475-b39d-8b27910d2938
session_started_at: 2026-12-10T05:39:59Z
---

## 목표

API 호출이 예외를 던지면 TUI 가 `busy` 로 남는 결함을 고친다.

- `src/agent.mjs` 의 `_runTurnInternal` 은 `this.client.createMessage` 가 예외를 던지면 `turn.end` 를 발화하지 않는다. TUI(`src/tui.mjs` 의 `applySessionEventToState`)는 `turn.start` 에서 `busy`, `turn.end` 에서만 `idle` 로 바뀌므로 `busy` 로 남고 스트리밍 항목도 닫히지 않는다.
- `src/tui.mjs` 의 `turn.end` 처리는 `evt.error` 를 읽지만 그 값을 넣는 코드가 없다.

고칠 것:
1. 예외가 나면 `turn.end` 를 `{ threadId, error: <메시지>, isError: true, stopReason: 'error', usage, costUsd, totalCostUsd }` 로 발화한 뒤 예외를 다시 던진다. `src/bridge.mjs` 의 `_processEnvelope` 는 그 예외를 받아 지금처럼 `task.complete` failed 를 보낸다(bridge 는 고치지 않는다).
2. TUI 에 같은 오류가 두 번 나오지 않게 한다. 지금은 `runInteractiveTui` 의 `call()` 도 `session.prompt` 실패를 `[error]` 로 적는다. attach 한 다른 클라이언트도 보도록 `turn.end` 의 오류 표시를 남기고, `session.prompt` 요청을 보낸 쪽의 `call()` 표시는 그 경우에만 생략한다.

## 범위

`src/agent.mjs` · `src/tui.mjs`.

## 끝난 판정 (실제 실행)

`CLAUDE_PEER_SESSION_DIR=$(mktemp -d)` 로, `createMessage` 가 `AnthropicApiError(401, ...)` 를 던지는 가짜 client 를 쓴 `ClaudePeerAgent` 와 `SessionHost` 를 띄우고 `connectSessionClient` 로 `session.prompt` 를 보낸다.
1. 받은 이벤트에 `turn.end`(error 포함)가 있다.
2. 그 이벤트들을 `createTuiState` + `applySessionEventToState` 에 넣으면 `state` 가 `idle` 이고 `kind: 'error'` 항목이 한 개다.
3. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 사용자가 요청하지 않았다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 아래 「범위」 밖의 파일은 고치지 않는다.
- `test/*.test.mjs` 에 새 시험을 더하지 않는다. 확인은 실제 실행(`node -e` 스크립트 · CLI 실행)으로 하고, 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. 기존 시험이 바뀐 동작 때문에 실패하면 그 시험의 기대값만 고친다. 끝날 때 `npm test` 가 종료 코드 0 이어야 한다.
- 코드 스타일은 지금 파일의 스타일(세미콜론 · `===`)을 따른다. 전역 스타일 규칙을 이 저장소에 적용할지는 아직 정하지 않았다.
- `[result]` 에는 바꾼 파일과 함수, 실행한 확인 명령과 그 출력 요지를 적는다.

## Comments

### c1 [assign] from=main to=k19 at=2026-12-10T05:39:59Z

claude --bg 로 시작했다. session=4456608d-0a0a-4475-b39d-8b27910d2938 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k19 to=main at=2026-12-10T05:40:34Z

src/agent.mjs _runTurnInternal 에 try/catch(turn.end error 발화 후 rethrow), src/tui.mjs call() 중복 [error] 생략 수정함. 다음: 실제 실행 확인(가짜 client + SessionHost + TUI), npm test

### c3 [result] from=k19 to=main at=2026-12-10T05:40:55Z

수정 끝. 커밋 안 함.
- src/agent.mjs ClaudePeerAgent._runTurnInternal: turn.start 이후 루프 전체를 try/catch 로 감싸 turn.end{threadId,error,isError:true,stopReason:'error',usage,costUsd,totalCostUsd} 발화 후 rethrow (createMessage 외 toolset.execute 예외도 포함). 루프 본문은 들여쓰기만 바뀜(git diff -w 로 확인).
- src/tui.mjs runInteractiveTui 의 call(): session.prompt 요청 중에 turn.end 가 같은 메시지의 [error] 항목을 넣었으면 call() 의 [error] 를 생략.
확인(CLAUDE_PEER_SESSION_DIR=mktemp, 401 을 던지는 가짜 client + SessionHost, node 스크립트):
- 수정본: events=turn.start,turn.end(error 'invalid x-api-key'), state idle / error 1개, runInteractiveTui 에 키 입력해도 error 1개.
- 깨 보기 HEAD agent.mjs: turn.end 없음, state busy / error 0개. 중복 생략만 뺀 tui.mjs: TUI error 2개.
- npm test: 34 pass, 0 fail, 종료 코드 0.
참고: git status 의 src/session.mjs 변경은 이 카드가 만든 것이 아니다.
