---
id: 51
type: task
title: card --between-turns-timeout(기본 120초, SIGTERM 뒤 5초 SIGKILL, 계약 2)
priority: high
tags: [model:standard, effort:medium]
depends_on: [50]
collection: [27]
created_at: 2026-12-11T05:21:28Z
updated_at: 2026-12-11T05:26:07Z
completed_at: 2026-12-11T05:26:07Z
status_history: [2026-12-11T05:21:28Z to-do, 2026-12-11T05:21:29Z in-progress, 2026-12-11T05:25:23Z in-review, 2026-12-11T05:26:07Z done]
session: 012894eb-e256-4c2b-a1e6-215290064741
session_started_at: 2026-12-11T05:21:29Z
---

## 목표

`claude-peer card` 에 `--between-turns-timeout <초>`(기본 120)를 더한다. 지금(k50)은 between-turns 명령에 시간 제한이 없어, 명령이 멈추면 세션이 working · busy 로 남고 `stop` 으로만 끝난다.

## 계약 (2026-12-10 peer-bridge 세션 「프로젝트 구조」가 계약 2 에 정해 전달. pbridge card 도 같게 한다)

- 명령 한 번의 실행 시간만 잰다. `--idle-poll` 사이의 대기는 이 제한에 들지 않는다.
- 넘으면 그 명령의 프로세스 그룹에 SIGTERM, 5초 뒤에도 살아 있으면 SIGKILL 을 보낸다. 그래서 명령은 자기 프로세스 그룹으로 띄운다(`detached: true`, 그룹 kill 은 `process.kill(-pid, sig)`). win32 에서는 프로세스 그룹 kill 이 없으므로 그 명령 프로세스에만 보내고 README 에 적는다.
- 세션은 state `failed` · exitReason `error` · detail `between_turns_timeout_<초>s: <stderr 첫 줄>` 로 끝난다. stderr 첫 줄이 비면 `between_turns_timeout_<초>s` 만 적는다(콜론 없음). 재시도는 없다.
- 기존 detail `between_turns_exit_<코드|시그널 이름|ENOENT>: <stderr 첫 줄>` 도 stderr 첫 줄이 비면 콜론 없이 `between_turns_exit_<…>` 만 적는다. 지금 동작이 다르면 맞춘다(두 detail 이 같은 규칙).
- 값이 양수가 아니면 종료 코드 2(다른 초 인자와 같은 검사). 상태 파일에 다른 between-turns 값과 함께 적고, `--resume` 은 물려받지 않는다.
- `node --help`(26.10.0)에 이 이름이 없다(peer-bridge 세션이 확인).

## 범위

`bin/claude-peer.mjs`(인자 · `--help`), `src/card.mjs`(`runBetweenTurns` 와 상태 파일), `README.md` 영어 · 한국어의 「Between turns / 턴 사이 명령」 절, `test/card-between-turns.test.mjs` 에 시험 추가.

## 하지 않을 것

다른 저장소 파일을 고치지 않는다. 사용자 broker 를 쓰지 않는다. 실제 API 를 부르지 않는다(모의 API).

## 끝난 판정

1. `--between-turns-timeout 1` 과 끝나지 않는 명령(예: stderr 에 `stuck` 을 쓰고 잠드는 node 스크립트) → 약 1초 뒤 failed · error · detail `between_turns_timeout_1s: stuck`. 그 명령의 프로세스가 남지 않는다(`ps` 로 pid 확인).
2. SIGTERM 을 무시하는 명령(`process.on('SIGTERM', () => {})`)도 약 6초 안에 SIGKILL 로 끝나고 detail 이 같다. 그 명령이 띄운 자식 프로세스도 남지 않는다.
3. stderr 가 빈 경우 두 detail 모두 콜론이 없다(timeout 하나, exit 1 하나).
4. idle 대기가 제한에 들지 않는다: `--between-turns-timeout 1 --idle-poll 2` 에서 빈 stdout 을 두 번 낸 뒤 stdout 을 내면 failed 가 아니다.
5. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 참고

k50(between-turns) · k49(`--env-json`) 카드(`kanban/4-done/`).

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

### c1 [assign] from=main to=k51 at=2026-12-11T05:21:29Z

claude --bg 로 시작했다. session=012894eb-e256-4c2b-a1e6-215290064741 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k51 to=main at=2026-12-11T05:22:40Z

계약·코드 확인, 기준 npm test 45/45. 다음: job tmp 사본에서 구현(card.mjs runBetweenTurns 타임아웃 + stop 신호 전달, CLI, README, 시험) → git apply

### c3 [result] from=k51 to=main at=2026-12-11T05:25:22Z

`card --between-turns-timeout <초>`(기본 120)를 추가했다. 공유 작업 트리에 적용했고 커밋하지 않았다. `npm test` 종료 코드 0, 51/51.
바꾼 파일 4개: bin/claude-peer.mjs · src/card.mjs · README.md(영어 · 한국어) · test/card-between-turns.test.mjs(시험 6개 추가, 거부 값 3개 추가).

끝난 판정(공유 트리 CLI 실행):
1. 끝나지 않는 명령: failed · error · `between_turns_timeout_1s: stuck`, 1289ms, `ps -p <pid>` 종료 코드 1(남지 않음).
2. SIGTERM 무시: 같은 detail, 6244ms, `ps -p` 종료 코드 1. 자식 프로세스가 남지 않는 것은 시험의 kill(pid,0)으로 확인.
3. stderr 가 비면 두 detail 모두 콜론 없음(시험). 4. idle 대기는 제한에 들지 않음(시험, timeout 1 · idle-poll 2).
5. 깨 보기 2가지: stop 신호 전달 줄 제거 → 해당 시험 실패(명령 · 자식이 ps 에 남음, 지웠다), SIGKILL 줄 제거 → 해당 시험 실패. 되돌림.

계약에 없어 정한 것 3가지:
- detached 로 띄운 명령은 worker 그룹 밖이라 `stop` 의 SIGTERM 을 받지 못한다. worker 가 받은 시그널을 명령 그룹에 전달한다. 시간 초과 뒤 5초 유예 중에 stop 이 오면 SIGKILL 을 바로 보낸다. SIGTERM 을 무시하는 명령은 (이전처럼) 시간 초과 전의 stop 에서 남을 수 있고, worker 를 SIGKILL 하면 명령이 남는다.
- 명령이 SIGTERM 에 끝나도 그룹에 남은 프로세스가 있으면 5초 뒤 SIGKILL. 그룹을 벗어난 프로세스가 stdout/stderr 를 쥐면 1초 뒤 파이프를 닫는다(멈춤 방지).
- 2^31-1 ms 를 넘는 값은 그 값으로 줄인다(setTimeout 이 바로 실행되는 것을 막음).
win32 는 실행해 보지 않았다(README 에 명령 프로세스에만 보낸다고 적었다). 실제 API 사용 $0.
