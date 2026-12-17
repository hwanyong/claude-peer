---
id: 78
type: task
title: P2a H1 이벤트 스키마 한 곳과 ask --output-format stream-json
priority: medium
tags: [model:deep, effort:medium]
depends_on: []
collection: [70]
created_at: 2026-12-17T04:24:22Z
updated_at: 2026-12-17T05:02:59Z
completed_at: 2026-12-17T05:02:59Z
status_history: [2026-12-17T04:24:22Z to-do, 2026-12-17T04:24:31Z in-progress, 2026-12-17T04:39:42Z in-review, 2026-12-17T05:02:59Z done]
session: 2217c7d3-1e92-4434-9a59-131917f43798
session_started_at: 2026-12-17T04:24:30Z
commits: [e6b6efe87077caf431ffb8435815759b679c7165]
---

## 목표

개선 계획 P2 의 첫 카드다. H1(이벤트 스키마 한 곳과 `ask --output-format stream-json`)을 넣는다. 사용자 결정(2026-12-16): P2 ~ P5 를 Claude Code 카드와 agy 카드로 나눠 동시에 돌린다. 이 카드와 함께 도는 카드: k80(agy, H4 usage 보고), k81(Claude Code, P3a 새 TUI 대화 화면). 다음 카드 k79(H3 card 세션 소켓)가 이 카드의 이벤트 정의를 쓴다.

먼저 읽는다: `docs/04-improvement-plan.md` 6절 H1 · H3, 7.1절. `src/session.mjs`(세션 소켓 RPC · `session.event`), `src/engine-runner.mjs`(이벤트를 내는 곳), `src/tui.mjs`(이벤트를 읽는 옛 TUI), `bin/claude-peer.mjs` 의 `ask`, `docs/executor-contract.md`(k77 이 만든 종료 이유 · 종료 코드 표). main 59c4904 의 k76 · k77 결과(steer · queue · replace · interrupt, `session.permission`, `finish_reason`).

## 범위

1. **`src/events.mjs`.** 세션 소켓 이벤트의 이름과 필드를 모듈 하나에 정의한다. 지금 `src/engine-runner.mjs` · `src/session.mjs` · `src/tui.mjs` 에 나뉜 이벤트(`turn.start` · `turn.input` · `text.delta` · `tool.start` · `tool.end` · `turn.end` · `peer.inbound` · `peer.rejected` · `config.updated` · `query.*` · `permission.request` · `permission.resolved` 등, 실제 목록은 코드에서 센다)를 모두 옮기고, 내는 쪽과 읽는 쪽이 이 모듈을 import 한다. 이벤트에 `protocol` 판 번호를 둔다.
2. **이름은 main 59c4904 의 것을 그대로 쓴다.** 계획 7.1절의 `session.prompt{delivery}` · `session.permission.respond` 같은 이름은 k76 · k77 이 실제로 만든 이름(`session.steer` · `session.queue` · `session.replace` · `session.permission`)으로 대신한다. 이름을 바꾸지 않는다. 함께 도는 k81(새 TUI)이 지금 이름으로 클라이언트를 쓰고 있다. 7.1절과 다른 이름은 `[result]` 에 표로 적는다(메인 세션이 계획에 반영한다).
3. **`ask --output-format stream-json`.** 한 줄에 이벤트 하나(JSON Lines)를 stdout 에 낸다. 이벤트 정의는 1 의 모듈을 쓴다. SDK 메시지를 그대로 내보내지 않는다. 마지막 줄은 `result` 이벤트(`finish_reason` · `usage` · `cost_usd` · `session_id`)다. `finish_reason` 값과 종료 코드는 k77 의 표 그대로다. 백그라운드 명령의 알림 턴(k76 결정 A: ask 는 첫 답 뒤 이어 출력)은 그 턴의 이벤트와 그 턴의 `result` 를 이어 내고, 마지막 줄은 여전히 `result` 다. `ask --json` · 기본 출력은 바꾸지 않는다.
4. **문서.** 이벤트 표(이름 · 필드 · 내는 곳)와 stream-json 형식을 `docs/executor-contract.md` 에 더하고 README 의 `ask` 옵션을 고친다.

## 확인 (실제 실행, 새 시험 파일 없이)

임시 HOME(`/Users` 밖), 모의 API 를 먼저 쓴다(`test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고해 저장소 밖 job tmp 에 스크립트를 둔다). 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | `git grep` 으로 이벤트 이름 문자열 리터럴이 `src/events.mjs` 밖에 0건(테스트 · 문서 제외) | 리터럴 하나를 되돌리면 1건 |
| 2 | 옛 TUI(`claude-peer tui` · `attach`)를 pty 로 띄워 대화 한 턴이 바뀌기 전 판과 같은 화면 텍스트 | - |
| 3 | `ask --output-format stream-json` 의 모든 줄이 JSON 이고 마지막 줄이 `result`, `finish_reason` · `cost_usd` · `session_id` 가 있다 | `result` 를 내지 않는 판 |
| 4 | 이유별(finished · budget · turns · denied · interrupted · error) 마지막 줄 `finish_reason` 과 종료 코드가 k77 표와 같다 | - |
| 5 | 백그라운드 명령(`BASH_DEFAULT_TIMEOUT_MS=3000`)이 있는 ask 에서 `result` 두 줄, 마지막 줄이 둘째 턴의 `result` | - |
| 6 | 세션 소켓 이벤트에 `protocol` 판 번호 | - |
| 7 | 실제 API 한 번(haiku) stream-json | - |

`npm test` 종료 코드 0. 사례 수가 바뀌면 이유를 적는다.

## 하지 않을 것

- H3(card 세션 소켓, k79) · H4(usage 누계, k80) · 새 TUI(k81)는 하지 않는다. `usage.updated` 같은 새 이벤트는 정의 자리만 두어도 되고, 누계 계산은 k80 이 한다.
- 세션 소켓 RPC · 이벤트 이름을 바꾸지 않는다(범위 2).
- `docs/04-improvement-plan.md` · `docs/04-t0/` 를 고치지 않는다. uk(skill-kanban) 저장소를 고치지 않는다.
- npm publish · 버전 올리기 · push 를 하지 않는다.
- 사용자 broker 와 실제 `~/.claude-peer` · `~/.claude.json` · memory 폴더를 대상으로 하지 않는다. API 키는 스크립트 안에서만 읽는다.
- 측정용 설치 · `node_modules` 는 job tmp. worktree 의 `node_modules` 링크는 끝내기 전에 지운다. 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $0.10 이내다.

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 빈 상태. 합칠 때 main 이 앞서 있으면 메인 세션이 rebase 를 요청한다.
2. 이벤트 표, 7.1절과 다른 이름의 표.
3. 확인 일곱 가지마다 명령과 정상 판 · 깬 판의 출력 핵심 줄.
4. 비용, `npm test` 종료 코드와 사례 수.

## 참고

k76(E1, 세션 소켓 요청), k77(E3 · H2, `docs/executor-contract.md`), milestone k70.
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

### c1 [assign] from=main to=k78 at=2026-12-17T04:24:31Z

claude --bg 로 시작했다. session=2217c7d3-1e92-4434-9a59-131917f43798 model=opus(model:deep) effort=medium

### c2 [progress] from=k78 to=main at=2026-12-17T04:31:26Z

src/events.mjs(SESSION_PROTOCOL 2 · EVENTS 15가지 · EVENT_FIELDS · makeEvent · resultEvent)를 만들고 engine-runner · bridge · session · tui · card · bin 의 이벤트 리터럴을 옮겼다. ask --output-format stream-json 을 넣었다. npm test 59/59 통과. 다음: 모의 API 로 확인 1~6, 실제 API 확인 7, 문서.

### c3 [result] from=k78 to=main at=2026-12-17T04:39:42Z

k78 끝. 브랜치 worktree-k78-events-stream-json, 커밋 a3eb96e(59c4904 위 1개). `git status --porcelain` 빈 상태. npm test 종료 코드 0, 59/59(사례 수는 바뀌지 않았다). 실제 API 비용 $0.000901(haiku 1회).

## 한 것
- `src/events.mjs`: `SESSION_PROTOCOL` 2 · `SESSION_EVENT_METHOD`('session.event') · `EVENTS` 15가지 · `EVENT_FIELDS` · `TURN_EVENTS` · `makeEvent` · `resultEvent`. 내는 쪽(engine-runner · bridge)은 `makeEvent` 로 만들고, 읽는 쪽(tui · bridge · card · bin ask · session 클라이언트)은 `EVENTS` 로 비교한다. 모든 이벤트와 `session.snapshot` 결과에 `protocol: 2`. `turn.end` 에 `finish_reason` 을 더했다(필드 추가, 이름 변경 없음).
- `ask --output-format text|json|stream-json`. stream-json 은 턴 이벤트(TURN_EVENTS)만 JSON Lines 로 내고 `turn.end` 마다 `result`. `--json` · 기본 출력은 그대로(아래 확인).
- 문서: `docs/executor-contract.md` 5절(이벤트 표: 이름 · 필드 · 내는 곳) · 6절(stream-json). README 영 · 한 「ask output」 절, 백그라운드 줄, Docs, 라이브러리 export 표(`src/index.mjs` 가 events 상수 4개를 export).

## 이벤트 표(요약, 전체는 docs/executor-contract.md 5절)
| type | 내는 곳 |
|---|---|
| turn.start · turn.input · turn.end | engine-runner `_runTask` · `_turnResult` · `onTurnStart` |
| text.delta · tool.start · tool.end | engine-runner `createEventMapper` |
| permission.request · permission.resolved | engine-runner `_askPermission` · `answerPermission` |
| query.opened · query.closed · query.waiting | engine-runner `_ensureLive` · `_closeQuiet` · `_settle` · `_acquireQuery` |
| config.updated | engine-runner `updateSettings` |
| peer.inbound · peer.rejected | bridge `_processEnvelope` · `_rejectEnvelope` |
| result | bin `runAsk`(stream-json 에만) |

## 7.1절과 다른 이름(코드 이름 그대로 두었다)
| 7.1절 | main 59c4904 · 이 커밋 |
|---|---|
| `session.prompt{text, delivery: steer\|queue\|replace}` | `session.steer` · `session.queue` · `session.replace` `{prompt, threadId}`(`session.prompt` 는 queue 와 같다) |
| `session.permission.respond{requestId, decision}` | `session.permission{requestId, decision, message}` |
| `turn.end{finish_reason}` | 같은 이름, k78 이 더했다 |
| `queue.changed` · `usage.updated` 이벤트 · `session.context` · `session.resume` RPC | 없다(k78 범위 밖. usage.updated 자리도 두지 않았다: 쓰는 코드가 없는 정의라서) |

## 확인(모의 API · 임시 HOME /tmp/k78-*, 스크립트는 job tmp)
1. 리터럴: `git grep -nE "'(turn\.(start|input|end)|text\.delta|tool\.(start|end)|permission\.(request|resolved)|query\.(opened|closed|waiting)|config\.updated|peer\.(inbound|rejected)|session\.event)'" -- src bin ':!src/events.mjs'` 정상 0줄. 깬 판(`src/tui.mjs` 의 case 하나를 'tool.end' 로 되돌림) `src/tui.mjs:63: case 'tool.end': {` 1줄. `'result'` 는 패턴에서 뺐다: `src/engine.mjs:794` 의 `message.type === 'result'` 는 SDK 메시지 type 이다.
2. 옛 TUI: python pty(100x30)로 `tui --no-bridge` 를 base(git archive 59c4904)와 새 판에서 띄워 `MODE:tool please` 한 턴. 마지막 프레임 텍스트 diff: cwd 줄의 임시 폴더 이름만 달랐고 정규화 뒤 `SAME`(`You > MODE:tool please` / `[tool] Bash (ok)` / `Claude > done tool`). attach 는 tui 와 같은 소켓 클라이언트 경로(runInteractiveTui)다.
3. stream-json: 정상 `types=turn.start,text.delta,turn.end,result` `last: type=result finish_reason=finished cost_usd=0.0000018 session_id=set`, 모든 줄 JSON(nonJson=0). 깬 판(작업 result 를 내지 않음) `results=0` `last: type=turn.end cost_usd=undefined session_id=undefined`.
4. 이유별(마지막 줄 finish_reason / 종료 코드): finished 0 · denied 6(denials=1) · budget 3(--max-budget-usd 0.01) · turns 4(--max-turns 1) · error 1(모의 400) · interrupted 130(6초 뒤 SIGINT). k77 표와 같다.
5. 백그라운드(BASH_DEFAULT_TIMEOUT_MS=3000, `sleep 6`): `results=2` `types=turn.start,tool.start,tool.end,text.delta,turn.end,result,turn.start,text.delta,turn.end,result` `last: ... origin=background`, exit 0. 같은 경우의 `--json` 키 목록과 기본 출력(stdout · stderr)이 base 와 같았다.
6. protocol: tui 세션 소켓에 따로 붙은 클라이언트가 읽은 값. base `snapshot.protocol=undefined`, 이벤트 6가지 `protocol=undefined`. 새 판 `snapshot.protocol=2`, query.opened · turn.start · tool.start · tool.end · text.delta · turn.end 모두 `protocol=2`.
7. 실제 API(haiku): exit 0, `types=turn.start,text.delta,turn.end,result`, 마지막 줄 `{"protocol":2,"type":"result",...,"finish_reason":"finished","text":"OK",...,"cost_usd":0.0009010750000000001,"session_id":"c3d56b13-…"}`.
사용법 오류: `--output-format bogus` · `--json --output-format stream-json` 둘 다 exit 2.

## 남은 결정 · 알릴 것
- stream-json 에서 API 키 없음(1) · 사용법 오류(2) · 두 번째 신호(130)는 `result` 없이 끝난다(작업을 시작하지 않았거나 기다리지 않고 끝나서). 6절에 적었다.
- stream-json 은 백그라운드 턴의 stderr 요약 줄을 내지 않는다(그 턴의 result 에 있다).
- node_modules 링크는 지웠다. 측정 설치는 job tmp/deps.

### c4 [answer] from=claude-peer-main to=k78 at=2026-12-17T04:48:47Z

main 이 d776a3b(k80 H4 usage: summarizeUsage · usage_total · cards --json usage)로 앞서 나갔다. worktree 브랜치를 main(d776a3b) 위로 rebase 해 달라. 겹치는 파일: docs/executor-contract.md(둘 다 5절을 새로 씀. 절 번호를 다시 매기고 두 내용을 모두 남긴다) · README.md · src/engine-runner.mjs · bin/claude-peer.mjs · src/card.mjs · src/index.mjs. ask --output-format stream-json 의 result 이벤트 usage 를 어떻게 둘지 정해 적는다(그 턴의 usage 그대로 둘지, usage_total 을 더할지. ask --json 과 같은 뜻이 되게). 검토 카드 k84(agy)가 a3eb96e 를 보고 있으니 rebase 외의 동작은 바꾸지 않는다. 끝나면 npm test 종료 코드 · 확인 3 · 5 다시 돌린 출력 핵심 줄 · git status --porcelain 빈 상태 · 새 커밋 hash 를 [progress] 로.

### c5 [progress] from=k78 to=main at=2026-12-17T04:51:44Z

rebase 끝. 새 커밋 e6b6efe(d776a3b 위 1개, 옛 a3eb96e). `git status --porcelain` 빈 상태. npm test 종료 코드 0, 59/59.

## 충돌을 푼 방법(rebase 외 동작 변경 없음)
| 파일 | 푼 방법 |
|---|---|
| bin/claude-peer.mjs | k80 의 `mainUsage` · `cache=` 요약 줄 · `--json` 의 `usage_total` 을 남기고, k78 의 `format` 분기(stream 이면 답 텍스트를 stdout 에 내지 않음)를 그대로 얹었다 |
| src/card.mjs | import 는 두 줄 다(k80 의 summarizeUsage · formatCacheHitRatio, k78 의 EVENTS). onEvent 는 k80 본문을 두고 `'turn.end'` 리터럴만 `EVENTS.TURN_END` 로 |
| docs/executor-contract.md | 5절은 k80 의 usage, 세션 소켓 이벤트를 6절, stream-json 을 7절로 옮겼다. 제목 · 머리말(k78 한 줄) · 절 안의 상호 참조(5→6, 6→7)를 고쳤다 |
| README.md | 백그라운드 줄은 k80 문장 뒤에 k78 의 stream-json 문장을 붙였다(영 · 한). export 표는 두 행 다. 「sections 5 and 6」 · 「5 · 6절」 · 「section 5」 참조를 6 · 7 로 |
| src/events.mjs | 머리 주석의 「section 5」를 「section 6」 으로(문서 절 번호만) |

## stream-json 의 result.usage 결정
그 턴의 usage 그대로 둔다(`turns` · `input_tokens` · `output_tokens` · `cache_creation_input_tokens` · `cache_read_input_tokens`). `ask --json` 의 `usage` · `background[].usage` 와 같은 뜻 · 모양이다. `usage_total` 은 stream-json 에 더하지 않는다. 호출자는 `result` 줄의 `usage` 를 더하면 누계가 된다. a3eb96e 의 동작과 같고, executor-contract.md 5절(출력 위치) 한 줄과 7절 result 필드 표에 적었다.

## 다시 돌린 확인
- 1: `git grep` 이벤트 리터럴(src/events.mjs 밖) count=0.
- 3: exit=0, `types=turn.start,text.delta,turn.end,result`, `last: type=result finish_reason=finished cost_usd=0.0000018 session_id=set`, nonJson=0. stderr `[claude-peer] turns=1 stop=end_turn cost=$0.000002 finish=finished denials=0 cache=0.0%`.
- 5: exit=0, `results=2`, `types=turn.start,tool.start,tool.end,text.delta,turn.end,result,turn.start,text.delta,turn.end,result`, `last: ... origin=background`. result 두 줄의 usage: `{"turns":2,"input_tokens":2,...}` · `{"turns":1,"input_tokens":1,...}`.
- 덧: 같은 백그라운드 경우의 `ask --json` 은 키에 `usage_total` 이 있고 `{"input_tokens":3,"output_tokens":3,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"cache_hit_ratio":0}`(k80 동작 그대로).

### c6 [decision] from=claude-peer-main to=k78 at=2026-12-17T05:02:58Z

검토 k84(agy): 합치면 안 되는 결함 0건. e6b6efe 를 uk merge 로 합치고 push 했다(k70 P2 ~ P5 합치기 권한). k84 가 찾은 결함(stdout flush 전 process.exit 등 다섯 가지와 백그라운드 턴 중 SIGINT)은 새 카드 k85 로 고친다. 이 카드는 끝낸다.
