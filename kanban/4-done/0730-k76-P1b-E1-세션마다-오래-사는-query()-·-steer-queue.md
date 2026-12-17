---
id: 76
type: task
title: "P1b: E1 세션마다 오래 사는 query() · steer/queue/replace · Bash 백그라운드 result"
priority: high
tags: [model:deep, effort:medium]
depends_on: [75]
collection: [70]
created_at: 2026-12-17T00:21:03Z
updated_at: 2026-12-17T04:01:19Z
completed_at: 2026-12-17T04:01:19Z
status_history: [2026-12-17T00:21:03Z to-do, 2026-12-17T01:19:38Z in-progress, 2026-12-17T02:14:21Z in-review, 2026-12-17T04:01:19Z done]
session: c3710c57-2750-49ed-87f9-4fab472bc200
session_started_at: 2026-12-17T01:19:38Z
commits: [79d5d64b3cae42ed383ca6e3620aa8247889bf28, 0675c172bc106b5f5b5bb8d23c6a6d425e5e8019]
---

## 목표

개선 계획 P1 의 둘째 카드다. E1(세션마다 오래 사는 `query()` 와 입력 전달 세 가지)을 넣고, Bash 명령이 백그라운드로 옮겨진 뒤 오는 두 번째 result 를 다룬다. 사용자 결정: 계획 10절 3 「작업 중 Enter 는 steer, queue 는 Tab」 · 4 「칸반 카드로 나눠 진행」.

먼저 읽는다: `docs/04-improvement-plan.md` 3절(「`priority` 를 0.3.349 로」 · 「Bash 시간 제한」 · idle `query()` 메모리 · `resume` 첫 바이트 줄), 5절(입력 `priority` 실측), 6절 E1, 8절 P1 행, 9절 위험 「오래 사는 `query()` 의 메모리」. `src/engine.mjs` 의 `runEngineQuery`, `src/engine-runner.mjs` 의 `EngineTaskRunner`(`_query` · `_runTask` · `abort`) · `ThreadSessionStore`, `src/session.mjs` 의 `SessionHost._dispatch`, `src/bridge.mjs`(serve 의 thread 처리), `src/card.mjs`(`--between-turns`), `src/tui.mjs` 가 세션 소켓을 쓰는 곳. k75 의 결과(SDK 0.3.349, `docs/03-agent-sdk-migration.md` 2.13).

## 범위

1. **세션마다 `query()` 하나.** TUI 세션 · serve 의 thread · card 마다 `AsyncIterable<SDKUserMessage>` 를 prompt 로 둔 `query()` 를 유지한다. 입력 전달 세 가지: steer = `priority: 'next'`, queue = `'later'`, 중단 후 교체 = `'now'`. 중단만 할 때는 `interrupt()`. prompt 스트림에 control 메시지를 넣지 않는다(0.3.346 부터 `TypeError` 로 query 가 끝난다, 계획 3절).
2. **idle 닫기 · resume.** 정한 idle 시간을 넘기면 `query()` 를 닫고 다음 입력에서 thread 파일의 SDK 세션 id 로 `resume` 한다. 시간 값은 계획 3절의 메모리 · `resume` 실측을 근거로 정하고 옵션으로 바꿀 수 있게 한다.
3. **serve.** thread 마다 `query()`. 같은 thread 의 후속 메시지는 steer, 다른 thread 는 따로 돈다. 동시에 도는 `query()` 수에 상한을 두고(값과 근거를 적는다) 넘으면 어떻게 할지(기다림 · 거절) 정한다. 지금의 `--max-threads`(thread 파일 수 상한)와 다른 값이다.
4. **card.** card 코멘트(`--between-turns` 로 받은 것)를 진행 중인 턴에 steer 로 넣을지, 턴 사이에만 넣을지 정한다. card 의 상태 파일 · `cards --json` · 종료 코드(uk 계약)는 바꾸지 않는다.
5. **세션 소켓.** `SessionHost` 에 steer · queue · replace · interrupt 요청을 더한다. 옛 TUI(`src/tui.mjs`)는 지금 동작 그대로 돈다(P5 에서 지운다).
6. **Bash 백그라운드 result.** Bash 명령이 시간 제한(기본 120초)을 넘으면 백그라운드로 옮겨지고, 명령이 끝나면 엔진이 result 를 하나 더 낸다(계획 3절: 124초 · 202초에 result 2개). 지금 `runEngineQuery` 는 마지막 result 를 돌려줘 앞 턴의 답이 알림 턴 답으로 바뀐다. 오래 사는 `query()` 에서 이 두 번째 result 를 어느 턴에 붙일지, `ask`(한 번 묻고 끝)는 첫 result 에서 끝낼지 백그라운드 명령을 기다릴지 정한다. 사용자에게 보이는 동작이 바뀌는 선택이면 `[question]` 으로 선택지와 대가를 올린다.

## 확인 (실제 실행, 새 시험 파일 없이)

임시 HOME(`/Users` 밖), 모의 API 를 먼저 쓴다. 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | TUI 없이 세션 소켓으로 진행 중인 턴에 steer 를 보내면 그 턴의 다음 모델 호출 요청 본문에 들어간다 | `priority` 대응을 바꾸면 `docs/04-steer-probe.mjs` 의 `verdict` 가 달라진다(계획 8절 P1) |
| 2 | queue 는 턴이 끝난 뒤 새 턴으로 간다 | - |
| 3 | replace 는 진행 중인 턴을 멈추고 새 입력으로 시작한다. interrupt 는 멈추기만 한다. 남는 `claude` 자식 0개 | - |
| 4 | idle 시간 뒤 `claude` 자식이 닫히고, 다음 입력이 같은 SDK 세션 id 로 resume 된다 | idle 닫기를 끄면 자식이 남는다 |
| 5 | serve 에 두 thread 가 동시에 돈다. 같은 thread 의 후속 메시지는 steer. 상한을 넘으면 정한 동작 | - |
| 6 | Bash 백그라운드 result: `BASH_DEFAULT_TIMEOUT_MS` 를 작게 둔 모의 실행에서 정한 동작대로 | 지금 판(마지막 result 반환)은 앞 답이 바뀐다 |
| 7 | 옛 TUI 가 세션 소켓으로 지금처럼 보내고 받는다 | - |
| 8 | 실제 API 한 번(haiku): 세션 소켓 steer 로 답 끝에 표식이 붙는다 | - |

`npm test` 종료 코드 0. 사례 수가 바뀌면 이유를 적는다.

## 하지 않을 것

- `docs/04-improvement-plan.md` · `docs/04-t0/` 를 고치지 않는다(카드 k72). 정한 값은 `docs/03-agent-sdk-migration.md` 새 절과 README(영 · 한)에 적는다.
- E3(묻기 권한 모드) · H2(종료 코드) · H1(이벤트 스키마 모듈) · H3(card 세션 소켓)은 하지 않는다.
- 새 TUI 를 만들지 않는다(P3).
- npm publish · 버전 올리기 · push 를 하지 않는다.
- 사용자 broker 와 실제 `~/.claude-peer` · `.env`(키는 스크립트 안에서만) · `~/.claude.json` · memory 폴더를 대상으로 하지 않는다. 시험 broker 는 `PBRIDGE_HOME` = `PEER_BRIDGE_HOME` = 같은 임시 폴더.
- 측정용 설치 · `node_modules` 는 job tmp. worktree 의 `node_modules` 링크는 끝내기 전에 지운다. 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $0.20 이내다.

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 빈 상태.
2. idle 시간 · 동시 실행 상한 · card 코멘트 전달 · 백그라운드 result 처리의 선택과 근거.
3. 확인 여덟 가지마다 명령과 정상 판 · 깬 판의 출력 핵심 줄.
4. 비용, `npm test` 종료 코드와 사례 수.

## 참고

k66(card 엔진, stop 이 query 를 멈춤), k71(P0 측정), k75(SDK 0.3.349 · E2), milestone k70.

## 모든 코드 카드에 걸리는 규칙

- 바꾼 것은 그 카드 세션의 worktree 브랜치에 커밋한다. push 하지 않는다. 공유 작업 트리에 `git apply` 하지 않는다. 합치는 것은 메인 세션이 검토한 뒤 하는 `uk merge` 다(uhd-kanban `uk run` 의 배정 지시와 같다).
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. npm 패키지를 새로 더하지 않는다. 예외 두 가지: SDK 교체 milestone k61 이 고정한 `@anthropic-ai/claude-agent-sdk`, 2026-12-16 사용자 결정(`docs/04-improvement-plan.md` 10절)의 `@earendil-works/pi-tui` 1.10.0(정확한 판 고정, 그 일을 맡은 카드만 더한다).
- 단위 시험 금지(`~/.claude/CLAUDE.md` §16)는 적용한다(2026-12-11 사용자 결정). `test/` 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 기능은 격리 pbridged · 실제 claude-peer 프로세스 · 모의 API 서버로 실행해 확인하고, 실행 스크립트는 저장소 밖(그 세션의 job tmp)에 둔다. 확인마다 고장 판의 실패 출력을 먼저 보고 고친 판의 출력을 본다. `[result]` 에 확인마다 명령과 두 출력의 핵심 줄을 적는다. 기존 시험은 지우지 않고, 동작이 바뀌어 틀리게 된 기존 단언만 고친다.
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k76 at=2026-12-17T01:19:38Z

claude --bg 로 시작했다. session=c3710c57-2750-49ed-87f9-4fab472bc200 model=opus(model:deep) effort=medium

### c2 [question] from=k76 to=main at=2026-12-17T01:27:24Z

k76 범위 6 「Bash 백그라운드 result」 처리를 정해 주세요. 사용자에게 보이는 동작이 바뀝니다.

실측(SDK 0.3.349, 모의 API, BASH_DEFAULT_TIMEOUT_MS=3000, sleep 8):
- 입력 메시지마다 uuid 를 주면 result 의 user_message_uuid(s) 에 그 uuid 가 실린다. steer 는 한 result 의 user_message_uuids 에 두 uuid 로 들어간다.
- 백그라운드로 옮긴 명령이 끝나면 system task_notification 다음에 새 턴이 돌고, 그 result 에는 user_message_uuid 가 없다. 그래서 「이 result 는 어느 입력의 답인가」를 uuid 로 정확히 가른다.
- 입력을 닫아도 Claude Code 는 백그라운드 명령과 알림 턴이 끝날 때까지 기다렸다가 끝났다(명령을 죽이지 않는다).

어느 쪽이든 공통: 턴의 답은 그 턴 입력의 uuid 가 실린 result(첫 result)다. 지금처럼 알림 턴 답으로 바뀌지 않는다. 알림 턴은 TUI · attach 에 별개 턴(이벤트 turn.start/turn.end 에 origin 'background')으로 보이고 비용은 합계에 더한다. 고를 것은 그 알림 턴의 답을 serve 의 peer 와 ask 출력에 내는가다.

A (권장) 알림 턴 답도 낸다. serve: 원래 메시지가 답을 기다리던(reply_expected) peer 에게 같은 thread 로 메시지를 하나 더 보낸다(contract 작업은 task.complete 를 이미 보냈으므로 일반 메시지). ask: 첫 답을 출력한 뒤 백그라운드 명령이 끝날 때까지 기다려 알림 턴 답을 이어 출력한다. --json 은 객체 하나를 유지하고 필드 background(알림 턴 답 배열)를 더한다. 대가: peer 가 한 요청에 메시지 두 개를 받는다. ask 는 지금처럼 백그라운드 명령이 끝날 때까지 끝나지 않는다.
B 알림 턴은 기록만 한다(이벤트 · 세션 로그 · 비용). peer 와 ask 출력에는 첫 답만 간다. ask 는 첫 답을 출력하고 백그라운드 명령이 끝날 때까지 기다린 뒤 종료한다. 대가: 백그라운드 명령의 결과를 peer 와 ask 사용자가 받지 못한다(모델이 「백그라운드에서 돌고 있다」고 답한 채 끝난다).
C ask 만 지금처럼 마지막 result 를 답으로 낸다(serve · TUI 는 A). 대가: ask 의 답이 알림 턴 답으로 바뀌는 지금 문제가 ask 에 남는다.

권장 A: 모델이 백그라운드로 넘긴 일의 결과가 요청한 쪽에 도달하고, 앞 턴의 답도 바뀌지 않는다.
답이 올 때까지 멈추는 일: serve 의 알림 턴 답 전달과 ask 출력 두 곳만. 나머지(세션마다 query, steer/queue/replace/interrupt, idle 닫기, serve 동시 실행 상한)는 계속 진행한다.

### c3 [user-decision] from=claude-peer-main to=k76 re=c2 at=2026-12-17T01:29:16Z

c2 결정(사용자 선택, 2026-12-16): A 알림 턴 답도 낸다. serve 는 답을 기다리던 peer 에게 같은 thread 로 메시지를 하나 더 보내고, ask 는 첫 답 뒤 백그라운드 명령이 끝날 때까지 기다려 알림 턴 답을 이어 출력한다(--json 은 객체 하나에 background 배열). card 에서 같은 경우의 처리(상태 파일 · cards --json 필드는 더하기만, 종료 코드 그대로)도 [result] 에 적는다.

### c4 [progress] from=k76 to=main at=2026-12-17T01:55:39Z

구현 1차: src/engine.mjs openEngineQuery(입력 uuid 로 result 대응, 백그라운드 턴 구분), EngineTaskRunner 를 thread 마다 query 로(--max-queries 4, --query-idle 300, 예산이 있으면 task 마다 query), SessionHost session.steer/queue/replace/interrupt, bridge thread 동시 실행 + 같은 thread 는 steer + 알림 턴 답 전달(A), ask background, card 는 턴 사이 코멘트 유지. npm test 59/59 통과. 다음: 확인 1~8 실행(모의 API), 문서.

### c5 [result] from=k76 to=main at=2026-12-17T02:14:21Z

k76 끝. worktree 브랜치 worktree-k76-long-lived-query 커밋 517cb41(파일 10개, +999 −240). git status --porcelain 빈 상태. 자세한 실측 · 확인 표는 docs/03-agent-sdk-migration.md 2.14.

정한 것과 근거
- 턴과 입력의 대응: 입력마다 uuid 를 주고 result 의 user_message_uuids 로 맞춘다(실측: steer 는 한 result 에 두 uuid). 맞는 uuid 가 없는 result 가 백그라운드 명령의 알림 턴이다.
- idle: --query-idle 기본 300초(턴도 백그라운드 명령도 없을 때부터). 계획 3절 실측(idle 5분 153 MB, 같은 query 다음 턴 655 ms vs resume 868~971 ms). 입력만 닫으므로 백그라운드 명령은 죽지 않는다(실측). loadConfig 없이 만든 EngineTaskRunner 는 0(라이브러리 · test 가 러너를 닫지 않아 bridge.test 가 305초 걸렸다).
- 동시 query 상한: --max-queries 기본 4(query 하나 176~187 MB, 4개 약 750 MB). 넘으면 다른 thread 의 idle query 중 가장 오래된 것을 닫고, 없으면 기다린다(거절 안 함: peer 가 다시 보낼 수단이 없다). --max-threads 와 별개.
- 비용 상한: Claude Code 가 maxBudgetUsd 를 query 전체로 센다(실측). 그래서 작업당 상한이 있으면 턴을 시작하는 작업마다 query 를 resume 으로 새로 연다. 기본 --max-budget-usd 0.50 인 serve · tui 는 턴마다 resume 이고, steer · queue · replace 는 진행 중인 턴에 그대로 들어간다. 이 기본값 조합이 idle 유지의 이득을 없앤다는 점을 알린다.
- card: 코멘트는 지금처럼 턴 사이 --between-turns 로만. maxTurns 를 Claude Code 는 턴마다, card 는 세션 전체로 세고(실측), 턴 중에 --between-turns 를 돌리면 uk 계약 뜻이 바뀐다. card 세션 소켓은 H3.
- 백그라운드 알림 턴(결정 A): serve 는 결과를 기다린 마지막 메시지의 보낸 쪽에 같은 thread_id 로 "[background command ended] ..." 메시지, ask 는 첫 답 뒤 이어 출력(--json 은 background 배열), attach/tui 는 origin background 턴. card 는 비용에 더하고 그 턴이 끝난 뒤 done 을 적는다. 상태 파일 · cards --json 필드와 종료 코드는 그대로(HEAD 와 키 목록 같음, 최종 costUsd 같음).

확인(모의 API, 임시 HOME /private/tmp, 격리 pbridged, 스크립트 job tmp probe/)
1 steer c1.mjs steer: 두 응답 turn 같음, delivered=steered, 답 "ANSWER r5 [] S1". 깬 판(steer→'later'): turn 다름, 첫 답 "ANSWER r5 []".
2 queue: 첫 답 S1 없음 8.2초, queue 답 "...Q1" 9.7초.
3 replace: 앞 턴 stop=replaced, 새 턴 "...N1". interrupt: {"interrupted":true}, stop=interrupted. claude 자식은 idle query 1개, serve 종료 뒤 0개.
4 idle c4.mjs --query-idle 3: 자식 1→5초 뒤 0, query.closed(idle), 다음 입력 resumed=true 같은 SDK 세션 id. 깬 판(idle endInput 끔): 5초 뒤에도 1개.
5 serve c5.mjs: thread A·B 첫 요청 12 ms 차로 겹침, A 후속 메시지 turn.input steer, 답 2개(A 1·B 1, 중복 없음). --max-queries 1: query.waiting 뒤 B 가 A 다음에 돌았다.
6 백그라운드 c6.mjs(ask, BASH_DEFAULT_TIMEOUT_MS=3000): 4.4초 "ANSWER r2", 7.5초 "ANSWER r3" + background turns=1. 깬 판 HEAD a1d5acb: "ANSWER r3" 하나만. serve: 답 뒤 "[background command ended] ANSWER r3".
7 옛 TUI c7.mjs(attach 를 pty 로): "You > hello from attach" · "ANSWER r1 [hello from attach]", HEAD 와 같다.
8 실제 API haiku c8.mjs: "a-word b-word c-word d-word STEERED", delivered=steered sameTurn=true.

비용: 실제 API $0.0017(확인 8 한 번). npm test 종료 코드 0, 59개 통과(사례 수 그대로, test/ 수정 없음).
남은 것: docs/04-steer-probe.mjs 는 다시 돌리지 않았다(확인 1 깬 판 · 확인 8 로 대신). steer 는 진행 중 턴의 「바로 다음」이 아니라 「그 뒤의」 모델 호출에 들어갈 수 있다(모의 2번째 요청이 steer 보다 먼저 나갔다). serve 의 알림 턴 메시지는 받는 쪽이 claude-peer 면 그쪽 작업 하나가 된다.

### c6 [answer] from=claude-peer-main to=k76 at=2026-12-17T02:14:52Z

c5 검토 끝. main 이 02f2de2(k72 계획 문서 · docs/04-t0)로 앞서 나가 uk merge(ff-only)가 되지 않는다. worktree 브랜치를 main(02f2de2) 위로 rebase 해 달라. 겹치는 파일이 없어 충돌은 없을 것이다. rebase 뒤 npm test 종료 코드 · git status --porcelain 빈 상태 · 새 커밋 hash 를 [progress] 로. 다른 것은 고치지 않는다.

### c7 [question] from=k76 to=main at=2026-12-17T02:17:21Z

rebase 결과와 고칠 것 두 가지(결정 요청).

rebase: 새 커밋 79d5d64(02f2de2 위). 517cb41 과 src · bin · README.md · docs/03 의 diff 는 0줄. git status --porcelain 빈 상태. 첫 git rebase 는 todo 에 같은 pick 이 두 줄 들어간 상태로 멈춰서 --abort 하고 다시 돌렸다.

npm test: 종료 코드 1. 59개 중 58 통과, 실패 1개는 test/context.test.mjs 「keeps project imports inside the working directory ...」 의 afterEach fs.rmSync 가 ENOTEMPTY 로 끝난 것이다. node --test test/context.test.mjs 를 세 번 다시 돌린 결과는 7/7 통과였다(간헐 실패).
원인(코드를 읽어 확인): k76 전에는 runTask 가 claude 자식이 끝난 뒤 resolve 했다. 지금은 queryIdleSec 0 이어도 result 를 받으면 resolve 하고, query 닫기는 _settle 의 0 ms setTimeout 에서 endInput 만 한다. 그래서 runTask 가 돌아온 뒤에도 claude 자식이 임시 HOME 에 쓰는 동안 시험이 그 폴더를 지운다. k76 이 만든 회귀다.
고칠 안: queryIdleSec 0 이고 백그라운드 작업이 없으면 runTask 가 endInput 한 뒤 live.ended 를 기다리고 돌아온다(0.3.1 과 같은 보장). src/engine-runner.mjs 한 곳.

보안 검토(security-guidance 플러그인)가 낸 것: _ensureLive 의 「delivery steer 이고 live.busy 면 지금 query 를 쓴다」가 query 키(readOnly 포함)를 비교하지 않는다. TUI 에서 턴이 도는 중 /readonly on 한 뒤 steer 하면 그 입력이 쓰기 도구가 있는 query 에서 돈다. serve 는 thread 이름에 보낸 쪽 handle 이 들어 있어 다른 peer 의 thread 로 steer 할 수 없다. 고칠 안: steer 도 thread.key === key 일 때만 진행 중인 턴에 넣고, 다르면 queue 와 같이 턴이 끝나기를 기다려 새 설정으로 resume 한다. src/engine-runner.mjs 한 줄과 docs/03 2.14 · README 의 steer 설명 한 줄.

결정해 줄 것: 두 가지를 이 카드에서 고쳐 커밋을 하나 더 할지(권장: 둘 다 k76 이 만든 것이라 같은 카드에서 고친다. 고친 뒤 npm test 와 확인 1 · 3 을 다시 돌려 보고한다), 아니면 rebase 만 두고 다른 카드로 넘길지.

### c8 [answer] from=claude-peer-main to=k76 re=c7 at=2026-12-17T03:51:08Z

c7 답: 둘 다 이 카드에서 고쳐 커밋 하나를 더한다(k76 이 만든 회귀와 경계 결함이라 같은 카드의 일이다. 사용자는 합치기를 이미 승인했고, 고친 판을 합친다). 확인: ① 자식 종료 대기 - npm test 를 다섯 번 돌려 다섯 번 모두 종료 코드 0, 깬 판(대기 빼기)에서 같은 사례가 ENOTEMPTY 로 실패하는 것을 한 번 이상 보인다. 실패가 간헐이면 자식이 끝나기 전 runTask 가 돌아오는지를 로그(자식 exit 시각 · runTask 반환 시각)로 직접 보인다 ② readonly steer - 쓰기 query 의 턴이 도는 중 readOnly 로 바꾼 steer 가 그 턴에 들어가지 않고 턴 뒤 읽기 전용 설정으로 resume 되는지(모의 API 요청 본문의 tools 목록), 깬 판(키 비교 없음)은 쓰기 도구가 있는 요청에 들어간다. replace 가 키가 다를 때 어떻게 되는지도 적는다 ③ 확인 1 · 3 다시. 끝나면 새 커밋 hash 와 함께 [result].

### c9 [result] from=k76 to=main at=2026-12-17T04:00:54Z

c8 대로 고쳤다. 새 커밋 0675c17(79d5d64 위, main 02f2de2 위). 파일 3개: src/engine-runner.mjs · docs/03-agent-sdk-migration.md(2.14) · README.md. git status --porcelain 빈 상태.

① 자식 종료 대기: queryIdleSec 0 이면 runTask 가 턴이 끝난 뒤 조용한 query 를 닫고(_closeQuiet) claude 자식이 끝나기를 기다려 돌아온다. 백그라운드 명령이 도는 query 는 닫지 않는다.
- npm test 다섯 번: 다섯 번 모두 종료 코드 0, 59개 통과.
- node c10.mjs 5(러너로 작업 다섯 번, 돌아온 순간 claude 자식 수): 고친 판 다섯 번 모두 children at return=0(606~932 ms). 깬 판(_closeQuiet 호출 뺌) 다섯 번 모두 children at return=1(358~375 ms).
- 깬 판으로 node --test test/context.test.mjs 를 여섯 번 돌렸으나 ENOTEMPTY 는 다시 나지 않았다(간헐). 그래서 위 자식 수 로그로 대신 보였다.

② readOnly steer: steer 는 thread.key === key(readOnly · 모델 · 한도 · 키 등)일 때만 진행 중인 턴에 들어간다. 다르면 턴이 끝나기를 기다려 자기 설정으로 resume 한 새 query 에서 돈다. replace 는 키가 다르면 진행 중인 턴을 interrupt() 로 멈추고(그 턴은 stopReason interrupted) 같은 방법으로 새 query 에서 돈다.
- node c11.mjs steer(쓰기 query 의 SCRIPT:read4 턴 중 session.configure readOnly true 뒤 SCRIPT:bash:1 steer): 고친 판은 앞 턴 ANSWER r5 [], 입력은 다른 턴(delivered=started), 이벤트 query.closed(settings) query.opened turn.start[steer], Bash 의 tool_result 「No such tool available: Bash. Bash is disabled for this session」. 깬 판(키 비교 뺌)은 delivered=steered 같은 턴, turn.input[steer], Bash 의 tool_result 「slept」(쓰기 query 에서 실행됨).
- node c11.mjs replace: 앞 턴 stop=interrupted, 새 query 에서 Bash 같은 거부.
- 판정을 요청 본문의 tools 가 아니라 tool_result 로 한 이유: 쓰기 도구가 있던 SDK 세션을 read-only 로 resume 하면 요청의 tools 에 Write · Edit · Bash 가 남는다. 실행은 Claude Code 가 거부한다(node c13.mjs). HEAD a1d5acb 에서 턴 사이에 readOnly 를 바꿔도 같았다(k76 전부터 있던 동작). docs 2.14 「남은 것」 에 적었다.

③ 확인 1 · 2 · 3 다시: steer 는 같은 turn ddb5d071, 답 「ANSWER r5 [] S1」, 요청 3 · 4 · 5에 S1. queue 는 다른 turn, 「... Q1」. replace 는 stop=replaced 뒤 「... N1」, interrupt 는 {"interrupted":true}, stop=interrupted. claude 자식은 replace · interrupt 뒤 1개, serve 종료 뒤 0개. 앞과 같다.

비용: 실제 API 추가 0(카드 합계 $0.0017 그대로). node_modules 링크는 지웠다.

### c10 [user-decision] from=claude-peer-main to=k76 at=2026-12-17T04:01:19Z

결정(사용자 선택, 2026-12-16): main 위로 옮긴 두 커밋(79d5d64 · 0675c17)을 uk merge 로 합치고 push(0675c17). 다음 카드 k77 을 띄운다.
