---
id: 91
type: task
title: "검토: k90 P4 세션 목록 · peek · attach diff (Claude Code)"
priority: medium
tags: [model:deep, effort:high]
depends_on: []
collection: [70]
created_at: 2026-12-17T12:33:33Z
updated_at: 2026-12-17T12:54:01Z
completed_at: 2026-12-17T12:54:01Z
status_history: [2026-12-17T12:33:33Z to-do, 2026-12-17T12:33:35Z in-progress, 2026-12-17T12:50:54Z in-review, 2026-12-17T12:54:01Z done]
session: fa8c8049-24d3-45c2-87fe-386aaebaa253
session_started_at: 2026-12-17T12:33:35Z
---

## 목표

k90(agy 가 만든 P4: 새 TUI 의 세션 목록 화면 · peek · attach · `/sessions` · `claude-peer peek` CLI)의 diff 를 Claude Code 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 고치는 것은 메인 세션이 맡긴다.

검토 대상: 커밋 `3bfb6a3`(브랜치 `worktree-k90-sessions`, 기반 main `7c267b5`). diff 는 `git diff 7c267b5 3bfb6a3` 로 본다. 10개 파일 +2363 · -134줄이고 새 파일은 `src/session-peek.mjs`(852줄) · `src/sessions-tui.mjs`(1016줄)다. k90 카드의 c5 `[result]` 에 계획과 다르게 정한 것 · 확인 결과가 있다. 계획은 `docs/04-improvement-plan.md` 7.1 · 7.2 · 7.6절과 8절 P4 행, 카드 본문은 k90 카드의 「범위」다.

## 볼 것

1. **세션 폴더 · 소켓 보안.** `listActiveSessions` · `connectSessionClient` · `removeDeadSessions` 에 더한 검사(폴더 uid · 심볼릭 링크 · `sockPath` 가 세션 폴더 안인지 · `isOwnPidAlive`)가 다른 사용자 · 세션 폴더 밖의 소켓과 메타 파일을 실제로 거부하는가. 경쟁 조건(검사와 연결 사이에 바뀌는 파일). `removeDeadSessions` 가 지워서는 안 되는 파일(살아 있는 세션 · 다른 사용자 것)을 지우는 경우.
2. **끝난 card 의 peek.** `cards --all` 상태 파일의 `transcriptPath` 를 읽는 부분(마지막 512 KiB). 상태 파일을 고쳐 쓸 수 있는 쪽이 그 경로로 임의 파일을 화면 · `peek --json` 에 내게 할 수 있는가. 링크 · 소유권 검사의 빈틈.
3. **표시 문자열.** 다른 세션의 이름 · 출력 · 도구 입력 · 승인 요청 · transcript 내용이 화면과 `peek` 텍스트 출력에서 `displayText` 를 거치는가(제어 문자 · bidi · OSC). 승인 대화의 strict 표기와 `[세션명 · 스레드명]`.
4. **`session.snapshot` 확장.** `lastTurn`(최대 2 MiB 텍스트 · 200 도구)과 `recentEvents` 를 snapshot 에 실어 보낼 때 소켓 한 줄 크기 · 메모리 · 시간. 옛 클라이언트(`tui --classic` · `attach --classic` · card 의 between-turns · uk · peer-bridge 가 읽는 필드)가 늘어난 응답을 그대로 읽는가. `docs/executor-contract.md` 6절과 코드가 같은가.
5. **peek 의 답.** 작업 중 card 에 steer · 쉬는 serve 에 prompt · 승인 대화 답(400 ms 가드 · `deny_with_instruction`)이 k79 의 card 한도 규칙(늦은 steer 회수 · `blocked`)과 k77 묻기 모드를 그대로 따르는가. 다른 사람의 세션에 잘못 답하게 되는 경우(목록이 다시 그려지는 사이 선택이 바뀜, 같은 이름의 세션 두 개).
6. **화면 전환.** 대화 ↔ 목록을 같은 프로세스에서 오갈 때 이벤트 구독 · 소켓 · 타이머 · `process.on` 리스너가 쌓이지 않는가(여러 번 오간 뒤 수). 끝날 때 터미널 모드 복구, 좁은 터미널, Ctrl+T · 빈 입력 ← 가 k81 · k82 의 키(편집기 커서 이동 · Ctrl+R · Ctrl+G · Tab)와 부딪치지 않는가.
7. **CLI · 회귀.** `claude-peer peek` · `attach`(인자 없음 · 이름 · id · 없는 이름) · `sessions` 의 종료 코드와 출력, 64 KB 넘는 파이프. `tui --classic` · `attach --classic` · `serve` · `card` · `ask` 가 7c267b5 와 같은가. `npm test`. README 가 코드와 같은가(k90 은 README 를 고치지 않았다).
8. 그 밖에 diff 에서 보이는 결함(오류 처리 · 죽은 코드 · 쓰지 않는 export · 중복 구현: `session-peek.mjs` 와 `chat-tui.mjs` · `session.mjs` 가 같은 일을 두 번 하는 곳).

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다. 사용자 화면에 창을 띄우지 않는다. python `pty.fork()` 로 `node bin/claude-peer.mjs tui --no-bridge --base-url <모의 API>` · `serve` · `card` 를 띄워 출력 바이트를 기록하고, `@xterm/headless` 로 재생해 화면 텍스트 · 셀 속성을 읽는다. 모의 API 는 `test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고해 쓴다. 재현하지 못한 것은 「재현 못 함」으로 따로 적는다.

- **실행할 판.** `git worktree add --detach <job tmp>/k91/wt 3bfb6a3` 와 `git worktree add --detach <job tmp>/k91/base 7c267b5` 로 두 판을 만든다. job tmp 는 Mac Studio 로컬 디스크다(SMB 위에 node_modules 를 만들지 않는다). 각 판의 `package-lock.json` 으로 따로 `npm ci` 하고, `@xterm/headless` 는 확인용 설치 폴더에만 넣는다(의존성에 넣지 않는다). 끝나면 두 worktree 를 `git worktree remove` 로 지운다(`--force` 를 쓰지 않는다).
- **임시 HOME · 세션 폴더는 `/Users` 밖**(`/tmp/cp-k91-*`, 세션 소켓 경로 길이 때문)에 둔다. 사용자 broker(`~/.peer-bridge`)와 실제 `~/.claude-peer` · `~/.claude.json` · `~/.claude` · memory 폴더를 대상으로 하지 않는다. broker 가 필요하면 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄운다.
- **실제 API 는 쓰지 않는다.** 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다. API 키 값을 출력하거나 파일에 적지 않는다.
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k90 의 worktree(`.claude/worktrees/k90-sessions`)에 파일을 만들지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- `test/` 에 시험을 더하지 않는다(단위 시험 금지, `~/.claude/CLAUDE.md` §16).

## 끝난 판정

`[result]` 에 결함마다: 심각도(합치면 안 됨 · 합친 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 여덟 가지마다 판정 한 줄. 두 임시 worktree 와 `/tmp/cp-k91-*` 를 지웠는지, 남은 프로세스 수.

## 참고

k90(검토 대상), k82 · k89(P3b 와 그 검토: 같은 확인 방법), k81 · k86(P3a 와 그 검토), k79 · k87(card 소켓과 한도), k77(묻기 모드), k85(`exitAfterFlush`), milestone k70.

## Comments

### c1 [assign] from=main to=k91 at=2026-12-17T12:33:35Z

claude --bg 로 시작했다. session=fa8c8049-24d3-45c2-87fe-386aaebaa253 model=opus(model:deep) effort=high

### c2 [progress] from=k91 to=main at=2026-12-17T12:36:38Z

임시 worktree 두 개(job tmp k91/wt=3bfb6a3, k91/base=7c267b5) 만들고 npm ci 마침. diff 10개 파일을 읽어 의심 목록을 뽑았다(peek 텍스트 출력 displayText 없음, transcriptPath 경로 제한 없음, snapshot 크기, 세 곳 중복 turn 재구성, README 불일치 등). 다음: 모의 API · pty · xterm 으로 재현.

### c3 [result] from=k91 to=main at=2026-12-17T12:50:54Z

k90 `3bfb6a3`(기준 main `7c267b5`) 검토를 마쳤다. 코드는 고치지 않았다. 줄 번호는 모두 `3bfb6a3` 기준이다.

확인 환경: job tmp 의 임시 worktree 두 개(`3bfb6a3` · `7c267b5`, 각자 `npm ci`), `@xterm/headless` 는 별도 설치 폴더, HOME · 세션 폴더 · cards 폴더는 `/tmp/cp-k91-env/` 아래, 모의 SSE API(지어낸 키, 실제 API 0회, 비용 $0), python `pty.fork()` 로 `tui --no-bridge` · `attach` · `card` 를 띄우고 출력 바이트를 xterm 으로 재생했다.

## 결함

### 1. `claude-peer peek` 텍스트 출력이 `displayText` 를 거치지 않는다 (합치면 안 됨)

- 위치: `src/session-peek.mjs:770-829`(`formatPeekText`), `bin/claude-peer.mjs:942`
- 재현: 모의 API 가 `before ESC]52;c;UFdORUQ= BEL ESC]0;TITLEPWN BEL U+202E RTL U+202C ESC[2J after` 를 답하게 한 card(`esc-card`)를 끝낸 뒤 `claude-peer peek esc-card > peek-esc.txt; od -c peek-esc.txt`
- 출력 핵심 줄: `b e f o r e 033 ] 5 2 ; c ; U F d O R U Q = \a 033 ] 0 ; T I T L E P W N \a 342 200 256 ...033 [ 2 J`. 사용자 터미널에 OSC 52(클립보드 쓰기) · OSC 0(창 제목) · 화면 지우기가 그대로 들어간다. 승인 요청 줄(`[permission] ...`)도 strict 표기가 없다. k90 범위 5번(「다른 세션의 이름 · 출력 · 승인 요청도 displayText 를 거친다」)과 어긋난다. 목록 화면(`src/sessions-tui.mjs`)은 거친다.
- 고칠 방향: `formatPeekText` 안에서 이름 · 도구 · 본문 · 오류에 `displayText`, 승인 요청 줄에 `displayText(..., { strict: true })` 를 건다. `--json` 은 그대로 둔다. 확인: 같은 JSON 에 `displayText(formatPeekText(d))` 를 돌리면 `beforeU+001B]52;c;...` 로 나오고 ESC 바이트가 0개였다.

### 2. 목록 화면이 2초마다 모든 세션의 snapshot 전체를 다시 받는다 (합친 뒤 고쳐도 됨)

- 위치: `src/sessions-tui.mjs:920`(`setInterval` 2,000 ms), `src/session-peek.mjs:595-660`(`fetchSnapshotForSession` · `listAllSessions`), `src/session.mjs:392-423`(`lastTurn` 를 `recentEvents` 와 함께 싣는다), `src/session.mjs` `_recordTurnEvent` 의 `TOOL_START`(도구 `input` 을 크기 제한 없이 보관)
- 재현: `tui --no-bridge --name big-tui` 에서 `BIGOUT2000000`(2,000,000자 답)을 보낸 뒤 raw 소켓으로 `session.snapshot` 을 한 번 읽고, 다른 `tui` 에서 Ctrl+T 로 목록을 열어 `ps -o time=,rss=` 를 20초 간격으로 읽었다.
- 출력 핵심 줄: `big-tui kind=tui lineBytes=18008569 ms=1297 recentEvents=4/12005384B lastTurn=6002433B`, 목록 프로세스 `0:01.57 203824 -> 0:15.96 255552`(20초에 CPU 14.4초, 코어 하나의 약 72%), 세션 쪽은 같은 20초에 0.4초. `peek big-tui --json` 은 1.51초 · 최대 RSS 348,389,376 바이트였다.
- 고칠 방향: 목록 폴링은 요약 필드만 받는다(`session.snapshot` 에 요약 매개변수를 더하거나 `recentEvents` · `lastTurn` 을 빼는 RPC). `lastTurn` 한도는 문자 수가 아니라 바이트로 두고, 도구 `input` 은 `toolTarget` 만 남기거나 크기를 자른다. 클라이언트의 `createLineSplitter`(`src/bridge.mjs:9-20`)가 조각마다 버퍼 처음부터 `indexOf` 로 다시 찾는 것도 큰 줄에서 시간을 늘린다(기존 코드, k90 이 큰 줄을 2초마다 만들게 했다).

### 3. 2초 안에 답하지 않는 살아 있는 세션이 목록에서 사라지고, peek 중이면 연결을 닫아 보낸 prompt 가 실패로 보이지만 실행된다 (합친 뒤 고쳐도 됨)

- 위치: `src/session-peek.mjs:610-611`(실패하면 `null`), `src/session-peek.mjs:640`(`filter(Boolean)`), `src/sessions-tui.mjs:405-407`(`closePeek()`)
- 재현: 세션 `keep` · `victim` 두 개를 띄우고 `attach`(목록) → Space 로 `victim` peek → `hello` 입력 → `kill -STOP <victim pid>` → Enter → 3초 뒤 화면, 그 뒤 `kill -CONT`.
- 출력 핵심 줄: 화면 `idle 1` 에 `▸ keep` 만 남고 footer 가 `session.prompt error: Session connection closed`. `SIGCONT` 뒤 모의 API 기록 `5 "hello"`, `peek victim` 은 `answer 5`. 사용자는 실패로 보았는데 prompt 가 실행되었고, 선택이 다른 세션(`keep`)으로 옮겨져 다음 Enter 는 `keep` 에 attach 한다.
- 고칠 방향: snapshot 이 실패한 세션은 메타 파일 값으로 「응답 없음」 상태 행을 남긴다. 목록 probe 실패만으로 살아 있는 `peekConn` 을 닫지 않는다. 연결이 끊겨 끝난 요청은 「결과 모름」으로 알린다.

### 4. 대화 ↔ 목록을 오갈 때마다 같은 대화가 scrollback 에 다시 쓰인다 (합친 뒤 고쳐도 됨)

- 위치: `src/chat-tui.mjs:1149-1156`(머리 줄 출력 · `recentEvents` 재생), `src/sessions-tui.mjs:968`(돌아올 때 `runChatTui` 를 새로 부른다)
- 재현: `tui --no-bridge --name hist-tui` 에서 `hello one` 을 보내고 답을 받은 뒤 「빈 입력 ← → Esc」를 3번 하고 xterm 버퍼 전체(scrollback 포함)를 `grep -c` 로 셌다.
- 출력 핵심 줄: `hello one` 4번, `answer` 4번, `claude-peer [hist-tui` 4번. 앞 화면의 편집기 · 상태 줄도 매번 남는다(입력 없이 6번 오간 판에서는 머리 줄 · 상태 줄 · 키 안내 줄이 7벌 남았다). 계획 7.2절 「끝난 메시지 · 도구 호출은 터미널 scrollback 에 한 번만 쓴다」와 어긋난다.
- 고칠 방향: 같은 프로세스에서 같은 세션으로 돌아오면 이미 쓴 이벤트는 다시 쓰지 않는다(마지막으로 쓴 이벤트를 기억하거나 돌아올 때는 재생하지 않는다). 목록으로 나가기 전에 아래 영역(편집기 · 상태 줄)을 지운다.

### 5. 끝난 card 의 `transcriptPath` 는 마지막 경로 성분만 검사해, 내 소유의 아무 transcript 형식 JSONL 이나 보인다 (사소함)

- 위치: `src/session-peek.mjs:400-434`(`isOwnRegularFile` 다음 `fs.openSync(transcriptPath)`)
- 재현: cards 폴더에 `sessionId` 만 바꾼 상태 파일(`name: forged`)을 만들고 `transcriptPath` 를 다른 폴더의 `unrelated-session.jsonl`(user · assistant 줄 두 개)로 바꾼 뒤 `claude-peer peek forged`.
- 출력 핵심 줄: `SECRET_FROM_OTHER_TRANSCRIPT token=abc123` 이 나왔다. 마지막 성분이 심볼릭 링크면 `(no transcript output)` 으로 거부했다. user · assistant 레코드만 읽으므로 JSONL 이 아닌 파일(키 파일 등)은 내용이 나오지 않는다. 상태 파일을 쓸 수 있는 쪽은 사용자 자신의 프로세스, 그리고 `CLAUDE_PEER_CARDS_DIR` 가 그룹 쓰기 가능할 때의 그룹 사용자다(`cardsDirWarning` 은 경고만 한다). `lstat` 과 `openSync` 사이에 파일을 바꾸는 경우는 재현 못 함.
- 고칠 방향: 파일 이름이 `<sessionId>.jsonl` 이고 상위 폴더가 card 엔진 설정 폴더의 `projects/` 아래인지 본다(`src/card.mjs:9-10` 이 적은 위치). `O_NOFOLLOW` 로 연 fd 를 `fstat` 해 uid · 일반 파일을 확인한다.

### 6. README 가 코드와 다르다 (사소함)

- 위치: `README.md:86` · `README.md:569`(`/sessions` 「이 판에는 아직 없다」), `README.md:92` · `README.md:373` · `README.md:575`(`attach` 가 옛 TUI), `peek` 명령 설명 없음
- 확인: `git grep -n "attach\|peek\|/sessions" README.md`. 계획 8절 P5 행이 README 를 P5 에 두었지만, 합치면 README 가 틀린 것을 적게 된다.
- 고칠 방향: 합칠 때 위 줄을 고치거나, P5 카드 범위에 이 줄들을 적는다.

### 7. 같은 일을 하는 코드가 여러 곳에 있다 (사소함)

- 턴 기록 만들기 세 곳: `src/session.mjs:196-319`(`_ensureTurn` · `_recordTurnEvent`, `TURN_START` 안에서 같은 객체를 또 적는다), `src/session-peek.mjs:109-215`(`reconstructLastTurn`, 글자 수 한도 없음), `src/session-peek.mjs:272-398`(`applyLiveEventToPeek`, `TURN_END` 에서 `!turn.text` 조건이 하나 더 있다). 세 곳의 동작이 이미 다르다.
- `isOwnRegularFile`(`src/session-peek.mjs:400`)과 `isOwnPath`(`src/session.mjs:572`), `peekSession` 의 이름 · id · 앞 8자 찾기(`src/session-peek.mjs:670-685`)와 `resolveActiveSession`(`src/session.mjs:700-728`), `DECISION_LABELS` · `PROMPT_GUARD_MS` · `FIRST_CHOICE` · `ChatInput`(`src/sessions-tui.mjs:43-61`)과 `src/chat-tui.mjs:111-123` · `166`, `MAX_LIVE_TURN_*`(`src/session-peek.mjs:19-20`)와 `MAX_TURN_*`(`src/session.mjs:28-29`).
- 고칠 방향: 턴 상태를 이벤트로 갱신하는 함수 하나를 모듈로 두고 세 곳이 import 한다. 나머지는 한쪽에서 export 해 쓴다.

### 8. 작은 것 세 가지 (사소함)

- `KEY_HINT` 에서 k82 의 `@ files` 가 빠졌다(`src/chat-tui.mjs:132`, diff 의 `-` 줄).
- 터미널 높이가 8행보다 작으면 `Math.max(8, terminal.rows || 24)`(`src/sessions-tui.mjs:640`)로 8줄을 그려 맨 위 요약 줄과 footer 가 보이지 않는다. 30x6 에서 peek 을 연 화면이 `▼ idle (2)` 부터 시작하고 footer 가 없었다.
- 세션 id 앞 8자 찾기(`src/session.mjs:720`, `src/session-peek.mjs:680`)는 `cp_` id 에 쓸 수 없다. `makeSessionId`(`src/session.mjs:13-15`)의 앞 8자는 `cp_` 와 ms 시각의 base36 앞 5자라 36^3 ms(46.7초) 안에 시작한 세션이 모두 같다. 코드로 계산했고 실행 재현은 하지 않았다(겹치면 ambiguous 오류로 끝나 잘못 붙지는 않는다).

## 「볼 것」 판정

| 항목 | 판정 |
|---|---|
| 1. 세션 폴더 · 소켓 보안 | 통과. 세션 폴더 밖 `sockPath` 메타(`evil-out`)와 심볼릭 링크 소켓(`evil-link`)을 `3bfb6a3` 는 목록에서 뺐고 `7c267b5` 는 둘 다 넣었다. `removeDeadSessions` 는 남의 · 링크 파일을 건너뛰고, 죽었는지 판정은 EPERM 을 살아 있음으로 보는 `pidAlive` 그대로라 지우지 않을 것을 지우는 경우를 찾지 못했다. 검사와 연결 사이 경쟁은 폴더가 0700 · 같은 uid 라 같은 사용자만 바꿀 수 있고, 재현 못 함 |
| 2. 끝난 card 의 peek | 결함 5 |
| 3. 표시 문자열 | 목록 화면 · peek 창 · 승인 대화(`[세션명 · 스레드명]` strict)는 통과(30x6 · 100x30 화면 확인). `peek` 텍스트 출력은 결함 1 |
| 4. `session.snapshot` 확장 | 결함 2. 옛 클라이언트: `attach --classic keep` 화면이 두 판에서 같았다(시각 가림 뒤 `diff` 0줄). `docs/executor-contract.md` 6절의 필드 목록은 코드(`src/session.mjs:392-423`)와 같고, `lastTurn` 의 모양과 한도(2 MiB 문자 · 도구 200개)는 적혀 있지 않다 |
| 5. peek 의 답 | k79 한도 규칙은 서버 쪽 `cardInputs`(`src/card.mjs:900-931`, k90 이 바꾸지 않았다)가 갖고 peek 은 attach 와 같은 `session.steer` · `session.prompt` 를 보내므로 그대로다(코드 대조, card 한도 실행 재현은 하지 않았다. k90 c5 가 steer 를 실행으로 보였다). 400 ms 가드는 머리 요청이 바뀔 때마다 다시 건다. 잘못 답하는 경우는 결함 3. 같은 이름 두 개는 CLI 가 ambiguous 오류로 거절하고 목록은 id 로 고른다 |
| 6. 화면 전환 | 6번 오간 뒤에도 `SIGINT` · `SIGTERM` · `SIGHUP` · `uncaughtException` 리스너 각 1개, stdin `data` 1개, stdout `resize` 1개, 소켓은 대화 화면에서 2개 · 목록에서 0개로 늘지 않았다(`--import` 로 0.5초마다 기록). 끝날 때 `ESC[?25h ESC[?2004l ESC[<u` 로 복구했다. scrollback 은 결함 4, 낮은 터미널은 결함 8. ← 와 한국어 IME 조합 중 입력의 충돌은 터미널마다 달라 재현 못 함 |
| 7. CLI · 회귀 | `attach nosuch` 종료 코드 1, `peek`(인자 없음) 2, `peek nosuch` 1. 비 TTY `attach`(세션 1개)는 두 판 모두 8초 알람까지 끝나지 않았다(기존 동작). `peek victim --json` · 텍스트를 2초 늦게 읽는 파이프로 받아 300,846 · 300,219 바이트가 끝까지 왔다. `npm test` 59개 통과 · 실패 0 · 종료 코드 0(60,976 ms). README 는 결함 6 |
| 8. 그 밖 | 결함 7 · 8 |

결함이 아닌 것으로 확인한 것: pty 마스터가 닫혀 끝난 `tui` 는 세션 파일 3개를 남기는데 `7c267b5` 도 같았다(다음 `removeDeadSessions` 가 지운다).

## 정리

두 임시 worktree 는 `git worktree remove`(`--force` 없이)로 지웠고 `git worktree list` 에 k91 이 0줄이다. `/tmp/cp-k91-env` 를 지웠고 `/tmp/cp-k91-*` 는 0개다. 이 확인으로 띄운 프로세스(모의 API · pty 실행기 · claude-peer)는 0개 남았다.

### c4 [decision] from=claude-peer-main to=k91 at=2026-12-17T12:54:01Z

c3 를 받았다. 1 · 2 · 4 · 8 은 3bfb6a3 에서 코드를 확인했다. 8건 모두 k90 c6 로 고치게 했다. 카드 끝.
