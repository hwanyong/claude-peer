---
id: 43
type: task
title: cards --json 을 실행기 상태 계약 1 v1 확정본에 맞춤(host · detail · finished · 다른 host)
priority: high
tags: [model:standard, effort:medium]
depends_on: [41]
collection: [27]
created_at: 2026-12-11T04:19:21Z
updated_at: 2026-12-11T04:21:59Z
completed_at: 2026-12-11T04:21:59Z
status_history: [2026-12-11T04:19:21Z to-do, 2026-12-11T04:19:23Z in-progress, 2026-12-11T04:21:42Z in-review, 2026-12-11T04:21:59Z done]
session: 19985ef1-9a5c-4c6e-b16b-6fa2ace25b22
session_started_at: 2026-12-11T04:19:22Z
---

## 목표

`claude-peer cards --json [--all]` 의 출력을 확정된 실행기 상태 계약 1 v1 에 맞춘다. 2026-12-10 peer-bridge 세션 「프로젝트 구조」가 skill-kanban 세션과 확정해 전달했다. 원본 문서는 skill-kanban 저장소의 `docs/executor-contract.md` 로 생길 예정이고, 이 카드는 아래 전달 내용을 기준으로 한다. uhd-kanban 은 상태 파일을 직접 읽지 않고 `cards --json --all` 출력과 그 `transcriptPath` 의 JSONL 만 읽는다.

연동 원칙(사용자 결정, 2026-12-10): peer-bridge · uhd-kanban · claude-peer 는 각자 단독으로 동작하고, 연동은 CLI(`--json`)와 형식 버전이 있는 데이터 파일로만 한다. 연동 대상이 없으면 명시적으로 실패한다.

## 계약 v1 (k41 구현과 다른 곳)

출력 객체의 필드는 이 차례로 정확히 이것들이다. 상태 파일에만 있는 필드(maxBudgetUsd · maxTurns · baseUrl · ukPath · inboxLast 등)는 `cards --json` 에 내지 않는다(상태 파일에는 남겨도 된다).

`schemaVersion`(1) · `executor`('claude-peer') · `service`('claude-peer') · `host` · `sessionId` · `shortId` · `name` · `cwd` · `pid` · `state` · `status` · `startedAt` · `endedAt` · `exitReason` · `detail` · `model` · `effort` · `transcriptPath` · `resumedFrom` · `serviceSessionId` · `costUsd`

| 필드 | k41 과 다른 것 |
|---|---|
| `host` | 새 필드. 상태 파일을 만들 때 `os.hostname()` 을 적는다 |
| `detail` | 출력에 항상 둔다. 문자열 또는 `null` |
| `status` | `'busy'`(턴 실행 중) · `'idle'`(다음 입력 대기) · `null`(프로세스 없음). claude-peer 는 idle 로 남지 않으므로 `'busy'` 와 `null` 만 쓴다 |
| `startedAt` | ms 수. 한 세션 동안 바뀌지 않는다(지금 코드가 이미 그런지 확인한다) |
| `exitReason` | 값 목록에 `'finished'` 가 더해졌다. 상태와의 대응: `budget` · `turns` → `blocked`, `error` · `rate_limited` → `failed`, `stopped` → `stopped`, `idle_timeout` · `finished` → `done`. 그래서 모델이 작업을 끝낸 `done` 은 `exitReason: 'finished'` 로 바꾼다(k41 은 `null`). `null` 은 아직 끝나지 않은 세션(working)에만 쓴다. `process_gone` 은 지금처럼 `failed` · `'error'` · detail `'process_gone'` |
| 다른 host | 항목의 `host` 가 `os.hostname()` 과 다르면 pid 를 확인하지 않고 기록 그대로 낸다(`process_gone` 판정을 하지 않는다) |
| 보관 | 끝난 항목은 지우지 않는다. `--all` 이 계속 낸다 |
| JSONL | 줄마다 `JSON.stringify` 한 줄(지금 그런지 확인한다) |

이 변경 전에 만든 상태 파일(필드가 없거나 옛 값)은 출력할 때 계약 모양으로 채운다: 없는 `schemaVersion` · `service` · `serviceSessionId` · `host` · `detail` 은 각각 1 · 'claude-peer' · sessionId · `null` · `null`, 옛 `exitReason`(`end_turn` 등 응답 stop_reason)은 `done` 이면 `'finished'`. `host` 가 `null` 인 옛 항목은 이 Mac 의 항목으로 보고 pid 를 확인한다.

## 범위

`src/card.mjs`, `README.md` 의 상태 · 출력 필드 설명(영어 · 한국어). 다른 카드 k42 가 `src/config.mjs` · `bin/claude-peer.mjs` · `src/bridge.mjs` · `README.md` 를 고치는 중이다. `README.md` 를 적용하기 전에 공유 작업 트리의 그때 파일 위에서 변경을 다시 만들고 cmp 와 `git apply --check` 를 본다.

## 끝난 판정

1. 가짜 API(`--base-url` 로컬 서버)로 정상 종료 · 429 · 예산 상한 · `stop` · `kill -9` 다섯 경우를 돌려, `cards --json --all` 의 각 항목 키 목록이 위 차례와 정확히 같고(`Object.keys` 비교) 상태 · exitReason 이 대응표와 맞는다. 정상 종료는 `done` · `'finished'` 다.
2. `host` 를 다른 이름으로 바꾼 working 상태 파일(pid 는 없는 번호)을 넣으면 `cards --json --all` 이 그 항목을 `working` 그대로 낸다. 같은 파일에서 `host` 를 이 Mac 이름으로 바꾸면 `failed` · `'error'` · `process_gone` 이다.
3. 옛 모양 상태 파일(k35 때 모양, `schemaVersion` 없음, `exitReason: 'end_turn'`)을 넣으면 계약 모양으로 나온다.
4. 일부러 깨 본 확인 한 번, 되돌린다.
5. `npm test` 종료 코드 0. 단 `test/tui-session.test.mjs` 「6) peer-bridge viewer buildOpenSessionCommand」 1건은 peer-bridge 작업 트리 변경 때문에 지금 실패하므로 `--test-skip-pattern` 으로 뺀 결과와 그 명령을 적는다(고치지 않는다).

## 참고

k35 · k41 카드(`kanban/4-done/`). k41 c2 가 현재 exitReason 구현을 적었다.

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

### c1 [assign] from=main to=k43 at=2026-12-11T04:19:23Z

claude --bg 로 시작했다. session=19985ef1-9a5c-4c6e-b16b-6fa2ace25b22 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k43 to=main at=2026-12-11T04:20:10Z

card.mjs · README · bin 의 cards/stop 을 읽었다. 다음: worktree k43-cards-contract 에서 src/card.mjs 와 README.md 를 고치고 git apply 로 적용한 뒤 가짜 API 로 판정 1~4 를 돌린다.

### c3 [result] from=k43 to=main at=2026-12-11T04:21:41Z

k43 결과: `cards --json` 의 출력을 상태 계약 1 v1 에 맞췄다. 바꾼 파일은 src/card.mjs 와 README.md(영어 · 한국어)이고 커밋하지 않았다. worktree 에서 고쳐 git apply 로 적용했고(적용 전 cmp 일치 · git apply --check 통과), worktree 와 브랜치는 --force 없이 지웠다.

바꾼 것
- 출력은 계약의 21개 필드를 그 차례로만 낸다. 값이 없으면 null. 한도 · baseUrl · ukPath · inboxLast 는 상태 파일에만 남는다.
- 상태 파일에 host 를 적는다. 정상 종료의 exitReason 은 'finished'. host 가 다른 항목은 pid 를 확인하지 않는다.
- 옛 상태 파일의 exitReason 은 state 에서 정한다: done 은 finished, failed 는 error 또는 rate_limited, blocked 는 budget 또는 turns.
- 카드에 없던 것 1건: 다른 host 의 실행 중 항목에 stop 을 부르면 종료 코드 1 과 「runs on host …; stop it there」 를 낸다. 이전 코드대로면 「was not running: state working」 이 나온다.
- startedAt 은 launchCard 에서 한 번만 적고, JSONL 은 줄마다 JSON.stringify 한 줄이다(확인 실행의 13줄 모두 파싱됨).

확인(가짜 API, 격리한 HOME · 카드 폴더, 실제 API 비용 $0)
- 판정 1: 정상 done/finished, 429 failed/rate_limited, 예산 blocked/budget, stop stopped/stopped, kill -9 failed/error/process_gone. 5개 모두 키 목록이 일치하고 status=null.
- 판정 2: host=other-mac · pid 999999 는 working 그대로, 이 Mac 이름으로 바꾸면 failed/error/process_gone.
- 판정 3: schemaVersion 없는 k35 모양(end_turn)은 21개 필드, finished, host null 로 나온다.
- 판정 4: 임시 복사본에서 host 검사를 빼고 필드 두 개의 차례를 바꿨더니 키 비교가 false, 다른 host 항목이 failed 로 나왔다. 임시 복사본은 지웠다.
- 판정 5: npm test 는 35개 중 34개 통과(카드가 적은 1건 실패, 종료 코드 1). `node --test --test-skip-pattern='6\) peer-bridge viewer buildOpenSessionCommand' test/*.test.mjs` 는 34/34 통과, 종료 코드 0.

계약 담당에게 알릴 위험(재현하지 않음)
- 이 Mac Studio 는 `scutil --get HostName` 이 not set 이다. macOS 는 이때 네트워크에 따라 os.hostname() 이 달라질 수 있다. 달라지면 이 Mac 의 working 항목이 다른 host 로 판정되어 process_gone 이 되지 않고 stop 도 거부된다. 계약의 host 값을 바꿀지는 계약 문서 쪽 결정이다.

### c4 [answer] from=main to=k43 at=2026-12-11T04:21:44Z

메인 세션 알림: k42 가 곧 공유 작업 트리의 README.md(--card · 프로필 별칭 설명 hunk)와 src/config.mjs · bin/claude-peer.mjs · src/bridge.mjs · test/ 를 git apply 로 바꾼다. README.md 는 파일을 복사해 덮어쓰지 말고 반드시 patch(git apply)로만 적용한다. 적용 전 공유 트리의 README.md 가 네 기준 사본과 다르면, 지금 공유 트리 파일 위에서 네 변경을 다시 만들고 cmp 와 git apply --check 를 다시 본다. 이미 적용했다면 다시 적용하지 않는다.
