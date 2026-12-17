---
id: 89
type: task
title: "검토: k82 P3b 새 TUI 슬래시 명령 · 자동완성 · 보안 diff (agy)"
priority: medium
tags: [service:agy, model:deep]
depends_on: []
collection: [70]
created_at: 2026-12-17T06:17:09Z
updated_at: 2026-12-17T09:31:18Z
completed_at: 2026-12-17T09:31:18Z
status_history: [2026-12-17T06:17:09Z to-do, 2026-12-17T06:17:11Z in-progress, 2026-12-17T08:17:04Z in-review, 2026-12-17T09:31:18Z done]
session: fc8fd513-38b7-446c-b806-cdc810d24694
session_started_at: 2026-12-17T08:06:32Z
session_executor: peer-bridge
session_service: agy
---

## 목표

k82(Claude Code 가 만든 P3b: 새 TUI 의 슬래시 명령 · 히스토리 검색 · 외부 편집기 · 자동완성 · 붙여넣은 원문 보내기, 그리고 승인 대화의 보안 두 가지)의 diff 를 agy 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 고치는 것은 메인 세션이 맡긴다.

검토 대상: 커밋 `88fac88`(기반 main `8142908`). diff 는 `git diff 8142908 88fac88` 로 본다. 바꾼 파일: `src/chat-tui.mjs` · `src/chat-complete.mjs`(새) · `src/display-text.mjs` · `src/engine.mjs` · `src/engine-runner.mjs` · `src/engine-sessions-worker.mjs`(새) · `src/session.mjs` · `src/events.mjs` · `README.md`. k82 카드의 c5 `[result]` 에 계획과 다르게 정한 것 · 확인 결과가 있고, c2 가 보안 두 가지의 요구다. 계획은 `docs/04-improvement-plan.md` 7.3 ~ 7.5절이다.

## 볼 것

1. **비밀 값과 파일.** `/config` 의 API 키가 화면 · 터미널 출력 바이트 · 로그 · 세션 로그(`<세션 폴더>/<id>.jsonl`) · 이벤트 · 스레드 파일 어디에도 원문으로 남지 않는가. `.env` 저장의 폴더 · 파일 권한. Ctrl+G 의 임시 파일(위치 · 권한 · 지우는 때, 편집기가 실패하거나 tui 가 신호로 끝날 때).
2. **작업 폴더 밖.** `@` 자동완성이 작업 폴더 밖의 이름을 내는 길(`..` · 절대 경로 · `~` · 심볼릭 링크 · 링크된 폴더 · NFD/NFC 이름 · 아주 큰 폴더)이 남았는가. `session.resume` 의 `sdkSessionId` · `threadId` 를 소켓 클라이언트가 마음대로 줄 때(경로 문자 · 없는 id · 다른 이름의 세션) 무슨 일이 나는가.
3. **승인 대화 보안(c2).** 머리 줄의 스레드 이름, strict 모드의 bidi · 보이지 않는 문자 치환이 승인 대화의 모든 칸(도구 이름 · 대상 · 설명 · 입력 · 선택지 이름 · 지시 입력 안내)에 걸리는가. 본문에서 ZWJ 이모지가 깨지지 않는가.
4. **엔진 쪽 변경.** `_queryKey` 에서 model · effort 를 뺀 것이 query 재사용을 틀리게 만드는 경우(작업당 한도 · `readOnly` · 묻기 모드 · card · serve 의 query). `/model` · `/effort` 가 턴이 도는 중 · query 가 없을 때 · 잘못된 이름일 때. `/resume` 뒤의 비용 셈(`costBase`) · `allow_session` 비우기 · 턴이 도는 중 거절. worker thread 가 실패하거나 오래 걸릴 때.
5. **입력.** 편집기가 원문(NFD)을 갖고 화면만 NFC 로 그릴 때 커서 위치 · 줄 폭 · 지우기(Backspace 가 낱자모 하나를 지우는지 글자 하나를 지우는지) · Ctrl+R 검색 · 히스토리가 맞는가. 같은 chunk 의 글자 + Enter 가 자동완성의 옛 목록을 고르지 않는가. Tab 규칙(목록 · queue · `@`).
6. **회귀.** `tui --classic` · `attach` · `serve` · `card` · `ask` 가 8142908 과 같은가. `npm test`. README 가 코드와 같은가.
7. 그 밖에 diff 에서 보이는 결함(오류 처리 · 죽은 코드 · 쓰지 않는 export).

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다. 사용자 화면에 창을 띄우지 않는다. python `pty.fork()` 로 `node bin/claude-peer.mjs tui --no-bridge --base-url <모의 API>` 를 띄워 출력 바이트를 기록하고, `@xterm/headless`(아래 설치 폴더에만 설치, 의존성에 넣지 않는다)로 재생해 화면 텍스트 · 셀 속성을 읽는다. 모의 API 는 `test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고해 쓴다. 재현하지 못한 것은 「재현 못 함」으로 따로 적는다.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k89/` 하나다.** 스크립트 · 설치 · 로그 · 임시 HOME(`/Users` 밖)을 모두 이 아래에 둔다. 저장소 안에 파일을 만들지 않는다.
- **실행할 판.** `git worktree add --detach $TMPDIR/k89/wt 88fac88` 와 `git worktree add --detach $TMPDIR/k89/base 8142908` 로 두 판을 만든다. `88fac88` 의 `package.json` · `package-lock.json` 으로 `$TMPDIR/k89/install/` 에서 `npm ci` 하고(pi-tui 포함), base 는 base 의 것으로 따로 설치해 각 판에 `node_modules` 심볼릭 링크를 둔다. 끝나면 링크를 지우고 두 worktree 를 `git worktree remove` 로 지운다(`--force` 를 쓰지 않는다).
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k82 의 worktree(`.claude/worktrees/k82-p3b-tui-slash-editor`)에 파일을 만들지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- 사용자 broker(`~/.peer-bridge`)와 실제 `~/.claude-peer` · `~/.claude.json` · `~/.claude` · memory 폴더를 대상으로 하지 않는다. 사용자 화면에 창을 띄우지 않는다.

## 끝난 판정

`[result]` 에 결함마다: 심각도(합치면 안 됨 · 합친 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 일곱 가지마다 판정 한 줄. 두 임시 worktree 를 지웠는지.

## 참고

k82, k81 · k86(P3a 와 그 검토: 같은 확인 방법), k77(묻기 모드 · allow_session), milestone k70.

## Comments

### c1 [assign] from=main to=k89 at=2026-12-17T06:17:11Z

pbridge card launch 로 시작했다. session=f370cf20-ed52-4ec5-8967-f6b77684578b service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k89 to=main at=2026-12-17T06:18:21Z

임시 검토 환경 준비 완료. 읽기 전용 검토 카드이므로 저장소 안 .claude/worktrees/k89-* 는 만들지 않았고, 임시 detached worktree 두 곳만 생성함: /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k89/wt (88fac88), /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k89/base (8142908), 의존성 및 @xterm/headless 설치 완료. 다음: k82 카드(c2·c5)와 9개 파일 diff 정적 감사.

### c3 [assign] from=main to=k89 at=2026-12-17T08:06:32Z

recover 로 이어 갔다(state failed). pbridge card launch --resume f370cf20-ed52-4ec5-8967-f6b77684578b → session=fc8fd513-38b7-446c-b806-cdc810d24694

### c4 [progress] from=k89 to=main at=2026-12-17T08:07:27Z

recover 이후 임시 detached worktree 재생성(/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k89/wt @ 88fac88, /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k89/base @ 8142908) 및 의존성·@xterm/headless 재설치 완료. 9개 변경 파일과 pi-tui Editor/Input·SDK 인터페이스 정적 감사 완료. 다음: wt·base npm test 및 볼 것 1~7항목 전수 실행 재현(PTY + 모의 SSE API + @xterm/headless).

### c5 [result] from=k89 to=main at=2026-12-17T08:17:04Z

k82(커밋 `88fac88`, 기반 `8142908`) 9개 변경 파일 diff 전수 검토 및 PTY + 모의 SSE API + `@xterm/headless`(Unicode 11) + 소켓 RPC 실측 결과. 코드·문서 수정 없음.

## 1. 볼 것 7항목 한 줄 판정

1. **비밀 값과 파일**: **결함 있음(합치면 안 됨 1건 · 합친 뒤 고쳐도 됨 2건 · 사소함 1건)** — `/config` API 키는 화면(`*` 마스킹) · 터미널 출력 바이트 · 세션 로그(`<세션 폴더>/<id>.jsonl`) · 스레드 파일 · 이벤트 어디에도 원문 노출 0건이고 `.env` 폴더 `700` · 파일 `600`, `Ctrl+G` 임시 폴더 `700` · 파일 `600` · 정상/실패/SIGTERM 종료 후 자동 삭제 확인. 단 `Ctrl+G` 편집기 실행 중 터미널 `Ctrl+C`(`SIGINT`) 시 편집기 저장 종료 직후 `tui` 가 즉시 종료돼 편집 글이 유실되고, 편집기가 임시 파일을 지우고 exit 0 시 `ENOENT` 크래시, `/config` 숫자 미검증 `.env` 오염 및 `Base URL` 비우기 불가, 42칸 미만 폭에서 `SecretInput` `CURSOR_MARKER` 잘림 확인.
2. **작업 폴더 밖**: **결함 있음(합치면 안 됨 2건 · 합친 뒤 고쳐도 됨 1건 · 사소함 1건)** — `@` 자동완성의 `..` · 절대 경로(`/`) · `~` · 밖을 가리키는 심볼릭 링크 · 링크된 폴더 재귀 진입 탈출 경로는 0건이나, 작업 폴더 내 악성 파일 이름의 원문 OSC/ESC · BIDI 가 `@` 드롭다운에서 터미널로 그대로 출력됨. 또한 `session.resume` 이 `sdkSessionId` 의 `this.cwd` 소속 여부를 검증하지 않아 다른 작업 폴더의 세션을 이어 받고 `threadId` 타입·형식 미검증으로 스레드 파일 키 오염(`"null"`, `"[object Object]"`, `""`, `"__proto__"` 누락) 발생. `..` 으로 시작하는 정상 이름(`..dotdotdir/`) 오거부 · 공백 폴더 하위 탐색 불가 · 단일 거대 폴더 `SEARCH_MAX_ENTRIES` 미적용 확인.
3. **승인 대화 보안(c2)**: **결함 있음(합치면 안 됨 1건 · 합친 뒤 고쳐도 됨 1건)** — 머리 줄의 비-`tui` 스레드 이름 노랑 `[이름]` 표시와 `strict` 모드의 bidi/보이지 않는 문자 치환은 스레드 이름 · 도구 이름 · 대상 · 설명 · 미지 decision 에 적용되며 본문 ZWJ 이모지(`👨‍👩‍👧`)도 유지됨. 단 `toolTarget` 의 `\s*\n\s*` 치환이 `displayText(strict)` 보다 먼저 돌아 `\uFEFF\n` 의 BOM 이 공백으로 삼켜져 `U+FEFF` 표기가 누락되고, 비동기 `/model` · `/resume` picker 가 대기 중 도착한 승인 대화 위로 열려 승인 키(`1~4`) 입력을 가로챔.
4. **엔진 쪽 변경**: **결함 있음(합친 뒤 고쳐도 됨 3건)** — `_queryKey` 에서 `model` · `effort` 를 뺀 뒤에도 `readOnly` · `ask` · 기본 작업당 한도(`$0.50/task`, `budget`) · `card`(`-32601`) · `serve` 분리는 정상이고, 턴 전 `/model` · `/effort` · `/effort default`(null 복원) · 턴 중 `/model` + steer · 404 잘못된 모델 복구 · `/resume` 시 `allow_session` 비우기 및 작업 중 거절(`-32000`) 정상. 단 `resumableSessions` worker thread 가 타임아웃/`exit` 감시 부재로 메시지 없이 종료 시 영구 대기 및 누수, 다른 `--name` 세션 `/resume` 시 `costBase = 0` 으로 첫 턴 비용 12.5배 부풀림 실측, `/resume` 직후 상태 줄 `context X%` 잔류 확인.
5. **입력**: **결함 있음(합치면 안 됨 1건 · 합친 뒤 고쳐도 됨 3건 · 사소함 1건)** — 일반 한글 NFD 원문 유지 + 화면 NFC 렌더 · 커서 위치(`cursorX: 4`) · Backspace 음절 단위 삭제(`cursorX: 2`, 3자모 일괄 삭제) · Ctrl+R 의 NFD 이력 검색 및 원문 복원은 정상. 단 같은 chunk 의 `글자+Enter` 에서 `applyCompletion` 의 `before.endsWith(prefix)` 가 빈 `prefix("")` · 접미사 일치에 걸려 `/effort lowdefault ` · `/model haikuclaude-fable-5-2 ` · `/effort mediumedium ` 으로 입력이 망가지고, `Ctrl+R` 의 `search.skip` 초기화 지연으로 같은 chunk `글자+Enter` 가 구 항목을 선택하며, `/model ` 입력마다 `session.models` 7회 중복 호출, 작업 중 `@` 20 ms debounce 창·승인 대화 중 `Tab` 이 미완성/초안 글을 `session.queue` 로 전송, 비현대/고립 조합 낱자모 붙여넣기 시 줄 넘침 확인.
6. **회귀**: **통과(사소함 1건)** — `npm test` `wt(88fac88)` 59/59 · `base(8142908)` 59/59 통과. `tui --classic` · `attach`(별도 `SessionHost` 연결, `CSI ? 1049 h/l`) · `ask` · `card` 동작이 `8142908` 과 동일. 단 `README.md` 한국어 일부 구문구(`512`, `522`행)와 `/model` 프로세스 유지 조건(`--max-budget-usd 0`) 누락.
7. **그 밖의 결함**: **사소함 1건** — 죽은 코드 · 쓰지 않는 export 없음(`ChatCompletions`, `composedText`, `setModel`, `setEffort`, `ThreadSessionStore.find`, `resumableSessions`, `resumeSession` 모두 사용). 단 `SessionHost` 의 `session.resumable` · `session.resume` 이 최소 엔진(메서드 없음)에 선택적 호출/미지원 오류(`-32601`) 미적용.

## 2. 발견 결함 목록 (모두 실행으로 재현 확인 · 재현 못 함: 없음)

### [합치면 안 됨]

1. **`@` 자동완성 목록의 파일 이름이 `displayText` 를 거치지 않아 원문 OSC/ESC · BIDI 제어 문자가 터미널로 그대로 출력됨** — `src/chat-complete.mjs:78,101`, `src/chat-tui.mjs:155-159`
   - 원인: `ChatCompletions` 가 디스크 파일명 `e.name` · `f.file` 을 이스케이프 없이 `label` · `description` 으로 반환하고, `ChatEditor.render` 는 `composedText`(`.normalize('NFC')`)만 적용해 `SelectList` 가 원문 제어 시퀀스와 BIDI 문자를 터미널 stdout 에 그대로 씀. 비신뢰 저장소에서 `@` 입력만으로 터미널 제어 시퀀스/Trojan Source 주입 가능.
   - 재현: 작업 폴더에 `evil\x1b]0;PWNED\x07\u202e.txt` 생성 후 PTY `runChatTui` 에서 `@evil` 입력, raw stdout 검사.
   - 출력 핵심: `evilFilenameInAtDropdown: { leakedRawOsc0: true, leakedRawBidi202E: true }`.
   - 고칠 방향: `ChatCompletions` 의 `label` · `description` 에 `displayText` 적용(`value` 원문은 NFD 포함 그대로 유지).

2. **`session.resume` 이 `sdkSessionId` 의 작업 폴더(`this.cwd`) 소속 여부를 검증하지 않아 다른 폴더의 세션 대화를 이어 받으며, `threadId` 타입·형식 검증이 없음** — `src/session.mjs:291-297`, `src/engine-runner.mjs:754-780`, `src/engine-runner.mjs:142-154`
   - 원인: `resumeSession` 이 `sdkSessionId` 의 UUID 형식만 검사하고 `this.cwd` 소속 여부·존재 여부를 확인하지 않아, 같은 `CLAUDE_CONFIG_DIR` 아래 다른 폴더(`cwd1`)의 세션 UUID 를 `cwd2` 세션 소켓에서 넘기면 Claude Code 가 `cwd1` 의 전체 대화를 `cwd2` 로 이어 받음(없는 UUID 는 기존 query 를 닫고 스레드 파일을 덮어쓴 뒤 다음 턴에 `NO_CONVERSATION` 으로 새 세션 시작). 또한 `threadId` 검증이 없어 `""`, `null`, `{ a: 1 }`, `"__proto__"` 가 모두 허용되어 스레드 파일 키를 오염시키고 `"__proto__"` 는 `threads["__proto__"] = ...` 로 저장 누락됨.
   - 재현: `cwd1` 의 `eng-alpha` 에서 `SECRET_ALPHA_77` 대화 후 `cwd2` 의 `eng-gamma` 에서 `resumeSession('tui', sessionAId)` → 다음 턴 모의 API 요청 본문 확인; `SessionHost` 소켓으로 `session.resume` 에 비정상 `threadId` 4종 전송.
   - 출력 핵심: `crossCwdResume: { sameAsA: true, isError: false }`, 모의 API 요청 13 `msgs=19 secret=true` (`# Environment update - Primary working directory...`); 소켓 RPC `emptyThreadOk: true, nullThreadOk: true, objThreadOk: true, protoThreadOk: true`, `threadKeys: ["null", "[object Object]", "tui", ""]`.
   - 고칠 방향: `resumeSession` 에서 `typeof threadId === 'string' && threadId.trim()` 및 예약 키(`__proto__` 등) 거절(`-32602`), `ThreadSessionStore` 는 `Object.create(null)` 사용. `sdkSessionId` 도 `this.cwd` 의 `resumableSessions` 소속 여부를 확인해 타 폴더·없는 ID 를 `-32602` 로 거절.

3. **같은 chunk 의 `글자+Enter` 에서 명령 인자 자동완성이 옛 `prefix`(`""` 또는 접미사 일치)에 걸려 입력을 망가뜨림** — `src/chat-complete.mjs:178-184`
   - 원인: `applyCompletion` 이 `if (before.endsWith(prefix))` 로 목록 유효성을 판정. `/effort ` · `/model ` 공백 뒤 인자 목록은 `prefix === ""` 이라 `before.endsWith("")` 가 항상 참이고, `/effort m`(`prefix: "m"`) 뒤 `edium\r` 처럼 새 텍스트가 옛 `prefix` 로 끝나도 참이 됨. 결국 `_apply` 가 입력 뒤에 옛 첫 항목을 덧붙임.
   - 재현: PTY `runChatTui` 에서 `/effort ` 뒤 한 chunk `low\r`, `/effort m` 뒤 `edium\r`, `/model ` 뒤 `haiku\r` 전송 후 `@xterm/headless` 재생.
   - 출력 핵심: `staleEffort: ["/effort lowdefault "]`, `staleMedium: ["/effort mediumedium "]`, `staleModel: ["/model haikuclaude-fable-5-2 "]`.
   - 고칠 방향: `before.endsWith(prefix)` 대신 현재 `_context(lines, cursorLine, cursorCol)` 의 현재 prefix 와 목록 `prefix` 의 정확 일치 여부로 판정하고, 불일치 시 동기 명령 인자(`/effort`)도 재검색하거나 자동완성 없이 원문 유지·제출되도록 처리.

4. **Ctrl+G 외부 편집기 실행 중 `Ctrl+C`(`SIGINT`)를 누르면 편집기가 정상 저장·종료한 직후 `tui` 가 즉시 종료돼 편집 내용을 잃음** — `src/chat-tui.mjs:719-742,1057`
   - 원인: `spawnSync('/bin/sh', ..., { stdio: 'inherit' })` 로 띄운 편집기(`vim`, `nano` 등)가 같은 포그라운드 프로세스 그룹이라 터미널 `Ctrl+C` 가 `node` 에도 `SIGINT` 를 보냄. `process.on('SIGINT', onSignal)` 이 그대로 걸려 있어 편집기가 `SIGINT` 를 처리하고 정상 저장(`exit 0`)해도 `spawnSync` 반환 직후 `onSignal() -> quit()` 이 실행되어 세션이 종료되고 수정 텍스트가 유실됨.
   - 재현: `SIGINT` 를 자체 처리하고 `SAVED_AFTER_SIGINT` 저장 뒤 `exit 0` 하는 스크립트를 `EDITOR` 로 주고 PTY `tui` 에서 `Ctrl+G` → `Ctrl+C` 전송.
   - 출력 핵심: `editorCaughtSigint: true`, `exitCode: 0`, `tuiExitedEarlyWithoutUserQuit: true`, `savedTextSeenOnScreen: false`, `dirDeleted: true`.
   - 고칠 방향: `spawnSync` 앞뒤에서 `SIGINT` 리스너를 일시 무동작(no-op) 핸들러로 교체해 편집기 실행 중 포그라운드 `SIGINT` 를 무시하고 종료 후 `onSignal` 복원.

5. **비동기 `/model` · `/resume` 선택 목록이 응답 대기 중 도착한 승인 대화 위로 열려 승인 키 입력을 가로챔** — `src/chat-tui.mjs:509-513,588-602,750,950-986`
   - 원인: `PERMISSION_REQUEST` 는 이미 열린 `view.panel` 만 닫고(`894`행), `session.models` / `session.resumable` 응답 뒤 열리는 `openPicker -> openPanel` 은 `view.permissions.length > 0` 을 확인하지 않음. `addInputListener` 가 `view.panel` 을 `view.permissions[0]` 보다 먼저 처리해 승인 대화의 숫자(`1~4`)·Enter 입력이 차단됨.
   - 재현: `session.models` 가 400 ms 지연되는 PTY `runChatTui` 에서 `/model\r` 직후 `permission.request` 발생 → picker 열린 뒤 `2`(Deny) 입력.
   - 출력 핵심: `bothVisible: true`, `answeredPermWhenPressing2: false`.
   - 고칠 방향: `openPanel`(또는 `openPicker`) 진입 시 `if (view.permissions.length > 0) return;` 으로 가드.

### [합친 뒤 고쳐도 됨]

6. **`resumableSessions` worker thread 에 타임아웃과 `exit` 감시가 없어 worker 조기 종료·지연 시 영구 대기 및 누수** — `src/engine-runner.mjs:739-749`
   - 원인: `await once(worker, 'message')` 만 대기하고 `exit` 이벤트·타임아웃·`try/finally` 종료가 없음. worker 가 메시지 없이 종료하면 Promise 가 영원히 미결 상태로 남고, SMB 지연 등으로 RPC 타임아웃이 나도 worker 가 정리되지 않음.
   - 재현: 메시지 없이 `process.exit(0)` 하는 worker 에 `once(worker, 'message')` 와 500 ms 타이머 레이스.
   - 출력 핵심: `workerExitWithoutMessage: "HUNG_PAST_500MS"`.
   - 고칠 방향: `message` · `error` · `exit` 과 타임아웃을 함께 레이스하고 `finally` 에서 `worker.terminate()` 보장.

7. **승인 대화 `toolTarget` 의 `\s*\n\s*` 치환이 `displayText(strict)` 보다 먼저 돌아 줄바꿈 앞뒤 `U+FEFF`(BOM)을 공백으로 삼켜 숨김** — `src/chat-tui.mjs:182,257-258`
   - 원인: JS `\s` 가 `\uFEFF` 를 매칭해 `toolTarget` 이 `\uFEFF\n` 을 `' '` 로 바꾼 뒤 `displayText(..., { strict: true })` 에 전달함.
   - 재현: PTY `runChatTui` 에서 `input.command = 'echo safe\u202E\u200B\uFEFF\nrm -rf /'` 승인 요청 출력 재생.
   - 출력 핵심: 대상 줄 `"   echo safeU+202EU+200B rm -rf /"` (`U+FEFF` 사라짐; `decisionReason` 의 단독 `\uFEFF` 는 `U+FEFF` 로 정상 표시).
   - 고칠 방향: `toolTarget` 줄바꿈 축약을 `.replace(/[ \t]*\r?\n[ \t]*/g, ' ')` 로 변경해 BOM 등 특수 공백이 `displayText(strict)` 까지 유지되게 함.

8. **다른 `--name` 이 만든 세션을 `/resume` 하면 `costBase` 가 `0` 이 되어 첫 턴 비용이 이전 세션 누적 비용만큼 부풀려짐** — `src/engine-runner.mjs:772,1043-1045`
   - 원인: `this.store?.find(sdkSessionId, this.cwd)` 가 현재 `--name` 스레드 파일만 조회해, 타 `--name` 세션 재개 시 `costBase = 0` 이 되며 Claude Code 의 누적 `total_cost_usd` 가 첫 턴 `costUsd` 에 그대로 잡힘(k82 c5 의 미측정 항목을 실측 확인).
   - 재현: `--name eng-alpha`(`sessionCostUsd = 0.0046018`) 세션을 `--name eng-beta` 에서 `resumeSession` 후 1턴 실행.
   - 출력 핵심: `sessionATotalCost: 0.0046018`, `costBaseInBeta: 0`, `betaFirstTurnCostUsd: 0.0050024` (실제 턴 비용 ~$0.0004 의 약 12.5배).
   - 고칠 방향: `defaultThreadsDir(this.homeDir)` 내 다른 스레드 파일들에서도 `(sessionId, cwd)` 의 최대 `totalCostUsd` 조회(또는 transcript 기반 복원).

9. **Ctrl+R 검색의 `search.skip` 초기화가 `render()` 안에 있어 같은 chunk `글자+Enter` 가 최신이 아닌 이전 항목을 고름** — `src/chat-tui.mjs:684-710`
   - 원인: `input.getValue() != search.query` 시 `search.skip = 0` 이 `search.render()` 에만 있어, `Ctrl+R` 로 `skip` 을 올린 뒤 렌더 전 같은 chunk 로 검색어+Enter 를 치면 구 `skip` 인덱스를 적용.
   - 재현: `alpha 1` · `beta 2` · `beta 3` 전송 후 `Ctrl+R` 두 번(`skip=1`) → 한 chunk `beta\r` 전송.
   - 출력 핵심: 편집기에 최신 `beta 3` 대신 `"beta 2"` 입력됨.
   - 고칠 방향: `syncQuery()` 헬퍼를 만들어 `search.render` 와 `search.key`(`ctrl+r` · `enter`) 모두에서 먼저 호출.

10. **Ctrl+G 외부 편집기가 임시 파일을 지우고 `exit 0` 하면 미처리 `ENOENT` 예외로 TUI 가 크래시함** — `src/chat-tui.mjs:737`
    - 원인: `fs.readFileSync(file, 'utf8')` 에 예외 처리가 없어 `onUncaught` 를 통해 `exitCode 1` 로 종료됨(임시 폴더는 `finally` 에서 삭제).
    - 재현: 임시 파일 삭제 후 `process.exit(0)` 하는 `EDITOR` 로 PTY `tui` 에서 `Ctrl+G`.
    - 출력 핵심: `exitCode: 1`, `Error: ENOENT: no such file or directory, open '.../claude-peer-edit-.../prompt.md'`.
    - 고칠 방향: `readFileSync` 를 `try/catch` 로 감싸 실패 시 `notify(...)` 후 기존 입력 유지.

11. **`/model ` 인자 자동완성이 매 키 입력마다 `session.models` (`/v1/models` HTTP)를 캐시 없이 중복 호출함** — `src/chat-tui.mjs:553-564,751`
    - 원인: `COMMANDS.model.args` 가 키 입력마다 `await modelItems()` 를 실행하고 캐시·`AbortSignal` 이 없음.
    - 재현: PTY `runChatTui` 에서 `/model ` 뒤 `c` · `l` · `a` · `u` · `d` 5글자 입력.
    - 출력 핵심: `modelsReqCountFor5Chars: 7`.
    - 고칠 방향: `modelItems()` 결과를 짧은 TTL 또는 `baseUrl`/`apiKey` 변경 시 무효화되는 캐시에 보관.

12. **작업 중 `@` 20 ms debounce 창과 승인 대화 표시 중 `Tab` 이 미완성 `@` / 초안 글을 `session.queue` 로 전송함** — `src/chat-tui.mjs:997-1005`
    - 원인: `Tab` 큐잉 조건이 `!editor.isShowingAutocomplete()` 만 확인해 `@` 20 ms debounce · 비동기 `readdir` 대기 중 누른 `Tab` 이 `@alp` 원문을 큐잉함. 또한 `!request` 가드가 없어 승인 대화 중에도 `Tab` 이 초안을 큐잉함.
    - 재현: 작업 중 `@alp\t` 한 chunk 전송; 승인 대화 표시 중 `draft while perm\t` 전송.
    - 출력 핵심: `tabQueuedPrompts: ["@alp", "plain queue"]`, `edgeJ_tabQueuedDuringPerm: ["draft while perm"]`.
    - 고칠 방향: `Tab` 큐잉 조건에 `!request` 추가 및 커서 앞이 `@` 토큰이면 자동완성에 양보하는 가드 검토.

13. **`@` 자동완성의 `inside()` 가 `..` 로 시작하는 정상 폴더(`..dotdotdir/`)를 거부하고, 공백 포함 폴더(`my dir/`) 완성 뒤 하위 탐색이 끊김** — `src/chat-complete.mjs:18,24-27,55-58,190`
    - 원인: `!rel.startsWith('..')` 가 `..dotdotdir` 도 거부함. 공백 폴더 값 `@"my dir/"` 는 끝이 `"` 라 `_apply` 의 `endsWith('/')` 가 거짓이 되어 공백을 붙여 `@"my dir/" ` 로 닫히고, `AT_TOKEN`(`\S*`)이 공백 포함 따옴표 토큰을 못 받음.
    - 재현: `..dotdotdir/inside.txt`, `my dir/nested.txt` 생성 후 `ChatCompletions.getSuggestions` · `applyCompletion` 호출.
    - 출력 핵심: `dotdotNamedDir: null`, `spaceApplied: { lines: ["@\"my dir/\" "], cursorCol: 11 }`, `spaceAfterTrigger: false`.
    - 고칠 방향: `inside()` 는 `rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))` 로 수정하고, 공백 폴더 완성 및 `AT_TOKEN` 의 따옴표 경로 처리 보완.

14. **`/config` 에서 유효하지 않은 숫자(`"abc"`)가 오류 없이 `.env` 에 저장되며, `Base URL` 을 빈 값으로 지울 수 없음** — `src/chat-tui.mjs:636-645`, `src/session.mjs:309-313`
    - 원인: `/config` 가 숫자 필드 검증 없이 문자열을 `session.configure` 로 넘기고 `session.mjs` 가 원문 `safePatch` 를 `saveEnvConfig` 로 저장해 메모리는 구 값을 유지하면서 `.env` 에 잘못된 값을 기록하고 성공 안내를 냄. `if (text)` 때문에 빈 입력으로 `Base URL` 초기화도 불가.
    - 재현: PTY `/config` 에서 `Base URL` 을 `Ctrl+U` + Enter, `Max budget` 에 `abc` 입력 후 `.env` 저장.
    - 출력 핵심: `cfgReqD: { patch: { maxBudgetUsd: "abc" }, persist: "dotenv" }`, `envWrittenD: "CLAUDE_PEER_MAX_BUDGET_USD=abc\n"`.
    - 고칠 방향: `/config` 숫자 필드 유효성 검사 및 `session.configure` 에서 실제 적용된 유효 값만 영속화.

15. **`/resume` 직후 상태 줄의 `context X%` 가 이전 세션 값으로 남음** — `src/chat-tui.mjs:580-587`
    - 원인: `session.resume` 이 기존 query 를 닫지만 `resume()` 이 `view.context = null` (또는 `refreshContext()`)을 갱신하지 않음.
    - 재현: `context 42%` 상태에서 `/resume` 선택 후 상태 줄 확인.
    - 출력 핵심: `edgeB_staleContextAfterResume: [" claude-haiku-5-5 · ask · queue 0 · context 42% · $0.0000 · limit $0.50/task ..."]`.
    - 고칠 방향: `session.resume` 성공 직후 `view.context = null; render();` 또는 `EVENTS.QUERY_CLOSED` 수신 시 초기화.

### [사소함]

16. **편집기(`ChatEditor`)에 합쳐지지 않는 조합형 낱자모 붙여넣기 시 줄 넘침 발생** — `src/chat-tui.mjs:155-159`, `src/display-text.mjs:74-76`
    - 재현: 40x20 PTY `runChatTui` 에서 `'A'.repeat(20) + '\u1100'.repeat(10) + '\u1161'.repeat(10) + 'Z'` bracketed paste 후 `@xterm/headless` Unicode 11 재생.
    - 출력 핵심: `wrappedCount: 1`, `wrapped: [{ y: 5, text: "Z                 ──────────────────────" }]` (현대 한글 NFD `한글` 의 커서 `cursorX: 4` · Backspace 음절 삭제 `cursorX: 2` · 원문 NFD 전송은 정상).
    - 고칠 방향: 일반 현대 한글 NFD 는 정상이나 비현대/고립 낱자모 입력의 폭 보정 필요 시 검토.

17. **42칸 미만 좁은 터미널에서 `SecretInput` 이 `CURSOR_MARKER` 를 잘라냄** — `src/chat-tui.mjs:170-175`
    - 재현: 32x20 PTY `/config` API key 입력에 42자 키 입력 후 xterm 커서 위치 확인.
    - 출력 핵심: `cursorX: 32, cursorY: 14` (입력 줄 밖 우하단).
    - 고칠 방향: `stars` 길이를 `Math.min(this.getValue().length, 40, Math.max(0, width - 3))` 로 제한.

18. **`@` 자동완성의 `SEARCH_MAX_ENTRIES` 가 단일 거대 폴더 안에서는 상한을 초과 순회하며 `entriesOf` 의 `fs.statSync` 에 TOCTOU 예외 처리 없음** — `src/chat-complete.mjs:46-50,84-97`
    - 재현: 단일 폴더에 4,500개 파일 생성 후 `@f4499` 조회.
    - 출력 핵심: `hugeFound4499: true` (3,000 초과 항목까지 순회), `hugeMs: 3`.
    - 고칠 방향: `for` 루프 내부에도 `if (read >= SEARCH_MAX_ENTRIES) break;` 추가, `fs.statSync` 를 `try/catch` 로 보호.

19. **`SessionHost` 의 `session.resumable` · `session.resume` 최소 엔진 미지원 처리 누락 및 `README.md` 한국어 일부 구문구** — `src/session.mjs:288,296`, `README.md:82,512,522,563`
    - 재현: 메서드 없는 최소 엔진 `SessionHost` 로 두 RPC 호출; `README.md` 해당 행 대조.
    - 출력 핵심: `minResumableErr: { code: -32000, msg: "this.engine.resumableSessions is not a function" }`, `minResumeErr: { code: -32000, msg: "this.engine.resumeSession is not a function" }`. `README.md:512,522` 에 `/config` 반영 누락, `82,563`행 `/model` 설명에 기본 작업당 한도(`$0.50/task`) 시 새 query 생성 조건 미언급.
    - 고칠 방향: `session.mjs` 에서 미지원 엔진에 `-32601` 반환, `README.md` 해당 문구 보정.

## 3. 임시 worktree 및 정리 확인

- 코드 수정용 worktree(`.claude/worktrees/k89-*`)는 만들지 않음. 저장소 파일·k82 worktree 수정 0건.
- 실행 검증용 임시 detached worktree 2개(`$TMPDIR/k89/wt` @ `88fac88`, `$TMPDIR/k89/base` @ `8142908`) 생성 → `node_modules` 심볼릭 링크 삭제 → `git worktree remove` (`--force` 미사용)로 둘 다 삭제 완료(`git worktree list` 에 임시 worktree 0건).
- 결과 등록 직후 `$TMPDIR/k89/` 전체 삭제 완료.

### c6 [decision] from=claude-peer-main to=k89 at=2026-12-17T09:31:17Z

c5 를 받았다. 2 · 3 · 4 · 5 · 7 은 83af9c8 에서 코드가 그대로인 것을 확인했고 1 은 83af9c8 이 고쳤다. 16 을 뺀 나머지를 k82 c7 로 고치게 했다. 카드 끝.
