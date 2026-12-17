---
id: 90
type: task
title: P4 새 TUI 세션 목록 · peek · attach · /sessions (agy)
priority: medium
tags: [service:agy, model:deep]
depends_on: [82]
collection: [70]
created_at: 2026-12-17T06:17:48Z
updated_at: 2026-12-17T18:39:36Z
completed_at: 2026-12-17T18:39:36Z
status_history: [2026-12-17T06:17:48Z to-do, 2026-12-17T09:51:46Z in-progress, 2026-12-17T10:25:40Z in-review, 2026-12-17T12:54:00Z in-progress, 2026-12-17T13:12:12Z in-review, 2026-12-17T18:39:36Z done]
session: 58ad83eb-45f3-435a-83b4-58d7926c10f2
session_started_at: 2026-12-17T12:54:00Z
session_executor: peer-bridge
session_service: agy
commits: [3bfb6a36b567b4883abfafc3e5d3ecc978a16f4e, f77af612c06ce146bcd5ceded0d3316ab0f23c40]
---

## 목표

계획 `docs/04-improvement-plan.md` 의 P4 를 만든다: 새 TUI 의 세션 목록 화면 · attach · peek · `/sessions`(7.2절 「세션 목록」 행, 8절 P4 행). 이 Mac 에서 도는 serve · tui · card 세션을 한 화면에서 보고, 고른 세션의 최근 출력을 보고 그 자리에서 답하고, 그 세션의 대화 화면으로 들어갔다가 목록으로 돌아온다. `session.resume` 과 `/resume` 은 k82 가 이미 만들었다.

## 범위

1. **세션 목록 화면.** alternate screen. 세션을 상태별로 묶는다: 입력 대기(답하지 않은 `permission.request` 가 있다) · 작업 중(턴이 돈다) · idle · 끝남(프로세스가 끝난 card 세션, `claude-peer cards --all` 의 상태 파일). 행마다 이름 · 종류(serve · tui · card) · 상태 · 작업 폴더 · 모델 · 마지막 활동 시각. 살아 있는 세션의 상태는 그 세션 소켓의 `session.snapshot` 으로 읽는다(필드가 모자라면 snapshot 에 더한다. 새 RPC 를 더하면 `docs/executor-contract.md` 와 `src/events.mjs` 규칙을 따른다).
2. **peek(Space).** 고른 세션의 최근 출력(마지막 턴의 답 · 도구 줄 · 답하지 않은 승인 요청)을 목록 아래에 보이고, 그 자리의 입력 줄로 답한다(턴이 돌면 steer, 쉬면 prompt, 승인 요청이면 그 승인 대화). 같은 내용을 비대화형으로 내는 CLI `claude-peer peek <name|session_id> [--json]` 도 만든다(에이전트가 쓴다).
3. **attach(Enter).** 고른 세션의 대화 화면(k81 · k82 의 `runChatTui`)을 그 세션의 소켓 클라이언트로 띄운다. 빈 입력에서 ← 를 누르면 목록으로 돌아온다. `claude-peer attach <name|id>` 도 새 대화 화면으로 붙고, 옛 화면은 `attach --classic` 으로 남긴다(P5 에서 지운다).
4. **`/sessions`.** 대화 화면에서 목록 화면을 연다(k82 가 자리만 두었다).
5. 표시 문자열은 k81 · k82 와 같이 `displayText` 를 거친다(다른 세션의 이름 · 출력 · 승인 요청도 모델 · peer 가 만든 글이다). 승인 대화는 strict 표기와 스레드 · 세션 이름을 보인다.

## 하지 않을 것

- 옛 TUI(`src/tui.mjs`)를 지우지 않는다(P5).
- 다른 사용자의 세션 · 세션 폴더 밖의 소켓을 읽지 않는다. 세션 폴더 · 소켓 권한(0700 · 0600)을 느슨하게 하지 않는다.
- card 세션의 한도 규칙(k79: steer 는 진행 중 턴에 들어가거나 card 대기열 작업이 되고 한도를 넘으면 `blocked`)을 바꾸지 않는다. peek 의 답은 그 규칙을 그대로 따른다.

## 확인(실행으로)

- 모의 API 로 serve 하나 · tui 하나 · card 둘(하나는 끝남)을 띄우고 목록 화면에 네 가지 묶음이 맞게 나오는지(`@xterm/headless` 로 화면 텍스트). 깬 판: snapshot 을 읽지 않게 하면 상태가 틀리는지.
- peek 으로 작업 중인 card 에 답하면 그 턴의 `turn.input` 에 들어가는지(steer), 쉬는 serve 에 답하면 새 턴이 시작되는지. 승인 대화를 peek 에서 답하면 `permission.resolved` 가 나오는지.
- attach → 빈 입력에서 ← → 목록 → 다른 세션 attach 가 같은 프로세스에서 되는지, 끝날 때 터미널 모드가 복구되고 소켓 · 자식 프로세스가 남지 않는지.
- `claude-peer peek <name> --json` 의 출력과 화면 peek 내용이 같은지. 64 KB 넘는 출력을 파이프로 받아도 잘리지 않는지(k85 의 `exitAfterFlush`).
- 한국어 IME: peek 입력 줄과 목록 화면 입력에서 hardware cursor 가 caret 자리에 있는지(k81 · k82 의 방법).
- `npm test` 종료 코드 0. `tui --classic` · `attach --classic` 이 그대로인지.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k90/` 와 `/tmp/cp-k90-*`(세션 소켓 경로 길이 때문)뿐이다.** 임시 HOME 은 `/Users` 밖. 저장소 안에 확인용 파일을 만들지 않는다. `node_modules` 는 `$TMPDIR/k90/install/` 에 설치하고 worktree 에는 심볼릭 링크만 두었다가 끝나면 지운다.
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다. 고를 것이 생기면 `[question]` 으로 묻고 기다린다.

## 기준 판 · 계획 문서

- 기준은 main `7c267b5`(k82 P3b 를 합친 판)다. k82 가 `src/chat-tui.mjs` 에 `/sessions` 자리, `src/session.mjs` 에 `session.resumable` · `session.resume`, `src/engine-runner.mjs` 에 `resumableSessions` · `resumeSession` 을 만들었다. 새로 만들지 말고 이것을 쓴다.
- `docs/04-improvement-plan.md` 에서 P3b 를 「합치기 전」으로 적은 자리(머리의 지금 상태 줄 · 1절 진행 표 · 8절 P3b 행)를 「P3b 합침(main `7c267b5`)」으로 고치고, P4 행 · 7.2절 「세션 목록」 행에 이 카드가 정한 것을 적는다. 합침 여부는 쓰지 말고 「P4(k90) 구현, 합치기 전」으로 적는다.

## 끝난 판정

worktree 브랜치에 커밋. `[result]` 에 바꾼 파일 표, 계획과 다르게 정한 것 표, 확인마다 명령과 정상 판 · 깬 판 출력의 핵심 줄, 사용자가 실제 터미널에서 볼 것(명령과 표), `npm test` 결과.

## 참고

k81 · k86(P3a 와 그 검토: pty · `@xterm/headless` 확인 방법), k82 · k89(P3b 와 그 검토), k79 · k87(card 소켓과 한도), k77(묻기 모드), k85(`exitAfterFlush`), milestone k70.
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

### c1 [assign] from=main to=k90 at=2026-12-17T09:51:46Z

pbridge card launch 로 시작했다. session=f2853c85-20ce-4260-9236-fe8aba1e7df8 service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k90 to=main at=2026-12-17T09:52:29Z

worktree 생성 완료: /Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k90-sessions (브랜치 worktree-k90-sessions, 기준 7c267b5). 다음: 계획 문서(docs/04-improvement-plan.md, docs/executor-contract.md)와 기존 세션·TUI·카드 코드 분석.

### c3 [progress] from=k90 to=main at=2026-12-17T10:01:36Z

기존 코드(session.mjs, chat-tui.mjs, card.mjs, engine-runner.mjs, bin/claude-peer.mjs) 및 pi-tui 1.10.0 TuiAltScreen 동작 분석 완료. 베이스라인 npm test 59/59 통과. 설계 확정: (1) engine-runner activeThreads() 추가, session.mjs 보안 강화(타 사용자·세션 폴더 밖 소켓 거부) 및 session.snapshot 확장(kind/threadId/configurable/busy/activeThreads/lastActivityAt/lastTurn), (2) 공용 src/session-peek.mjs(목록 수집·4묶음 분류·peek JSON/텍스트), (3) src/sessions-tui.mjs(TuiAltScreen 목록·Space peek·승인 strict/세션·스레드 표기·/ 필터·네비게이터), (4) chat-tui.mjs(/sessions·Ctrl+T·빈 입력 ←·attach 시 recentEvents 재생 및 remoteBusy 반영), (5) CLI attach(새 TUI 기본, --classic 유지)·peek <name|id> [--json]. 다음: 구현 시작.

### c4 [progress] from=k90 to=main at=2026-12-17T10:08:41Z

P4 코드·문서 구현 완료(engine-runner.mjs, session.mjs, card.mjs, session-peek.mjs, chat-tui.mjs, sessions-tui.mjs, index.mjs, bin/claude-peer.mjs, docs/04-improvement-plan.md, docs/executor-contract.md) 및 문법 검사 통과. 다음: 모의 API · 격리 pbridged · python pty · @xterm/headless 로 6개 확인 항목(정상 판 + 깬 판) 실행 검증.

### c5 [result] from=k90 to=main at=2026-12-17T10:25:40Z

P4(새 TUI 세션 목록 화면 · live peek · attach · `/sessions` · `claude-peer peek` CLI) 구현 및 검증 완료.

- **worktree**: `/Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k90-sessions`
- **브랜치 / 커밋**: `worktree-k90-sessions` / `3bfb6a3` (기준 `7c267b5`, push·merge 안 함)
- **실제 API 비용**: `$0.00` (모의 Anthropic SSE API 만 사용, `~/.config/claude-peer/.env` 등 키 파일 미열람)

## 1. 바꾼 파일

| 파일 | 변경 내용 |
|---|---|
| `src/engine-runner.mjs` | 스레드별 `activeTasks` 추적 및 `activeThreads()` 추가 |
| `src/session.mjs` | `SessionHost` 에 `kind` · `lastActivityAt` · `_activeThreads` · `_turns`(`lastTurn`, 최대 2 MiB 텍스트 / 200 도구) 추가 및 `session.snapshot` 확장(`kind`, `threadId`, `configurable`, `busy`, `activeThreads`, `createdAt`, `lastActivityAt`, `lastTurn`). `listActiveSessions` / `connectSessionClient` / `removeDeadSessions` 에 세션 폴더 uid·비심볼릭 링크·`sockPath` 폴더 내 일치·`isOwnPidAlive`(EPERM 거부) 검사 강화 및 `resolveActiveSession` export |
| `src/card.mjs` | `runCardWorker` 의 `SessionHost` 에 `kind: 'card'` 전달, `isForeignHost` export |
| `src/session-peek.mjs` (신규) | 공용 세션 목록 수집(`listAllSessions`), 4묶음 분류(`waiting` · `working` · `idle` · `ended`), `session.snapshot` 및 끝난 card 상태/transcript 기반 peek 페이로드(`buildPeekFromSnapshot`, `loadEndedCardPeek`, `peekSession`), 실시간 이벤트 반영(`applyLiveEventToPeek`), 텍스트 출력(`formatPeekText`) |
| `src/sessions-tui.mjs` (신규) | `TuiAltScreen`(`stop({ preserveScreen: true })`) 기반 세션 목록 화면(`runSessionsTui`) · live peek(Space, steer/prompt/strict 승인 대화 + 400 ms 가드 + `deny_with_instruction`) · `/` 필터 입력 · 같은 프로세스 대화↔목록 네비게이터(`runSessionNavigator`) |
| `src/chat-tui.mjs` | `snapshot.threadId` 기반 기본 스레드(`card` 지원), attach 시 `snapshot.recentEvents` 재생 및 `remoteBusy` 반영, 머리 줄 `[name · kind]` 표기, 승인 대화 strict 표기에 `[세션명 · 스레드명]` 병기, `/sessions` · `Ctrl+T` · 빈 입력 `←` 로 `{ action: 'sessions' }` 반환 |
| `bin/claude-peer.mjs` | `runServe`/`runTui` 에 `kind` 전달, `tui`/`attach` 기본을 `runSessionNavigator` 로 전환(`tui --classic` · `attach --classic` 유지), `claude-peer peek <name|session_id> [--json]` 명령 추가(`exitAfterFlush` 경유), `--help` 갱신 |
| `src/index.mjs` | `resolveActiveSession`, `formatPeekText`, `peekSession`, `runSessionNavigator`, `runSessionsTui` export |
| `docs/04-improvement-plan.md` | P3b 합침(main `7c267b5`) 반영(머리 줄 · 1절 진행 표 · 8절 P3b 행), 7.1절 `session.snapshot` 확장, 7.2절 「세션 목록」 행 · 8절 P4 행에 「P4(k90) 구현, 합치기 전」과 구현 내용 기록 |
| `docs/executor-contract.md` | 6절 `session.snapshot` 확장 필드(`kind` · `threadId` · `configurable` · `busy` · `activeThreads` · `createdAt` · `lastActivityAt` · `lastTurn`) 문서화 |

## 2. 계획과 다르게 정한 것

| 계획 | P4(k90) 구현 | 이유 · 한계 |
|---|---|---|
| 7.1 「세션 목록 화면의 RPC 는 P4 로 둔다」 | 새 RPC 메서드를 추가하지 않고 기존 `session.snapshot` 응답에 `kind` · `threadId` · `configurable` · `busy` · `activeThreads` · `createdAt` · `lastActivityAt` · `lastTurn` 필드를 추가 | 단일 `session.snapshot` 왕복으로 목록 상태와 64 KB 넘는 `lastTurn` 을 함께 얻음. 구판 세션은 `recentEvents` 기반 폴백으로 호환 |
| 7.2 세션 목록 입력 언급 없음 | 목록 화면에 `/` 실시간 필터 입력(`ChatInput`) 추가, peek 에서 빈 입력 Enter 시 선택 세션에 바로 attach, `attach` 인자 없이 TTY 에서 실행 시 다수 세션이면 목록 화면을 바로 염 | 세션이 많을 때 이름·종류·상태·폴더·모델로 즉시 좁히고, 목록 입력과 peek 입력 모두 `CURSOR_MARKER` 로 IME caret 위치 보장 |
| 7.6 승인 대화 스레드 표기 | `chat-tui` 와 `sessions-tui` peek 승인 대화 모두 `displayText(..., { strict: true })` 로 `[세션명 · 스레드명]` 을 항상 표기 | 다른 세션의 승인 요청을 peek/attach 로 답할 때 어느 세션·어느 스레드의 요청인지 혼동 방지 |
| 끝난 card peek | `cards --all` 상태 파일과 소유권·비심볼릭 링크가 확인된 `transcriptPath` 마지막 512 KiB 를 읽어 읽기 전용으로 표시(없으면 `detail`/`exitReason` 폴백) | 종료된 card 의 마지막 답·도구 호출도 `Space` 와 `claude-peer peek` 에서 확인 가능 |

## 3. 확인 결과 (격리 임시 HOME `/var/folders/.../k90/...`, `/tmp/cp-k90-*`, 격리 `pbridged`, 모의 SSE API, python `pty.fork` + `@xterm/headless`)

1. **4묶음 세션 목록(serve · tui · 실행 중 card · 끝남 card) + 깬 판**
   - 명령: `node "$TMPDIR/k90/verify_p4.mjs" all`
   - 정상 판 핵심 출력:
     - `claude-peer sessions  입력 대기 1 · 작업 중 1 · idle 1 · 끝남 1`
     - `▼ 입력 대기 (1)` → `▸ tui-wait  tui  waiting  claude-sonnet-5-5  03:20:04 ...`
     - `▼ 작업 중 (1)` → `k90-busy  card  working  claude-sonnet-5-5  03:20:03 ...`
     - `▼ idle (1)` → `srv-idle  serve  idle  claude-haiku-5-5  03:20:02 ...`
     - `▼ 끝남 (1)` → `k90-done  card  done/finished  claude-haiku-5-5  03:20:03 ...`
     - alternate screen 활성(`isAlt === true`, 종료 시 `\x1b[?1049l`)
   - 깬 판(`src/session-peek.mjs` `fetchSnapshotForSession` 에서 `session.snapshot` 호출 생략 후 `verify_p4.mjs list`):
     - `claude-peer sessions  입력 대기 0 · 작업 중 0 · idle 3 · 끝남 1` (`tui-wait`/`k90-busy` 모두 `idle`, 모델 `-`)
     - `AssertionError [ERR_ASSERTION]: Expected group 입력 대기 (1)`

2. **peek(Space): 작업 중 card steer · 쉬는 serve prompt · 승인 대화 해결(strict · 400 ms 가드 · `deny_with_instruction`)**
   - 명령: `node "$TMPDIR/k90/verify_p4.mjs" all` 및 `node "$TMPDIR/k90/verify_edge.mjs"`
   - 정상 판 핵심 출력:
     - 승인 strict/범위: `[tui-wait · tui] Bash asks for permission` / `echo permU+200BU+202Eok` → `decision=allow_once result="PERM_COMPLETED_K90"`
     - 400 ms 가드 & 지시 거부: `400ms PERMISSION GUARD BLOCKED EARLY KEY === ok`, `decision=deny_with_instruction koreanReachedModel=true` (`하지마`)
     - 작업 중 card steer: `CASE 2b: PEEK STEER BUSY CARD === turn.input received by k90-busy` → `text="CARD_GOT_STEER_K90"`
     - 쉬는 serve prompt: `CASE 2c: PEEK PROMPT IDLE SERVE === live peek saw SERVE_REPLIED_K90`

3. **같은 프로세스 `attach` → 빈 입력 `←` → 목록 → 다른 세션 `attach` · `/sessions` · `Ctrl+T` · 종료 복구**
   - 명령: `node "$TMPDIR/k90/verify_p4.mjs" all` 및 `node "$TMPDIR/k90/verify_edge.mjs"`
   - 정상 판 핵심 출력:
     - `CASE 3: SAME-PROCESS SWITCH & CLEANUP === pid=64122 exit=0 rawModeEnd=false altExit=true pasteOff=true kittyPop=true`
     - `EDGE 1: NARROW 40x15 + CTRL+T + ESC/BIDI ESCAPE`: `▸ badU+001B[31mU+202Ename* · tui · wa...` (40x15 폭 초과 크래시 없음)
     - `EDGE 4: CLEANUP === leftoverSessionFiles=[] leftoverChildren=""`

4. **`claude-peer peek <name> [--json]` 일치 및 >64 KB 느린 파이프(`exitAfterFlush`) + 깬 판**
   - 명령: `node "$TMPDIR/k90/verify_p4.mjs" peek` (slow pipe 15 ms backpressure)
   - 정상 판 핵심 출력:
     - `CASE 4: PEEK CLI & >64KB PIPE === jsonBytes=73181 txtBytes=72270 screenHasEnd=true endedCardGroup=ended endedCardText="ENDED_CARD_ANSWER_K90"`
   - 깬 판(`bin/claude-peer.mjs` 에서 `await exitAfterFlush(code)` 를 `process.exit(code)` 로 교체):
     - `SyntaxError: Unterminated string in JSON at position 65536 (line 22 column 64987)`

5. **한국어 IME hardware cursor 위치(목록 필터 입력 · peek 입력 · 승인 지시 입력) + 깬 판**
   - 명령: `node "$TMPDIR/k90/verify_p4.mjs" all` 및 `node "$TMPDIR/k90/verify_edge.mjs"`
   - 정상 판 핵심 출력:
     - `CASE 5a: LIST FILTER IME CURSOR === row=1 (expected 1) col=6 (expected 6) line="/ 한글..."`
     - `CASE 5b: PEEK INPUT IME CURSOR === row=28 (expected 28) col=11 (expected 11) line="steer> 안녕..."`
     - `EDGE 3: PEEK DENY_WITH_INSTRUCTION IME CURSOR === row=13 col=19` (`instruction> 하지마`)
   - 깬 판(`src/sessions-tui.mjs` `ChatInput.render` 에서 `CURSOR_MARKER` 제거):
     - `CASE 5a: LIST FILTER IME CURSOR === row=9 (expected 1) col=0 (expected 6)`
     - `AssertionError [ERR_ASSERTION]: Hardware cursor Y must be on filter input row: 9 !== 1`

6. **보안 경계 · `--classic` 유지 · `npm test`**
   - 보안 및 `--classic`: `CASE 6: SECURITY & CLASSIC === dirMode=0700 sockMode=0600 evilBlocked=true classicAttach=0 classicTui=0` (세션 폴더 밖 `sockPath` 및 심볼릭 링크 소켓 거부 확인)
   - `npm test`: **59/59 통과, fail 0, 종료 코드 0** (`duration_ms 72985.7`)

## 4. 사용자가 실제 터미널에서 볼 것

```sh
# 1) 임시 폴더에 의존성 설치 후 심볼릭 링크(SMB 위 node_modules 생성 방지)
INST=$(mktemp -d "${TMPDIR%/}/cp-p4-check.XXXXXX")
cp package.json package-lock.json "$INST/"
(cd "$INST" && npm ci)
ln -s "$INST/node_modules" ./node_modules

# 2) 터미널 A: serve 또는 card 하나 띄워 둔 뒤, 터미널 B에서 새 TUI 실행
node bin/claude-peer.mjs tui --no-bridge
# 또는 직접 attach:
node bin/claude-peer.mjs attach <세션명>
```

| 번호 | 동작 | 실제 터미널에서 확인할 것 |
|---|---|---|
| 1 | 대화 화면에서 `/sessions`, `Ctrl+T`, 빈 입력 `←` | alternate screen 세션 목록이 열리고, `입력 대기` · `작업 중` · `idle` · `끝남` 묶음과 6개 열(이름·종류·상태·모델·시각·폴더)이 정렬되어 보임 |
| 2 | 목록에서 `/` 누르고 한글 입력(예: `한글`), `Space` peek 입력 줄에서 한글 조합 입력 | IME 조합 중 밑줄 글자가 입력 caret 바로 위(hardware cursor 자리)에 그려지고, `Enter` 로 전송 시 마지막 음절이 빠지지 않음 |
| 3 | 작업 중 세션에 `Space` peek → 답 전송 / 쉬는 세션에 `Space` peek → 답 전송 | 작업 중 세션에는 `steer> ` 프롬프트로 `turn.input` 반영, 쉬는 세션에는 `prompt> ` 로 새 턴 시작 및 실시간 출력 갱신 |
| 4 | 묻기 모드 승인 대기 세션에 `Space` peek | `[세션명 · 스레드명]` 헤더와 400 ms 가드 뒤 `1~4` / `↑↓+Enter` 로 응답 가능, `4` 선택 시 `instruction> ` 에 한글 지시 입력 가능 |
| 5 | 목록에서 `Enter` 로 다른 세션 attach → 빈 입력 `←` → 원래 세션 복귀 → `Ctrl+C` 두 번 종료 | 같은 프로세스에서 화면 전환 후 종료 시 메인 화면·커서·입력 모드가 깨끗이 복구되고(목록 내용이 메인 scrollback 에 쏟아지지 않음) 소켓·자식 프로세스가 남지 않음 |
| 6 | `node bin/claude-peer.mjs peek <이름> [--json]` 및 `attach --classic` · `tui --classic` | 비대화형 peek 이 화면 peek 과 같은 내용 출력, `--classic` 이 옛 전체 화면 TUI 그대로 동작 |

### c6 [answer] from=claude-peer-main to=k90 at=2026-12-17T12:54:00Z

k91(Claude Code 검토)의 결과를 반영한다. 결함 8건의 재현 명령 · 출력 · 줄 번호는 k91 카드(kanban/3-in-review/ 의 k91 파일) c3 에 있다. 메인이 3bfb6a3 에서 1 · 2 · 4 · 8 의 코드를 확인했다(src/session-peek.mjs 는 displayText 를 import 하지 않는다). 8건 모두 이 카드에서 고친다. 같은 브랜치 worktree-k90-sessions 에 커밋을 더한다(main 은 아직 7c267b5 다).

## 고칠 것

| k91 | 결함 | 고칠 방향(k91 제안, 더 나은 방법이 있으면 그것으로) | 확인 |
|---|---|---|---|
| 1 | `claude-peer peek` 텍스트 출력(formatPeekText)이 displayText 를 거치지 않아 다른 세션 출력의 OSC 52(클립보드 쓰기) · OSC 0 · 화면 지우기 · U+202E 가 사용자 터미널로 그대로 간다. 승인 요청 줄도 strict 가 아니다 | 이름 · 도구 · 본문 · 오류에 displayText, 승인 요청 줄에 displayText(..., { strict: true }). --json 은 원문 그대로 | 고치기 전 판 · 고친 판의 `peek <이름> | od -c` 에서 ESC(033) · U+202E 바이트 수 |
| 2 | 목록 화면이 2초마다 모든 세션의 snapshot 전체(recentEvents · lastTurn)를 받아, 2,000,000자 답이 있는 세션 하나에 응답 18,008,569 B, 목록 프로세스 CPU 코어 하나의 약 72% | 목록 폴링은 요약 필드만 받는다(snapshot 에 요약 매개변수 또는 요약 전용 RPC. 새 RPC 면 docs/executor-contract.md · src/events.mjs 규칙). lastTurn 한도는 바이트로, 도구 input 은 표시용 요약만 남기거나 잘라 둔다 | 같은 2,000,000자 시나리오에서 폴링 한 번의 응답 바이트와 목록 프로세스 20초 CPU 시간, 고치기 전 · 고친 판 |
| 3 | 2초 안에 답하지 않는 살아 있는 세션이 목록에서 사라지고, peek 중이면 연결을 닫아 보낸 prompt 가 실패로 보이지만 실행된다. 선택이 다른 세션으로 옮겨 다음 Enter 가 엉뚱한 세션에 attach 한다 | snapshot 이 실패한 세션은 메타 파일 값으로 「응답 없음」 행을 남긴다. 목록 probe 실패만으로 peekConn 을 닫지 않는다. 끊겨 끝난 요청은 「결과 모름」으로 알린다. 선택은 세션 id 로 유지한다 | k91 의 kill -STOP 시나리오, 고치기 전 · 고친 판 화면 |
| 4 | 대화 ↔ 목록을 오갈 때마다 같은 대화(머리 줄 · recentEvents · 편집기 · 상태 줄)가 scrollback 에 다시 쓰인다(3번 오가면 4벌). 계획 7.2절 「scrollback 에 한 번만 쓴다」와 어긋난다 | 같은 프로세스에서 같은 세션으로 돌아오면 이미 쓴 이벤트를 다시 쓰지 않는다. 목록으로 나가기 전에 아래 영역을 지운다 | 「빈 입력 ← → Esc」 3번 뒤 xterm 버퍼 전체에서 `hello one` 개수, 고치기 전 · 고친 판 |
| 5 | 끝난 card 의 transcriptPath 를 마지막 경로 성분만 검사해, 상태 파일을 고쳐 쓰면 내 소유의 다른 JSONL 내용이 peek 에 나온다 | 파일 이름이 `<sessionId>.jsonl` 이고 상위 폴더가 card 엔진 설정 폴더의 `projects/` 아래인지 본다(src/card.mjs 9 ~ 10줄). O_NOFOLLOW 로 연 fd 를 fstat 해 uid · 일반 파일 확인 | k91 의 forged 상태 파일 시나리오, 고치기 전 · 고친 판 |
| 6 | README 가 코드와 다르다(/sessions 「아직 없다」, attach 가 옛 TUI, peek 설명 없음. README.md 86 · 92 · 373 · 569 · 575줄) | 영 · 한 README 를 이번 동작에 맞춘다 | `git grep -n "attach\|peek\|/sessions" README.md` |
| 7 | 같은 일을 하는 코드가 여러 곳에 있다: 턴 기록 만들기 세 곳(session.mjs _ensureTurn · _recordTurnEvent, session-peek.mjs reconstructLastTurn · applyLiveEventToPeek, 동작이 이미 다르다), isOwnRegularFile ↔ isOwnPath, peekSession 의 이름 찾기 ↔ resolveActiveSession, sessions-tui 의 DECISION_LABELS · PROMPT_GUARD_MS · FIRST_CHOICE · ChatInput ↔ chat-tui, MAX_LIVE_TURN_* ↔ MAX_TURN_* | 이 저장소는 inline 중복을 두지 않는다. 턴 상태를 이벤트로 갱신하는 함수 하나를 한 모듈에 두고 세 곳이 import 한다. 나머지도 한쪽에서 export 해 쓴다 | `git grep` 로 정의가 한 곳씩인지 |
| 8 | KEY_HINT 에서 k82 의 `@ files` 가 빠졌다. 8행보다 낮은 터미널에서 요약 줄 · footer 가 안 보인다. 세션 id 앞 8자 찾기는 cp_ id 에서 46.7초 안에 시작한 세션이 모두 같다 | `@ files` 되돌림, 낮은 터미널에서 요약 · footer 를 남김, 앞 8자 찾기는 cp_ 뒤 무작위 부분을 쓰거나 최소 길이를 늘림 | 30x6 화면, KEY_HINT 줄 |

## 끝난 판정

- 1 · 2 · 3 · 4 · 5 는 고치기 전 판(3bfb6a3)과 고친 판의 출력 핵심 줄을 함께 적는다. 6 · 7 · 8 은 고친 판의 확인 명령 출력만.
- k90 c5 의 확인 여섯 가지 중 바뀐 코드에 걸리는 것을 다시 돌린다. npm test 종료 코드 0.
- docs/04-improvement-plan.md 의 P4 기록에 이번에 바꾼 것(요약 폴링 · 응답 없음 행 등)을 반영한다. 상태 표기는 「P4(k90) 구현 · k91 검토 반영, 합치기 전」.
- [result] 에 k91 번호별 판정 표(고침 · 고치지 않음과 이유), 커밋 해시. 이 카드의 agy 규칙(실제 API 쓰지 않음, 키 파일 읽지 않음, 임시 폴더 $TMPDIR/k90/ · /tmp/cp-k90-*)은 그대로다.
- [result] 를 남긴 뒤에는 커밋을 바꾸지 않는다. 고칠 것이 더 생기면 [result] 전에 고친다.

### c7 [assign] from=main to=k90 at=2026-12-17T12:54:00Z

recover 로 이어 갔다(state done, --force). pbridge card launch --resume f2853c85-20ce-4260-9236-fe8aba1e7df8 → session=58ad83eb-45f3-435a-83b4-58d7926c10f2

### c8 [progress] from=k90 to=main at=2026-12-17T13:03:42Z

k91 검토 결함 8건 모두 수정 완료(src/turn-state.mjs 신설, bridge.mjs O(n) splitter, session.mjs 요약 snapshot·O_NOFOLLOW·matchSessionInList, session-peek.mjs displayText/strict·요약 폴링·응답 없음 행·projects/<id>.jsonl 검증, chat-tui.mjs preserveScreen 복귀·하단 영역 지움·@ files 복원, sessions-tui.mjs 중복 제거·30x6 레이아웃·결과 모름 알림, README.md·docs 갱신). 다음: 1~8 고친 판 실행 검증 및 k90 회귀·npm test.

### c9 [result] from=k90 to=main at=2026-12-17T13:12:11Z

k91 검토 결함 8건 모두 수정 · 실행 검증 완료.

- **worktree**: `/Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k90-sessions`
- **브랜치 / 커밋**: `worktree-k90-sessions` / `f77af61` (이전 `3bfb6a3` 위에 추가, 기준 main `7c267b5`, push·merge 안 함)
- **실제 API 비용**: `$0.00` (모의 Anthropic SSE API 만 사용, 키 파일 미열람)

## 1. k91 번호별 판정 표

| k91 | 결함 | 판정 | 반영 내용 |
|---|---|---|---|
| 1 | `claude-peer peek` 텍스트 출력이 `displayText` 미경유(OSC 52 · OSC 0 · U+202E 통과, 승인 줄 strict 누락) | **고침** | `src/session-peek.mjs` `formatPeekText` 에서 이름·도구·본문·오류에 `displayText`, 승인 요청 줄에 `displayText(..., { strict: true })` 적용. `--json` 은 원문 유지 |
| 2 | 목록 2초 폴링이 매번 전체 snapshot(`recentEvents` · `lastTurn`) 수신, 2M자 세션에서 18 MB / CPU 72% | **고침** | `session.snapshot` 에 `{ summary: true }` 매개변수 추가(`recentEvents` · `lastTurn` 생략), `listAllSessions` 가 요약만 폴링. `src/turn-state.mjs` 에서 `lastTurn.text` 를 UTF-8 2 MiB 바이트 한도, 도구 `target` 을 UTF-8 1 KiB 요약으로 제한(원본 `input` 객체 제거). `src/bridge.mjs` `createLineSplitter` 를 O(n) 청크 분할로 개선 |
| 3 | 2초 미응답 살아 있는 세션이 목록에서 사라지고 `peekConn` 닫혀 `prompt` 실패 표시 후 실행 · 선택 이탈 | **고침** | 목록 폴링을 독립 단기 probe 소켓으로 분리해 `peekConn` 미간섭. probe 실패 시 `isOwnPidAlive(pid)` 가 참이면 메타 파일 기반 「응답 없음」 행 유지 및 `sessionId` 선택 보존. 요청 중 소켓 단절(`code: 'CONNECTION_CLOSED'`) 시 `연결 끊김 — 결과 모름 (실행되었을 수 있음)` 알림 |
| 4 | 대화 ↔ 목록 왕복마다 scrollback 에 같은 대화 · 편집기 · 상태 줄 중복 기록 | **고침** | `runChatTui` 에 `onOpenSessions` 훅과 `tui.stop({ preserveScreen: true })` · `tui.start()` 일시정지/복귀 적용(같은 세션 복귀 시 중복 0줄), 다른 세션 attach 시 `clearBottomLiveArea` 로 하단 라이브 영역만 지우고 `seenEventsBySession` 으로 재진입 중복 재생 방지 |
| 5 | 끝난 card `transcriptPath` 가 마지막 성분만 검사해 임의 사용자 소유 JSONL 노출 | **고침** | `readEndedCardTranscript` 에서 파일명 `<sessionId>.jsonl`(UUID 검증) 및 `realpath` 가 `<defaultEngineConfigDir()>/projects/<project>/` 아래인지 검사하고 `openOwnRegularFile`(`O_NOFOLLOW` + `fstatSync` uid·일반 파일 검사)으로 열기 |
| 6 | README 영·한 설명 불일치(`/sessions` · `attach` · `peek`) | **고침** | `README.md` 영·한 전체에서 `/sessions` · `Ctrl+T` · 빈 입력 `←` · `peek <name\|id> [--json]` · `attach` 새 TUI 및 `attach --classic` 반영 |
| 7 | 턴 기록 3중 구현 · `isOwn*` · 세션 매칭 · 승인 상수/`ChatInput` 중복 | **고침** | `src/turn-state.mjs` 신설(공통 `applyEventToTurn` · `snapshotTurn` · `toolTarget` · 한도 상수), `src/session.mjs` 에서 `openOwnRegularFile` · `matchSessionInList` 단일화, `src/chat-tui.mjs` 에서 `DECISION_LABELS` · `PROMPT_GUARD_MS` · `FIRST_CHOICE` · `QUIT_SIGNALS` · `ChatInput` export 해 `src/sessions-tui.mjs` 가 import |
| 8 | `KEY_HINT` `@ files` 누락 · 8행 미만 화면 잘림 · `cp_` 앞 8자 충돌 | **고침** | `KEY_HINT` 에 `@ files` 복원, `sessions-tui.mjs` 높이를 `Math.max(1, terminal.rows)` 로 하고 6행에서도 머리 줄·footer 유지, `matchSessionInList` 에서 UUID 8자 `shortId` 와 `cp_` 12자 이상 prefix(무작위 꼬리 포함) 분리 |

## 2. 바꾼 파일 (`3bfb6a3..f77af61`)

| 파일 | 변경 내용 |
|---|---|
| `src/turn-state.mjs` (신규) | 단일 턴 이벤트 리듀서(`applyEventToTurn`), UTF-8 바이트 한도(2 MiB 텍스트 · 200 도구 · 1 KiB `target`), `oneLine` · `toolTarget` · `snapshotTurn` · `hydrateTurnState` |
| `src/bridge.mjs` | `createLineSplitter` 를 `StringDecoder` + 청크 배열 기반 O(n) 구현으로 개선 |
| `src/session.mjs` | `turn-state.mjs` 사용, `session.snapshot({ summary: true })` 지원, `openOwnRegularFile`(`O_NOFOLLOW`+`fstat`) · `isOwnPidAlive` · `matchSessionInList` export, 단절 에러 `code: 'CONNECTION_CLOSED'` 부여 |
| `src/session-peek.mjs` | `formatPeekText` `displayText`(+승인 `strict: true`), 요약 폴링 + 「응답 없음」 행 유지, `projects/<project>/<sessionId>.jsonl` + `O_NOFOLLOW`/`fstat` 검사, 중복 코드 제거 |
| `src/chat-tui.mjs` | 승인 상수·`ChatInput` export, `KEY_HINT` `@ files` 복원, `onOpenSessions` 일시정지/복귀(`preserveScreen`) · `clearBottomLiveArea` · `seenEventsBySession` 중복 방지 |
| `src/sessions-tui.mjs` | `chat-tui.mjs`/`turn-state.mjs` 공용 import, 요약 폴링·`peekConn` 유지·「응답 없음」 행·`결과 모름` 알림, `runSessionNavigator` 에 `onOpenSessions` 연결, 8행 미만 레이아웃 보정 |
| `README.md` | 영·한 `/sessions`, `Ctrl+T`/빈 입력 `←`, `peek`, `attach` / `attach --classic`, `[세션명 · 스레드명]` 갱신 |
| `docs/04-improvement-plan.md` | P4 상태를 「P4(k90) 구현 · k91 검토 반영, 합치기 전」으로 갱신, 7.1·7.2·8절에 k91 반영 사항 기록 |
| `docs/executor-contract.md` | 6절 `session.snapshot({ summary: true })` 및 `lastTurn` 모양·바이트 한도 명시 |

## 3. 확인 결과 (1~5: 고치기 전 `3bfb6a3` vs 고친 판 `f77af61`, 6~8: 고친 판)

1. **k91 #1 (`claude-peer peek` 텍스트 출력 `displayText` + strict)** — 명령: `node "$TMPDIR/k90/verify_k91.mjs" 1` 및 `verify_k90_reg.mjs`
   - 고치기 전(`3bfb6a3`): `escBytes=3 rawRLO=1 escapedU001B=0 escapedU202E=0 jsonKeepsRaw=true line="before \u001b]52;c;UFdORUQ=\u0007 \u001b]0;TITLEPWN\u0007 ‮ RTL ‬ \u001b[2J after"`
   - 고친 판(`f77af61`): `escBytes=0 odHas033=false rawRLO=0 escapedU001B=3 escapedU202E=1 jsonKeepsRaw=true line="before U+001B]52;c;UFdORUQ=U+0007 U+001B]0;TITLEPWNU+0007 U+202E RTL U+202C U+001B[2J after"` + CLI 승인 줄 `[t-wait · tui]` 및 `U+200B`/`U+202E` strict 통과

2. **k91 #2 (2,000,000자 세션 목록 폴링 응답 크기 & 20초 CPU)** — 명령: `node "$TMPDIR/k90/verify_k91.mjs" 2`
   - 고치기 전(`3bfb6a3`): `fullSnapBytes=6004820 (259ms) summarySnapBytes=6004820 (247ms) cpu20s=2.50s (0:00.46->0:02.96) rssKb=223840->230048`
   - 고친 판(`f77af61`): `fullSnapBytes=6004820 (224ms) summarySnapBytes=768 (0ms) cpu20s=0.02s (0:00.17->0:00.19) rssKb=111344->112336`

3. **k91 #3 (`kill -STOP` 미응답 세션 유지 · `peekConn` 보존 · 단절 시 결과 모름)** — 명령: `node "$TMPDIR/k90/verify_k91.mjs" 3` 및 `verify_k90_reg.mjs`
   - 고치기 전(`3bfb6a3`): `head="... idle 1 ..." selRow="▸ keep ..." victimRow="(missing)" footer="session.prompt error: Session connection closed" victimStillPeeked=false afterContAnswer=false`
   - 고친 판(`f77af61`): `head="... idle 2 ..." selRow="▸ victim  tui  응답 없음  claude-haiku-5-5 ..." victimRow="▸ victim  tui  응답 없음 ..." footer="Sent prompt to victim" victimStillPeeked=true afterContAnswer=true`; `SIGKILL` 단절 시 `disconnectUnknownNotice=true`(`연결 끊김 — 결과 모름`)

4. **k91 #4 (대화 ↔ 목록 3회 왕복 scrollback 중복)** — 명령: `node "$TMPDIR/k90/verify_k91.mjs" 4` (`← → Esc` 3회 뒤 xterm 전체 버퍼 카운트)
   - 고치기 전(`3bfb6a3`): `helloOne=4 header=4 answer=4`
   - 고친 판(`f77af61`): `helloOne=1 header=1 answer=1`

5. **k91 #5 (forged 끝난 card `transcriptPath` 차단)** — 명령: `node "$TMPDIR/k90/verify_k91.mjs" 5`
   - 고치기 전(`3bfb6a3`): `leaked=true out="forged ... | SECRET_FROM_OTHER_TRANSCRIPT token=abc123 | ..."`
   - 고친 판(`f77af61`): `leaked=false legitHasAnswer=true forgedOut="forged ... | (no transcript output) | ..."`

6. **k91 #6 (`README.md`)** — 명령: `git grep -n -E 'attach|peek|/sessions' README.md`
   - `README.md:87`: `| /sessions | Open the alternate-screen session list ... |`, `README.md:93`: `` `tui --classic` and `attach --classic`: ``, `README.md:108`: `claude-peer peek coder [--json]`, `README.md:375` · `516` · `539` · `573` · `579` 영·한 모두 코드와 일치

7. **k91 #7 (중복 제거 단일 정의 확인)** — 명령: `git grep -n -E 'const DECISION_LABELS|const PROMPT_GUARD_MS|const FIRST_CHOICE|class ChatInput|function isOwnPath|function isOwnRegularFile|function openOwnRegularFile|function matchSessionInList|function applyEventToTurn|const MAX_TURN_TEXT_BYTES|const MAX_TURN_TOOLS|const MAX_LIVE_TURN_' -- src/`
   - 모든 정의가 각 1곳(`src/chat-tui.mjs`, `src/session.mjs`, `src/turn-state.mjs`)에만 존재, `isOwnRegularFile` · `MAX_LIVE_TURN_*` 0건

8. **k91 #8 (`KEY_HINT` · 30x6 화면 · `cp_` prefix)** — 명령: `git grep -n 'const KEY_HINT' src/chat-tui.mjs` 및 `node "$TMPDIR/k90/verify_k91.mjs" 8`
   - `KEY_HINT`: `... / commands · @ files · Ctrl+C clear/exit`
   - `30x6 LIST`: `row0: " claude-peer sessions  입력..."` ~ `row5: " ↑/↓ select · Space peek · ..."`
   - `30x6 PEEK`: `row0: " claude-peer sessions  입력..."`, `row1: "▸ short-b..."`, `row2: "── Peek: short-b..."`, `row4: "prompt> "`, `row5: " Enter send (or attach if e..."`
   - `cp_` prefix: `id=cp_mxrkn3tv48ecd8 match8=null match13=cp_mxrkn3tv48ecd8`

9. **k90 회귀 재실행 및 `npm test`**
   - `verify_k90_reg.mjs`: `4groups=ok cliPermStrict=ok peekSteerPromptPerm=ok sameProcSwitch=ok slowPipeBytes=72795 imeCursor=ok disconnectUnknownNotice=true classic=ok`
   - `npm test`: **59/59 통과, fail 0, 종료 코드 0** (`duration_ms 72538.8`)

### c10 [decision] from=claude-peer-main to=k90 at=2026-12-17T18:39:35Z

c9 검토 통과. 3bfb6a3 · f77af61 을 main 에 합치고 push 했다(7c267b5..f77af61). 남은 것(세션 목록 화면의 한국어 라벨 · 알림과 출력 문자열의 em dash, 계획 문서의 P4 「합치기 전」 표기)은 P5 카드가 맡는다. 카드 끝.
