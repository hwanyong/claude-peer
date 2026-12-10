---
id: 31
type: bug
title: 스트리밍에서 max_tokens 로 끊긴 tool_use 가 예외가 됨
priority: medium
tags: [model:standard, effort:medium]
depends_on: []
collection: [13]
created_at: 2026-12-10T05:51:27Z
updated_at: 2026-12-10T05:58:19Z
completed_at: 2026-12-10T05:58:19Z
status_history: [2026-12-10T05:51:27Z to-do, 2026-12-10T05:56:22Z in-progress, 2026-12-10T05:58:05Z in-review, 2026-12-10T05:58:19Z done]
session: 18633757-b16e-4d16-850a-f11f174ec25b
session_started_at: 2026-12-10T05:56:22Z
---

## 목표

스트리밍 응답이 `max_tokens` 로 `tool_use` 블록 중간에 끊기면 작업이 예외로 끝나는 결함을 고친다. k26 c2 가 찾았다.

`src/anthropic.mjs` 의 `parseAnthropicSse` 는 스트림이 끝났을 때 닫히지 않은 `tool_use` 가 있으면 `AnthropicApiError('truncated_tool_use')` 를 던진다. `SessionHost` 가 늘 `agent.onEvent` 를 구독하므로 `serve` · `tui` 는 늘 스트리밍이라, 이 경우 작업이 실패한다. 비스트리밍 경로는 k26 이 `src/agent.mjs` 의 `closeSkippedToolUses` 로 처리한다(끊긴 `tool_use` 에 오류 `tool_result` 와 마감 메시지를 붙인다).

고칠 것: `message_delta` 의 `stop_reason` 이 `max_tokens` 이면 닫히지 않은 `tool_use` 블록을 `input: {}` 로 닫아 메시지를 돌려준다. 그러면 `src/agent.mjs` 의 max_tokens 분기가 비스트리밍과 같게 처리한다. `stop_reason` 없이 스트림이 끊긴 경우(연결 끊김)는 지금처럼 예외를 던진다.

## 범위

`src/anthropic.mjs` 만.

## 끝난 판정 (실제 실행)

1. API 없이: SSE 본문을 돌려주는 가짜 `fetchImpl` 로 (a) `max_tokens` 로 끝나는 끊긴 `tool_use` 스트림은 메시지를 돌려주고 `stop_reason` 이 `max_tokens` 다. (b) `stop_reason` 없이 끊긴 스트림은 지금처럼 `truncated_tool_use` 예외다.
2. 같은 가짜 client 로 `ClaudePeerAgent`(`stream: true`)를 돌려 작업이 예외 없이 끝나고, 같은 스레드의 다음 요청에서 모든 `tool_use` 뒤에 짝 `tool_result` 가 있다.
3. 실측(선택, $0.01 이내): `claude-haiku-5-5`, `maxTokens: 64`, `stream: true` 로 k26 c2 의 실측을 다시 한다.
4. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고 diff 를 `git apply` 한다. 적용 전 대상 파일이 기준 사본과 같은지 확인한다. 끝난 뒤 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다. 이 저장소는 `core.precomposeunicode=false` 라 untracked 중복 문제는 없어졌다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다(`pbridged` 는 `PBRIDGE_HOME` 만 읽는다). 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다.

## Comments

### c1 [assign] from=main to=k31 at=2026-12-10T05:56:22Z

claude --bg 로 시작했다. session=18633757-b16e-4d16-850a-f11f174ec25b model=sonnet(model:standard) effort=medium

### c2 [result] from=k31 to=main at=2026-12-10T05:58:05Z

[result] 고쳤다. 커밋 · push 하지 않았고 src/anthropic.mjs 는 작업 트리에 있다.
- 변경: parseAnthropicSse 가 stop_reason=max_tokens 이면 닫히지 않은 tool_use 를 input {} 인 채 돌려준다(조건 1개와 주석 2줄). stop_reason 이 없거나 다른 값이면 지금처럼 truncated_tool_use 예외.
- 실측 SSE 원문(claude-haiku-5-5, maxTokens 64): 끊긴 tool_use 에는 content_block_stop 이 오지 않고 message_delta stop_reason=max_tokens 로 끝났다. 고치기 전 truncated_tool_use 예외, 고친 뒤 메시지 반환.
- API 없는 검사(가짜 fetchImpl, 5항목): 고치기 전 종료 코드 1, 고친 뒤 0. 사본에서 예외 조건을 false 로 깨면 (b) 두 항목이 FAIL.
- 실측 ClaudePeerAgent(stream:true) 같은 스레드 두 작업: 둘 다 예외 · 400 없이 stop=max_tokens 로 끝났다. API 합계 $0.001 미만.
- npm test 종료 코드 0 (34 pass).
- worktree k31-stream-truncated-tool-use 와 브랜치는 지웠다(--force 없이). 격리 상태에서 공유 트리 git 이 거부돼 ExitWorktree 뒤 git apply 했다.
