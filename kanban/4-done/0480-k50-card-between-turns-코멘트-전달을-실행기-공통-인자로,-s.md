---
id: 50
type: task
title: "card --between-turns: 코멘트 전달을 실행기 공통 인자로, src/kanban.mjs 삭제"
priority: high
tags: [model:deep, effort:medium]
depends_on: [49]
collection: [27]
created_at: 2026-12-11T05:01:34Z
updated_at: 2026-12-11T05:20:37Z
completed_at: 2026-12-11T05:20:37Z
status_history: [2026-12-11T05:01:34Z to-do, 2026-12-11T05:09:02Z in-progress, 2026-12-11T05:20:11Z in-review, 2026-12-11T05:20:37Z done]
session: 73ab3dff-e53b-4034-bdbf-aa8b00783ddf
session_started_at: 2026-12-11T05:09:01Z
---

## 목표

`claude-peer card` 의 카드 코멘트 전달을 uk 전용 코드에서 실행기 공통 인자 `--between-turns '<JSON 배열 argv>'` 로 바꾼다. 그러면 claude-peer 는 uk 를 알 필요가 없다. 어떤 명령을 실행할지는 uk 가 정하고, uk 는 그 자리에 `uk inbox k<id> --turn` 을 넘긴다.

지금 코드는 연동 원칙(사용자 결정, 2026-12-10: 연동은 CLI · 형식 버전이 있는 데이터 파일로만, 남의 출력 형식 파싱 · 남의 경로 추측 금지)에 어긋난다. `src/kanban.mjs` 는 카드 프롬프트 본문에서 uk 경로를 찾고(`UK_IN_PROMPT`), `uk inbox` 의 텍스트 출력을 파싱하고(`INBOX_HEAD`), `run_command` 출력의 `SendMessage to=` 줄에 안내를 붙인다.

## 계약 (2026-12-10 peer-bridge 세션 「프로젝트 구조」가 전달. pbridge card 의 계약 2 와 같다. 상태 쪽 원본은 skill-kanban 의 docs/executor-contract.md 3절 · 6절이고 지금 커밋 전 worktree `/Users/uhd/LOCAL/01-01_Projects/skill-kanban/.claude/worktrees/multi-service/docs/executor-contract.md` 에 있다. 읽기만 한다)

- `--between-turns '<JSON 배열 argv>'`: 턴이 끝날 때마다(모델 응답이 도구 호출 없이 끝났을 때) 그 명령을 셸 없이 worker 와 같은 env, 카드의 cwd 로 실행한다.
  - 종료 코드 0, stdout 있음: 그 stdout 을 다음 user 턴으로 보내고 계속한다.
  - 종료 코드 0, 빈 stdout(공백만 포함): state `idle` · status `idle` 로 두고 `--idle-poll <초>`(기본 15) 뒤 다시 실행한다. 처음 idle 이 된 뒤 `--idle-timeout <초>`(기본 1800)이 지나면 state `done` · exitReason `idle_timeout`.
  - 종료 코드 4: state `done` · exitReason `finished`.
  - 그 밖의 종료 코드, 실행 파일 없음, 시그널로 끝남: state `failed` · exitReason `error` · detail `between_turns_exit_<코드>: <stderr 첫 줄>`(시그널이면 코드 자리에 시그널 이름). 다시 실행하지 않는다.
- `--between-turns` 가 없으면 지금처럼 첫 턴이 끝나면 `done` · `finished` 다.
- 인자가 JSON 배열이 아니거나, 비었거나, 문자열이 아닌 원소가 있으면 종료 코드 2. `--idle-poll` · `--idle-timeout` 이 양수가 아니면 종료 코드 2.
- 한도(`--max-budget-usd` · `--max-turns`)는 between-turns 로 이어진 턴까지 합쳐 센다. idle 대기는 세지 않는다.
- `--resume` 은 이전 세션의 between-turns 값을 물려받지 않는다. uk 가 띄울 때마다 준다.
- idle 대기 중에도 `claude-peer stop` 이 동작하고(stopped), `cards` 의 pid 확인(process_gone)도 같다.

## 범위

- `bin/claude-peer.mjs` `runCard`: 세 인자. `--help`.
- `src/card.mjs`: worker 의 턴 루프와 상태 기록(state `idle`, status `idle`). 상태 파일의 `ukPath` · `inboxLast` 필드와 `ukPathFromPrompt` 사용을 지운다. 파일 머리 주석의 「claude-peer does not write idle_timeout」 같은 설명을 고친다.
- `src/kanban.mjs` 를 지운다. 그 뒤 소비자가 없어지는 것도 지운다: `src/agent.mjs` 의 `beforeRequest` 옵션 · `appendUserBlocks`, `src/tools.mjs` 의 `onCommandResult`. 다른 소비자가 있으면 지우지 않고 `[result]` 에 적는다(전수는 `grep -rn` 대신 파일을 지정한 `grep -n` 으로, `src/*.mjs bin/*.mjs test/*.mjs`). 죽은 코드 0.
- `README.md` 영어 · 한국어의 card 절(코멘트 전달 설명을 between-turns 로).
- `test/`: 가짜 between-turns 명령(node 스크립트, 호출 횟수마다 다른 종료 코드 · stdout)과 모의 API 로 위 표의 다섯 행을 시험한다.

## 하지 않을 것

- 다른 저장소 파일을 고치지 않는다. 사용자 broker 를 쓰지 않는다. 실제 `uk` 를 between-turns 로 쓰는 시험은 하지 않는다(skill-kanban 의 `uk inbox --turn` 은 커밋 전이다).

## 끝난 판정

1. stdout 있음 → 다음 턴: 모의 API 가 받은 두 번째 요청의 마지막 user 메시지가 그 stdout 이다.
2. 빈 stdout 두 번 → 세 번째에 stdout: `cards --json --all` 이 그 사이 state `idle` · status `idle` 를 내고(`--idle-poll 1`), 그 뒤 다시 `working`.
3. `--idle-timeout 2 --idle-poll 1` 에서 계속 빈 stdout → `done` · `idle_timeout`.
4. 종료 코드 4 → `done` · `finished`. 종료 코드 1 + stderr `boom` → `failed` · `error` · detail `between_turns_exit_1: boom`, 그 뒤 명령이 다시 불리지 않는다. 없는 실행 파일 → `failed`.
5. idle 중 `claude-peer stop` → `stopped`.
6. `grep -n "kanban\|ukPath\|inboxLast\|beforeRequest\|onCommandResult\|SendMessage" src/*.mjs bin/*.mjs` 결과와 남은 줄의 이유.
7. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 알릴 것

skill-kanban 의 docs/executor-contract.md 3절에 「claude-peer 는 status 로 busy · null 만 쓰고 idle 로 남지 않는다」가 있다. 이 카드 뒤로 틀린 문장이 된다. `[result]` 에 적으면 메인 세션이 그쪽에 알린다.

## 참고

k35(card) · k36(코멘트 전달, 지우는 대상) · k41 · k43(상태 계약) · k49(`--env-file`, 같은 파일을 먼저 고친다) 카드.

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

### c1 [assign] from=main to=k50 at=2026-12-11T05:09:02Z

claude --bg 로 시작했다. session=73ab3dff-e53b-4034-bdbf-aa8b00783ddf model=opus(model:deep) effort=medium

### c2 [progress] from=k50 to=main at=2026-12-11T05:09:51Z

읽기 끝: src/card.mjs · src/kanban.mjs · src/agent.mjs(beforeRequest) · src/tools.mjs(onCommandResult) · bin runCard. 다음: worktree 에 공유 트리 사본을 기준으로 두고 between-turns 구현 · kanban.mjs 삭제 · 시험 작성.

### c3 [result] from=k50 to=main at=2026-12-11T05:20:11Z

k50 끝. 공유 작업 트리에 git apply 로 적용했다(커밋 · push 없음). 실제 API 비용 $0(모의 API 만 썼다).

바꾼 파일
- bin/claude-peer.mjs: card 에 --between-turns '<JSON 배열 argv>' · --idle-poll <초>(기본 15) · --idle-timeout <초>(기본 1800), --help. JSON 배열이 아니거나 비었거나 문자열 아닌 원소, 양수가 아닌 초는 종료 코드 2.
- src/card.mjs: runBetweenTurns(셸 없이 worker env · 카드 cwd 로 실행) 와 worker 턴 루프. 0+stdout → 다음 user 턴, 0+공백 → state/status idle 후 idle-poll 마다 재실행 · idle-timeout 이 지나면 done/idle_timeout, 4 → done/finished, 그 밖 · 시그널 · 시작 실패 → failed/error detail between_turns_exit_<코드|시그널|ENOENT>: <stderr 첫 줄>, 재실행 없음. --max-turns · --max-budget-usd 는 세션의 모든 작업 합계(remainingLimits, agent.updateSettings 로 남은 값만 준다). 상태 파일에 betweenTurns · idlePollSec · idleTimeoutSec, ukPath · inboxLast 삭제, --resume 은 이전 값을 물려받지 않는다. 머리 주석 고침.
- src/kanban.mjs 삭제. src/agent.mjs 의 beforeRequest · appendUserBlocks, src/tools.mjs 의 onCommandResult 삭제(다른 소비자 0: grep -n 로 src/*.mjs bin/*.mjs test/*.mjs 확인).
- README.md 영어 · 한국어 card 절: 「Comments with the uhd-kanban main session / 메인 세션과의 코멘트」 → 「Between turns / 턴 사이 명령」 표, state 표에 idle 행, idle 예약 문단 교체.
- test/card-between-turns.test.mjs(새 파일, 8개): 실제 CLI · worker 와 로컬 모의 Messages API, 가짜 명령은 plan 파일대로 호출마다 종료 코드 · stdout 을 내는 node 스크립트.

범위 밖 수정 1건(같은 src/card.mjs 안): observedState 의 기존 경쟁 조건. cards 가 상태 파일을 working 으로 읽은 뒤 pid 를 확인하는 사이 worker 가 최종 상태를 쓰고 끝나면 failed/process_gone 으로 보고했다(파일은 blocked 였다. 빨리 끝나는 시험에서 3회 중 2회 재현). pid 가 없고 읽은 상태가 working/idle 이면 파일을 다시 읽어 끝난 상태면 그것을 낸다.

끝난 판정
1. stdout → 다음 턴: 모의 API 두 번째 요청의 마지막 user 메시지 = 'Comment c7: please also update the README.' 통과.
2. 빈 stdout · 공백 stdout → 세 번째 stdout: cards --json --all 이 working/busy → idle/idle → working/busy → done/null 순으로 냈다(--idle-poll 1). 통과.
3. --idle-timeout 2 --idle-poll 1 계속 빈 stdout → done/idle_timeout. 통과.
4. 종료 코드 4 → done/finished. 종료 코드 1 + stderr boom → failed/error detail 'between_turns_exit_1: boom', 1.5초 뒤 호출 횟수 1. 없는 실행 파일 → failed, detail 'between_turns_exit_ENOENT: ...'. 통과. 추가: --max-turns 2 → 두 번째 작업 뒤 blocked/turns, --max-budget-usd 0.000001 → 첫 작업 뒤 blocked/budget.
5. idle 중 claude-peer stop → stopped, pid null. 통과.
6. grep -n "kanban\|ukPath\|inboxLast\|beforeRequest\|onCommandResult\|SendMessage" src/*.mjs bin/*.mjs 남은 6줄은 모두 이름 · 설명 문자열이다: card.mjs:1 · 5 · 21(uhd-kanban 카드 · lastTurn · skill-kanban 계약 문서를 가리키는 주석), config.mjs:354(주석), tools.mjs:206(Skill 도구 예시 'uhd-kanban:delegate'), bin/claude-peer.mjs:139(--help 의 'Run a kanban card'). 코드 의존은 0.
7. 깨 본 확인: runBetweenTurns 의 out.trim() 을 out 으로 바꾸자 idle 시험 1개만 실패(7 pass / 1 fail), 되돌림. 공유 트리 npm test 종료 코드 0, 45 pass.

worktree: git apply --check 통과, 적용 전 대상 6개 파일 shasum 이 기준 사본과 같았다. worktree 는 git worktree remove(--force 없음) · git branch -d 로 지웠다.

알릴 것: skill-kanban docs/executor-contract.md 3절의 「claude-peer 는 status 로 busy · null 만 쓰고 idle 로 남지 않는다」는 이제 틀린 문장이다. claude-peer 는 --between-turns 가 있으면 state idle · status idle 을 쓰고 exitReason idle_timeout 도 쓴다.

남은 결정: --between-turns 명령에 시간 제한을 두지 않았다(계약에 없다). 명령이 멈추면 세션은 working/busy 로 남고 stop 으로만 끝난다. 필요하면 계약에 시간 제한을 정해 달라.
