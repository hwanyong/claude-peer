---
id: 86
type: task
title: "검토: k81 P3a 새 TUI 대화 화면 diff (agy)"
priority: medium
tags: [service:agy, model:deep]
depends_on: []
collection: [70]
created_at: 2026-12-17T05:08:31Z
updated_at: 2026-12-17T05:37:43Z
completed_at: 2026-12-17T05:37:43Z
status_history: [2026-12-17T05:08:31Z to-do, 2026-12-17T05:08:33Z in-progress, 2026-12-17T05:36:17Z in-review, 2026-12-17T05:37:43Z done]
session: b32b50c9-8532-4503-9ec0-5155dddeb258
session_started_at: 2026-12-17T05:08:33Z
session_executor: peer-bridge
session_service: agy
---

## 목표

k81(Claude Code 가 만든 P3a: pi-tui 새 TUI 대화 화면)의 diff 를 agy 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 고치는 것은 메인 세션이 맡긴다.

검토 대상: 커밋 `de5a2fe` · `e2b9f3f`(기반 `59c4904`). diff 는 `git diff 59c4904 e2b9f3f` 로 본다. k81 은 같은 내용을 main 위로 rebase 하는 중이라 브랜치 `worktree-k81-p3a-tui` 의 hash 가 바뀔 수 있다. 이 카드는 위 두 hash 를 본다. 바꾼 파일: `src/chat-tui.mjs`(새, 590줄) · `src/display-text.mjs`(새) · `src/markdown-stream.mjs`(새) · `src/session.mjs` · `src/engine-runner.mjs` · `src/engine.mjs` · `bin/claude-peer.mjs` · `src/index.mjs` · `package.json` · `package-lock.json` · `README.md`. k81 카드의 c6 `[result]` 에 설계 · 계획과 다른 점 · 확인 결과가 있다. 계획은 `docs/04-improvement-plan.md` 7절이다.

## 볼 것

1. **터미널 안전.** 모델 · 도구 출력 · peer · 설정에서 온 글의 제어 문자(ESC · OSC · C1)가 터미널로 그대로 나가는 길이 남았는가(`displayText` 를 거치지 않는 출력 자리를 코드에서 센다). 승인 대화가 뜬 순간의 키 보호(400 ms · 처음에 고른 것 없음)가 우회되는가.
2. **종료와 복구.** 정상 종료 · Ctrl+C 두 번 · 예외 · 세션 소켓이 끊김 · SIGTERM 에서 터미널 모드(raw 모드 · Kitty 키 프로토콜 · bracketed paste · 커서 보이기)가 되돌려지는가. 끝난 뒤 claude 자식 프로세스가 남는가.
3. **입력.** 같은 chunk 의 확정 글자 + Enter, Kitty key release, 붙여넣기(bracketed paste), 여러 줄(Ctrl+J). 작업 중 Enter = steer, Tab = queue, Esc = interrupt 가 맞는 RPC 로 가는가.
4. **표시.** NFC 정규화 · 낱자모 치환 · 스트리밍 마크다운(펜스 · 표 보류)의 경계값(빈 줄 · 닫히지 않은 펜스로 턴이 끝남 · 아주 긴 줄). 끝난 메시지가 scrollback 에 한 번만 쓰이는가.
5. **엔진 쪽 변경.** `session.context` RPC · `contextUsage` 가 없는 thread · 닫힌 query 에서 어떻게 되는가. 옛 TUI(`tui --classic` · `attach`)와 `npm test` 가 그대로인가.
6. **의존성 · 문서.** `@earendil-works/pi-tui` 가 정확한 판 `1.10.0` 인가, `engines.node` `>=22.19.0`, README 가 코드와 같은가.
7. 그 밖에 diff 에서 보이는 결함(오류 처리 · 죽은 코드 · 쓰지 않는 export).

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다. 사용자 화면에 창을 띄우지 않는다. python `pty.fork()` 로 `node bin/claude-peer.mjs tui --no-bridge --base-url <모의 API>` 를 띄워 출력 바이트를 기록하고, `@xterm/headless`(아래 설치 폴더에만 설치, 의존성에 넣지 않는다)로 재생해 화면 텍스트 · 셀 속성을 읽는다. 모의 API 는 `test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고해 쓴다. 재현하지 못한 것은 「재현 못 함」으로 따로 적는다.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k86/` 하나다.** 스크립트 · 설치 · 로그 · 임시 HOME(`/Users` 밖)을 모두 이 아래에 둔다. 저장소 안에 파일을 만들지 않는다.
- **실행할 판.** `git worktree add --detach $TMPDIR/k86/wt e2b9f3f` 와 `git worktree add --detach $TMPDIR/k86/base 59c4904` 로 두 판을 만든다. `e2b9f3f` 의 `package.json` · `package-lock.json` 으로 `$TMPDIR/k86/install/` 에서 `npm ci` 하고(pi-tui 포함), base 는 base 의 것으로 따로 설치해 각 판에 `node_modules` 심볼릭 링크를 둔다. 끝나면 링크를 지우고 두 worktree 를 `git worktree remove` 로 지운다(`--force` 를 쓰지 않는다).
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k81 의 worktree(`.claude/worktrees/k81-p3a-tui`)에 파일을 만들지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- 사용자 broker(`~/.peer-bridge`)와 실제 `~/.claude-peer` · `~/.claude.json` · `~/.claude` · memory 폴더를 대상으로 하지 않는다. 사용자 화면에 창을 띄우지 않는다.

## 끝난 판정

`[result]` 에 결함마다: 심각도(합치면 안 됨 · 합친 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 일곱 가지마다 판정 한 줄. 두 임시 worktree 를 지웠는지.

## 참고

k81, k72(T0 시제품 · 측정 방법), k77(묻기 모드), milestone k70.

## Comments

### c1 [assign] from=main to=k86 at=2026-12-17T05:08:33Z

pbridge card launch 로 시작했다. session=b32b50c9-8532-4503-9ec0-5155dddeb258 service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k86 to=main at=2026-12-17T05:09:45Z

diff(59c4904..e2b9f3f, 11개 파일)와 k81 c6·계획 7절 확인 완료. 임시 detach worktree(/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k86/wt @ e2b9f3f, /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k86/base @ 59c4904) 생성(코드 수정 없음). 다음: 의존성 설치(npm ci + @xterm/headless) 및 11개 변경 파일 전수 검토.

### c3 [progress] from=k86 to=main at=2026-12-17T05:20:26Z

11개 변경 파일 전수 코드 검토 완료, wt(e2b9f3f)·base(59c4904) 모두 npm test 59/59 통과. 초기 프로브에서 PermissionPrompt 66칸 크래시·ToolCall CRLF/Tab·settledMarkdown 인라인 3백틱·U+1160→U+3164 폭 불일치·userBlockBg 39m·소켓 종료 시 미출력 등 의심 결함 다수 확인. 다음: python pty.fork() + 모의 SSE API + @xterm/headless 로 전 항목 실측 재현.

### c4 [result] from=k86 to=main at=2026-12-17T05:36:17Z

k81(커밋 de5a2fe · e2b9f3f, 기반 59c4904) diff 전수 검토 및 PTY + 모의 SSE API + @xterm/headless 실측 결과. 코드·문서 수정 없음.

## 1. 볼 것 7항목 한 줄 판정

1. **터미널 안전**: **결함 있음(합치면 안 됨 3건 · 합친 뒤 고쳐도 됨 2건)** — 모델·도구·peer 출력의 ESC/OSC/C1 은 대부분 `displayText` 로 차단되나 `PermissionPrompt` 미지 decision 1곳 누락, 67칸 미만 폭에서 `4` 선택 시 치명적 크래시, 400 ms 내 `↑`/`↓` 가 `allow_once` 를 선택하는 키 보호 우회, 비-Kitty `Ctrl+J` 의 Enter 오판 확인.
2. **종료와 복구**: **결함 있음(합친 뒤 고쳐도 됨 2건)** — 정상 Ctrl+C 두 번 · SIGTERM(승인 대기 중 포함)은 raw/Kitty/paste/커서 복구 및 `claude` 자식 잔류 0으로 정상이나, 외부 `SIGINT` 미처리(Kitty/paste/커서 미복구 · `.sock` 잔류), 소켓 끊김 시 `'The session closed.'` 미출력, 렌더 크래시 시 `.sock` 잔류 확인.
3. **입력**: **결함 있음(합친 뒤 고쳐도 됨 3건 · 사소함 1건)** — 같은 chunk `가나다\r` · Kitty key release · 다중 줄 `Ctrl+J` · 작업 중 Enter=`session.steer` / Tab=`session.queue` / Esc=`session.interrupt` 는 정상이나, Kitty NumLock 숫자 키 미인식, `4`→`Esc` 시 10줄 초과 붙여넣기 초안 유실, 공백 12줄 붙여넣기 후 `Tab` 오류, 비-bracketed NFD 미정규화 확인.
4. **표시**: **결함 있음(합친 뒤 고쳐도 됨 3건 · 사소함 1건)** — 빈 줄 · 닫히지 않은 펜스 턴 종료 · 긴 줄 · 끝난 메시지 scrollback 1회 출력(`MARKER-24-END` 1회, `CSI 3 J` 0회)은 정상이나, `ToolCall` CRLF `U+000D` 노출, `U+1160`→`U+3164` 폭 불일치(0 vs 2)로 xterm 줄 넘침, 줄 시작 인라인 3백틱 코드 스팬의 스트리밍 보류, 사용자 블록 표의 `39m` 글자색 풀림 확인.
5. **엔진 쪽 변경**: **통과(사소함 1건)** — `session.context` 가 스레드 없음·닫힌 query 에서 `{ context: null }`, 열린 query 에서 `{ percentage: 2, totalTokens: 6961, maxTokens: 300000, model: "claude-haiku-5-5" }` 반환. `tui --classic` · `attach` (`CSI ? 1049 h/l` 각 1회) 및 `npm test` 59/59(wt · base 모두) 통과. 단 `SessionHost` 가 `this.engine.contextUsage` 선택적 호출 미적용.
6. **의존성 · 문서**: **사소함 1건** — `@earendil-works/pi-tui` 정확한 판 `"1.10.0"`, `engines.node` `">=22.19.0"`, `npm pack --dry-run` 19개 파일 정상. 단 `README.md` 한국어 TUI 단축키 절 및 `/readonly` 안내가 새 `tui` 와 불일치.
7. **그 밖의 결함**: **사소함 2건** — 죽은 코드·쓰지 않는 export 없음(`runChatTui`, `displayText`, `settledMarkdown` 모두 사용). 단 `refreshContext()` 가 `null` 반환 시 이전 `context` 미초기화, 중단된 턴의 미완료 `ToolCall` 잔류, `bin/claude-peer.mjs:771` 구 주석 잔류.

## 2. 발견 결함 목록 (모두 실행으로 재현 확인)

### [합치면 안 됨]

1. **좁은 터미널(< 67칸)에서 승인 대화 `4` 선택 시 치명적 크래시** — `src/chat-tui.mjs:179`
   - 원인: `PermissionPrompt.render(width)` 가 67칸 문자열 `cyan(' Type what Claude should do instead and press Enter. Esc goes back.')` 를 `wrapTextWithAnsi`/`truncateToWidth` 없이 반환해 `pi-tui` `TuiMainScreen.doRender()`(`tui-main-screen.js:547`) 가 폭 초과 예외를 throw. 렌더 타이머 예외라 `bin/claude-peer.mjs:817` `finally` 도 건너뛰어 세션 `.sock` 잔류(`claude` 자식은 잔류 0).
   - 재현: 60x20 PTY 로 `node bin/claude-peer.mjs tui --no-bridge --model haiku --base-url <모의API>` → `Shift+Tab` x2(`ask`) → `Write` 호출 → 0.5 s 뒤 `4` 입력.
   - 출력 핵심: `exit_code: 1`, `Error: Rendered line 16 exceeds terminal width (67 > 60).`, `socks: ["cp_mxr4c1ph647ce8.sock"]`.
   - 고칠 방향: `lines.push(...wrapTextWithAnsi(cyan(' Type what Claude should do instead and press Enter. Esc goes back.'), width));`.

2. **승인 대화 키 보호(400 ms · 처음 선택 없음)가 `↑`/`↓` 로 우회되어 즉시 `allow_once` 선택** — `src/chat-tui.mjs:514-520`
   - 원인: `up`/`down` 분기에 `settled`(`Date.now() - view.promptShownAt >= PROMPT_GUARD_MS`) 검사가 없고, 처음 누를 때 `↑` 여도 `view.choice = 0`(`allow_once`), `view.choiceMoved = true` 로 고정. 400 ms 내 편집기 화살표 입력 뒤 400 ms 이후 `Enter` 한 번에 곧바로 쓰기 허용.
   - 재현: 80x24 PTY `ask` 모드에서 `asks for permission` 출력 직후(< 50 ms) `\x1b[A`(`↑`) 전송 → 0.45 s 대기 → `\r` 전송.
   - 출력 핵심: `wrote_file_after_early_up_then_enter: true` (`test-out.txt` 실제 생성).
   - 고칠 방향: `up`/`down` 도 `if (!settled) return { consume: true };` 로 400 ms 차단. 첫 `↑` 는 `decisions.length - 1` 등 안전한 항목에서 시작.

3. **비-Kitty 터미널에서 `Ctrl+J`(`\n`, 줄바꿈 키)가 승인 대화 `Enter` 로 처리되어 쓰기 승인** — `src/chat-tui.mjs:521-525`
   - 원인: `pi-tui` `matchesKey('\n', 'enter')`(`keys.js:799`) 가 `_kittyProtocolActive === false` 일 때 참을 반환. `addInputListener` 가 `Editor` 보다 먼저 `enter` 만 판정하므로 macOS Terminal.app · tmux 등 비-Kitty 터미널에서 `Ctrl+J` 가 승인 확정으로 동작.
   - 재현: `kitty=False`(DA1 응답만) 80x24 PTY `ask` 모드에서 `asks for permission` 뒤 0.45 s 대기 → `\x1b[B`(`↓`) → `\n`(`Ctrl+J`) 전송.
   - 출력 핵심: `wrote_file_via_ctrl_j: true` (`test-out.txt` 실제 생성).
   - 고칠 방향: `matchesKey(data, 'enter') && data !== '\n' && !matchesKey(data, 'ctrl+j')` 로 `\n` 제외.

### [합친 뒤 고쳐도 됨]

4. **외부 `SIGINT` 미처리로 Kitty/paste/커서 미복구 및 `.sock` 잔류** — `src/chat-tui.mjs:585-586`
   - 원인: `SIGTERM` · `SIGHUP` 만 등록하고 `SIGINT` 미등록. 외부 `kill -INT` 나 `tui.stop()` 직후 `engine.abort()` 대기 중 Ctrl+C 시 `quit()` 및 `finally` 미실행.
   - 재현: 80x24 PTY `tui` 에서 1턴 실행 뒤 대상 PID 에 `SIGINT` 전송.
   - 출력 핵심: `exit: -2`, `seq: { paste_off: 0, kitty_pop: 0, cursor_show: 0 }`, `socks: ["cp_mxr4c0eafd00e6.sock"]` (`raw` 모드는 Node libuv 로 복구, `claude` 자식 잔류 0).
   - 고칠 방향: `process.on('SIGINT', quit)` 등록·해제 및 `bin/claude-peer.mjs` 종료 정리 구간 보호.

5. **`PermissionPrompt` 의 미지 `decision` 이 `displayText` 를 거치지 않아 원문 OSC/ESC 노출** — `src/chat-tui.mjs:176`
   - 원인: `DECISION_LABELS[decision] ?? decision` 에 `displayText` 누락(출력 자리 전수 점검 중 유일한 직접 누락).
   - 재현: `runChatTui` PTY 에서 `pendingPermissions` 에 `decisions: ['allow_once', '\x1b]0;PWNED_DECISION\x07']` 전달.
   - 출력 핵심: `leaked_raw_osc0: true` (stdout 바이트에 원문 `\x1b]0;PWNED_DECISION\x07` 포함).
   - 고칠 방향: `DECISION_LABELS[decision] ?? displayText(decision)`.

6. **세션 소켓 끊김 시 `'The session closed.'` 메시지가 화면에 출력되지 않음** — `src/chat-tui.mjs:581-584`
   - 원인: `addLine(red('The session closed.'))` 가 `requestRender()`(`nextTick` 비동기)만 예약하고 바로 다음 줄 `quit()` 이 `tui.stop()` 으로 렌더를 취소.
   - 재현: `runChatTui` PTY 실행 0.3 s 뒤 `onDisconnect()` 호출.
   - 출력 핵심: `exit_code: 0`, 터미널 모드 복구 정상(`paste_off: 1, kitty_pop: 1, cursor_show: 1`), `printed_session_closed: false`.
   - 고칠 방향: `quit()` 직전 `tui.renderNow()` 호출 또는 `tui.stop()` 뒤 stderr 에 출력.

7. **`ToolCall` 펼침(Ctrl+O)에서 CRLF(`\r\n`) 도구 출력의 매 줄 끝에 `U+000D` 표시** — `src/chat-tui.mjs:128`
   - 원인: `this.output.replace(/\n+$/, '').split('\n')` 으로 `\n` 을 먼저 분리해 남은 `\r` 이 줄별 `displayText(line)` 에서 단독 CR 로 `U+000D` 치환됨.
   - 재현: 40x20 PTY `tui` 에서 `Bash` 도구 출력이 `...\r\nLINE2\r\n` 일 때 `Ctrl+O` 로 펼침.
   - 출력 핵심: xterm 화면 줄 `["OVERFLOWU+000D", "   LINE2U+000D"]`.
   - 고칠 방향: `split('\n')` 전에 `displayText(this.output)` (또는 `.replace(/\r\n/g, '\n')`) 적용.

8. **승인 대화 `4` 진입 시 10줄 초과 붙여넣기 초안 유실** — `src/chat-tui.mjs:356`
   - 원인: `view.draft = editor.getText()` 가 미확장 마커 `"[paste #1 +12 lines]"` 만 저장한 채 `editor.setText('')` 로 `editor.pastes` 맵을 비움(`editor.js:913`). 복원 후 제출하면 원문 12줄 대신 리터럴 마커 전송.
   - 재현: `runChatTui` PTY 승인 대화 중 12줄 bracketed paste → `4` → `Esc` → `3` → `Enter`.
   - 출력 핵심: `draft_submitted: "[paste #1 +12 lines]"`.
   - 고칠 방향: `view.draft = editor.getExpandedText();`.

9. **Kitty 프로토콜에서 NumLock/CapsLock 숫자 키(`CSI 49;129u`)가 승인 대화 단축키로 미인식** — `src/chat-tui.mjs:509-510`
   - 원인: `Number(data)` 만 검사해 Kitty CSI-u 숫자 시퀀스(`\x1b[49;129u` 등)가 `NaN` 으로 편집기에 통과.
   - 재현: Kitty 활성 80x24 PTY `ask` 모드에서 승인 대화 0.5 s 뒤 `\x1b[49;129u` 전송.
   - 출력 핵심: `numlock1_wrote_file: false`, `numlock1_prompt_still_open: true`.
   - 고칠 방향: `matchesKey(data, String(n))` 또는 `decodePrintableKey` + `/^[1-9]$/` 사용.

10. **줄 첫머리 인라인 3백틱 코드 스팬(```` ```inline``` ````)을 열린 코드 펜스로 오판해 스트리밍 보류** — `src/markdown-stream.mjs:8`
    - 원인: `FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/` 가 CommonMark 4.5 의 백틱 펜스 info string 내 백틱 금지 규칙을 누락.
    - 재현: 80x14 PTY `tui` 에서 모의 API 가 ```` ```inline``` code span\n ```` 뒤 `STREAM_LINE_2\n`, `STREAM_LINE_3\n` 을 100 ms 간격으로 흘리고 800 ms 뒤 `turn.end`.
    - 출력 핵심: 0.55 s 중간 시점 `inline_bt_mid_has_line2: false`, `turn.end` 뒤 `inline_bt_end_has_line2: true`.
    - 고칠 방향: `const FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$/;`.

11. **`U+1160`→`U+3164` 치환 시 폭 불일치(pi-tui 0칸 vs Unicode 11 터미널 2칸)로 줄 넘침** — `src/display-text.mjs:19-25`
    - 원인: `0x3164`(HANGUL FILLER)가 NFKC 로 `U+1160` 에 대응해 `COMPATIBILITY_JAMO` 에 들어감. `pi-tui` `visibleWidth('\u3164') === 0` 이지만 `@xterm/headless`(Unicode 11)는 2칸으로 그려 soft wrap 발생.
    - 재현: 40x12 PTY `runChatTui` 에서 `'A'.repeat(20) + '\u1160'.repeat(15) + 'Z\n'` 출력 후 `@xterm/headless`(Unicode 11) 재생.
    - 출력 핵심: `raw_has_u3164: true`, `wrapped: [{"y": 2, "text": "ㅤㅤㅤㅤㅤㅤZ                           "}]`.
    - 고칠 방향: `COMPATIBILITY_JAMO` 생성 시 `cp === 0x3164` 를 제외해 `U+1160` 표기로 치환.

12. **공백만 든 10줄 초과 붙여넣기 + 작업 중 `Tab` 시 빈 `session.queue` 오류 및 `view.echoes` 잔류** — `src/chat-tui.mjs:536-543`
    - 원인: `editor.getText().trim()` 은 마커 때문에 참이나 `editor.getExpandedText()` 는 공백뿐이며 `trim()` 검사가 없음. RPC 실패 시 `view.echoes` 에서 제거되지 않음.
    - 재현: 작업 중 `\r` 12개 bracketed paste 후 `Tab` 입력.
    - 출력 핵심: `blank_paste_tab_error: true` (화면에 `[error] session.queue: prompt is required`).
    - 고칠 방향: `const text = editor.getExpandedText().trim(); if (!text) return { consume: true };` 및 실패 시 `echoes` 정리.

### [사소함]

13. **README 한국어 절 및 `/readonly` 안내 불일치** — `README.md:507-512`, `README.md:164,434,568`
    - 내용: 한국어 `### TUI 단축키 및 슬래시 명령` 에 새 `tui` 키 표·승인 대화·`--classic` 구분이 누락돼 구 `tui` 명령만 남아 있음. 영·한 `/readonly` 안내에도 `Shift+Tab` 이 누락(`npm pack` 크기 표기도 `e2b9f3f` 실측 125.1 kB / 404.5 kB 로 소폭 차이).
    - 고칠 방향: 영문 절(`README.md:60-85`)과 맞추어 한국어 절과 `/readonly` 문구 갱신.

14. **사용자 메시지 블록 안 마크다운 표 등에서 `39m` 이 글자색 255 해제** — `src/chat-tui.mjs:61`
    - 재현: 40칸 `Box(1, 1, userBlockBg)` + `Markdown` 표 렌더를 `@xterm/headless` 셀 속성 검사 시 `bg238` 유지, `defaultFgTextCells: 51`.
    - 고칠 방향: `userBlockBg` 에서 `39m` 뒤 전경색 복원 또는 `Markdown` `defaultTextStyle` 지정.

15. **비-bracketed NFD 입력이 NFC 로 합쳐지지 않음** — `src/chat-tui.mjs:572`
    - 재현: `runChatTui` PTY 에서 일반 `\u1100\u1161\u11a8\r` 전송 시 `StdinBuffer` 단문자 분할로 `["1100","1161","11a8"]`(길이 3) 제출, bracketed paste `\x1b[200~\u1100\u1161\u11a8\x1b[201~\r` 은 `["ac01"]`(길이 1) 제출.
    - 고칠 방향: 필요 시 제출 시점 또는 편집기 버퍼에서 정규화 검토(계획 7.3 원문 보존 정책과 조율).

16. **엔진·상태·주석 소소 결함 3건** — `src/session.mjs:239`, `src/chat-tui.mjs:303`, `src/chat-tui.mjs:440`, `bin/claude-peer.mjs:771`
    - 재현: `contextUsage` 없는 최소 엔진의 `SessionHost` 에 `session.context` 호출 시 `TypeError: this.engine.contextUsage is not a function`; `openEngineQuery().contextUsage()` 를 `close()` 뒤 직접 호출 시 `Query closed before response received` reject (`EngineTaskRunner.contextUsage` 는 `null` 로 안전 처리). `refreshContext()` 는 `context: null` 일 때 이전 `view.context` 를 지우지 않으며, 중단된 턴에 `tool.end` 없는 `ToolCall` 이 `*` 로 남음. `bin/claude-peer.mjs:771` 주석 구버전.
    - 고칠 방향: `await this.engine.contextUsage?.(threadId) ?? null`, `view.context = res?.context ?? null`, `turn.end` 시 미완료 도구 정리.

## 3. 임시 worktree 및 정리 확인

- 코드 수정용 브랜치 worktree 는 만들지 않음.
- 실행 검증용 임시 detach worktree 2개(`$TMPDIR/k86/wt` @ `e2b9f3f`, `$TMPDIR/k86/base` @ `59c4904`) 생성 후 `node_modules` 심볼릭 링크 삭제 → `git worktree remove` (`--force` 미사용)로 둘 다 삭제 완료 → `$TMPDIR/k86/` 전체 삭제 완료.
- `git worktree list` 에 임시 worktree 0건, 저장소 내 생성·수정한 파일 0건.
