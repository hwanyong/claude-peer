---
id: 25
type: bug
title: 작업 끝 히스토리 압축·절단이 prompt cache 를 깸
priority: high
tags: [model:standard, effort:medium]
depends_on: []
collection: [13]
created_at: 2026-12-10T05:41:50Z
updated_at: 2026-12-10T05:45:46Z
completed_at: 2026-12-10T05:45:46Z
status_history: [2026-12-10T05:41:50Z to-do, 2026-12-10T05:42:02Z in-progress, 2026-12-10T05:44:57Z in-review, 2026-12-10T05:45:46Z done]
session: 1b82690b-a940-48a4-aaf7-e9999e6a68c5
session_started_at: 2026-12-10T05:42:02Z
---

## 목표

작업이 끝날 때 히스토리를 고쳐 써서 같은 스레드의 다음 작업에서 prompt cache 가 맞지 않는 결함을 고친다.

근거: k15 의 측정(`claude-haiku-5-5`, 4회 실행). 같은 스레드의 작업 2 첫 호출에서 `cache_read_input_tokens` 가 지금 코드는 1,284 ~ 1,289, 압축하지 않은 대조군은 12,065 ~ 12,070 이었다. 지금 코드는 첫 `tool_result`(메시지 index 2)부터 요청이 달라져 도구 정의 · system · 첫 user 메시지까지만 캐시에서 읽었다. 절단도 같다. `maxHistoryMessages` 에 이른 뒤에는 작업이 끝날 때마다 앞을 다시 잘라 **매 작업** 캐시를 읽지 못했다. 측정 스크립트: `/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/tmp.QwcgWaD8V9/measure.mjs`(같은 폴더의 `records-*.json`). 자세한 표는 k15 카드의 c3 코멘트에 있다.

고칠 것(`src/agent.mjs`):
1. 작업이 끝날 때의 `compactOldToolResults` 를 없앤다. 쓰는 곳이 없어지면 함수도 지운다. `tool_result` 크기는 넣을 때 `src/tools.mjs` 의 `truncateOutput`(8,000자)이 이미 제한한다.
2. `pruneThreadHistory(messages, maxMessages)` 는 길이가 `maxMessages` 이하면 받은 배열의 메시지를 그대로(같은 순서 · 같은 내용) 돌려준다. 넘으면 남길 메시지 수를 `Math.ceil(maxMessages / 2)` 정도로 잡고, 지금처럼 `tool_result` 가 아닌 user 메시지에서 시작하도록 시작 위치를 뒤로 옮긴다. 그러면 캐시를 깨는 작업이 상한에 이를 때마다 한 번으로 줄어든다.
3. 저장한 히스토리가 그 작업의 마지막 요청에 보낸 `messages` 와 앞부분이 같아야 한다. 상한 아래에서는 다음 작업의 요청이 앞 작업 마지막 요청의 `messages` 에 메시지를 덧붙인 것이어야 한다.

## 범위

`src/agent.mjs` 와, 압축 · 절단 동작을 기대하는 기존 시험(`test/agent.test.mjs` 등)의 기대값. `src/index.mjs` 의 `pruneThreadHistory` export 는 남긴다.

## 하지 않을 것

스레드 개수 상한(LRU)은 k23 이 한다. `this.threads.set` 을 메서드로 모으는 일도 k23 의 범위다. 이 카드는 `pruneThreadHistory` 와 그 호출만 고친다.

## 끝난 판정 (실제 실행)

1. API 없이: 가짜 client 가 받은 `messages` 를 기록하게 하고, 도구 호출이 있는 작업 두 개를 같은 스레드로 처리한다. 작업 2 첫 요청의 `messages` 앞부분이 작업 1 마지막 요청의 `messages` + 그 응답과 `JSON.stringify` 로 같다.
2. API 없이: `maxHistoryMessages: 8` 로 작업을 여러 개 처리할 때 앞이 잘리는 작업이 상한에 이를 때 한 번이고, 잘린 직후 길이가 약 절반이다.
3. 실측: k15 의 `measure.mjs` 시나리오 A 를 고친 코드로 한 번 돌려 작업 2 첫 호출의 `cache_read_input_tokens` 가 대조군 B 와 같은 범위(약 12,000)인지 본다. 스크립트가 지워졌으면 k15 c3 의 「조건」대로 다시 만든다. `claude-haiku-5-5`, 비용 상한 $0.05.
4. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 「범위」 밖의 파일은 고치지 않는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외로 정했다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다.
- `[result]` 에는 바꾼 함수, 실행한 확인 명령과 그 출력 요지를 적는다.

## Comments

### c1 [assign] from=main to=k25 at=2026-12-10T05:42:02Z

claude --bg 로 시작했다. session=1b82690b-a940-48a4-aaf7-e9999e6a68c5 model=sonnet(model:standard) effort=medium

### c2 [result] from=k25 to=main at=2026-12-10T05:44:56Z

완료. 커밋 · push 없음.
바꾼 것(src/agent.mjs): compactOldToolResults 삭제. pruneThreadHistory 는 maxMessages 이하면 받은 배열을 그대로 반환하고, 넘으면 Math.ceil(max/2) 개를 남기는 위치에서 시작해 tool_result 가 아닌 user 메시지까지 뒤로 옮긴다. 기존 시험 기대값은 바꿀 것이 없었고 src/index.mjs export 는 그대로다.

확인
1·2) 가짜 client 로 실제 ClaudePeerAgent 실행(/Users/uhd/.claude/jobs/1b82690b/tmp/verify.mjs): PASS prefix(task2 첫 요청 9개 = 작업1 마지막 요청+응답 8개 + 새 prompt), maxHistoryMessages 8 · 작업 10개에서 절단은 작업 5 · 8 뿐이고 직후 길이 4. 고치기 전 파일로 돌리면 FAIL prefix · 작업 5~10 매번 절단, 종료 코드 1.
3) measure.mjs 시나리오 A · B 각 1회(claude-haiku-5-5, $0.0046): 작업2 첫 호출 cache_read A=12065, 대조군 B=12066.
4) npm test 34/34, 종료 코드 0.

편집 방식: 편집 도구가 공유 checkout 편집을 막아 worktree .claude/worktrees/k25-prune-cache 에서 고치고, k14 c3 방식대로 diff 만 작업 트리에 git apply 했다(적용 전 src/agent.mjs 가 기준 사본과 같은 것을 확인).

메인 세션이 할 일: 그 worktree(브랜치 worktree-k25-prune-cache)가 남아 있다. git status 의 untracked 12개(kanban/4-done, NFC/NFD 이름 차이) 때문에 ExitWorktree 가 확인 없는 삭제를 거부했다. 12개 모두 git hash-object 값이 HEAD 에 있어 잃는 내용은 없다. 지워도 되면 git worktree remove --force .claude/worktrees/k25-prune-cache && git branch -d worktree-k25-prune-cache (--force 라 사용자 확인 필요).

범위 밖 발견: max_tokens 로 끊긴 응답의 tool_use 가 tool_result 없이 히스토리에 저장된다(src/agent.mjs 의 stop_reason != 'tool_use' 분기). 다음 작업 요청을 API 가 거부할 수 있다(코드로만 확인, 실행 안 함).
