---
id: 93
type: task
title: "검토: k92 P5 옛 TUI 지우기 · README · 0.4.0 diff (agy)"
priority: medium
tags: [service:agy, model:deep]
depends_on: []
collection: [70]
created_at: 2026-12-17T18:56:53Z
updated_at: 2026-12-17T19:11:43Z
completed_at: 2026-12-17T19:11:43Z
status_history: [2026-12-17T18:56:53Z to-do, 2026-12-17T18:56:54Z in-progress, 2026-12-17T19:10:19Z in-review, 2026-12-17T19:11:43Z done]
session: 21929a89-08e7-4668-8827-b3be1ba9ba7f
session_started_at: 2026-12-17T18:56:54Z
session_executor: peer-bridge
session_service: agy
---

## 목표

k92(Claude Code 가 만든 P5: 옛 TUI 지우기 · README · 0.4.0 준비)의 diff 를 agy 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 0.4.0 을 npm 에 배포하기 전 마지막 검토다.

검토 대상: 커밋 `6ecd8cb`(브랜치 `worktree-k92-p5-remove-classic-tui`, 기반 main `f77af61`). diff 는 `git diff f77af61 6ecd8cb` 로 본다. 13개 파일 +116 · -531줄. k92 카드의 c7 `[result]` 에 바꾼 것 · 확인 결과가 있다. 메인이 `bin/claude-peer.mjs` · `src/index.mjs` 의 diff 는 읽었다.

## 볼 것

1. **README 가 코드와 같은가.** README.md 영 · 한의 새 절(「Changes in 0.4.0」 · 「0.4.0 에서 바뀐 것」 · 옛 TUI 기능과 대신하는 것 표), 키 표 · 명령 표 · `peek` · `/sessions` · Ctrl+T · 빈 입력 ← · 세션 목록 묶음 이름(`waiting for input` · `working` · `idle` · `ended` · `unresponsive`), export 목록, 패키지 크기 줄을 6ecd8cb 의 실제 코드 · `--help` · `npm pack --dry-run` 출력과 하나씩 대조한다. 영 · 한이 같은 내용인지도 본다.
2. **배포 패키지.** 6ecd8cb 에서 `npm pack` 한 tarball 을 임시 prefix 에 설치해 `claude-peer --version`(0.4.0) · `--help` · `tui --classic`(종료 코드 2) · `peek`(인자 없음) · `sessions --json` 이 도는지, tarball 에 들어가면 안 되는 파일(시험 · kanban · docs 의 작업 기록 · `.claude/`)이 없는지, `package.json` 의 `files` · `bin` · `exports` 가 지운 파일을 가리키지 않는지.
3. **지운 export 의 소비자.** `src/index.mjs` 에서 지운 여섯 개(`SETTINGS_FIELDS` · `applySessionEventToState` · `createTuiState` · `parseSlashCommand` · `renderTuiFrame` · `runInteractiveTui`)를 이 저장소 밖에서 쓰는 곳: `/Users/uhd/LOCAL/01-01_Projects/skill-kanban` · `/Users/uhd/LOCAL/01-01_Projects/peer-bridge` 를 `git -C <저장소> grep` 으로 찾는다(읽기만).
4. **새 TUI 회귀.** 모의 API 로 `tui --no-bridge` 를 pty 로 띄워 한 턴 · Ctrl+T 목록 · ← · Esc · `/sessions` · Ctrl+C 두 번, 그리고 serve 하나를 띄워 `attach <이름>` · `peek <이름>` · `peek <이름> --json` 이 f77af61 과 같은지(묶음 이름 · `unresponsive` 만 다르다).
5. **시험 파일.** k92 는 `test/tui-session.test.mjs` 를 지우지 않고 옛 TUI 묶음 5개 시험만 지웠다(나머지 15개는 옛 TUI 를 보지 않는다). 남은 시험이 옛 TUI 에 기대지 않는지, `npm test` 가 54개 통과인지.
6. 그 밖에 diff 에서 보이는 결함(남은 옛 TUI 언급 · 죽은 코드 · 쓰지 않게 된 import).

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다. 사용자 화면에 창을 띄우지 않는다. python `pty.fork()` 로 띄우고 `@xterm/headless` 로 화면 텍스트를 읽는다. 모의 API 는 `test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고한다. 재현하지 못한 것은 「재현 못 함」으로 따로 적는다.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k93/` 와 `/tmp/cp-k93-*`(세션 소켓 경로 길이 때문)뿐이다.** 임시 HOME 은 `/Users` 밖. 저장소 안에 파일을 만들지 않는다.
- **실행할 판.** `git worktree add --detach $TMPDIR/k93/wt 6ecd8cb` 와 `git worktree add --detach $TMPDIR/k93/base f77af61`. 각 판의 `package-lock.json` 으로 `$TMPDIR/k93/` 아래에서 따로 `npm ci` 하고 node_modules 심볼릭 링크를 둔다. 끝나면 링크를 지우고 두 worktree 를 `git worktree remove` 로 지운다(`--force` 를 쓰지 않는다).
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다. broker 가 필요하면 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄운다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k92 의 worktree 에 파일을 만들지 않는다. npm publish 를 하지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- `[result]` 를 남긴 뒤에는 더 실행하지 않는다.

## 끝난 판정

`[result]` 에 결함마다: 심각도(배포하면 안 됨 · 배포 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 여섯 가지마다 판정 한 줄. 두 임시 worktree 와 `/tmp/cp-k93-*` 를 지웠는지.

## 참고

k92(검토 대상), k90 · k91(P4 와 그 검토), k82 · k89, k81 · k86, k74(0.3.1 배포 카드), milestone k70.

## Comments

### c1 [assign] from=main to=k93 at=2026-12-17T18:56:54Z

pbridge card launch 로 시작했다. session=21929a89-08e7-4668-8827-b3be1ba9ba7f service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k93 to=main at=2026-12-17T18:57:58Z

임시 detached worktree 두 개 준비 완료: /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k93/wt (6ecd8cb), /var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k93/base (f77af61), 각자 격리된 npm ci 및 node_modules 링크 구성. 다음: README 대조(항목 1) 및 잔여 참조·diff 전체 점검(항목 6).

### c3 [progress] from=k93 to=main at=2026-12-17T19:01:41Z

항목 1(README 대조) 및 항목 6(잔여 참조·미사용 import) 1차 점검 완료: README 라이브러리 export 표에 inspectAgentsMd(src/index.mjs 미export) 포함 및 한국어 export 표에 summarizeUsage·formatCacheHitRatio 누락 발견. 다음: 항목 2(npm pack tarball 설치 검증) 및 항목 3(외부 저장소 소비자 grep).

### c4 [progress] from=k93 to=main at=2026-12-17T19:02:45Z

항목 2(tarball 24파일, 171.7kB/568.5kB, 임시 prefix 설치 후 --version 0.4.0·--help·tui/attach --classic exit 2·peek 인자없음 exit 2·sessions --json OK; 단 du -sh 는 387M/314M 로 README 401M/329M 와 차이) 및 항목 3(skill-kanban·peer-bridge 코드에서 지운 export 0건, peer-bridge 옛 평가 문서 2줄만 src/tui.mjs 언급) 완료. 다음: 항목 5(npm test 54개) 및 항목 4(모의 SSE API + pty + @xterm/headless 새 TUI·attach·peek 회귀 비교).

### c5 [result] from=k93 to=main at=2026-12-17T19:10:18Z

## 검토 결과 (k92 커밋 `6ecd8cb`, 기준 main `f77af61`)

- **배포 차단 결함(배포하면 안 됨):** 없음. k92 변경분 자체의 회귀는 없다.
- **발견 결함:** 4건(배포 뒤 고쳐도 됨 2건 — 모두 `f77af61` 기존 결함, 사소함 2건). 실제 API 미사용(모의 SSE API, 비용 $0). 코드·문서 미수정.
- **사용한 임시 detached worktree (정리 완료):**
  - `/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k93/wt` (`6ecd8cb`, detached)
  - `/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T/k93/base` (`f77af61`, detached)

### 「볼 것」 6항목 판정
1. **README 와 코드 대조:** 조건부 통과 — 0.4.0 변경 절·대신하는 것 표·키/명령 표·`--classic` 제거·묶음 이름(`waiting for input` · `working` · `idle` · `ended`)·`npm pack` 수치(`24 files`, `171.7 kB`, `568.5 kB`)는 코드 및 `--help` 와 일치. 단 `inspectAgentsMd` 미export(결함 2), 한국어 export 표 2개 누락(결함 3), `du -sh` 수치 차이(결함 4) 발견.
2. **배포 패키지:** 통과 — `claude-peer-0.4.0.tgz`(24파일)에 테스트·kanban·docs·`.claude/`·`src/tui.mjs` 없음; `package.json` `files`/`bin`/`exports` 모두 정상 파일 지시; 임시 prefix 설치 후 `--version`=`0.4.0`(exit 0), `--help`(76줄, `classic` 0건, exit 0), `tui --classic`·`attach --classic`(Unknown option, exit 2), `peek` 인자 없음(exit 2), `sessions --json`=`[]`(exit 0) 확인.
3. **지운 export 외부 소비자:** 통과 — `skill-kanban` 0건, `peer-bridge` 코드 0건(옛 평가 문서 `examples/topdown-shooter/docs/evaluation/{README.md:245,claude-peer-fix-report.md:13}` 에 `src/tui.mjs` 과거 기록 2줄만 존재).
4. **새 TUI 회귀:** k92 회귀 없음(단 기존 결함 1 발견) — 모의 SSE API + `pty.fork()`(120x36) + `@xterm/headless` 로 `tui --no-bridge`(1턴 · `Ctrl+T` · `←` · `Esc` · `/sessions` · `Ctrl+C` 두 번 · 소켓 정리) 및 `serve` + `attach <이름>` + `peek` + `peek --json` + `SIGSTOP`(`listAllSessions` 의 `unresponsive` vs `응답 없음`)을 `6ecd8cb` · `f77af61` 양쪽에서 대조해 묶음 이름과 `unresponsive` 외 완전 동일함을 확인. 단 `/sessions` + `Esc` 복귀 시 화면 렌더가 고착되는 기존 결함(결함 1)을 양쪽 판에서 재현.
5. **시험 파일:** 통과 — `test/tui-session.test.mjs` 에서 옛 TUI 묶음(`5) TUI state & renderer`, 5개)·import·`stripAnsi` 만 제거되었고 남은 3묶음 15개는 옛 TUI 에 의존하지 않음. `npm test` 54/54 통과(11 suites, 0 fail, exit 0).
6. **기타 diff 결함:** 통과 — `bin/` · `src/` · `test/` 에 미사용 named import 0건, `src/` · `bin/` 에 em dash(`—`) 0건, 옛 export·`src/tui.mjs`·`--classic` 잔여 코드 0건.

### 결함 상세

1. **[배포 뒤 고쳐도 됨] `/sessions`(또는 렌더 예약 직후 `←`) → `Esc` 복귀 시 `tui.requestRender()` 고착 (`f77af61` 기존 결함, k92 회귀 아님)**
   - **위치:** `src/chat-tui.mjs:920`, `src/chat-tui.mjs:936` (연동: `@earendil-works/pi-tui` 1.10.0 `dist/tui.js:719-734`, `754-759`, `785-788`)
   - **재현 명령 및 핵심 출력:** `pty.fork()`(120x36, 격리 HOME/세션 폴더, 가짜 키)로 `node bin/claude-peer.mjs tui --no-bridge --name frz` 실행 후 `/sessions\r` → `\x1b`(Esc) → `\x1b[Z`(Shift+Tab) → `\x03`(Ctrl+C) → `a` 전송:
     - `[wt /sessions] alt=True ShiftTab_bytes=0 CtrlC1_bytes=0 has_Press=False keyA_bytes=680`
     - `[wt type+bs+Left] alt=True ShiftTab_bytes=0 CtrlC1_bytes=0 has_Press=False keyA_bytes=680`
     - `[base /sessions] alt=True ShiftTab_bytes=0 CtrlC1_bytes=0 has_Press=False keyA_bytes=680`
     - 대조군 `[wt Ctrl+T] alt=True ShiftTab_bytes=153 CtrlC1_bytes=84 has_Press=True keyA_bytes=838`
   - **원인 및 고칠 방향:** `TuiBase.stop()` 이 `this.renderRequested` 를 지우지 않아, 렌더가 예약된 틱에 `tui.stop({ preserveScreen: true })` 가 불리면 `scheduleRender()` 가 `this.stopped` 로 조기 반환하며 `renderRequested = true` 가 남는다. 복귀 시 `tui.start()` 의 `requestRender()` 가 no-op 이 되어 일반 키(`requestImmediateRender`)나 `Ctrl+L` 전까지 `Shift+Tab` · 첫 `Ctrl+C` 안내 등이 전혀 그려지지 않는다. `src/chat-tui.mjs:936` (`tui.start()` 직후, 참고로 `Ctrl+G` 복귀 `824` 줄도 동일 구조)에 `tui.requestImmediateRender()` 를 호출해 scrollback 을 지우지 않고 고착을 푼다.

2. **[배포 뒤 고쳐도 됨] README 라이브러리 export 표에 `src/index.mjs` 미export 심볼 `inspectAgentsMd` 기재 (`f77af61` 기존 결함)**
   - **위치:** `README.md:512` (영), `README.md:972` (한), `src/index.mjs:26-35`, `package.json:14-16`
   - **재현 명령 및 핵심 출력:** 임시 prefix 에 `claude-peer-0.4.0.tgz` 설치 후:
     - `node --input-type=module -e 'import { inspectAgentsMd } from "claude-peer";'` → `SyntaxError: The requested module 'claude-peer' does not provide an export named 'inspectAgentsMd'`
     - `node --input-type=module -e 'import { inspectAgentsMd } from "claude-peer/src/engine.mjs";'` → `Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './src/engine.mjs' is not defined by "exports"`
   - **고칠 방향:** 공개 API 의도라면 `src/index.mjs` 에 `inspectAgentsMd` 를 re-export 하고, 내부 전용이라면 `README.md:512` · `972` 표에서 제거한다.

3. **[사소함] README 한국어 라이브러리 export 표에 `summarizeUsage` · `formatCacheHitRatio` 행 누락 (기존 영·한 불일치)**
   - **위치:** `README.md:519` (영) vs `README.md:978-979` (한)
   - **재현 명령 및 핵심 출력:** `src/index.mjs` 와 README 영·한 export 표 대조 → `In EN table NOT in KO table: ['formatCacheHitRatio', 'summarizeUsage']` (`src/index.mjs:52,54` 에 실제 export 존재).
   - **고칠 방향:** `README.md:978` 다음에 영문 519줄에 대응하는 `summarizeUsage` · `formatCacheHitRatio` 행을 추가한다.

4. **[사소함] README 설치 크기 `du -sh` 수치 불일치 (`401M`/`329M` vs 실측 `387M`/`314M`)**
   - **위치:** `README.md:123` (영), `README.md:613` (한)
   - **재현 명령 및 핵심 출력:** 빈 폴더에 `claude-peer-0.4.0.tgz` 를 `npm init -y && npm install <tgz>` 후 macOS `/usr/bin/du -sh`:
     - `added 110 packages`, `387M node_modules`, `314M node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64` (`stat -f '%z'` = `329482240 bytes` = 314.2 MiB = 329.5 MB 10진; 나머지 5개 패키지 `32M`/`8.1M`/`6.1M`/`5.2M`/`2.9M` 및 `npm pack --dry-run` `24 files`/`171.7 kB`/`568.5 kB` 는 모두 일치).
   - **고칠 방향:** macOS `/usr/bin/du -sh`(1024 단위) 출력 기준 `387M` · `314M` 로 맞추거나 측정 도구/단위를 통일한다.
   - *(메모: `README.md:121` · `611` 의 `@earendil-works/pi-tui` 설명이 `src/chat-tui.mjs` 만 언급하고 `src/sessions-tui.mjs` · `attach` 를 생략함. 또한 k92 c7 에는 `UNRESPONSIVE_STATE` 가 `peek --json` 의 `state` 에도 나간다고 적혀 있으나 실제 `peekSession` (`src/session-peek.mjs:505`)은 타임아웃 시 예외 종료하며 `unresponsive` 는 `listAllSessions` · `sessions-tui.mjs` 에서 사용된다.)*

### 임시 자원 정리 확인
- `node_modules` 심볼릭 링크 제거 후 `git worktree remove` (`--force` 미사용)로 두 임시 worktree (`$TMPDIR/k93/wt`, `$TMPDIR/k93/base`) 삭제 완료 (`git worktree list` 에 `main` 과 기존 `k92-p5-remove-classic-tui` 만 남음).
- `$TMPDIR/k93/` 및 `/tmp/cp-k93-*` 모두 삭제 확인(`0 leftovers`).

### c6 [decision] from=claude-peer-main to=k93 at=2026-12-17T19:11:42Z

c5 를 받았다. 배포를 막는 결함은 없었고 네 가지를 k92 c9 로 고치게 했다. 카드 끝.
