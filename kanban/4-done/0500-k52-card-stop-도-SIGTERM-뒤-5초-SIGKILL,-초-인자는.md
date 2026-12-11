---
id: 52
type: task
title: "card: stop 도 SIGTERM 뒤 5초 SIGKILL, 초 인자는 1~2147483 정수만(계약 2)"
priority: high
tags: [model:standard, effort:medium]
depends_on: [51]
collection: [27]
created_at: 2026-12-11T05:26:47Z
updated_at: 2026-12-11T05:31:21Z
completed_at: 2026-12-11T05:31:21Z
status_history: [2026-12-11T05:26:47Z to-do, 2026-12-11T05:26:49Z in-progress, 2026-12-11T05:30:20Z in-review, 2026-12-11T05:31:21Z done]
session: af7d59a7-37e3-404b-8089-4a8ed1bef052
session_started_at: 2026-12-11T05:26:49Z
---

## 목표

k51 이 계약 밖에서 정한 처리 두 가지를 계약 2 에 맞춰 바꾼다. 2026-12-10 peer-bridge 세션 「프로젝트 구조」가 정해 전달했고, pbridge card 도 같게 한다.

1. **`stop` 도 시간 초과와 같은 단계로 끝낸다.** 지금은 between-turns 명령이 도는 중에 `stop` 이 오면 명령 그룹에 SIGTERM 만 전달한다. 그래서 SIGTERM 을 무시하는 명령이 남는다. 바꾼 뒤: SIGTERM 을 전달하고, 5초 뒤에도 그룹에 프로세스가 남아 있으면 SIGKILL 을 보낸다. 그 뒤 상태를 `stopped` 로 쓴다. 시간 초과 유예 중에 `stop` 이 오면 SIGKILL 을 바로 보내는 지금 처리는 그대로 둔다.
2. **너무 큰 초 값은 줄이지 않고 거절한다.** `--between-turns-timeout` · `--idle-poll` · `--idle-timeout` 이 양의 정수 초가 아니거나 2147483 을 넘으면 종료 코드 2 와 `--<이름> must be an integer from 1 to 2147483 seconds` 형식의 stderr 메시지로 끝낸다. 지금 2^31-1 ms 로 줄이는 코드는 지운다. 소수(`1.5`)와 0 · 음수도 거절한다.

그대로 두는 것: 명령이 SIGTERM 에 끝나도 그룹에 남은 프로세스가 있으면 5초 뒤 SIGKILL, 그룹 밖 프로세스가 파이프를 쥐면 1초 뒤 닫기.

## 범위

`src/card.mjs`(worker 의 시그널 처리 · `runBetweenTurns`), `bin/claude-peer.mjs`(세 인자 검사 · `--help`), `README.md` 영어 · 한국어 「Between turns / 턴 사이 명령」 절(한계: worker 자체가 SIGKILL 되면 명령이 남는다), `test/card-between-turns.test.mjs`.

`claude-peer stop` 이 상태가 `stopped` 가 될 때까지 기다리는 시간(`stopCard`)이 5초 유예보다 길어야 한다. 짧으면 늘리고 그 값을 `[result]` 에 적는다.

## 하지 않을 것

다른 저장소 파일을 고치지 않는다. 사용자 broker 를 쓰지 않는다. 실제 API 를 부르지 않는다(모의 API).

## 끝난 판정

1. SIGTERM 을 무시하는 between-turns 명령이 도는 중에 `claude-peer stop` → 종료 코드 0, state `stopped`, 명령과 그 자식 프로세스가 `ps -p` 로 남지 않는다. 걸린 시간(5초 남짓)을 적는다.
2. SIGTERM 에 바로 끝나는 명령은 5초를 기다리지 않고 `stopped` 가 된다.
3. 세 인자 각각 `0` · `-1` · `1.5` · `abc` · `2147484` → 종료 코드 2, 메시지 형식. `2147483` 은 받는다.
4. `grep -n "2147483647\|0x7fffffff\|2 \*\* 31" src/*.mjs bin/*.mjs` 로 줄이는 코드가 남지 않았음을 보인다(남는 줄은 이유를 적는다).
5. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 참고

k51 · k50 카드(`kanban/4-done/`).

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

### c1 [assign] from=main to=k52 at=2026-12-11T05:26:49Z

claude --bg 로 시작했다. session=af7d59a7-37e3-404b-8089-4a8ed1bef052 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k52 to=main at=2026-12-11T05:27:38Z

코드 확인을 마쳤다(src/card.mjs 의 시그널 handler · runBetweenTurns, bin 의 parsePositiveSecondsFlag, README 두 절, 기존 시험). 수정 전 사본은 $CLAUDE_JOB_DIR/tmp/base. 다음: 구현 · 시험 · README.

### c3 [result] from=k52 to=main at=2026-12-11T05:30:20Z

구현을 마쳤다. 커밋 · push 는 하지 않았고 공유 작업 트리에서 직접 고쳤다(worktree 없음). 바꾼 파일: src/card.mjs, bin/claude-peer.mjs, README.md(영어 · 한국어), test/card-between-turns.test.mjs.
· stop: worker 의 시그널 handler 가 명령 그룹에 받은 시그널을 보내고, 5초 뒤에도 남아 있으면 SIGKILL, 그 다음 stopped 를 쓴다. 시간 초과 유예 중의 stop 은 SIGKILL 즉시(그대로). SIGINT · SIGHUP 도 같은 단계. 유예 중 두 번째 시그널은 무시한다. 명령이 SIGTERM 에 끝난 결과가 state 를 failed 로 덮지 않게 main loop 를 멈춘다.
· stopCard 대기 STOP_WAIT_MS 는 10초라 5초 유예보다 길어 바꾸지 않았다.
· 초 인자: /^[0-9]+$/ 에 맞고 1~2147483 만 받는다('1e3' · '1.0' 도 거절). MAX_TIMER_MS 를 지웠고 grep '2147483647|0x7fffffff|2 ** 31' src bin 은 0줄(grep 종료 코드 1).
· 판정 1: SIGTERM 을 무시하는 명령 + 자식 → claude-peer stop 종료 코드 0, 5288 ms, state stopped, stop 뒤 ps -p 출력 없음(종료 코드 1, 전에는 2줄). 판정 2: SIGTERM 에 끝나는 명령은 4초 미만(시험). 판정 3: 세 인자 × 0 · -1 · 1.5 · abc · 2147484 → 종료 코드 2 + 메시지, 2147483 은 받는다(시험).
· 깨 보기: handler 의 await 를 빼면 stop 시험 5개 중 2개가 실패(252 ms 에 끝남, 자식 pid 남음). 되돌렸다(cmp 일치).
· npm test 종료 코드 0(55/55). 모의 API 만 썼고 비용 $0.
· 한계: worker 자체가 SIGKILL 되면 명령이 남는다(README 에 적음).
