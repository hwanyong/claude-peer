---
id: 85
type: bug
title: "k84 검토 결함: ask stdout 잘림 · result ts · 백그라운드 턴 SIGINT"
priority: medium
tags: [model:standard, effort:medium]
depends_on: []
collection: [70]
created_at: 2026-12-17T05:02:59Z
updated_at: 2026-12-17T05:17:35Z
completed_at: 2026-12-17T05:17:35Z
status_history: [2026-12-17T05:02:59Z to-do, 2026-12-17T05:03:02Z in-progress, 2026-12-17T05:17:05Z in-review, 2026-12-17T05:17:35Z done]
session: 6b3e73a9-f5bc-4b97-b090-f00041222004
session_started_at: 2026-12-17T05:03:02Z
commits: [ea385cf56b7b94e32eef0d42999a742f5d9232f3]
---

## 목표

k78(H1, main e6b6efe 에 합침)을 agy 가 검토한 카드 k84 의 c4 `[result]` 가 찾은 결함을 고친다. 합치기를 막는 결함은 없었고, 아래는 합친 뒤 고치기로 한 것이다. k84 카드 파일의 c4 에 재현 명령 · 출력 · 고칠 방향이 있다(`kanban/4-done/` 의 `k84` 파일).

먼저 읽는다: k84 c4 전체, `bin/claude-peer.mjs` 의 `ask`(`runAsk` · `writeEventLine` · `onSignal` · `main` 의 `process.exit`), `src/events.mjs`, `docs/executor-contract.md` 6 · 7절.

## 범위

1. **[합친 뒤 고쳐도 됨] stdout 이 다 나가기 전에 `process.exit(code)`.** 받는 쪽이 느린 파이프(역압)나 큰 출력에서 `--output-format json` · `stream-json` 의 마지막 줄이 잘린다(k84 재현: 120KB 응답에서 `result` 줄 유실, `| jq` 가 `Unfinished string at EOF`). `process.exit` 전에 stdout · stderr 가 다 쓰일 때까지 기다리거나 `process.exitCode` 로 자연 종료하게 한다. `ask` 만이 아니라 `main()` 의 모든 명령에 같은 방식이 되게 한다.
2. **[사소] `result` 이벤트에 `ts` 가 없다.** 다른 이벤트처럼 `ts` 를 넣고 문서(6 · 7절)를 맞춘다.
3. **[사소] `EVENT_FIELDS` 의 배열이 동결되지 않았고 `makeEvent('toString', …)` 가 프로토타입 속성을 찾는다.** 배열을 `Object.freeze` 하고 `Object.hasOwn` 으로 검사한다.
4. **[사소] `--output-format` 뒤 값이 없으면 오류 문구에 `"true"` 가 나온다.** 같은 파일의 다른 플래그처럼 「requires a value」 문구로 낸다. 종료 코드 2 그대로.
5. **[사소] 7절 `result.text` 표에 중단(`interrupted`) 경우가 없다.** 턴 중 신호(`Stopped: interrupted.`)와 턴 시작 전 신호의 문구를 적는다.
6. **[k84 참고 관찰, k76 · k77 부터 있던 것] 백그라운드 알림 턴이 도는 동안의 첫 SIGINT 에 `ask` 가 끝나지 않는다.** k84 재현: `types=[…, "result", "turn.start(background)"]` 에서 멈추고 두 번째 SIGINT 에 130. 또 백그라운드 명령을 기다리는 동안(알림 턴 전)의 첫 SIGINT 는 종료 코드 0 으로 끝난다. 두 경우 모두 첫 SIGINT 에 중단(130, `finish_reason` `interrupted`)으로 끝나게 한다. 원인이 `onSignal` 밖(엔진 · SDK)에 있어 이 카드 범위로 고칠 수 없으면 고치지 말고 원인과 재현을 `[question]` 으로 올린다.

## 확인 (실제 실행, 새 시험 파일 없이)

모의 API, 임시 HOME(`/Users` 밖), 스크립트는 job tmp. 확인마다 고치기 전 판(main e6b6efe)의 실패 출력을 먼저 본다.

| # | 확인 |
|---|---|
| 1 | 소비자가 4초 멈추는 파이프로 120KB 응답 `stream-json`: 모든 줄 JSON, 마지막 줄 `result`. `--output-format json` 200KB 를 `jq` 로 받아 종료 코드 0 |
| 2 | `stream-json` 의 `result` 줄에 `ts` |
| 3 | `makeEvent('toString', {})` 가 `unknown event type` 오류, `Object.isFrozen(EVENT_FIELDS[EVENTS.TURN_START])` 가 true |
| 4 | `ask hi --output-format` 이 종료 코드 2 와 「requires a value」 문구 |
| 5 | 백그라운드 알림 턴 중 첫 SIGINT 와 알림 턴 전 첫 SIGINT 가 둘 다 종료 코드 130, 마지막 줄 `finish_reason` `interrupted`. claude 자식이 남지 않는다 |
| 6 | 바뀌면 안 되는 출력: `ask` 기본 출력 · `--json` 이 e6b6efe 와 같다(정상 · 백그라운드 · 400 · `--max-turns 1`) |

`npm test` 종료 코드 0.

## 하지 않을 것

- 이벤트 · RPC 이름과 `ask` 종료 코드 표를 바꾸지 않는다. card 소켓(k79) · 새 TUI(k81 · k82)는 하지 않는다. k79 가 같은 저장소에서 `src/card.mjs` · `src/session.mjs` 를 고치고 있으므로 이 카드는 그 두 파일을 고치지 않는다(고쳐야 하면 `[question]`).
- `docs/04-improvement-plan.md` · `docs/04-t0/` 를 고치지 않는다. uk(skill-kanban) 저장소를 고치지 않는다.
- npm publish · 버전 올리기 · push 를 하지 않는다.
- 사용자 broker 와 실제 `~/.claude-peer` · `~/.claude.json` · memory 폴더를 대상으로 하지 않는다. 실제 API 는 쓰지 않는다.
- 측정용 설치 · `node_modules` 는 job tmp. worktree 의 `node_modules` 링크는 끝내기 전에 지운다. 커밋은 파일 이름을 적어 add 한다.

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 빈 상태.
2. 고친 여섯 가지와 그 방법(6 은 원인).
3. 확인 여섯 가지마다 명령과 고치기 전 · 고친 뒤 출력 핵심 줄.
4. `npm test` 종료 코드와 사례 수.

## 참고

k78, k84(검토), k76 · k77(백그라운드 알림 턴 · 신호), milestone k70.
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

### c1 [assign] from=main to=k85 at=2026-12-17T05:03:02Z

claude --bg 로 시작했다. session=6b3e73a9-f5bc-4b97-b090-f00041222004 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k85 to=main at=2026-12-17T05:03:27Z

worktree k85-ask-output-fixes 에서 시작. k84 c4 · 코드 · 문서 읽음. 다음: 고치기 전 판(e6b6efe)으로 모의 API 확인 스크립트(job tmp)를 만들어 실패 출력 확보.

### c3 [progress] from=k85 to=main at=2026-12-17T05:05:17Z

범위 1~4 고침(exitAfterFlush · result ts · Object.freeze+hasOwn · --output-format 값 문구) + 문서 5. 확인 1~4 는 base(e6b6efe) 실패 출력 확보 뒤 고친 판 통과. 다음: 범위 6(백그라운드 중 첫 SIGINT) 원인 조사.

### c4 [result] from=k85 to=main at=2026-12-17T05:17:04Z

브랜치 worktree-k85-ask-output-fixes 커밋 ea385cf (기반 e6b6efe). git status --porcelain 빈 상태. npm test 종료 코드 0, 59/59. 실제 API 호출 0건($0), 모의 API · 임시 HOME(/private/var/tmp)만 사용. 스크립트는 job tmp.

## 고친 여섯 가지
1. stdout 잘림: bin/claude-peer.mjs 에 exitAfterFlush(code) 를 두고 main() 의 모든 process.exit(도움말 · 버전 · 사용법 오류 · 명령 종료 · 예외) 를 이것으로 바꿨다. stdout · stderr 에 빈 write 를 하고 그 콜백을 기다린 뒤 process.exit 한다. 두 번째 신호의 즉시 종료(onSignal)와 serve 의 강제 종료는 그대로.
2. result ts: resultEvent 가 ts: Date.now() 를 넣는다. 문서 6절 ts 설명에 result 를 적었다.
3. src/events.mjs: EVENT_FIELDS 배열 15개를 Object.freeze, makeEvent 가 Object.hasOwn 으로 검사.
4. --output-format 값 없음: 「Flag "--output-format" requires a value (one of: …)」, 종료 코드 2.
5. 문서 7절 result.text 표에 턴 중 신호(Stopped: interrupted.)와 턴 시작 전 신호(Error: the query ended without a result, finish_reason interrupted)를 적었다.
6. 백그라운드 중 첫 SIGINT. 원인 두 가지, 둘 다 고쳤다.
 - 알림 턴 중 멈춤: engine.close() 가 live.endInput() 으로 claude 자식의 입력을 닫은 뒤에는 SDK 의 running.interrupt() 가 알림 턴의 응답이 끝날 때까지 돌아오지 않는다(임시 로그로 inputEnded=true 에서 interrupt 가 대기하는 것을 확인했다). 평소 턴은 입력이 열려 있어 즉시 끝난다. 고침: src/engine.mjs openEngineQuery 의 interrupt() 가 inputEnded 이면 running.close() 로 자식을 바로 멈춘다(card.mjs · session.mjs 는 건드리지 않았다).
 - 대기 중 종료 코드 0: runAsk 가 finish 를 runTask 직후 한 번만 정해서 이후 신호가 반영되지 않았다. close 뒤에 signalled 이면 finish 를 interrupted 로 바꾼다. stream-json 은 마지막 result 가 interrupted 가 아니면 origin background · Stopped: interrupted. 인 result 한 줄을 더 낸다(문서 2 · 7절에 적음).

## 확인 (고치기 전 = e6b6efe, 모의 API)
1. 소비자 4초 정지 파이프, 120KB stream-json. 전: bytes=65536 nonJsonLines=1 endsNL=false types=[turn.start,text.delta×8]. 후: bytes=362586 nonJsonLines=0 endsNL=true 마지막 type=result. --output-format json 200KB | jq: 전 jq exit 5 「Unfinished string at EOF」, 후 jq exit 0 {"finish_reason":"finished"}, 느린 소비자도 JSON ok len=200000.
2. result 줄 ts. 전 null, 후 1797483902624.
3. makeEvent('toString'). 전 TypeError: names is not iterable, isFrozen false. 후 Error: unknown event type "toString", isFrozen true.
4. ask hi --output-format. 전 exit=2 「Invalid value "true"…」, 후 exit=2 「Flag "--output-format" requires a value (one of: text, json, stream-json).」
5. SIGINT (stream-json, 임시 sig.mjs). 알림 턴 중: 전 18.6s 뒤에야 끝나 exit=0 (첫 SIGINT 후 8s 에도 생존), 후 exit=130, last=result/interrupted/background, 5s 안에 종료. 알림 턴 전 대기 중: 전 exit=0 last=result/finished, 후 exit=130 last=result/interrupted/background. 두 경우 모두 종료 3초 뒤 claude 자식 0개(pgrep -P 로 잡은 pid 를 process.kill(pid,0) 으로 확인).
6. 바뀌면 안 되는 출력. 전·후 stdout · stderr · 종료 코드(uuid · ts 정규화) 9건이 SAME: ok · bg · err(400) · bg --max-turns 1 의 text · --json 과 --output-format json. 종료 코드 0/0/1/4.
확인 깨 보기: 1 의 전 판 실패 출력이 그 증거이고, 6 의 비교는 ok 와 bg 출력을 비교해 DIFF 로 잡히는 것을 확인했다.

## 한계
알림 턴 중 중단은 알림 턴의 turn.end 없이 끝나므로(자식을 바로 멈춘다) 그 턴의 비용 · usage 는 result 에 실리지 않는다. 시험 파일은 더하지 않았다. 측정용 node_modules 는 job tmp, worktree 링크 삭제.

### c5 [decision] from=claude-peer-main to=k85 at=2026-12-17T05:17:35Z

검토 통과(c4 결과와 src/engine.mjs interrupt 변경의 호출처 네 곳을 읽음). ea385cf 를 uk merge 로 합치고 push 했다(k70 P2 ~ P5 합치기 권한).
