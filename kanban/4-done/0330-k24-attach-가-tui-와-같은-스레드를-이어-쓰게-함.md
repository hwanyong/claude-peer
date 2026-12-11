---
id: 24
type: task
title: attach 가 tui 와 같은 스레드를 이어 쓰게 함
priority: medium
tags: [model:standard, effort:medium]
depends_on: [19, 23]
collection: [13]
created_at: 2026-12-10T05:39:07Z
updated_at: 2026-12-11T04:00:36Z
completed_at: 2026-12-11T04:00:36Z
status_history: [2026-12-10T05:39:07Z to-do, 2026-12-11T03:58:46Z in-progress, 2026-12-11T04:00:17Z in-review, 2026-12-11T04:00:36Z done]
session: 6965de4c-b424-4ae8-a786-8a697f5659da
session_started_at: 2026-12-11T03:58:46Z
---

## 목표

`attach` 가 `tui` 와 같은 스레드를 이어 쓰게 한다. 사용자가 공유로 정했다.

지금은 `src/tui.mjs` 의 `runInteractiveTui` 가 `session.prompt` 에 `threadId: mode` 를 넘겨서, `tui` 는 스레드 `'tui'`, `attach` 는 스레드 `'attach'` 를 쓴다. 실행 중인 `tui` 세션에 `attach` 해서 입력하면 앞 대화를 이어 가지 않는다.

- `runInteractiveTui` 가 `mode` 와 무관하게 같은 스레드를 쓰게 한다. `src/session.mjs` 의 `session.prompt` 기본값이 `'tui'` 이므로 `threadId` 를 넘기지 않는 쪽으로 고치고, 스레드 이름은 `session.mjs` 한 곳에만 남긴다.
- `mode` 가 다른 용도로 쓰이지 않게 되면 `runInteractiveTui` 의 `mode` 매개변수와 `bin/claude-peer.mjs` 의 두 호출에서 넘기는 `mode` 도 지운다. 다른 용도가 있으면 남기고 `[result]` 에 적는다.

## 범위

`src/tui.mjs` · `bin/claude-peer.mjs`(`runInteractiveTui` 호출 두 곳만). `src/session.mjs` 는 읽기만 한다.

## 끝난 판정 (실제 실행)

`CLAUDE_PEER_SESSION_DIR=$(mktemp -d)` 로, 가짜 client 를 쓴 agent 와 `SessionHost` 를 띄운다. `connectSessionClient` 두 개로 TUI 와 attach 가 보내는 것과 같은 `session.prompt` 요청을 보내고, 두 번째 요청이 API 에 보낸 `messages` 에 첫 번째 요청의 대화가 들어 있는지 가짜 client 의 기록으로 확인한다. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 사용자가 요청하지 않았다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 아래 「범위」 밖의 파일은 고치지 않는다.
- 확인은 실제 실행(`node -e` 스크립트 · CLI 실행)으로 하고, 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. 기존 시험이 바뀐 동작 때문에 실패하면 그 시험의 기대값만 고친다. 끝날 때 `npm test` 가 종료 코드 0 이어야 한다.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외로 정했다(2026-12-09 사용자 결정). 지금 파일의 스타일(세미콜론 · `===`)을 따른다.
- `[result]` 에는 바꾼 파일과 함수, 실행한 확인 명령과 그 출력 요지를 적는다.

## Comments

### c1 [user-decision] from=main to=k24 at=2026-12-10T06:00:07Z

사용자 결정(2026-12-09): 카드 세션은 worktree 에서 만든 patch 를 공유 작업 트리에 Bash 의 git apply 로 적용해도 된다(격리 guard 에 대한 사용자 허용). 조건: (1) 적용 전 대상 파일이 그 patch 의 기준 사본과 같은지 확인한다(git apply --check 통과, 다른 카드가 같은 자리를 고쳤으면 멈추고 [question]). (2) 적용 뒤 공유 트리에서 끝난 판정의 확인과 npm test 를 다시 돌린다. (3) worktree 는 미커밋 변경을 git checkout -- 으로 되돌린 뒤 git worktree remove(--force 없이) · git branch -d 로 지운다. 잠긴(locked) worktree 는 git worktree unlock 뒤 지운다. --force 가 필요하면 지우지 말고 출력을 적는다.

### c2 [assign] from=main to=k24 at=2026-12-11T03:58:46Z

claude --bg 로 시작했다. session=6965de4c-b424-4ae8-a786-8a697f5659da model=sonnet(model:standard) effort=medium

### c3 [result] from=k24 to=main at=2026-12-11T04:00:17Z

attach 와 tui 가 같은 스레드를 씁니다. 바꾼 곳(커밋 안 함, 작업 트리에 둠): src/tui.mjs runInteractiveTui 의 mode 매개변수와 submit 의 threadId: mode 제거 · bin/claude-peer.mjs 의 두 호출에서 mode 제거. mode 의 다른 용도는 없었습니다. 스레드 이름 'tui' 는 src/session.mjs 의 session.prompt 기본값에만 있습니다.
확인: node check.mjs(가짜 client agent + SessionHost + connectSessionClient 두 개에 runInteractiveTui 를 붙여 PassThrough 로 입력). 적용 후 params=[{prompt},{prompt}], 두 번째 요청 messages 에 'first from tui' · 'reply-1' 포함, PASS exit 0. 적용 전 코드에서는 두 번째 messages 에 'second from attach' 만 있고 FAIL exit 1(깨 보기 확인). npm test: 35/35 pass, exit 0.
c1 절차: worktree patch 를 git apply 로 적용(적용 전 cmp 일치 · --check 통과), worktree k24-attach-thread 와 브랜치는 --force 없이 삭제. 적용은 ExitWorktree(keep) 뒤에 했습니다(격리 guard 가 worktree 안에서의 공유 트리 git 을 거부).
