---
id: 84
type: task
title: "검토: k78 H1 이벤트 스키마 · stream-json diff (agy)"
priority: medium
tags: [service:agy, model:deep]
depends_on: []
collection: [70]
created_at: 2026-12-17T04:40:13Z
updated_at: 2026-12-17T05:02:28Z
completed_at: 2026-12-17T05:02:28Z
status_history: [2026-12-17T04:40:13Z to-do, 2026-12-17T04:40:14Z in-progress, 2026-12-17T05:01:13Z in-review, 2026-12-17T05:02:28Z done]
session: 4770f3c7-3ab0-4367-a6d7-21fc63f37f7f
session_started_at: 2026-12-17T04:40:14Z
session_executor: peer-bridge
session_service: agy
---

## 목표

k78(Claude Code 가 만든 H1: 이벤트 스키마 한 곳과 `ask --output-format stream-json`)의 diff 를 agy 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 고치는 것은 메인 세션이 k78 에 맡긴다.

검토 대상: 브랜치 `worktree-k78-events-stream-json` 의 커밋 `a3eb96e`(기반 main `59c4904`). 바꾼 파일 10개: `src/events.mjs`(새 파일) · `src/engine-runner.mjs` · `src/bridge.mjs` · `src/session.mjs` · `src/tui.mjs` · `src/card.mjs` · `src/index.mjs` · `bin/claude-peer.mjs` · `docs/executor-contract.md` · `README.md`. k78 카드의 c3 `[result]` 에 설계와 확인 결과가 있다. 계획은 `docs/04-improvement-plan.md` 6절 H1 · 7.1절이다. diff 는 `git diff 59c4904 a3eb96e` 로 본다.

## 볼 것

1. **이벤트 정의.** `src/events.mjs` 의 15가지가 실제로 내는 이벤트를 빠짐없이 덮는가. 내는 곳 · 읽는 곳 중 아직 문자열 리터럴로 비교하는 곳이 있는가(`git grep` 으로 센다). 필드 정의와 실제로 내는 필드가 같은가.
2. **호환.** 세션 소켓 RPC · 이벤트 이름이 바뀌지 않았는가(`git diff` 로 본다). `protocol: 2` 를 더한 것이 옛 TUI(`src/tui.mjs`) · `attach` · serve 의 클라이언트를 깨지 않는가.
3. **stream-json.** 모든 줄이 JSON 인가. 마지막 줄이 `result` 인가. `finish_reason` · 종료 코드가 `docs/executor-contract.md` 의 k77 표와 같은가. 백그라운드 알림 턴(`BASH_DEFAULT_TIMEOUT_MS`)이 있을 때 `result` 가 두 줄이고 마지막 줄이 둘째 턴의 것인가. `result` 없이 끝나는 경우(키 없음 · 사용법 오류 · 두 번째 신호)가 문서와 같은가.
4. **바뀌면 안 되는 출력.** `ask` 의 기본 출력 · `--json` 이 `59c4904` 와 같은가.
5. **문서.** `docs/executor-contract.md` 5 · 6절과 README 가 코드와 같은가.
6. 그 밖에 diff 에서 보이는 결함(오류 처리 · 경계값 · 죽은 코드 · 쓰지 않는 export).

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다. 모의 API 만 쓴다(`test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고해 스크립트를 쓴다). 재현하지 못한 것은 「재현 못 함」으로 따로 적는다.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k84/` 하나다.** 스크립트 · 설치 · 로그 · 임시 HOME 을 모두 이 아래에 둔다(임시 HOME 은 `/Users` 밖이어야 한다). 저장소 안에 파일을 만들지 않는다.
- **실행할 판.** `git worktree add --detach $TMPDIR/k84/wt a3eb96e` 와 `git worktree add --detach $TMPDIR/k84/base 59c4904` 로 두 판을 만들고, `package.json` · `package-lock.json` 을 `$TMPDIR/k84/install/` 에서 `npm ci` 한 뒤 두 판에 `node_modules` 심볼릭 링크를 둔다. 끝나면 두 worktree 를 `git worktree remove` 로 지운다(`--force` 를 쓰지 않는다. 링크를 먼저 지운다).
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k78 의 worktree(`.claude/worktrees/k78-events-stream-json`)에 파일을 만들지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- 사용자 broker(`~/.peer-bridge`)와 실제 `~/.claude-peer` · `~/.claude.json` · `~/.claude` · memory 폴더를 대상으로 하지 않는다.

## 끝난 판정

`[result]` 에 결함마다: 심각도(합치면 안 됨 · 합친 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 여섯 가지마다 판정 한 줄. 두 임시 worktree 를 지웠는지.

## 참고

k78, k76(백그라운드 알림 턴), k77(종료 이유 · 종료 코드 표), milestone k70.

## Comments

### c1 [assign] from=main to=k84 at=2026-12-17T04:40:14Z

pbridge card launch 로 시작했다. session=4770f3c7-3ab0-4367-a6d7-21fc63f37f7f service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k84 to=main at=2026-12-17T04:41:22Z

임시 detached worktree 2개 생성(/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k84/wt@a3eb96e, /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k84/base@59c4904) 및 /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k84/install npm ci 완료 · 다음: k78 c3 [result], 설계 문서(docs/04-improvement-plan.md, docs/executor-contract.md) 및 전체 diff(59c4904..a3eb96e) 정적 검토

### c3 [progress] from=k84 to=main at=2026-12-17T04:47:35Z

정적 감사(diff 10파일 · 이벤트 15종 · 필드/문서 대조 · 리터럴 grep) 및 wt npm test(59/59) 완료 · 다음: 모의 API 실행 검증 스크립트(/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k84/verify.mjs)로 stream-json 7종 종료 이유 · 신호 · 백그라운드 턴 · base(59c4904) 회귀 · 소켓 호환 검증

### c4 [result] from=k84 to=main at=2026-12-17T05:01:12Z

k78(H1: `src/events.mjs` · `ask --output-format stream-json`) 커밋 `a3eb96e`(기반 `59c4904`, 10개 파일 diff) 검토 완료. **합치면 안 됨 결함 0건, 합친 뒤 고쳐도 됨 1건, 사소함 4건**(모두 모의 API / 실행 재현 확인). 기존 `npm test` 59/59 통과.

## 임시 worktree 정리
- 생성(검토 전용 detached): `/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k84/wt` (`a3eb96e`), `/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k84/base` (`59c4904`). 코드 수정 금지 카드이므로 `.claude/worktrees/k84-*` 브랜치 worktree 는 만들지 않음.
- 정리: `node_modules` 심볼릭 링크 삭제 뒤 `--force` 없이 `git worktree remove` 로 두 임시 worktree 모두 삭제 완료(`git worktree list` 확인), `$TMPDIR/k84/` 임시 파일 정리 완료.

## 「볼 것」 6가지 판정
1. **이벤트 정의:** 통과(경미 결함 #2·#3) — `EVENTS` 15종이 실제 발행 이벤트를 빠짐없이 덮고 `src/`·`bin/` 세션 이벤트 리터럴 잔존 0건(`src/engine.mjs:794` 는 SDK 메시지 type), 15종 전체 실발행·필드 대조(`badSchema: []`) 일치. 단 `resultEvent` 에 `ts` 부재(#2), `EVENT_FIELDS` 내부 배열 미동결·`makeEvent` 프로토타입 조회(#3).
2. **호환:** 통과 — 세션 소켓 RPC 9종·알림(`session.event`)·이벤트 14종 이름 무변경. 새 `SessionHost`(`a3eb96e`) + 옛 `connectSessionClient`·`applySessionEventToState`(`59c4904`) 연동 시 `snapshot.protocol=2`·모든 이벤트 `protocol=2`·`turn.end.finish_reason="finished"` 및 TUI 상태(`entries`/`settings`/`usage`) 일치 확인; 새 TUI 의 판 1(무 `protocol`) 이벤트 재생도 정상.
3. **stream-json:** 조건부 통과(결함 #1) — 7종 `finish_reason`·종료 코드(`finished` 0 · `denied` 6 · `budget` 3 · `turns` 4 · `rate_limited` 5 · `error` 1[400/401/실행 파일 없음] · `interrupted` 130[턴 중 SIGINT·턴 시작 전 SIGINT·SIGTERM]), 백그라운드 턴(`result` 2줄·마지막 줄 `origin:"background"`, `--query-idle 0` 포함), `result` 없는 종료(키 없음 1 · 사용법 오류 7종 2 · 이중 SIGINT 130) 모두 k77 표·6절과 일치. 단 대용량/역압 파이프에서 stdout flush 없이 `process.exit(code)` 를 호출해 마지막 `result` 줄이 잘림(#1).
4. **바뀌면 안 되는 출력:** 통과 — `base`(`59c4904`) vs `wt`(`a3eb96e`) 8건(`text`·`--json` × 정상·백그라운드·400·`--max-turns 1`) 종료 코드·stdout(`--json` 최상위 및 `background[0]` 키에 `protocol`/`finish_reason` 누출 없음)·stderr 8/8 일치; `--output-format json` 및 `--json --output-format json` 도 동일.
5. **문서:** 통과(경미 결함 #2·#5) — `docs/executor-contract.md` 5절 15종 표·6절과 `README.md` 영/한 절·export 표가 코드와 일치하나, 5절 `ts` 설명에 `result` 의 `ts` 부재(#2), 6절 `result.text` 표에 `interrupted` 설명(#5)이 빠져 있음.
6. **기타 결함:** 죽은 코드·미사용 export 없음(`src/events.mjs` 7개 export 모두 내부 사용 또는 `src/index.mjs` 재노출). 경계값 결함 #1·#3·#4 및 기존 k76/k77 경로 참고 관찰(아래) 확인.

## 결함 목록

### 1. [합친 뒤 고쳐도 됨] stdout flush 없이 `process.exit(code)` 호출로 역압/대용량 파이프에서 JSON 잘림 및 마지막 `result` 유실
- **위치:** `bin/claude-peer.mjs:460-462` (`writeEventLine`), `bin/claude-peer.mjs:512,531`, `bin/claude-peer.mjs:975` (`process.exit(code)`)
- **재현 및 출력 핵심 줄:**
  - `stream-json` 역압 파이프(120KB 정상 응답 / 150KB 400 오류, 소비자 4s 지연):
    - 명령: `node $WT/bin/claude-peer.mjs ask "CASE:big" --base-url <mock> --output-format stream-json --no-context` (파이프 소비자 4s pause)
    - 출력: `code=0 stdoutBytes=131186 nonJson=1 parsedCount=2 types=["turn.start","text.delta"] endsWithNewline=false` (`turn.end` 중간 절단, `result` 줄 유실) / 오류 건 `code=1 stdoutBytes=131192 nonJson=1 types=["turn.start"] endsWithNewline=false`
  - `--output-format json` 실 `jq` 파이프(200KB, 지연 없음, `base --json` 250KB 도 동일):
    - 명령: `node $WT/bin/claude-peer.mjs ask "CASE:big_json" --base-url <mock> --output-format json --no-context | jq -c '{finish_reason, len: (.text | length)}'`
    - 출력: `jq exit=5`, `jq: parse error: Unfinished string at EOF at line 2, column 65534`
  - (`base 59c4904` 의 `process.exit(code)` 에서 이어진 기존 구조이나, k78 이 `| jq` 파이프를 전제로 `--output-format json|stream-json` 을 계약으로 추가했고 `stream-json` 은 `text.delta`·`turn.end`·`result` 로 같은 본문을 3배 출력해 파이프 버퍼 포화 시 "모든 줄 JSON·마지막 줄 `result`" 보장이 깨짐.)
- **고칠 방향:** `main()` 에서 `process.exit(code)` 전에 `process.stdout`·`process.stderr` drain/flush 를 기다리거나(`await new Promise((r) => process.stdout.write('', r))`), `process.exitCode = code` 로 자연 종료되도록 함.

### 2. [사소함] `result` 이벤트에 `ts` 필드 없음 및 문서/주석 불일치
- **위치:** `src/events.mjs:33,132-145` (`resultEvent`), `docs/executor-contract.md:53,71,87-99`
- **재현 및 출력 핵심 줄:**
  - 명령: `node $WT/bin/claude-peer.mjs ask "CASE:ok" --base-url <mock> --output-format stream-json --no-context`
  - 출력: 앞선 `turn.start`·`text.delta`·`turn.end` 는 모두 `ts`(ms 수)가 있으나 `result` 줄만 `lastHasTs=false`, 키 목록 `["protocol","type","threadId","finish_reason","text","is_error","turns","denials","usage","cost_usd","session_id"]` (`resultEvent(evt)` 에 `ts` 가 든 백그라운드 `turn.end` 를 넘겨도 `ts` 누락).
- **고칠 방향:** `resultEvent` 에 `ts: turnEnd.ts ?? Date.now()`(또는 `Date.now()`)를 넣거나, 의도적 제외라면 `docs/executor-contract.md` 5·6절에 `result` 는 `ts` 를 갖지 않음을 명시.

### 3. [사소함] 공개 export `EVENT_FIELDS` 내부 배열 미동결 및 `makeEvent` 의 프로토타입 속성 우회
- **위치:** `src/events.mjs:35-102` (`EVENT_FIELDS`), `src/events.mjs:119-121` (`makeEvent`)
- **재현 및 출력 핵심 줄:**
  - 명령: `node --input-type=module -e "import {EVENT_FIELDS, EVENTS, makeEvent} from '$WT/src/events.mjs'; console.log(Object.isFrozen(EVENT_FIELDS), Object.isFrozen(EVENT_FIELDS[EVENTS.TURN_START])); makeEvent('toString', {})"`
  - 출력: `true false` 후 `TypeError: names is not iterable` (문서화된 `Error: unknown event type "toString"` 대신 `Object.prototype.toString` 이 조회됨).
- **고칠 방향:** `EVENT_FIELDS` 각 배열을 `Object.freeze([...])` 로 동결하고, `makeEvent` 는 `Object.hasOwn(EVENT_FIELDS, type)` 으로 검사.

### 4. [사소함] `--output-format` 값 누락 시 내부 불리언 `"true"` 노출
- **위치:** `bin/claude-peer.mjs:452-454` (`askOutputFormat`)
- **재현 및 출력 핵심 줄:**
  - 명령: `node $WT/bin/claude-peer.mjs ask "hi" --output-format`
  - 출력: `exit=2`, `stdout=""`, `stderr='Error: Invalid value "true" for "--output-format" (one of: text, json, stream-json).'` (같은 파일 `parseStrictNumberFlag:219`·`--accept-from:251` 은 `requires a ... value` 반환).
- **고칠 방향:** `if (raw === true || raw === '') throw new CliUsageError('Flag "--output-format" requires a value (one of: text, json, stream-json).');` 분기 추가.

### 5. [사소함] `docs/executor-contract.md` 6절 `result.text` 표에 `interrupted` 설명 누락
- **위치:** `docs/executor-contract.md:92`, `bin/claude-peer.mjs:511-512`
- **재현 및 출력 핵심 줄:**
  - 턴 중 SIGINT: `code=130`, `result.finish_reason="interrupted"`, `result.text="Stopped: interrupted."`
  - 턴 시작 전(`init` 전) SIGINT: `code=130`, `turn.end.finish_reason="error"`, `result.finish_reason="interrupted"`, `result.text="Error: the query ended without a result"`
  - 문서 92행은 `턴의 답, 한도로 멈췄으면 Stopped: … 문장, 실패했으면 Error: …` 만 적어 `interrupted` 케이스가 빠져 있음.
- **고칠 방향:** 6절 `text` 표에 중단 시(`Stopped: interrupted.`, 턴 시작 전 신호로 query 를 닫은 경우 `Error: …`)를 명시.

## 참고 관찰(기존 k76/k77 범위 · k78 diff 외)
- `bin/claude-peer.mjs:501-506,529-532`: 백그라운드 턴이 시작된 뒤(`engine.close()` 가 이미 `live.endInput()` 을 호출해 입력을 닫은 상태) 첫 `SIGINT` 를 보내면 `onSignal` 이 `engine.interrupt('default')` 를 호출하고 `ask`·`claude` 자식이 응답 시간(8s) 이후에도 종료되지 않아 행 발생(18s SIGKILL 로 확인, `types=[..., "result", "turn.start(background)"]` 에서 멈춤; 두 번째 SIGINT 를 보내야 130 종료). 또 백그라운드 명령 대기 중(`engine.close()` 중, 백그라운드 턴 시작 전) 첫 `SIGINT` 는 `engine.abort()` 후 `finish` 가 이미 확정돼 exit 0 으로 끝남. k78 에서 건드리지 않은 기존 `onSignal` 경로이나 후속 정리 후보로 기록.
- 스타일: `bin/claude-peer.mjs:496,521,531` 에 `format == 'text'`, `format != 'json'`, `format == 'json'` 느슨한 비교 사용(`===`/`!==` 권장).
