---
id: 87
type: task
title: "검토: k79 H3 card 세션 소켓 diff (agy)"
priority: medium
tags: [service:agy, model:deep]
depends_on: []
collection: [70]
created_at: 2026-12-17T05:12:16Z
updated_at: 2026-12-17T05:37:44Z
completed_at: 2026-12-17T05:37:44Z
status_history: [2026-12-17T05:12:16Z to-do, 2026-12-17T05:12:18Z in-progress, 2026-12-17T05:24:49Z in-review, 2026-12-17T05:37:44Z done]
session: 683e7c9e-3225-4d7c-abe6-1e734f00d2d3
session_started_at: 2026-12-17T05:12:17Z
session_executor: peer-bridge
session_service: agy
---

## 목표

k79(Claude Code 가 만든 P2b H3: card 세션에 세션 소켓)의 diff 를 agy 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 고치는 것은 메인 세션이 맡긴다.

검토 대상: 커밋 `17584a1`(기반 main `e6b6efe`). diff 는 `git diff e6b6efe 17584a1` 로 본다. 바꾼 파일: `src/card.mjs` · `src/session.mjs` · `src/engine-runner.mjs` · `src/tui.mjs` · `bin/claude-peer.mjs` · `docs/executor-contract.md`(8절). k79 카드의 c3 `[result]` 에 설계(소켓 경로 · 수명 · 턴 수 셈 · 거절하는 요청)와 확인 결과가 있다. 계획은 `docs/04-improvement-plan.md` 6절 H3, 9절 위험 「uk 계약」이다. uk 가 읽는 계약은 `/Users/uhd/LOCAL/01-01_Projects/skill-kanban/docs/executor-contract.md` 와 `/Users/uhd/LOCAL/01-01_Projects/skill-kanban/plugins/uhd-kanban/skills/uhd-kanban/lib/executors/contract.mjs` 다(읽기만 한다).

## 볼 것

1. **uk 계약.** card 상태 파일 · `cards --json` 의 기존 키 · 값 · 차례 · 종료 코드가 그대로인가. card 의 `maxTurns` · 예산 · `--between-turns` 의 뜻이 바뀌지 않았는가. 소켓으로 들어온 steer · queue 가 턴 수 · 예산 셈을 빠져나가는 길이 있는가.
2. **소켓 보안.** 소켓 파일 · 세션 폴더의 권한(다른 사용자가 붙을 수 있는가), 경로에 카드 이름 · sessionId 를 넣을 때의 경로 조작(`..` · `/` · 긴 이름), 같은 이름의 소켓이 이미 있을 때.
3. **수명.** 카드가 정상 종료 · 오류 · interrupt · SIGTERM · worker 가 죽음(SIGKILL)으로 끝날 때 소켓 파일 · 메타데이터 · `sockPath` 가 어떻게 남는가. 남은 소켓에 `attach` 하면 무엇이 나오는가.
4. **입력.** steer(진행 중 턴) · queue(card 대기열) · replace · configure 거절, interrupt 의 `exitReason`. 턴이 없을 때의 steer.
5. **옛 TUI · 다른 모드.** `attach` 의 `/steer` · `/queue` · `/interrupt`, serve · tui 의 세션 소켓 동작이 e6b6efe 와 같은가. `npm test`.
6. **문서.** `docs/executor-contract.md` 8절이 코드와 같은가.
7. 그 밖에 diff 에서 보이는 결함.

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다. 사용자 화면에 창을 띄우지 않는다. `claude-peer card` 를 임시 HOME · 임시 상태 폴더(`CLAUDE_PEER_CARDS_DIR`) · 임시 세션 폴더(`CLAUDE_PEER_SESSION_DIR`)로 띄우고 `attach` 와 세션 소켓 클라이언트 스크립트로 붙는다. `attach` 화면이 필요하면 python `pty.fork()` 로 띄운다. 모의 API 는 `test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고해 쓴다. 재현하지 못한 것은 「재현 못 함」으로 따로 적는다.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k87/` 하나다.** 스크립트 · 설치 · 로그 · 임시 HOME(`/Users` 밖)을 모두 이 아래에 둔다. 저장소 안에 파일을 만들지 않는다.
- **실행할 판.** `git worktree add --detach $TMPDIR/k87/wt 17584a1` 와 `git worktree add --detach $TMPDIR/k87/base e6b6efe` 로 두 판을 만든다. `17584a1` 의 `package.json` · `package-lock.json` 으로 `$TMPDIR/k87/install/` 에서 `npm ci` 하고 두 판에 `node_modules` 심볼릭 링크를 둔다. 끝나면 링크를 지우고 두 worktree 를 `git worktree remove` 로 지운다(`--force` 를 쓰지 않는다).
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k79 의 worktree(`.claude/worktrees/k79-p2b-h3-card-socket`)에 파일을 만들지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- 사용자 broker(`~/.peer-bridge`)와 실제 `~/.claude-peer` · `~/.claude.json` · `~/.claude` · memory 폴더를 대상으로 하지 않는다. 사용자 화면에 창을 띄우지 않는다.

## 끝난 판정

`[result]` 에 결함마다: 심각도(합치면 안 됨 · 합친 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 일곱 가지마다 판정 한 줄. 두 임시 worktree 를 지웠는지.

## 참고

k79, k76(steer · queue), k77(종료 이유), k78(`src/events.mjs`), milestone k70.

## Comments

### c1 [assign] from=main to=k87 at=2026-12-17T05:12:18Z

pbridge card launch 로 시작했다. session=683e7c9e-3225-4d7c-abe6-1e734f00d2d3 service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k87 to=main at=2026-12-17T05:13:12Z

임시 detached worktree 준비 완료(/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k87/wt @ 17584a1, /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k87/base @ e6b6efe; 읽기 전용 검토 카드이므로 저장소 내 작업 브랜치 worktree 는 만들지 않음). 다음: k79 설계·계약 문서 및 6개 변경 파일 diff 정밀 검토.

### c3 [progress] from=k87 to=main at=2026-12-17T05:19:42Z

6개 변경 파일 diff 및 uk 계약 문서 정밀 검토 완료. 의심 결함 6건(maxTurns/예산 우회 및 delivered:started 경합, between-turns 종료/실패 무시, inputs.end/host.stop 소켓 파괴로 오류 미전달, 소켓 보안·sun_path 길이·동일 소켓 덮어쓰기, SIGKILL/소켓 실패 시 sockPath 불일치, 옛 TUI turn.input 미표시) 도출. 다음: npm test 및 모의 API·PTY 재현 스크립트 실행.

### c4 [result] from=k87 to=main at=2026-12-17T05:24:48Z

k87 검토 결과: 커밋 17584a1(기반 e6b6efe, 6개 파일 diff) 정적 검토 + 모의 SSE API / Python pty.fork() / uk contract.mjs 실행 검증 완료. 합치기 전 수정이 필요한 결함 3건(합치면 안 됨), 후속 수정 결함 3건(합친 뒤 고쳐도 됨), 사소함 1건 확인.

[worktree 정리]
- 생성·사용한 임시 detached worktree 2개(`/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k87/wt` @ 17584a1, `.../T/k87/base` @ e6b6efe)의 `node_modules` 심볼릭 링크를 지운 뒤 `--force` 없이 `git worktree remove` 로 모두 삭제했고, 임시 폴더(`$TMPDIR/k87`)도 삭제 완료(`git worktree list` 확인 완료). 읽기 전용 검토 카드이므로 저장소 내 작업 브랜치 worktree 는 만들지 않았고 코드·문서도 수정하지 않음.

[결함 목록]

1. [합치면 안 됨] `session.steer` 가 `delivered: "started"` 로 실행될 때 `maxTurns` · `maxBudgetUsd` 한도 우회 및 오류 결과 무시
- 위치: `src/card.mjs:759-772`, `src/card.mjs:865-869`, `src/engine-runner.mjs:843-856`, `src/engine-runner.mjs:1040-1046`
- 원인: 진행 중 턴에 들어온 `steer` 를 Claude Code 가 앞 턴 종료 뒤 별도 턴(`delivered: "started"`)으로 처리하면 ① Claude Code 가 턴마다 `maxTurns` 를 새로 세어 `--max-turns` 를 초과 실행하고 ② `runCardWorker` 가 `steer` 턴 완료 전에 `remainingLimits(state, usedTurns + inputs.extraTurns, engine.totalCostUsd)` 를 계산해 대기열 작업까지 추가 실행하며 ③ 대기열/between-turns 가 없을 때 `endEngine({ state: 'done' })` 가 `started` 턴의 실패(API 오류 등)를 무시하고 카드를 `done`/`finished` 로 끝냄.
- 재현(모의 SSE API + `connectSessionClient` 실측):
  - `--max-turns 1` 카드의 지연 텍스트 턴에 `session.steer`: `totalApiRequests: 2, steerDelivered: "started", steerTurns: 1, finalState: ["done","finished"]`
  - `--max-turns 2` 카드의 턴 1 중 `session.steer` + `session.queue`: `totalApiRequests: 3, steerDelivered: "started", queueDelivered: "started", finalState: ["done","finished"]`
  - `--max-budget-usd 0.05` 카드에서 턴 2(`steer`, `started`)가 $0.140012 소비 후에도 대기열 턴 3 실행: `totalApiRequests: 3, steerCost: 0.140012, queueText: "r3", finalState: ["done","finished"], finalCostUsd: 0.140164`
  - `steer`(`started`) 턴에 API 400 오류: `steerIsError: true, steerText: "Error: API Error: 400 simulated fatal api error on steer turn", finalState: ["done","finished",null]`
- 고칠 방향: `runCardWorker` 가 다음 작업의 `remainingLimits()` 계산 또는 `end()` 진입 전에 진행 중인 `steer` 턴이 모두 끝나 `extraTurns` · `totalCostUsd` · 실패/한도 상태가 정산되도록 대기하고, `usedTurns >= state.maxTurns` 등으로 남은 한도가 없을 때는 `steer` 가 별도 턴으로 실행되지 못하게 막거나 `started` 턴 결과를 카드 최종 상태 판정에 반영.

2. [합치면 안 됨] `--between-turns` 실행 중 대기열 입력이 들어오면 종료 코드 4(`done`) 및 오류 종료(1/2/3/시그널/timeout `failed`)를 무시하고 재실행 (uk 계약 6절 위반)
- 위치: `src/card.mjs:805-827` (`822: } else if (inputs.hasQueued()) {`)
- 원인: `betweenTurns()` 가 종료 코드 2(`failed`)나 4(`done`)를 반환해도 `out.prompt === undefined` 이므로 `else if (inputs.hasQueued())` 분기가 `out` 을 덮어쓰고 대기열 작업을 돌린 뒤 `--between-turns` 를 다시 호출함. uk 계약 6절(exit 4 → `done`/`finished`, 1/2/3/오류/timeout → `failed`, 「다시 실행하지 않는다」) 위반.
- 재현(800ms 지연 뒤 exit 2 / exit 4 를 내는 `--between-turns` 실행 중 `session.queue` 전송):
  - exit 2: `btExitCode: 2, btCallCount: 2, totalApiRequests: 2, queueResultText: "reply 2"`
  - exit 4: `btExitCode: 4, btCallCount: 2, totalApiRequests: 2, queueResultText: "reply 2"`
- 고칠 방향: `src/card.mjs:822` 를 `} else if (out.idle && inputs.hasQueued()) {` 로 제한해 `betweenTurns()` 가 종료·실패(`!out.idle && out.prompt === undefined`)를 냈으면 즉시 `await end(out)` 로 종료.

3. [합치면 안 됨] `finish()` 에서 `inputs.end()` 직후 `host.stop()` 이 동기적으로 `socket.destroy()` 를 호출해 대기열 RPC 가 문서의 종료 오류를 받지 못함
- 위치: `src/card.mjs:691-692`, `src/session.mjs:190-193`, `src/session.mjs:285`, `docs/executor-contract.md:155`
- 원인: `inputs.end("card session <shortId> ended: <state>")` 가 reject 한 waiter 의 JSON-RPC 오류 프레임이 마이크로태스크에서 `socket.write` 되기 전에 `host.stop()` 이 동기적으로 `socket.destroy()` 를 호출하므로 클라이언트는 `Session connection closed` 만 받음(대조적으로 `remainingLimits` `blocked` 는 `await engine.abort()` 로 마이크로태스크가 돌아 `card session <shortId> is blocked: turns` 가 전달됨). 또한 `endEngine(ended)` 대기 중에도 `inputs.end()` 전이라 새 입력이 받아들여졌다 끊김.
- 재현(턴 진행 중 `session.queue` 후 `session.interrupt` 전송):
  - `interruptRes: {"interrupted":true}`, `queueErrorGot: {"err":"Session connection closed","code":null}` (문서 155줄 기대값: `"card session <shortId> ended: failed"`).
  - 대조(`--max-turns 1` `blocked`): `queueErrorGot: {"err":"card session 0d55616e is blocked: turns","code":-32000}`.
- 고칠 방향: `end()` 진입 시(또는 `host.stop()` 전) `inputs.end()` 호출 후 오류 응답이 클라이언트에 flush 되도록 `socket.end()` + 짧은 드레인 대기 후 `destroy()`.

4. [합친 뒤 고쳐도 됨] `SessionHost` 의 `sessionId` 경로 조작 미검증, 기존 활성 소켓 무단 덮어쓰기, macOS `sun_path` 103바이트 초과
- 위치: `src/session.mjs:58-60`, `src/session.mjs:108-112`, `src/card.mjs:169-174`, `bin/claude-peer.mjs:648`
- 원인: ① `SessionHost` 생성자가 `sessionId` 의 `..`/`/` 를 검사하지 않아 `sessionDir` 바깥 경로에 `.sock`/`.json`/`.jsonl` 을 만들고 `stop()` 시 삭제함(`claude-peer card` 는 UUID 를 쓰므로 직접 노출되진 않으나 `SessionHost` / `card-worker` 에 검증 부재; `--name '../../evil'` 은 메타데이터 JSON 에만 들어가 안전). ② `SessionHost.start()` line 109 가 살아 있는 PID 소유 소켓인지 확인 없이 `fs.rmSync(this.sockPath)` 후 덮어씀. ③ 카드 `sessionId` 가 36자 UUID(`<uuid>.sock` = 41바이트)라 macOS `sun_path` 103바이트 제한상 `CLAUDE_PEER_SESSION_DIR` 이 62바이트 이상(예: `$TMPDIR` 하위 경로)이면 `listen EINVAL` 로 소켓이 열리지 않음.
- 재현:
  - `new SessionHost({ sessionId: '../canary', sessionDir: sub })`: `startErr: null, escapedSockExists: true, escapedMetaExists: true, canaryDeletedAfterStop: true`
  - 동일 `sessionId: 'sameid'` 로 `SessionHost` 2개 기동: `h2StartErr: null, connectedToName: "second"`
  - 127바이트 `sockPath` 로 `claude-peer card`: `session socket not opened: listen EINVAL: invalid argument ...`
- 고칠 방향: `SessionHost` · `card-worker` 에서 `sessionId` 형식 검증(`..`/`/` 차단), `start()` 에서 살아 있는 기존 메타데이터 PID 확인 시 덮어쓰기 거부, macOS `sun_path` 초과 시 단축 파일명 또는 명확한 안내 검토.

5. [합친 뒤 고쳐도 됨] `stopCard()` SIGKILL 폴백 시 `stopped` 상태에 `sockPath` non-null 및 소켓 파일 잔존 + 소켓 열기 실패 시 `finish()` 가 `sockPath: null` 을 씀 (문서 8절 불일치)
- 위치: `src/card.mjs:693`, `src/card.mjs:910-920`, `docs/executor-contract.md:138`, `docs/executor-contract.md:140`
- 원인: ① `stopCard()` 가 SIGTERM 미응답 worker 를 SIGKILL 로 끝낸 뒤 상태 파일에 `state: 'stopped'` 를 쓰면서 `sockPath: null` 갱신 및 `.sock`/`.json`/`.jsonl` 삭제를 하지 않아 문서 138줄(「상태가 마지막 값이면 소켓 파일은 없다」)과 불일치. ② 소켓 열기 실패(`host = null`) 후에도 `finish()` line 693 이 `sockPath: null` 을 기록해 문서 140줄(「상태 파일의 `sockPath` 는 적지 않는다」)과 불일치.
- 재현:
  - worker 에 `SIGSTOP` 후 `claude-peer stop <id>`: `finalState: ["stopped","stopped",null], sockPathStillNonNull: ".../ef4d3eb8-...sock", sessFilesLeft: [".json",".jsonl",".sock"]`
  - 소켓 열기 실패(`listen EINVAL`) 카드: `hasSockPathWhileRunning: false, hasSockPathAfterFinish: true, sockPathAfterFinish: null`
- 고칠 방향: `stopCard()` SIGKILL 경로에서 `current.sockPath` 의 소켓·메타데이터·로그를 지우고 `sockPath: null` 을 기록. `finish()` 는 `...(host ? { sockPath: null } : {})` 로 분기하거나 문서를 일치시킴.

6. [합친 뒤 고쳐도 됨] 옛 TUI(`attach`)가 `turn.input` 이벤트를 처리하지 않아 `/steer` 입력이 화면에 전혀 표시되지 않음
- 위치: `src/tui.mjs:50-84`, `src/tui.mjs:247`, `src/engine-runner.mjs:1043-1044`
- 원인: `applySessionEventToState()` 에 `EVENTS.TURN_INPUT` 분기가 없고 `case 'send':` 도 상태 줄을 갱신하지 않아, `attach` 에서 `/steer <prompt>` 전송 시 모델에는 들어가지만 화면에는 아무 표시도 남지 않음.
- 재현(Python `pty.fork()` 로 `claude-peer attach k87pty` 실행 후 `/steer PTY_STEER_MARKER`, `/queue PTY_QUEUE_MARKER` 입력):
  - `ptyExitCode: 0, req2HasSteer: true, req3HasQueue: true, screenShowsSteerTranscriptEntry: false, screenShowsQueueTranscriptEntry: true`
- 고칠 방향: `applySessionEventToState()` 에 `case EVENTS.TURN_INPUT:` 분기를 추가해 사용자 steer 입력을 화면 목록에 표시.

7. [사소함] 문서 8절 표 누락 및 `SIGTERM` 중 `finish()` 중복 진입 여지 / 헤더 예산 표시
- 위치: `docs/executor-contract.md:148-150`, `src/card.mjs:690-697`, `src/card.mjs:705-713`, `src/card.mjs:765`
- 내용: ① 8절 표 `session.steer` 의 「진행 중인 턴 없음」 칸에 `idle` 즉시 깨움 명시가 빠졌으나 실제 코드는 즉시 깨움(실측: `--idle-poll 5` 에서 `wakeMs: 477ms`). ② `finish()` 진행 중(`await host?.stop()`) `SIGTERM` 이 오면 `stopping` 가드가 없어 `finish()` 가 두 번 돌 여지 있음(재현 못 함, 코드 검토). ③ 작업마다 `engine.updateSettings({ maxTurns, maxBudgetUsd })` 가 `config.updated` 를 내어 attach 헤더 예산이 총 예산이 아닌 잔여 예산으로 바뀜.
- 고칠 방향: 문서 표 보완, `finish()` 1회 실행 가드 추가.

[「볼 것」 7항목 판정]
1. uk 계약: 불합격 — `cards --json` 22개 키·차례·값·종료 코드 및 uk `contract.mjs` 검증(`ukErr: null`)은 통과했으나, `steer(started)` 한도 우회(D1)와 `--between-turns` exit 2/4 무시(D2)가 계약 위반.
2. 소켓 보안: 조건부 — `sessionDir`(0700)·`.sock`/`.json`/`.jsonl`(0600) 권한, symlink·`/tmp` 차단, `--name` 경로 안전성은 양호하나 `sessionId` 경로 조작·활성 소켓 덮어쓰기·macOS `sun_path` 103바이트 제한 문제 확인(D4).
3. 수명: 조건부 — 정상/오류/interrupt/SIGTERM 정리 및 직접 SIGKILL 시 `process_gone` · `attach` exit 1 · 다음 `SessionHost` 정리는 동작하나, `stopCard()` SIGKILL 폴백과 소켓 열기 실패 시 `sockPath`·파일 처리가 문서와 불일치(D5).
4. 입력: 불합격 — `steer`(도구 턴 중 `steered` · idle 중 대기열+즉시 깨움)·`queue`·`replace`(-32602)·`configure`(-32601)·`interrupt`(`failed`/`error`/`Stopped: interrupted.`, idle 시 `false`) 기본 경로는 맞으나, 종료 시 대기열 RPC 오류 미전달(D3) 및 `steer(started)` 경합(D1) 결함.
5. 옛 TUI · 다른 모드: 조건부 — `npm test` 59/59 통과, `serve`/`tui` `SessionHost` 기본값 및 `tui --no-bridge` 는 `e6b6efe` 와 동등하고 `/steer`·`/queue`·`/interrupt` 동작하나, 옛 TUI 에서 `/steer` (`turn.input`)가 화면에 보이지 않음(D6).
6. 문서: 불합격 — 8절 전반은 맞으나 대기열 종료 오류(D3), `steer(started)` 한도/오류(D1), 소켓 실패 `sockPath`(D5), `stopCard()` SIGKILL 후 소켓 잔존(D5), `steer` idle 즉시 깨움 표기(D7)가 코드와 불일치.
7. 그 밖의 결함: `SIGTERM` 중 `finish()` 재진입 여지(재현 못 함, 코드 검토) 및 매 작업 `config.updated` 발행에 따른 attach 헤더 잔여 예산 표시(D7).
