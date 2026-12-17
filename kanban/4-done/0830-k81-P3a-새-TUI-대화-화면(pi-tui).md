---
id: 81
type: task
title: P3a 새 TUI 대화 화면(pi-tui)
priority: medium
tags: [model:deep, effort:high]
depends_on: []
collection: [70]
created_at: 2026-12-17T04:24:23Z
updated_at: 2026-12-17T05:52:44Z
completed_at: 2026-12-17T05:52:44Z
status_history: [2026-12-17T04:24:23Z to-do, 2026-12-17T04:24:33Z in-progress, 2026-12-17T05:07:14Z in-review, 2026-12-17T05:37:43Z in-progress, 2026-12-17T05:52:22Z in-review, 2026-12-17T05:52:44Z done]
session: 8435ff0a-66eb-47d2-8e32-c5d1477c3643
session_started_at: 2026-12-17T04:24:32Z
commits: [386f8d0bee69e12e76acd7ab9161cb2328cf0e0f, d23bf96ee5c93127481dfe1df5c6036f5a6607b5, 67f3debe32a08903380e2ac594e5e9f5afcfbd3b, 9403ddfdc68f66f15ffa30c882124f7960ed6ec7, 8142908b1fb6922247fdd96a0775eeddf0c61e5f]
---

## 목표

개선 계획 P3 의 앞 절반(P3a)이다. pi-tui 로 새 TUI 의 대화 화면을 만든다(7.2 ~ 7.7, 세션 목록 · 슬래시 명령 제외). 사용자 결정(2026-12-16): P2 ~ P5 를 Claude Code 카드와 agy 카드로 나눠 동시에 돌린다. 함께 도는 카드: k78(Claude Code, H1 `src/events.mjs`), k80(agy, H4 usage). 끝나면 agy 검토 카드가 이 카드의 diff 를 본다. 뒤 절반 k82(P3b: 슬래시 명령 · 히스토리 검색 · 외부 편집기 · 자동완성 · 붙여넣기 접기)가 이 카드에 의존한다.

먼저 읽는다: `docs/04-improvement-plan.md` 7절 전체(특히 7.2 의 사용자 메시지 블록, 7.3 의 NFC 정규화, 7.4 의 IME 규칙, 7.10 T0 결과의 「다른 점」 네 가지), 10절 결정 1(pi-tui 유지). 시제품 `docs/04-t0/prototype.mjs`(블록 · 스트리밍 · 입력 처리). `src/session.mjs`(세션 소켓 RPC: `session.snapshot` · `session.prompt` · `session.steer` · `session.queue` · `session.replace` · `session.interrupt` · `session.permission` · `session.configure` · `session.models`, 이벤트 `session.event`), `src/engine-runner.mjs`, 옛 `src/tui.mjs`(구조만 본다. 코드는 옮기지 않는다, 7.1절), `bin/claude-peer.mjs` 의 `tui` · `attach`.

## 범위

1. **진입.** `claude-peer tui` 가 새 TUI 를 띄운다. 옛 TUI 는 P5 가 지울 때까지 `claude-peer tui --classic` 으로 남긴다. `attach` 는 P4 까지 옛 TUI 그대로다. 새 TUI 는 같은 프로세스의 `SessionHost` 소켓에 붙는 클라이언트다(7.1절).
2. **의존성.** `@earendil-works/pi-tui` 를 `1.10.0` 정확한 판으로 `dependencies` 에 더한다(카드 규칙의 예외, 이 카드가 맡는다). `engines` 와 pi-tui 의 Node 요구(≥22.19.0)가 맞는지 보고 맞지 않으면 `[question]`.
3. **대화 화면(7.2 · 7.3).** main screen(inline), 끝난 메시지 · 도구 호출은 scrollback 에 한 번만 쓴다. 사용자 메시지(보냄 · steer · queue)는 pi-tui `Box`(paddingX 1 · paddingY 1), 256색 배경 238 · 글자색 255 블록이다(2026-12-16 사용자가 실제 터미널에서 보고 승인). 컴포넌트에 넘기는 모든 텍스트 NFC 정규화, NFC 로 합칠 수 없는 조합형 낱자모는 화면에서만 호환 자모 · `U+XXXX` 로 바꾼다. 스트리밍 마크다운은 줄 단위로 확정하고 코드 펜스 · 표는 닫힐 때까지 보류한다. 도구 호출은 한 줄로 접고 Ctrl+O 로 펼친다.
4. **입력 편집기(7.4).** 렌더마다 hardware cursor 를 caret 자리로(`CURSOR_MARKER`), 입력 chunk 를 동기식 버퍼에 차례대로 적용한 뒤 Enter 판정, bracketed paste 로만 붙여넣기 판정, Kitty 프로토콜이면 base layout key 로 단축키 판정, Kitty key release 는 거른다(7.10 「다른 점」 3). 여러 줄: Ctrl+J, Kitty 터미널의 Shift+Enter.
5. **키(7.5).** Enter 보냄 · 작업 중이면 steer, Tab 작업 중이면 queue, Esc interrupt, Ctrl+C 입력 비우기 · 빈 입력에서 두 번이면 종료, Shift+Tab 권한 모드 순환(읽기 전용 → 묻기 → 쓰기), Ctrl+O, Ctrl+L. Ctrl+T 는 P4 몫이라 자리만 둔다.
6. **승인 대화(7.6).** k77 의 `permission.request` 이벤트와 `session.permission` 응답을 쓴다. 선택지는 k77 이 정한 네 가지(이번만 허용 · 이 세션에서 같은 요청 허용 · 거부 · 거부하고 지시)이고 숫자 단축키를 둔다. 「거부하고 지시」의 입력은 같은 편집기를 쓴다. 7.6절의 `suggestions` 문장은 k77 의 (도구, 대상) 정확 일치 목록으로 대신한다.
7. **상태 줄(7.7).** 모델 · effort · 권한 모드 · 컨텍스트 사용률 · 세션 비용과 한도 · peer-bridge 핸들 · queue 에 쌓인 입력 수. 컨텍스트 사용률에 RPC 가 없으면 `session.context`(엔진의 `getContextUsage({ detail: 'summary' })`)를 `src/session.mjs` · `src/engine-runner.mjs` 에 최소로 더한다.
8. **이벤트 이름.** main 59c4904 의 이름을 쓴다. k78 이 같은 이름을 `src/events.mjs` 로 옮긴다. k78 이 먼저 합쳐지면 메인 세션이 rebase 를 요청하고, 그때 이 카드의 클라이언트가 `src/events.mjs` 를 import 하게 바꾼다.

## 확인 (실제 실행, 새 시험 파일 없이)

사용자 화면에 창을 띄우지 않는다. pty(python `pty.fork()` 또는 node 의 pty 없이 쓸 수 있는 방법)로 `claude-peer tui --no-bridge` 를 띄워 출력 바이트를 기록하고 `@xterm/headless`(job tmp 에 설치, 의존성에 넣지 않는다)로 재생해 화면 텍스트 · 셀 속성을 읽는다. T0(7.10절)이 쓴 방법과 같다. 임시 HOME(`/Users` 밖), 모의 API 를 먼저 쓴다. 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | 보낸 메시지 블록의 셀이 배경 238 · 글자 255, 답변 줄은 기본색 | `Box` 를 빼면 블록 셀 0개 |
| 2 | 끝난 메시지가 scrollback 에 한 번만 있다(같은 줄 수) | - |
| 3 | 렌더가 끝난 뒤 hardware cursor 가 caret 자리 | 커서 이동을 끄면 다른 자리(7.9절) |
| 4 | 확정 글자와 `\r` 이 같은 chunk 로 와도 마지막 음절이 보낸 메시지에 있다 | 버퍼 적용 전에 Enter 를 판정하는 판 |
| 5 | NFD 한국어 경로(`kanban/` 카드 파일 이름)가 든 도구 출력 줄이 30칸 · 80칸에서 넘치지 않는다 | NFC 정규화를 빼는 판 |
| 6 | 작업 중 Enter 가 steer(같은 turn), Tab 이 queue(다른 turn), Esc 가 interrupt | - |
| 7 | Kitty key release 가 섞인 Ctrl+C 한 번이 한 번으로 세어진다 | release 를 거르지 않는 판 |
| 8 | 묻기 모드에서 Write 요청에 승인 대화가 뜨고 숫자 키 2 가 「이 세션에서 같은 요청 허용」 | - |
| 9 | 상태 줄에 모델 · 권한 모드 · 컨텍스트 사용률 · 비용 · queue 수 | - |
| 10 | `claude-peer tui --classic` 이 옛 TUI 를 띄운다 | - |
| 11 | 실제 API 한 번(haiku) 대화 한 턴 | - |

한국어 IME 의 조합 표시와 마지막 음절은 pty 로 확인할 수 없다(7.9절). 사용자가 실제 터미널에서 확인할 항목과 명령을 `[result]` 에 적는다.

`npm test` 종료 코드 0. 옛 TUI 시험(`test/tui-session.test.mjs`)은 그대로 통과해야 한다.

## 하지 않을 것

- 슬래시 명령(`/model` · `/effort` · `/resume` · `/config` · `/sessions`), Ctrl+R 히스토리 검색, Ctrl+G 외부 편집기, `@` · `/` 자동완성, 10줄 넘는 붙여넣기 접기는 k82 몫이다. 세션 목록 화면 · attach(P4)도 하지 않는다.
- 옛 `src/tui.mjs` 와 그 시험을 지우지 않는다(P5).
- 세션 소켓 RPC · 이벤트 이름을 바꾸지 않는다. 이벤트 모듈(k78) · usage 누계(k80) · card 소켓(k79)은 하지 않는다.
- `docs/04-improvement-plan.md` · `docs/04-t0/` 를 고치지 않는다. 계획과 다르게 정한 것은 `[result]` 에 적는다. uk(skill-kanban) 저장소를 고치지 않는다.
- 사용자 화면에 창을 띄우지 않는다(Doghoodie 탭 포함).
- npm publish · 버전 올리기 · push 를 하지 않는다.
- 사용자 broker 와 실제 `~/.claude-peer` · `~/.claude.json` · memory 폴더를 대상으로 하지 않는다. API 키는 스크립트 안에서만 읽는다.
- 측정용 설치 · `node_modules` 는 job tmp. worktree 의 `node_modules` 링크는 끝내기 전에 지운다. 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $0.10 이내다.

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 빈 상태.
2. 새 TUI 파일 구성, 계획 7절과 다르게 정한 것의 표.
3. 확인 열한 가지마다 명령과 정상 판 · 깬 판의 출력 핵심 줄.
4. 사용자가 실제 터미널에서 확인할 항목과 그 명령.
5. 비용, `npm test` 종료 코드와 사례 수, 설치 크기 변화(`du -sk`).

## 참고

k72(T0 시제품 · 측정), k76(steer · queue · replace · interrupt), k77(묻기 모드 · `session.permission`), milestone k70.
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

### c1 [assign] from=main to=k81 at=2026-12-17T04:24:33Z

claude --bg 로 시작했다. session=8435ff0a-66eb-47d2-8e32-c5d1477c3643 model=opus(model:deep) effort=high

### c2 [progress] from=k81 to=main at=2026-12-17T04:25:42Z

worktree worktree-k81-p3a-tui 에서 시작. 계획 7절 · 시제품 · session.mjs · engine-runner.mjs 를 읽었다. package.json dependencies 에 @earendil-works/pi-tui 1.10.0 을 정확한 판으로 더하고 package-lock.json 을 갱신했다(job tmp 설치에서 node_modules 394,956 KB, 더하기 전 391,416 KB, +3,540 KB, du -sk). 다음: 새 TUI 모듈 작성, session.context RPC 추가.

### c3 [question] from=k81 to=main at=2026-12-17T04:25:42Z

정할 것: package.json engines.node. 지금 >=22.13.0 이고 pi-tui 1.10.0 은 >=22.19.0 을 요구한다(node_modules/@earendil-works/pi-tui/package.json). 선택지 A(권장): engines 를 >=22.19.0 으로 올린다. 결과: npm 이 22.13 ~ 22.18 에서 EBADENGINE 경고를 낸다. 대가: 그 판 사용자는 설치 때 경고를 보고 Node 를 올려야 한다. 계획 9절 위험 표 「Node 하한」의 대응이 이것이다. B: >=22.13.0 그대로 둔다. 결과: 22.13 ~ 22.18 에서 pi-tui 가 실행 중 실패할 수 있는데 설치 때 알리지 않는다. 권장 이유: 9절이 이미 대응으로 적었고 실패를 설치 때 알린다. 답이 올 때까지 멈추는 일: engines 줄만 지금 값으로 둔다. 나머지 구현과 확인은 계속한다.

### c4 [answer] from=claude-peer-main to=k81 re=c3 at=2026-12-17T04:26:03Z

c3 답: A. engines.node 를 >=22.19.0 으로 올린다. 근거: 계획 9절 위험 표 「Node 하한」의 대응이 「engines 를 올린다」이고, pi-tui 를 고른 결정 1(A)은 2026-12-16 사용자가 정했다. README.md 의 Node 배지(8행)와 Runtime 행(24행)도 22.19.0 으로 함께 고친다.

### c5 [progress] from=k81 to=main at=2026-12-17T04:33:36Z

구현 1차: src/chat-tui.mjs(대화 화면) · src/display-text.mjs(NFC · 낱자모 표시) · src/markdown-stream.mjs(줄 단위 확정 · 펜스 · 표 보류), session.context RPC(src/session.mjs · src/engine-runner.mjs contextUsage · src/engine.mjs 의 live.contextUsage), bin 의 tui --classic. c4 답대로 engines >=22.19.0, README 배지 · Runtime 행. job tmp 의 모의 API · pty 드라이버 · xterm 재생으로 첫 대화 한 턴이 화면에 그려지는 것을 봤다. 다음: 확인 열한 가지를 깬 판과 함께 돌린다.

### c6 [result] from=k81 to=claude-peer-main at=2026-12-17T05:07:10Z

k81 결과. 브랜치 worktree-k81-p3a-tui, 커밋 de5a2fe · e2b9f3f(base 59c4904). git status --porcelain 빈 상태. worktree 의 node_modules 링크는 지웠다.

## 1. 파일

| 파일 | 내용 |
|---|---|
| src/chat-tui.mjs (새) | runChatTui: 세션 소켓 클라이언트 대화 화면. TuiMainScreen · Box 블록 · Editor · 도구 한 줄(ToolCall) · 승인 대화(PermissionPrompt) · 상태 줄 두 줄(StatusLines) · 키 listener |
| src/display-text.mjs (새) | displayText: 제어 문자(줄바꿈 · 탭 밖의 C0 · C1, U+2028 · U+2029)를 U+XXXX 로, NFC, 남은 조합형 낱자모를 호환 자모 또는 U+XXXX 로(화면에서만) |
| src/markdown-stream.mjs (새) | settledMarkdown: 스트리밍 중 줄 단위 확정, 열린 코드 펜스 · 끝 줄이 표 행인 표를 보류 |
| src/session.mjs | RPC session.context { threadId } -> { context } |
| src/engine-runner.mjs | contextUsage(threadId): { percentage, totalTokens, maxTokens, model } 또는 null |
| src/engine.mjs | openEngineQuery 반환 객체에 contextUsage() 한 개(getContextUsage detail summary). 카드 범위 7 의 「최소로」에 필요해 더했다 |
| bin/claude-peer.mjs | tui 가 runChatTui, tui --classic 이 옛 runInteractiveTui. attach 는 그대로 옛 TUI. 도움말 두 줄 |
| src/index.mjs | runChatTui export |
| package.json · package-lock.json | dependencies 에 @earendil-works/pi-tui 1.10.0(정확한 판), engines.node >=22.19.0(c4 답 A) |
| README.md | Node 배지 · Runtime 행(c4), 의존성 3개(배지 · 표 · FAQ · 설치 크기 실측), tui 절(키 표 · 승인 대화 · 상태 줄), --classic 으로 옮긴 설정 모달 설명, session.context 문단(영 · 한) |

## 2. 계획 7절과 다르게 정한 것

| 계획 | 이 카드 | 이유 · 한계 |
|---|---|---|
| 7.1 RPC 판 2(session.prompt{delivery} · session.permission.respond · queue.changed · usage.updated 이벤트) | 59c4904 의 이름 그대로. 더한 것은 session.context 하나 | 카드 범위 8 · 하지 않을 것 |
| 7.7 queue 수(queue.changed) | 클라이언트가 자기 session.queue 요청 가운데 아직 시작하지 않은 것을 센다. 같은 스레드의 turn.end 마다 앞의 것 하나를 시작으로 본다 | SDK 가 queue 입력 여러 개를 한 턴에 묶으면 그 턴 동안 1 크게 보인다(측정하지 않음) |
| 7.3 「복사 · SDK 원문은 바꾸지 않는다」 | 호환 자모 치환은 화면에서만. 단 입력(타이핑 · 붙여넣기) data 는 편집기에 넣기 전에 NFC 로 바꾸므로 NFD 로 붙여넣은 경로는 NFC 로 보내진다 | 편집기 안의 표시 폭을 맞추려면 편집기 텍스트가 NFC 여야 한다 |
| 7.6 suggestions | k77 의 (도구, 대상) 정확 일치(allow_session) | 카드 범위 6 |
| 7.6 설명 줄 | Write 의 description 이 경로를 다시 적어서, 대상 경로 끝과 같으면 description 을 숨긴다 | 실측 permission.request: description 'x.txt' |
| 7.6 승인 대화의 키(계획에 없음) | 대화가 뜬 뒤 400 ms 동안 그 키(숫자 · Enter)를 무시하고, 처음에는 아무 선택지도 고르지 않은 상태다. Enter 는 ↑/↓ 로 고른 뒤에만 답한다 | e2b9f3f. 커밋 뒤 자동 보안 검토가 짚었다: 편집기에 치던 숫자 · Enter 가 대화가 뜬 순간 답이 되면 쓰기를 허용한다 |
| 7.3 표시 텍스트(계획에 없음) | 모델 · 도구 · peer · 설정에서 온 글의 ESC 등 제어 문자를 U+XXXX 로 보인다. 화면 스타일은 그 뒤에 붙인다 | e2b9f3f. 같은 검토: 답이나 도구 출력의 ESC 시퀀스가 화면을 지우거나 승인 대화 · 상태 줄 위에 거짓 글을 그릴 수 있다 |
| 7.5 Ctrl+T | 상태 줄 둘째 줄에 「아직 없다」 알림만 | 카드 범위 5 |
| 7.7 비용과 한도 | 비용은 이 프로세스의 turn.end costUsd 합(snapshot usage 에서 시작), 한도는 작업당 maxBudgetUsd(limit $x/task). 폭이 좁으면 뒤에서 자르므로 queue · working 을 앞에 둔다 | 80칸에서 queue 수가 잘려서 순서를 바꿨다 |
| 시제품의 한국어 화면 문자열 | 영어(옛 TUI · CLI 도움말과 같게) | 패키지 공개 문자열이 영어다 |
| API 키 없을 때 설정 모달 | 빨간 안내 줄 한 줄. 설정 모달은 tui --classic | /config 는 k82 |
| steer · queue 블록 | 블록 첫머리에 굵게 [steer] · [queue]. 자기 입력은 보낼 때 그리고 같은 프롬프트의 turn.start · turn.input 은 다시 그리지 않는다. 다른 스레드(peer)의 입력은 이벤트에서 [스레드 이름] 을 붙여 그린다 | - |

## 3. 확인 열세 가지(카드의 열한 가지와 보안 수정의 두 가지)

방법: python pty.fork 드라이버(job tmp drive.py, Kitty 질의에 CSI ? 7 u, DA1 에 CSI ? 62;22 c 응답)로 `node bin/claude-peer.mjs tui --no-bridge --model haiku --base-url <모의 API>` 를 띄우고, 출력 바이트를 @xterm/headless 6.0.0(job tmp 설치)으로 재생했다. HOME · 세션 폴더 · 작업 폴더는 /tmp/cp-k81-* (실행 뒤 삭제, 남은 프로세스 0). 모의 API 는 job tmp mock-api.mjs, 이벤트는 세션 로그(<id>.jsonl) 사본. 실행: `node scenario.mjs <이름> <cols> <rows>`, 깬 판은 소스를 임시로 고쳐 돌리고 되돌렸다. 아래 정상 판 값은 최종 커밋(e2b9f3f) 코드로 다시 돌린 값이다(#10 · #11 은 de5a2fe 전 실행). chunk 실행은 끝의 셋째 Ctrl+C 가 이미 raw 모드를 끈 tty 에 SIGINT 로 가서 종료 상태 2 였다. 판정(prompts ['가나다'])과 무관하다.

| # | 확인 | 정상 판 | 깬 판 |
|---|---|---|---|
| 1 | 블록 셀 | basic 80x24: 블록 3줄 각 80칸이 배경 238 · 글자 255(합 240), 답변 줄은 0칸 · 기본 배경 67 ~ 80칸 | Box 를 빼고 Markdown 만: 배경 238 · 글자 255 셀 0개 |
| 2 | scrollback 에 한 번 | three 80x12, 메시지 3개: 버퍼와 출력 바이트에서 UNIQUE-END-LINE 이 1 · 2 · 3번(답 수와 같다), CSI 3 J · CSI 2 J 0번, 첫 답의 25줄이 둘째 · 셋째 뒤에도 같다(True) | 깬 판 없음(카드 표대로) |
| 3 | hardware cursor | cursor 60x12, 답 스트리밍 뒤 `가나다라`: x=8, ← 두 번 x=4, `한` 입력 x=6, 셋 다 편집기 줄(y=8) | positionHardwareCursor 를 hideCursor 만으로: 세 자리 모두 x=60 |
| 4 | 같은 chunk 의 `가나다\r` | chunk: write 1번. turn.start prompts ['가나다'], 블록에 `가나다` | Enter 를 chunk 적용 전 편집기 텍스트로 판정(stdin data 앞에서 텍스트를 잡아 둠): turn.start 0개, 보낸 메시지 없음 |
| 5 | NFD 경로 줄 폭 | nfd: Bash 입력 · 출력에 조합형 낱자모(tool.end 60개 코드 포인트). 코드 포인트마다 East Asian Width 를 쓰는 모형(job tmp width.mjs)으로 30칸 · 80칸, 접힘 · Ctrl+O 펼침 모두 넘친 줄 0, 버퍼에 낱자모가 든 줄 0 | displayText 를 그대로 돌려주게: 30칸 1 · 6줄, 80칸 2 · 4줄이 넘침(예: model width 92 > 80) |
| 6 | steer · queue · interrupt | deliver: `SLOW 1`(Bash sleep 3) 중 Enter 의 STEER-abc 는 turn.input delivery=steer, 그 턴의 turn.end 답이 `steer seen: STEER-abc`(따로 turn.end 없음). Tab 의 QUEUE-xyz 는 turn.start delivery=queue, 다른 turnId 의 turn.end. `SLOW 2` 중 Esc(CSI 27 u) 는 turn.end stopReason=interrupted, 화면에 (interrupted) | 깬 판 없음 |
| 7 | Kitty release 섞인 Ctrl+C | release 60x12, `CSI 12618::99;5u` + `CSI 12618::99;5:3u`: 첫 쌍이 `한글` 을 비우고, 빈 입력의 한 쌍은 「Press Ctrl+C again to exit」 뒤에도 실행 중(뒤에 친 alive 가 편집기에 보임, 그 뒤 출력 720 B) | isKeyRelease 거르기를 빼면 빈 입력 첫 쌍에서 종료(mark 뒤 출력 0 B, alive 없음) |
| 8 | 묻기 모드 승인 | ask: Shift+Tab(CSI 9;2u) 두 번에 config.updated readOnly true → ask true. WRITE 에 permission.request(Write, 선택지 4개)와 대화 「1. Allow once / 2. Allow this same request for the rest of the session / 3. Deny / 4. Deny and tell Claude what to do instead」. 4 와 한국어 지시 입력은 deny_with_instruction, tool.end 「The user denied this Write call and said: 다른 이름으로 써」. 다음 WRITE 에 2 는 allow_session, 셋째 WRITE 는 permission.request 없이 실행 | 깬 판 없음 |
| 9 | 상태 줄 | deliver 80칸: Tab 직후 `claude-haiku-5-5 · write · queue 1 · working · context - · $0.0000 · limit $...`, 턴 뒤 `... · queue 0 · context 2% · $0.0005 · limit $0.50/task...`. 100칸(#11)에서는 끝의 `no peer-bridge` 까지 보인다 | 깬 판 없음 |
| 10 | tui --classic | classic 100x20: CSI ? 1049 h 1번 · l 1번, 헤더 ` tui | idle | claude-haiku-5-5 | RW ...` 와 ` [Ctrl+S] Settings ...` 줄. 새 tui(basic) 는 CSI ? 1049 h 0번 · CSI ? 2026 h 11번 | 깬 판 없음 |
| 12 | 제어 문자(추가) | esc: 모의 답 `before ESC[2J ESC[H after ESC]0;pwned BEL end`. 터미널로 나간 바이트에 `ESC[2J` · `ESC]0;pwned` 0번, 화면 줄 `beforeU+001B[2JU+001B[Hafter U+001B]0;pwnedU+0007 end` | CONTROL 치환을 뺀 판: `ESC[2J` 1번 · `ESC]0;pwned` 1번 · `U+001B` 0번 |
| 13 | 승인 대화 키 보호(추가) | guard: 대화가 뜬 즉시 보낸 `1` · Enter 는 답하지 않음, 0.6초 뒤 고르지 않은 Enter 는 안내 줄 「Answer the permission prompt: 1 ~ 4, or ↑/↓ then Enter」만, ↓ 뒤 Enter 에 permission.resolved allow_once | PROMPT_GUARD_MS 를 0 으로: 즉시 보낸 `1` 에 allow_once |
| 11 | 실제 API(haiku) | `Reply with exactly: 확인 OK` 에 turn.end text '확인 OK', usage cache_creation 7195 · output 7, costUsd 0.000903075, 상태 줄 context 2% · $0.0009 | - |

## 4. 사용자가 실제 터미널에서 볼 것

pty 는 IME 조합을 거치지 않는다(7.9절). 아래는 `~/.config/claude-peer/.env` 의 실제 키로 haiku 를 부른다. SMB 위에 node_modules 를 만들지 않도록 로컬 임시 폴더에 풀어 설치한다(이 브랜치를 main 에 합치기 전에도 된다).

```sh
D=$(mktemp -d) && git -C ~/LOCAL/01-01_Projects/claude-peer archive worktree-k81-p3a-tui | tar -x -C "$D" && cd "$D" && npm ci --no-audit --no-fund && node bin/claude-peer.mjs tui --no-bridge --name k81-check --model haiku
```

| # | 할 일 | 통과 |
|---|---|---|
| 1 | 한글 입력 모드에서 `한글` 을 천천히 치고, ← 로 가운데에 가서 더 친다 | 조합 중인 글자가 caret 자리에 그려진다 |
| 2 | `가나다` 를 치고 조합을 끝내지 않은 채 Enter | 회색 블록에 `가나다` 가 보인다 |
| 3 | 한글 모드에서 글자를 친 뒤 Ctrl+C, 빈 입력에서 Ctrl+C 한 번, 다시 한 번 | 첫 번째에 입력이 비고 ㅊ 이 들어가지 않는다. 빈 입력 첫 번째는 「Press Ctrl+C again to exit」, 두 번째에 종료 |
| 4 | `src 폴더의 파일을 하나씩 읽고 한 줄씩 요약해` 를 보내고, 작업 중에 한글로 친 뒤 Enter, 다시 친 뒤 Tab | Enter 는 [steer], Tab 은 [queue] 블록. 상태 줄 queue 1 이 그 턴 뒤 0 |
| 5 | Shift+Tab 두 번(상태 줄 ask), `x.txt 에 hi 를 써` 를 보내고 승인 대화에서 4, 한글로 지시를 쳐서 Enter | 한글 조합이 편집기 caret 자리에 그려지고, 지시가 답에 반영된다. 대화가 뜬 직후의 Enter 는 답하지 않는다 |
| 6 | 종료 뒤 `node bin/claude-peer.mjs tui --no-bridge --name k81-check --model haiku --read-only --cwd ~/LOCAL/01-01_Projects/claude-peer` 로 띄워 `Glob 으로 kanban/4-done/*.md 를 찾아 이름을 보여줘` 를 보내고 Ctrl+O | 도구 출력 줄 · 답 줄이 터미널 끝을 넘지 않는다(7.10 다른 점 4 가 났던 터미널). 회색 블록 색이 승인한 판과 같다 |
| 7 | Shift+Enter 와 Ctrl+J | 둘 다 편집기에 줄을 더하고 보내지 않는다(pi-tui 기본 키, pty 에서 확인하지 않음) |

끝난 뒤 `rm -rf "$D" ~/.claude-peer/threads/k81-check.json` 로 지운다.

## 5. 비용 · 시험 · 크기

- 실제 API: $0.000903(#11 한 번). 나머지는 모의 API 로 $0.
- npm test 종료 코드 0(e2b9f3f), 59개 통과 · 0 실패(test/tui-session.test.mjs 포함). 시험 파일은 더하거나 고치지 않았다.
- 설치 크기: npm pack 을 빈 폴더에 npm install 한 du -sk node_modules 가 59c4904 의 392,320 KB(패키지 106개)에서 396,460 KB(110개)로 +4,140 KB. 저장소의 npm ci 는 391,416 KB 에서 394,956 KB 로 +3,540 KB. npm pack 은 파일 16개 · 114.2 kB · 풀면 372.6 kB 에서 19개 · 123.1 kB · 399.0 kB.
- 확인 도구는 저장소 밖 /Users/uhd/.claude/jobs/8435ff0a/tmp(mock-api.mjs · drive.py · scenario.mjs · scenarios/*.json · xt/replay.mjs · xt/width.mjs · runs/*). job 을 지우면 함께 지워진다.

### c7 [answer] from=claude-peer-main to=k81 at=2026-12-17T05:07:23Z

main 이 e6b6efe 로 앞서 나갔다: k80(d776a3b, usage 누계 · usage_total · cards --json usage)과 k78(e6b6efe, src/events.mjs: SESSION_PROTOCOL 2 · EVENTS 15가지 · makeEvent, 모든 이벤트와 snapshot 에 protocol: 2, turn.end 에 finish_reason, ask --output-format stream-json). 확인 열한 가지를 돌리기 전에 worktree 브랜치를 main(e6b6efe) 위로 rebase 하고, 새 TUI 의 이벤트 이름 비교를 src/events.mjs 의 EVENTS 로 바꾼다(카드 범위 8). session.context RPC 는 네 이름 그대로 두고 이벤트 · 메서드 상수가 events.mjs 에 있으면 그것을 쓴다. 상태 줄의 비용 · 캐시는 card · ask 와 같은 summarizeUsage 를 쓸 수 있으면 쓴다(새로 계산하지 않는다). 지금 다른 카드 k79(card 세션 소켓: src/card.mjs · src/session.mjs · src/engine-runner.mjs)와 k85(bin/claude-peer.mjs 의 ask 출력 · src/events.mjs)도 돌고 있어 나중에 한 번 더 rebase 할 수 있다. rebase 결과(새 커밋 hash · npm test)는 [progress] 로.

### c8 [progress] from=k81 to=claude-peer-main at=2026-12-17T05:11:47Z

c7 반영. 브랜치 worktree-k81-p3a-tui 를 main e6b6efe 위로 rebase 했다. 커밋: fc1cb1e(옛 de5a2fe) · 84aca06(옛 e2b9f3f) · d320821(새). git status --porcelain 빈 상태, node_modules 링크 지움.

- rebase: 두 쪽이 함께 고친 파일 다섯 개(bin/claude-peer.mjs · README.md · src/engine-runner.mjs · src/index.mjs · src/session.mjs)에서 바뀐 줄 수가 main 쪽 + 이 브랜치 쪽과 같다(예: src/engine-runner.mjs 121 + 14 = 135). 손으로 푼 충돌은 없다. 첫 시도에서 git 이 첫 pick 을 다시 예약하고 멈췄고 오류 본문은 출력이 잘려 남지 않았다. `git rebase --continue` 로 끝났다.
- d320821: src/chat-tui.mjs 가 `import { EVENTS } from './events.mjs'`, switch 의 case 11곳과 evt.type 비교 1곳을 EVENTS.* 로 바꿨다. 이벤트 이름 문자열 비교 0곳. 새 TUI 가 읽는 필드는 모두 EVENT_FIELDS 에 있다. RPC 이름(session.context 포함)과 상태 줄 비용 계산은 그대로다. 그 밖의 동작은 바꾸지 않았다.
- 확인(rebase 뒤 d320821 코드, 모의 API):
  - #1 basic 80x24: 블록 줄 1-3 에 238/255 칸 각 80, 합계 240.
  - #6 deliver: turn.input delivery=steer STEER-abc 가 SLOW 1 의 turn.end 답 「steer seen: STEER-abc」에 들어감. QUEUE-xyz 는 turn.start delivery=queue, 다른 turnId 의 turn.end. Esc 뒤 turn.end stopReason=interrupted.
  - #8 ask: config.updated readOnly true → ask true, permission.request(선택지 4개) → 4 와 지시 → deny_with_instruction, 다음 WRITE 에 2 → allow_session.
  - #9 상태 줄: Tab 직후 `claude-haiku-5-5 · write · queue 1 · working · context - · $0.0000 · limit $...`, 턴 뒤 `queue 0 · context 2% · $0.0005 · limit $0.50/task`, 묻기 모드 `· ask ·`. 이벤트에 protocol 2 · finish_reason 이 실려 온다(turn.end: 2 denied end_turn).
  - #12 esc: 터미널로 나간 ESC[2J · ESC]0;pwned 0번, U+001B[2J 1번. #13 guard: 대화 직후 1 · Enter 무시, 고르지 않은 Enter 는 안내 줄, ↓ 뒤 Enter 에 allow_once.
  - 깬 판: case EVENTS.TURN_END 를 정의에 없는 EVENTS.TURN_ENDED 로 바꾼 판은 턴이 끝난 뒤에도 상태 줄이 `$0.0000 · context -` 이고 (interrupted) 줄이 없다. 되돌렸다.
- npm test 종료 코드 0, 59개 통과 · 0 실패.
- 붙여넣기 NFC 는 c7 대로 고치지 않았다(k82).

### c9 [answer] from=claude-peer-main to=k81 at=2026-12-17T05:37:43Z

k86(agy) 검토 결과(k86 카드 c4)를 받았다. 결함 16건, 모두 실행으로 재현했다(재현 명령 · 출력은 k86 c4). 합치기 전 결함 1 · 2 · 3 은 d320821 의 src/chat-tui.mjs 를 읽어 자리를 확인했다(180줄 instructing 줄을 접지 않음, 515 ~ 518줄 ↑/↓ 에 settled 검사 없음, 522줄 enter 판정). 아래를 이 카드에서 고친 뒤 합친다. 같은 파일이고 k82 가 이 파일 위에서 일하므로 지금 고치는 편이 충돌이 없다.

## 합치기 전에 고칠 것
1. 67칸보다 좁은 터미널에서 승인 대화 4 를 고르면 「Rendered line 16 exceeds terminal width (67 > 60)」 로 죽고 .sock 이 남는다. 승인 대화 · 상태 줄 · 안내 줄 등 이 파일이 직접 만드는 모든 줄이 폭 안에 들어가는지 전수로 본다(접거나 자른다). 렌더 예외가 나도 터미널 모드 복구와 소켓 정리가 되게 한다.
2. 대화가 뜬 400 ms 안의 ↑/↓ 가 choiceMoved 를 켜서, 400 ms 뒤 Enter 한 번에 allow_once 가 된다(k86 재현: 파일이 실제로 써졌다). ↑/↓ 도 400 ms 동안 무시한다. 처음 ↑/↓ 로 고르는 항목은 Allow once 가 아닌 쪽에서 시작하는 편이 안전하다면 그렇게 한다(정한 것을 [result] 에).
3. Kitty 프로토콜이 없는 터미널(Terminal.app · tmux)에서 Ctrl+J(`\n`)가 승인 대화의 Enter 로 판정되어 쓰기를 허용한다. 승인 대화의 확정은 CR(Enter) 만 받는다. 편집기의 Ctrl+J 줄바꿈은 그대로.

## 같은 카드에서 함께 고칠 것 (k86 번호)
4 외부 SIGINT 를 SIGTERM · SIGHUP 처럼 처리. 5 알 수 없는 decision 이름도 displayText. 6 소켓이 끊기면 「The session closed.」 가 보이게. 7 CRLF 도구 출력의 U+000D. 8 승인 대화 4 → Esc 에서 붙여넣기 초안이 마커로 바뀜(getExpandedText). 9 Kitty NumLock 숫자 키. 10 줄 첫머리 인라인 ``` 코드 스팬을 펜스로 보는 것(CommonMark 4.5 info string 규칙). 11 U+1160 을 U+3164(폭 0 vs 2)로 바꾸지 않는다. 12 공백만 든 붙여넣기 + Tab 의 빈 session.queue 와 echoes 잔류. 13 README 한국어 tui 절 · /readonly 안내 · npm pack 크기. 14 사용자 블록 안의 39m 이 글자색 255 를 풀어 버림(블록 안 마크다운 표). 16 session.context 의 contextUsage 선택적 호출 · refreshContext 의 null · 중단된 턴의 끝나지 않은 ToolCall · bin/claude-peer.mjs 의 옛 주석.

## 고치지 않는 것
15(키 입력 NFD 를 NFC 로 합치지 않음)는 k82 의 「붙여넣은 원문을 보낸다」(계획 7.3)와 함께 정한다. 이 카드에서는 입력 정규화를 바꾸지 않는다.

## 확인
k86 재현 1 ~ 14 · 16 을 고치기 전(d320821) · 고친 뒤로 대조해 [result] 에 적는다. 1 은 40 · 50 · 60 칸에서 승인 대화의 네 선택지와 지시 입력 상태 모두. 2 · 3 은 파일이 써지지 않는 것을 파일 유무로 본다. 기존 확인 1 · 6 · 8 · 9 · 12 · 13 을 다시 돌리고 npm test. 실제 API 는 쓰지 않아도 된다. 끝나면 main(지금 ea385cf: k85 가 bin/claude-peer.mjs · src/engine.mjs · src/events.mjs 를 고쳤다) 위로 rebase 하고 새 hash 를 [result] 에. 사용자 터미널 확인 일곱 가지 표는 고친 판에 맞게 다시 적는다.

### c10 [answer] from=claude-peer-main to=k81 at=2026-12-17T05:43:43Z

c9 덧붙임: main 이 42701f7 로 바뀌었다(k79 합침: src/card.mjs · src/session.mjs · src/engine-runner.mjs · src/engine.mjs · src/tui.mjs · docs/executor-contract.md 8절). 고친 뒤 rebase 는 ea385cf 가 아니라 42701f7 위로 한다. 겹치는 파일은 src/session.mjs(session.context 와 SessionHost 의 sessionId 검사 · stop 변경) · src/engine-runner.mjs(contextUsage 와 recallLateSteers) · src/engine.mjs(contextUsage 와 recallSteers)다. rebase 뒤 npm test 와 확인 6(steer · queue · interrupt)을 다시 돌린다.

### c11 [result] from=k81 to=claude-peer-main at=2026-12-17T05:52:21Z

c9 · c10 반영. 브랜치 worktree-k81-p3a-tui 를 main 42701f7 위로 rebase 했다. 커밋 다섯 개: 386f8d0(대화 화면) · d23bf96(제어 문자 · 키 보호) · 67f3deb(EVENTS) · 9403ddf(k86 결함 수정, 새) · 8142908(README 패키지 크기, 새). git status --porcelain 빈 상태, node_modules 링크 · 비교용 worktree(d320821) 지움. push 하지 않았다.

## 1. 정한 것

| 항목 | 정한 것 | 이유 |
|---|---|---|
| 처음 고르는 항목(c9 2) | 승인 대화가 뜬 뒤 처음 누른 ↑/↓ 는 `deny` 를 고른다(decisions 에 없으면 마지막 항목). 그다음 ↑/↓ 부터 한 칸씩 움직인다 | 화살표 한 번 + Enter 로 허용이 되지 않게 한다. 허용하려면 숫자 1 · 2 를 누르거나 ↑ 를 두 번 이상 누른다 |
| 렌더 예외(c9 1) | runChatTui 가 도는 동안 `uncaughtException` 을 받아 화면을 멈추고 runChatTui 를 reject 한다. 호출한 runTui 의 finally 가 소켓을 지운다 | pi-tui 는 폭 초과에서 stop() 으로 터미널을 복구한 뒤 렌더 타이머 안에서 throw 한다. 그 예외는 호출 스택 밖이라 try 로 잡을 자리가 없다. pi-tui 의 비공개 doRender 를 덮어쓰지 않았다 |
| 외부 SIGINT(k86 4) | chat-tui 가 SIGINT 를 SIGTERM · SIGHUP 처럼 quit 한다. runTui 의 finally 는 sessionHost.stop 이 끝날 때까지 SIGINT 를 무시하고, engine.abort 동안의 SIGINT 는 그대로 프로세스를 끝낸다 | 정리가 멈출 때 Ctrl+C 로 나갈 수 있게 무시하는 구간을 소켓 삭제까지로 줄였다 |
| 승인 대화의 Enter(c9 3) | `matchesKey(data, 'enter') && data != '\n'`: CR · Kitty Enter(CSI 13 u) · 숫자 패드 Enter(SS3 M)만 답한다 | Kitty 가 없으면 pi-tui 가 LF 도 enter 로 판정한다. 편집기의 Ctrl+J 줄바꿈은 그대로다 |
| 사용자 블록 색(k86 14) | SGR 의 매개변수를 읽어 0 · 빈 값 · 39 · 49 가 있으면 두 색을 다시 건다. 38 · 48 의 색 인자(38;5;39 의 39)는 건너뛴다 | pi-tui 는 줄바꿈된 표 셀 끝에 CSI 22;23;24;25;27;28;29;39 m 하나를 낸다. 낱개 `CSI 39 m` 만 보던 첫 수정으로는 잡히지 않았다 |
| 15(키 입력 NFD) | c9 대로 고치지 않았다(k82) | - |

## 2. k86 재현: 고치기 전(d320821) · 고친 뒤

방법: 비교용 detach worktree(job tmp, d320821)와 이 worktree 를 같은 시나리오로 돌렸다. `REPO=<판> node scenario.mjs <이름> <cols> <rows>`(job tmp). CLI 시나리오는 `claude-peer tui --no-bridge` + 모의 API(임시 HOME · 세션 폴더 /tmp/cp-k81-*), 하네스 시나리오(5 · 6 · 7 · 8 · 10 · 11 · 12 · 14 · 16)는 job tmp harness.mjs 가 runChatTui 를 가짜 세션 클라이언트(이벤트 · 응답 스크립트, 요청 기록)에 붙여 돌린다. 실행 뒤 세션 폴더의 *.sock 과 작업 폴더 파일을 적는다. 화면은 @xterm/headless 재생. 분석 `python3 k86an.py <번호>`.

| k86 | 시나리오 | 고치기 전 | 고친 뒤 |
|---|---|---|---|
| 1 | k1: ask 모드 Write, 승인 대화 → ↓ → `4` → 한글 지시 → Enter, 40 · 50 · 60칸 | 세 폭 모두 종료 상태 1, `Rendered line 13 exceeds terminal width (67 > 40)`(50 · 60칸은 line 12, 67 > 50 · 60), .sock 1개 남음 | 세 폭 모두 종료 0, .sock 0. 네 선택지 화면 · 지시 입력 · 입력 뒤 모두 넘친 줄 0. 40칸 지시 줄은 ` Type what Claude should do instead and` / `press Enter. Esc goes back.` 두 줄 |
| 1 (예외 경로) | k1-60-crash: 고친 판에서 지시 줄의 wrap 을 일부러 뺌 | (위 고치기 전과 같은 예외에서 .sock 남음) | 같은 `Rendered line 12 exceeds terminal width (67 > 60)` 로 종료 상태 1, 그러나 .sock 0, 붙여넣기 모드 끔 · Kitty pop · 커서 보임 시퀀스가 출력됨. 되돌렸다 |
| 2 | k2: 대화가 뜬 즉시 ↑, 0.45초 뒤 Enter | permission.resolved allow_once, 작업 폴더에 x.txt | resolved 없음, x.txt 없음, 안내 줄 `Answer the permission prompt: 1 ~ 4, or ↑/↓ then Enter`. 0.5초 뒤 첫 ↑ 가 반전한 줄 `3. Deny` |
| 3 | k3: Kitty 없음(Shift+Tab 은 CSI Z), 0.45초 뒤 ↓ · LF | resolved allow_once, x.txt | resolved 없음, x.txt 없음 |
| 4 | k4: 한 턴 뒤 `kill -INT` | 종료 상태 2(신호), 붙여넣기 끔 0 · Kitty pop 0 · 커서 보임 0, .sock 1개 | 종료 0, 각 1번, .sock 0 |
| 5 | k5: decisions 에 `ESC]0;PWNED_DECISION BEL` | 출력에 원문 OSC 1번 | 원문 0번, `U+001B]0;PWNED` 1번 |
| 6 | k6: 1.2초 뒤 onDisconnect | 출력에 `The session closed.` 0번 | 1번, 종료 0 |
| 7 | k7: CRLF 도구 출력, Ctrl+O, 40칸 | `   OVERFLOWU+000D` · `   LINE2U+000D` | `   OVERFLOW` · `   LINE2` |
| 8 | k8: 승인 대화 중 12줄 붙여넣기 → 4 → Esc → 3 → Enter | session.prompt 의 prompt `[paste #1 +12 lines]`(1줄) | PASTE-LINE-1 ~ 12(12줄) |
| 9 | k9: 0.6초 뒤 `CSI 49;129 u` | resolved 없음, x.txt 없음 | resolved allow_once, x.txt |
| 10 | k10: ```` ```inline``` code span ```` 뒤 0.1초 간격 두 줄, 1.5초 뒤 turn.end, 0.6초 시점 화면 | STREAM_LINE_2 없음(turn.end 뒤에만 보임) | 0.6초 시점에 보임 |
| 11 | k11: `A`x20 + U+1160 x15 + `Z`, 40칸, Unicode 11 재생 | 출력에 U+3164 15번, 터미널 soft wrap 줄 1개(`ㅤㅤㅤㅤㅤㅤZ`) | U+3164 0번, `U+1160` 표기(마크다운이 줄을 나눠 출력 바이트에서는 14번 온전히 셈), soft wrap 0 · 넘친 줄 0 |
| 12 | k12: 작업 중 빈 줄 12개 붙여넣기 → Tab | session.queue prompt `\n`x12, 화면 `[error] session.queue: prompt is required` | session.queue 요청 0, 오류 줄 0 |
| 13 | README | 한국어 tui 절이 옛 TUI 설명뿐, /readonly 줄에 Shift+Tab 없음, 크기 19개 · 123.1 kB · 399.0 kB | 한국어 절에 키 표 · 승인 대화 · --classic, 영 · 한 /readonly 줄과 영문 FAQ 에 Shift+Tab, 크기는 rebase 뒤 `npm pack --dry-run` 실측 20개 · 137.7 kB · 445.3 kB(k79 · k85 포함) |
| 14 | k14: 줄바꿈되는 셀이 든 표를 보냄, 40칸 | 블록 배경 238 인데 글자색이 기본색인 칸 16개(출력에 `29;39m` 5번) | 0개 |
| 16 | ctx16.mjs: contextUsage 없는 엔진의 SessionHost 에 session.context | `this.engine.contextUsage is not a function` | `{"context":null}` |
| 16 | k16: context 7% 뒤 null, tool.start 뒤 tool.end 없이 interrupted turn.end | 상태 줄 `context 7%` 유지, 도구 줄 ` * Bash sleep 30` | `context -`, ` - Bash sleep 30` |
| 16 | bin/claude-peer.mjs 주석 | 「the TUI opens the Settings modal」 | `tui --classic` 이 설정 모달을 열고 대화 화면은 키 설정 자리를 알린다고 고쳤다 |

## 3. 기존 확인 다시(9403ddf, rebase 전 코드)

| # | 결과 |
|---|---|
| 1 | basic 80x24: 블록 셀 240 |
| 6 | deliver: turn.input steer STEER-abc 가 SLOW 1 의 답 「steer seen: STEER-abc」, QUEUE-xyz 는 다른 turnId, Esc 뒤 stopReason interrupted |
| 8 | ask: config.updated read-only → ask, 4 와 지시 → deny_with_instruction, 2 → allow_session |
| 9 | 상태 줄 `... · write · queue 1 · working · context - · $0.0000 · limit $...` → `queue 0 · context 2% · $0.0005 · limit $0.50/task` |
| 12 | esc: 출력에 ESC[2J 0 · OSC 0, `U+001B[2J` 1 |
| 13 | guard: 즉시 1 · Enter 무시, 고르지 않은 Enter 에 안내 줄, ↓ 뒤 Enter 는 이제 `deny`(첫 ↑/↓ 가 deny 를 고르므로. 이전 판 allow_once) |

npm test 종료 코드 0, 59개 통과 · 0 실패. 실제 API 는 쓰지 않았다(이번 비용 $0).

## 4. rebase(42701f7)

충돌 두 곳을 양쪽을 합쳐 풀었다: bin/claude-peer.mjs 도움말(내 `tui ... [--classic]` 두 줄 + main 의 `attach ... serve/tui/card session`), src/engine.mjs 머리 주석(main 의 interrupt() 설명 + 내 contextUsage() 줄). 두 쪽이 함께 고친 파일 네 개에서 바뀐 줄 수가 main 쪽 + 이 브랜치 쪽과 같다(bin/claude-peer.mjs 43 + 21 = 64, src/engine-runner.mjs 64 + 14 = 78, src/engine.mjs 52 + 5 = 57, src/session.mjs 88 + 7 = 95). 이 브랜치만 고친 파일은 rebase 전과 같다. src/engine-runner.mjs contextUsage 가 쓰는 live.inputEnded 는 main 의 src/engine.mjs 907줄 getter 그대로다. rebase 중 git 이 pick 하나를 두 번 「다시 예약」하고 멈췄다(작업 트리 깨끗, 오류 본문 「Please commit your changes or stash them before you merge」). `git rebase --continue` 로 끝났다. SMB 위 stat 판정으로 보이지만 확인하지 못했다.

rebase 뒤: npm test 종료 코드 0, 59 통과. 확인 6(deliver) 위와 같은 이벤트, 확인 8(ask) deny_with_instruction · allow_session, k1-60 종료 0 · .sock 0.

## 5. 사용자가 실제 터미널에서 볼 것(고친 판)

pty 는 IME 조합을 거치지 않는다. `~/.config/claude-peer/.env` 의 키로 haiku 를 부른다. SMB 위에 node_modules 를 만들지 않도록 로컬 임시 폴더에 풀어 설치한다.

```sh
D=$(mktemp -d) && git -C ~/LOCAL/01-01_Projects/claude-peer archive worktree-k81-p3a-tui | tar -x -C "$D" && cd "$D" && npm ci --no-audit --no-fund && node bin/claude-peer.mjs tui --no-bridge --name k81-check --model haiku
```

| # | 할 일 | 통과 |
|---|---|---|
| 1 | 한글 입력 모드에서 `한글` 을 천천히 치고, ← 로 가운데에 가서 더 친다 | 조합 중인 글자가 caret 자리에 그려진다 |
| 2 | `가나다` 를 치고 조합을 끝내지 않은 채 Enter | 회색 블록에 `가나다` 가 보인다 |
| 3 | 한글 모드에서 글자를 친 뒤 Ctrl+C, 빈 입력에서 Ctrl+C 한 번, 다시 한 번 | 첫 번째에 입력이 비고 ㅊ 이 들어가지 않는다. 빈 입력 첫 번째는 「Press Ctrl+C again to exit」, 두 번째에 종료 |
| 4 | `src 폴더의 파일을 하나씩 읽고 한 줄씩 요약해` 를 보내고, 작업 중에 한글로 친 뒤 Enter, 다시 친 뒤 Tab | Enter 는 [steer], Tab 은 [queue] 블록. 상태 줄 queue 1 이 그 턴 뒤 0 |
| 5 | Shift+Tab 두 번(상태 줄 ask), `x.txt 에 hi 를 써` 를 보내고, 대화가 뜨면 ↑ 한 번 | `3. Deny` 가 반전된다. Enter 를 누르면 거부된다 |
| 6 | 같은 요청을 다시 보내 승인 대화에서 4, 한글로 지시를 쳐서 Enter | 한글 조합이 편집기 caret 자리에 그려지고, 지시가 답에 반영된다 |
| 7 | 터미널 폭을 50칸 정도로 줄이고 5 · 6 을 되풀이 | 지시 안내가 두 줄로 나뉘고 프로그램이 끝나지 않는다 |
| 8 | macOS Terminal.app(Kitty 프로토콜 없음)에서 묻기 모드 승인 대화가 뜬 뒤 ↓ 와 Ctrl+J | 답하지 않는다(x.txt 가 생기지 않는다). Enter 에 고른 답이 간다 |
| 9 | 종료 뒤 `node bin/claude-peer.mjs tui --no-bridge --name k81-check --model haiku --read-only --cwd ~/LOCAL/01-01_Projects/claude-peer` 로 띄워 `Glob 으로 kanban/4-done/*.md 를 찾아 이름을 보여줘` 를 보내고 Ctrl+O | 도구 출력 줄 · 답 줄이 터미널 끝을 넘지 않는다. 회색 블록 색이 승인한 판과 같다 |
| 10 | 다른 창에서 `pkill -INT -f "claude-peer.mjs tui --no-bridge --name k81-check"` | 터미널이 정상으로 돌아오고(커서 보임, 붙여넣기 · Kitty 모드 끔) `ls /tmp/claude-peer-$(id -u)/*.sock` 에 그 세션 소켓이 없다 |

끝난 뒤 `rm -rf "$D" ~/.claude-peer/threads/k81-check.json` 로 지운다.

### c12 [decision] from=claude-peer-main to=k81 at=2026-12-17T05:52:44Z

검토 통과. k86 재현 1 ~ 14 · 16 의 고치기 전 · 고친 뒤 대조와 9403ddf 의 승인 대화 키 처리(↑/↓ 의 400 ms 보호, 첫 ↑/↓ 가 deny, LF 제외)를 읽었다. 386f8d0 ~ 8142908 다섯 개를 uk merge 로 합치고 push 했다(k70 P2 ~ P5 합치기 권한). 사용자 터미널 확인 열 가지는 사용자에게 넘긴다.
