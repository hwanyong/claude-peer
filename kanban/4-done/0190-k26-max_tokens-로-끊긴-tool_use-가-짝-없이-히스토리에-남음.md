---
id: 26
type: bug
title: max_tokens 로 끊긴 tool_use 가 짝 없이 히스토리에 남음
priority: high
tags: [model:standard, effort:medium]
depends_on: []
collection: [13]
created_at: 2026-12-10T05:45:47Z
updated_at: 2026-12-10T05:51:26Z
completed_at: 2026-12-10T05:51:26Z
status_history: [2026-12-10T05:45:47Z to-do, 2026-12-10T05:45:48Z in-progress, 2026-12-10T05:49:47Z in-review, 2026-12-10T05:51:26Z done]
session: d7280bb1-0b24-439e-98ef-d4101c50812c
session_started_at: 2026-12-10T05:45:48Z
---

## 목표

`max_tokens` 로 끊긴 응답의 `tool_use` 가 짝 `tool_result` 없이 스레드 히스토리에 저장되는 결함을 고친다. k25 가 코드로 찾았고 실행으로는 확인하지 않았다.

`src/agent.mjs` 의 `_runTurnInternal` 에서 `lastStopReason !== 'tool_use' || toolUses.length === 0` 분기는 `stop_reason` 이 `max_tokens` 이고 `content` 에 `tool_use` 블록이 있어도 그 assistant 메시지를 그대로 `this.threads` 에 저장한다. 같은 스레드의 다음 작업은 그 뒤에 user 텍스트를 붙여 보내므로, `tool_use` 바로 뒤에 `tool_result` 가 없어 API 가 400 으로 거부할 수 있다.

고칠 것: 그 경우 예산 초과 분기(같은 함수의 「Check budget again before executing tools」)와 같은 방식으로, 끊긴 `tool_use` 마다 `is_error: true` 인 `tool_result`(`Skipped: response truncated at max_tokens.`)를 담은 user 메시지와 assistant 마감 메시지를 붙인 뒤 저장한다. 반환값(`text` · `isError` · `stopReason`)은 지금과 같다. 두 분기가 같은 코드를 쓰면 함수 하나로 모은다.

## 범위

`src/agent.mjs` 만.

## 끝난 판정 (실제 실행)

1. API 없이: 가짜 client 가 첫 작업에서 `stop_reason: 'max_tokens'` 와 `tool_use` 블록을 돌려주게 한다. 같은 스레드의 둘째 작업 요청 `messages` 에서 모든 `tool_use` 바로 다음 user 메시지에 같은 id 의 `tool_result` 가 있다. 고치기 전 파일로는 이 검사가 실패하는 것을 확인한다.
2. 실측(선택, 비용 $0.01 이내): `claude-haiku-5-5` 에 `maxTokens: 64` 로 도구를 쓰게 하는 작업을 보내 끊긴 뒤, 같은 스레드로 다음 작업을 보내 400 이 나지 않는다. `max_tokens` 에서 `tool_use` 가 끊기도록 만들 수 없으면 1 만으로 끝내고 그렇게 적는다.
3. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 k25 처럼 worktree 에서 고치고 diff 를 `git apply` 한다. 적용 전 대상 파일이 기준 사본과 같은지 확인한다. 끝난 뒤 그 worktree 와 브랜치를 지우고, 지우지 못하면 이유를 `[result]` 에 적는다(`--force` 는 쓰지 않는다).
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외로 정했다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다.

## Comments

### c1 [assign] from=main to=k26 at=2026-12-10T05:45:48Z

claude --bg 로 시작했다. session=d7280bb1-0b24-439e-98ef-d4101c50812c model=sonnet(model:standard) effort=medium

### c2 [result] from=k26 to=main at=2026-12-10T05:49:46Z

[result] 고쳤다. 커밋 · push 하지 않았고 src/agent.mjs 는 작업 트리에 있다.
- 변경: closeSkippedToolUses 함수를 새로 두고 예산 초과 분기와 max_tokens 분기가 함께 쓴다. max_tokens + tool_use 면 is_error tool_result('Skipped: response truncated at max_tokens.') 와 assistant 마감 메시지(경고 문구)를 붙여 저장한다. 반환값은 그대로다.
- API 없는 검사(가짜 client, tool_use 2개): 고치기 전 종료 코드 1(UNPAIRED 2건), 고친 뒤 0.
- 실측 claude-haiku-5-5 maxTokens 64 비스트리밍: 고치기 전 다음 작업이 400(tool_use ids were found without tool_result blocks), 고친 뒤 400 없음. API 실행 합계 약 $0.001 미만.
- npm test 종료 코드 0 (34 pass).
- worktree k26-max-tokens-pairing 과 브랜치는 지웠다.
- 범위 밖 발견(고치지 않음): 스트리밍(stream=true)에서는 같은 끊김이 src/anthropic.mjs parseAnthropicSse 의 'Stream ended before tool_use block completed' 예외가 된다. 히스토리는 저장되지 않아 400 은 없지만 작업이 예외로 끝난다. 별도 카드를 권한다.
