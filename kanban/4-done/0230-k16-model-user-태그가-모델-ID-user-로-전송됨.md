---
id: 16
type: bug
title: model:user 태그가 모델 ID user 로 전송됨
priority: high
tags: [model:standard, effort:medium]
depends_on: [14]
collection: [13]
created_at: 2026-12-10T05:37:03Z
updated_at: 2026-12-10T06:01:56Z
completed_at: 2026-12-10T06:01:56Z
status_history: [2026-12-10T05:37:03Z to-do, 2026-12-10T05:54:07Z in-progress, 2026-12-10T05:55:39Z in-review, 2026-12-10T06:00:09Z in-progress, 2026-12-10T06:01:08Z in-review, 2026-12-10T06:01:56Z done]
session: 23384cdf-617b-4156-9b00-566327be9c61
session_started_at: 2026-12-10T06:00:09Z
---

## 목표

칸반 카드 태그 `model:user` 가 모델 ID `user` 로 API 에 보내지는 결함을 고친다.

`src/config.mjs` 의 `resolveKanbanCardProfile` 은 `profiles?.models?.[profile]?.agent || profiles?.models?.[profile]?.cli || profile` 로 모델을 정한다. `.uhd-kanban/profiles.json` 의 `user` 는 `agent: null, cli: null` 이라 결과가 `'user'` 가 된다. 프로필이 `profiles.json` 에 있고 `agent` · `cli` 가 모두 `null` 이면 `model` 을 `null` 로 돌려준다. 그러면 `loadConfig` 가 다음 순위(env · .env · user config · 기본값)를 쓰고, `src/bridge.mjs` 의 `[kanban:k..]` 처리도 지금 모델을 그대로 쓴다. `profiles.json` 에 없는 프로필 이름은 지금처럼 그 이름을 모델 값으로 쓴다.

## 범위

`src/config.mjs` 만.

## 끝난 판정 (실제 실행)

임시 디렉터리에 `kanban/1-to-do/0010-k1-x.md`(tags `[model:user]`) · `0020-k2-y.md`(tags `[model:fast, effort:low]`)와 저장소의 `.uhd-kanban/profiles.json` 사본을 두고 `node -e` 로 확인한다.
1. `loadConfig({ cwd, kanbanCard: 'k1', env: {} , dotEnv: {}, userConfig: {} })` 의 `model` 이 `claude-sonnet-5-5`(기본값)이다.
2. `k2` 는 `claude-haiku-5-5` · effort `low` 다.
3. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 사용자가 요청하지 않았다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 아래 「범위」 밖의 파일은 고치지 않는다.
- `test/*.test.mjs` 에 새 시험을 더하지 않는다. 확인은 실제 실행(`node -e` 스크립트 · CLI 실행)으로 하고, 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. 기존 시험이 바뀐 동작 때문에 실패하면 그 시험의 기대값만 고친다. 끝날 때 `npm test` 가 종료 코드 0 이어야 한다.
- 코드 스타일은 지금 파일의 스타일(세미콜론 · `===`)을 따른다. 전역 스타일 규칙을 이 저장소에 적용할지는 아직 정하지 않았다.
- `[result]` 에는 바꾼 파일과 함수, 실행한 확인 명령과 그 출력 요지를 적는다.

## Comments

### c1 [assign] from=main to=k16 at=2026-12-10T05:54:07Z

claude --bg 로 시작했다. session=a5016bdb-59aa-4e16-bb81-03dfe5a345e5 model=sonnet(model:standard) effort=medium

### c2 [result] from=k16 to=main at=2026-12-10T05:55:39Z

적용 필요: 수정이 아직 공유 작업 트리에 없다(bg 세션 격리가 공유 트리 편집을 거부함). 프로젝트 루트에서 `git apply .claude/worktrees/k16-model-user-tag/k16-config.patch` 를 실행하면 src/config.mjs 에 반영된다. 커밋은 하지 않았다.
바꾼 것: src/config.mjs resolveKanbanCardProfile. profiles.json 에 있는 프로필의 agent·cli 가 모두 비면 model=null, 없는 프로필 이름은 지금처럼 모델 값.
확인(worktree 에 공유 트리의 미커밋 파일을 복사한 상태, 2026-12-09): `node /Users/uhd/.claude/jobs/a5016bdb/tmp/check.mjs` 수정 전 AssertionError('user' != 'claude-sonnet-5-5') · 수정 후 OK: k1=claude-sonnet-5-5(card.model null), k1+env opus=claude-opus-5-5, k2=claude-haiku-5-5 low, 목록에 없는 claude-custom-1 은 그대로. `npm test` pass 34 fail 0 종료 코드 0.
bridge.mjs 는 고치지 않았다: card model 이 null 이면 기존 `if (cardProfile?.model)` 이 turnModel=null 을 유지한다(코드 읽기로 확인, bridge 실행은 하지 않음).

### c3 [user-decision] from=main to=k16 at=2026-12-10T06:00:06Z

c2 결정: 사용자 결정(2026-12-09): 카드 세션은 worktree 에서 만든 patch 를 공유 작업 트리에 Bash 의 git apply 로 적용해도 된다(격리 guard 에 대한 사용자 허용). 조건: (1) 적용 전 대상 파일이 그 patch 의 기준 사본과 같은지 확인한다(git apply --check 통과, 다른 카드가 같은 자리를 고쳤으면 멈추고 [question]). (2) 적용 뒤 공유 트리에서 끝난 판정의 확인과 npm test 를 다시 돌린다. (3) worktree 는 미커밋 변경을 git checkout -- 으로 되돌린 뒤 git worktree remove(--force 없이) · git branch -d 로 지운다. 잠긴(locked) worktree 는 git worktree unlock 뒤 지운다. --force 가 필요하면 지우지 말고 출력을 적는다.

### c4 [assign] from=main to=k16 at=2026-12-10T06:00:09Z

recover 로 이어 갔다(state done, --force). claude --bg --resume a5016bdb-59aa-4e16-bb81-03dfe5a345e5 → session=23384cdf-617b-4156-9b00-566327be9c61

### c5 [result] from=k16 to=main at=2026-12-10T06:01:08Z

c3 결정대로 공유 작업 트리에 적용 완료(2026-12-09). c2 의 「적용 필요」는 해소됐다. 커밋은 하지 않았다.
바꾼 것: src/config.mjs resolveKanbanCardProfile. profiles.json 에 있는 프로필의 agent·cli 가 모두 비면 model=null, 없는 프로필 이름은 지금처럼 모델 값.
적용: 대상 파일이 기준 사본과 같음을 diff 로 확인 → git apply --check 통과 → git apply.
공유 트리에서 재확인: node /Users/uhd/.claude/jobs/a5016bdb/tmp/check.mjs <프로젝트 루트> → OK(k1=claude-sonnet-5-5, card.model null, k1+env opus=claude-opus-5-5, k2=claude-haiku-5-5 low, claude-custom-1 그대로), npm test pass 34 fail 0 종료 코드 0. 수정 전에는 같은 스크립트가 AssertionError('user' != 'claude-sonnet-5-5')로 실패했다.
정리: worktree k16-model-user-tag 는 git checkout -- 후 unlock · worktree remove(--force 없음), 브랜치 worktree-k16-model-user-tag 는 branch -d 로 지웠다.
