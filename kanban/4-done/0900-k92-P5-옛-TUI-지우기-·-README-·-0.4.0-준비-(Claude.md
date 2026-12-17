---
id: 92
type: task
title: P5 옛 TUI 지우기 · README · 0.4.0 준비 (Claude Code)
priority: medium
tags: [model:deep, effort:medium]
depends_on: []
collection: [70]
created_at: 2026-12-17T18:40:16Z
updated_at: 2026-12-17T19:38:46Z
completed_at: 2026-12-17T19:38:46Z
status_history: [2026-12-17T18:40:16Z to-do, 2026-12-17T18:40:18Z in-progress, 2026-12-17T18:55:57Z in-review, 2026-12-17T19:11:42Z in-progress, 2026-12-17T19:37:25Z in-review, 2026-12-17T19:38:46Z done]
session: 8d3dc176-7d79-4447-a1ec-d596e23b7335
session_started_at: 2026-12-17T19:11:42Z
commits: [6ecd8cb9e2a4a7e157d9a07aeb4550b70425c7c3, edc495d1f7f0ed29fae7e742c93edd171a921152, 8d79dfdff61aa674458c5aeae1024b2cd5247619]
---

## 목표

계획 `docs/04-improvement-plan.md` 의 마지막 단계 P5 를 한다: 옛 TUI 를 지우고, README · 문서를 새 TUI 기준으로 맞추고, 0.4.0 판을 배포할 수 있는 상태로 만든다(8절 P5 행: 「옛 TUI 지움(`src/tui.mjs` · `test/tui-session.test.mjs`, `tui --classic` 제거), README, 0.4.0」, 판정 「`git grep` 으로 옛 export 를 부르는 곳이 0건」). 기준은 main `f77af61`(P4 를 합친 판)이다. npm 배포는 하지 않는다(사용자가 OTP 로 한다).

## 범위

1. **옛 TUI 지우기.** `src/tui.mjs` 와 `test/tui-session.test.mjs` 를 지운다(계획 8절 P5 행이 정한 것이라 카드 규칙의 「기존 시험은 지우지 않는다」보다 앞선다. 지운 모듈만 보는 시험이다). `bin/claude-peer.mjs` 의 `--classic`(플래그 목록 63줄 · help 151 ~ 156 · 219줄 · 876 ~ 907줄)과 `src/index.mjs` 77줄의 옛 export 를 지운다. 옛 TUI 에만 있던 기능이 새 TUI 에 없으면(예: 옛 Settings 의 칸, 옛 `/` 명령) 표로 적고, 새 TUI 의 무엇이 대신하는지 쓴다. 대신하는 것이 없으면 지우지 말고 `[question]` 으로 묻는다.
2. **옛 TUI 를 가리키는 글.** 코드 주석(`src/chat-tui.mjs` 3 · 140줄, `src/engine-runner.mjs` 233 · 286줄, `bin/claude-peer.mjs` 833줄 등)과 `README.md`(영 · 한) · `docs/executor-contract.md` 에서 `src/tui.mjs` · `--classic` · 옛 TUI 를 가리키는 곳을 지금 코드 기준으로 고친다. `docs/02-dogfood-report.md` · `docs/03-agent-sdk-migration.md` 는 그때의 기록이므로 고치지 않는다. `git grep -n "tui.mjs\|classic"` 이 기록 문서 밖에서 0건이어야 한다.
3. **새 TUI 화면 글 맞추기.** 새 TUI 화면 글은 영어인데 `src/sessions-tui.mjs` · `src/session-peek.mjs` 의 묶음 이름(`입력 대기` · `작업 중` · `끝남`), `응답 없음`, 알림 `연결 끊김 — 결과 모름 (...)` 이 한국어다. 영어로 맞춘다(README 의 화면 설명도 함께). 화면 · CLI 가 내는 문자열의 em dash(U+2014)를 지운다: `src/sessions-tui.mjs` 468 · 530 · 559 · 560줄, `bin/claude-peer.mjs` 의 1건. 부호를 바꾸지 말고 문장을 고친다(마침표 · 쌍점 · 괄호 · 세미콜론). `git grep -n "—" -- src bin` 이 0건이어야 한다.
4. **0.4.0.** `package.json` · `package-lock.json` 의 version 을 0.4.0 으로. README 의 패키지 크기 · 설치 크기 줄을 다시 잰 값으로 고친다(`npm pack --dry-run` 의 tarball 크기 · 파일 수 · 풀린 크기, 그리고 tarball 을 임시 prefix 에 `npm install` 한 `du -sh`). 잰 명령을 `[result]` 에 적는다. `README.md` 에 0.3.1 → 0.4.0 에서 바뀐 것(새 TUI · 세션 목록 · peek · 슬래시 명령 · `--classic` 제거 · `src/index.mjs` 의 지운 export)을 영 · 한으로 적는다. 저장소에 CHANGELOG 파일이 없으므로 새로 만들지 않고 README 의 기존 구조 안에 둔다.
5. **계획 문서.** `docs/04-improvement-plan.md` 머리의 지금 상태 줄 · 1절 진행 표 · 8절 P4 행을 「P4 합침(main `f77af61`)」으로, P5 행을 「P5(k92) 구현, 합치기 전」으로 고친다.

## 하지 않을 것

- npm publish · git tag · push 를 하지 않는다.
- SDK · pi-tui 판을 바꾸지 않는다. 새 npm 패키지를 더하지 않는다.
- 새 기능을 더하지 않는다. 동작을 바꾸는 것은 옛 TUI 제거와 화면 글뿐이다.

## 확인(실행으로)

- `node bin/claude-peer.mjs tui --classic` · `attach --classic` 이 알 수 없는 플래그로 거절되는지(종료 코드와 stderr 줄). 깬 판: 플래그 목록에서만 지우고 분기를 남기면 무엇이 나오는지 한 번 본다.
- `node bin/claude-peer.mjs --help` 에 `classic` 이 0건.
- 새 TUI 가 그대로 뜨는지: 모의 API 로 `tui --no-bridge` 를 pty 로 띄워 한 턴 보내고, Ctrl+T 로 세션 목록을 열어 묶음 이름이 영어로 나오는지(`@xterm/headless` 화면 텍스트).
- `npm test` 종료 코드 0(지운 시험 파일만큼 수가 줄어든다. 그 수를 적는다).
- `npm pack --dry-run` 목록에 `src/tui.mjs` 가 없다.

## 끝난 판정

worktree 브랜치에 커밋. `[result]` 에 지운 것 · 고친 파일 표, 옛 TUI 에만 있던 기능과 대신하는 것 표, 확인마다 명령과 출력 핵심 줄, 잰 패키지 크기와 명령, `npm test` 결과, 사용자가 0.4.0 배포 전에 실제 터미널에서 볼 것(명령과 표).

## 참고

k81 · k82 · k90(새 TUI P3a · P3b · P4), k86 · k89 · k91(그 검토), k74 · k73(0.3.1 배포 카드: 크기 재는 방법), `docs/03-agent-sdk-migration.md` 2.12절(0.3.1 배포 확인 표), milestone k70.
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

### c1 [assign] from=main to=k92 at=2026-12-17T18:40:18Z

claude --bg 로 시작했다. session=f6b366f6-523f-4dec-8d8f-9cc59692c8a1 model=opus(model:deep) effort=medium

### c2 [progress] from=k92 to=main at=2026-12-17T18:41:39Z

worktree worktree-k92-p5-remove-classic-tui(f77af61 포함 확인). src/tui.mjs 와 새 TUI(src/chat-tui.mjs) 명령·키를 대조했다. 다음: 깬 판(플래그 목록에서만 classic 제거) 출력 확인 뒤 bin/claude-peer.mjs · src/index.mjs 에서 옛 TUI 제거.

### c3 [progress] from=k92 to=main at=2026-12-17T18:43:44Z

src/tui.mjs · test/tui-session.test.mjs 지움, bin 의 --classic(플래그 · help · 분기 두 곳 · import) 과 src/index.mjs 옛 export 지움, 주석 · executor-contract 고침. 다음: 화면 글 영어화 · em dash, README, 0.4.0.

### c4 [question] from=k92 to=main at=2026-12-17T18:46:24Z

정할 것: 옛 TUI(src/tui.mjs)의 /clear 를 대신하는 것이 새 TUI 안에 없다. 옛 /clear 는 alternate screen 의 항목 목록(state.entries)을 비웠다. 새 TUI 는 main screen 이라 끝난 메시지가 터미널 scrollback 에 있고(계획 10절 2: inline, 터미널 scrollback · 검색 · 복사를 그대로 쓴다), Ctrl+L(tui.requestRender(true))은 지우지 않고 다시 그린다. 계획 7.5절의 슬래시 명령 목록에도 /clear 가 없다. 나머지 옛 기능은 모두 대신하는 것이 있다(/settings·Ctrl+S→/config, /models→/model, /key·/baseurl·/budget·/turns·/tokens·/save→/config, /readonly→Shift+Tab, /steer→작업 중 Enter, /queue→Tab, /interrupt→Esc, /quit→Ctrl+C 두 번, /help→/ 목록과 키 안내 줄, PgUp/PgDn→터미널 scrollback, 머리 줄 cache_read→상태 줄 context %(H4 결정)).

선택지:
A. 그대로 지운다. 화면 지우기는 터미널의 기능(macOS Terminal · iTerm2 의 Cmd+K)으로 둔다. README 변경 표에 「/clear: 대신하는 명령 없음, 터미널의 지우기」로 적는다. 대가: 새 TUI 안에 지우기가 없다. Cmd+K 뒤 pi-tui 의 차등 렌더링이 맞는지는 xterm headless 로 재지 못해 사용자 터미널 확인 목록에 넣는다.
B. 새 TUI 에 /clear 를 더한다(scrollback 과 화면을 지우고 아래 영역을 다시 그림). 대가: 이 카드의 「새 기능을 더하지 않는다」를 벗어나고 pi-tui 1.10.0 의 전체 다시 그리기(fullRender, 크기 변경 때 대화 전체를 다시 쓴다)와 부딪힐 수 있어 따로 카드가 맞다.
C. --classic 을 0.4.0 에 남기고 P5 의 옛 TUI 제거를 미룬다. 대가: 계획 8절 P5 판정(옛 export 호출 0건)을 못 채운다.

권장: A. 계획 10절 2 가 대화 기록을 터미널 scrollback 에 맡기기로 정했으므로 지우기도 터미널 쪽 기능과 맞다.
답이 올 때까지: 멈추지 않는다. A 를 전제로 나머지(README · 0.4.0 · 확인)를 계속하고, src/tui.mjs 삭제는 되돌리기 쉬운 커밋으로 둔다. B · C 면 그에 맞춰 고친다.

### c5 [progress] from=k92 to=main at=2026-12-17T18:48:06Z

화면 글 영어화 · em dash 0건, README 영 · 한(--classic 제거 · 0.4.0 변경 절 · 대신하는 것 표 · export), package 0.4.0, docs/04 상태 고침. 다음: npm test, pty 로 새 TUI 확인, 크기 재기, 커밋.

### c6 [user-decision] from=claude-peer-main to=k92 re=c4 at=2026-12-17T18:52:59Z

c4 결정: A 그대로 지운다 (사용자 선택). /clear 는 터미널의 지우기(Cmd+K)로 두고 README 에 그렇게 적는다. Cmd+K 뒤 화면 다시 그리기는 사용자 실제 터미널 확인 목록에 넣는다.

### c7 [result] from=k92 to=main at=2026-12-17T18:55:56Z

## 결과
브랜치 `worktree-k92-p5-remove-classic-tui`, 커밋 `6ecd8cb`(기준 main `f77af61`). push · tag · npm publish 는 하지 않았다. 실제 API 를 쓰지 않았다(모의 SSE API, 비용 $0).

★ 카드와 다르게 한 것 한 가지: `test/tui-session.test.mjs` 는 옛 TUI 만 보는 시험이 아니었다. describe 묶음 네 개 중 `5) TUI state & renderer`(시험 5개)만 `src/tui.mjs` 를 부르고, `1) model catalog & 2026 pricing` · `4) SessionHost <-> connectSessionClient live IPC` · `6) serve registers metadata.open_command` 의 시험 15개는 옛 TUI 를 보지 않는다(f77af61 판을 `node --test` 로 돌려 tests 20 · suites 4). 그래서 파일은 남기고 5) 묶음 · 옛 import · `stripAnsi` 만 지웠다. 파일을 통째로 지우는 것이 맞다면 알려 달라.
★ 답을 기다리는 질문: c4(`/clear` 를 대신하는 것이 새 TUI 에 없다). 권장안 A(지우고 터미널의 지우기로 둔다)를 전제로 README 표에 적었다. B · C 면 고친다.

### 지운 것 · 고친 파일
| 파일 | 바꾼 것 |
|---|---|
| `src/tui.mjs` | 지움(325줄) |
| `src/index.mjs` | 옛 export 6개 지움: `SETTINGS_FIELDS` · `applySessionEventToState` · `createTuiState` · `parseSlashCommand` · `renderTuiFrame` · `runInteractiveTui` |
| `bin/claude-peer.mjs` | `--classic`: 플래그 목록 · help 두 곳 · 옵션 설명 · `runTui` 분기 · `runAttach` 분기 지움, 쓰지 않게 된 `connectSessionClient` · `runInteractiveTui` import 와 `clientConn` · `runAttach` 의 `flags` 지움. help 첫 줄의 em dash 를 쌍점으로 |
| `test/tui-session.test.mjs` | 5) 묶음(시험 5개)만 지움 |
| `src/session-peek.mjs` | 묶음 이름 `waiting for input` · `working` · `idle` · `ended`, `UNRESPONSIVE_STATE` = `unresponsive`(이 값은 `peek --json` 의 `state` 에도 나간다) |
| `src/sessions-tui.mjs` | 알림 `session.permission: connection closed; result unknown (it may have been applied)` · `<method>: connection closed; result unknown (it may have run)`, 끝난 세션 줄 `ended (...); read-only` · `ended; read-only`, 머리 주석 |
| `src/chat-tui.mjs` · `src/engine-runner.mjs` | 옛 TUI 를 가리키던 주석 4곳 |
| `docs/executor-contract.md` | 6절 「읽는 곳」: `src/chat-tui.mjs` `applyEvent` · `src/turn-state.mjs` `applyEventToTurn` |
| `README.md` | 영 · 한에서 `--classic` 9곳 지움, 「Changes in 0.4.0」 · 「0.4.0 에서 바뀐 것」 절(대신하는 것 표 포함), 지운 export 문장, 새 TUI export 행 3줄, 패키지 크기, 묶음 이름 |
| `package.json` · `package-lock.json` | 0.4.0(`npm version 0.4.0 --no-git-tag-version`) |
| `docs/04-improvement-plan.md` | 머리 상태 줄, 1절 「진짜 작업이 아닌 것」 표 · 진행 표, 7.2 표의 세션 목록 행 끝, 8절 P4 · P5 행 |

### 옛 TUI 에만 있던 기능과 대신하는 것
| 옛 TUI | 새 TUI |
|---|---|
| Ctrl+S · `/settings` · `/config`(설정 모달), 키 없으면 모달 자동 열림 | `/config`(키 · base URL · 한도 · 동작 세 가지), `/model` · `/effort` · Shift+Tab. 키가 없으면 대화 화면이 `/config` 를 안내하는 줄을 쓴다(`src/chat-tui.mjs` 1250줄) |
| `/models`, 모달의 `m` · `e` 순환 | 이름 없는 `/model` · `/effort` 의 선택 목록 |
| `/key` · `/baseurl` · `/budget` · `/turns` · `/tokens` · `/save <dotenv\|user>` | `/config` |
| `/readonly <on\|off>` | Shift+Tab |
| `/steer` · `/queue` · `/interrupt` | 작업 중 Enter · Tab · Esc |
| `/quit` · Ctrl+D | 빈 입력에서 Ctrl+C 두 번. `/quit` 은 이제 글로 모델에 간다(알 수 없는 `/낱말` 규칙) |
| `/help` | 입력 첫머리 `/` 목록 · 상태 줄 아래 키 안내 줄 |
| PgUp · PgDn | 터미널 scrollback(main screen) |
| 머리 줄 비용 · `cache_read` · 가린 키 | 상태 줄 비용 · context %(H4 결정), 가린 키는 `/config` |
| `/clear` | 없음 → c4 질문 |

### 확인(명령과 출력 핵심 줄)
1. `--classic` 거절. 고장 판(원래 코드) `node bin/claude-peer.mjs attach --classic nosuch` → `Error: No active session matching "nosuch". Active: none`, exit=1(플래그를 받음). 깬 판(플래그 목록 `'classic'` 줄만 지움) `tui --classic --no-bridge` · `attach --classic nosuch` → 둘 다 `Error: Unknown option "--classic". Run "claude-peer --help".`, exit=2. 파서가 분기보다 먼저 거절하므로 분기가 남아도 실행으로는 드러나지 않고 죽은 코드로만 남는다. 그래서 `git grep` 으로 본다. 고친 판: `tui --classic --no-bridge` · `attach --classic` · `attach --classic nosuch` 세 가지 모두 같은 stderr 줄, exit=2.
2. `node bin/claude-peer.mjs --help | grep -c classic` → 0.
3. 새 TUI: job tmp 의 `mock.mjs`(모의 SSE API) · `run.py`(python `pty.fork`, 120x40, `tui --no-bridge --base-url`, 격리 HOME · `CLAUDE_PEER_SESSION_DIR` · `CLAUDE_PEER_CARDS_DIR`) · `render.mjs`(`@xterm/headless`, job tmp 에 따로 설치). `hello k92` → 화면 `answer 1`, 상태 줄 `claude-sonnet-5-5 · write · queue 0 · context 2% · $0.0000 · limit $0.50/task · no peer-bridge`. Ctrl+T 뒤 alternate 버퍼: 고장 판(f77af61 의 `src/session-peek.mjs`) ` claude-peer sessions  입력 대기 0 · 작업 중 0 · idle 1 · 끝남 0`, 고친 판 ` claude-peer sessions  waiting for input 0 · working 0 · idle 1 · ended 0`. Ctrl+C 두 번 뒤 세션 폴더 0개.
4. `git grep -n "—" -- src bin` → 고치기 전 5줄(bin 147, sessions-tui 468 · 530 · 559 · 560; src/tui.mjs 258 은 파일째 지움), 고친 뒤 0건(exit 1).
5. 옛 export: `git grep -nE "SETTINGS_FIELDS|applySessionEventToState|createTuiState|parseSlashCommand|renderTuiFrame|runInteractiveTui" -- src bin test package.json` → 0건.
6. `git grep -nP "(?<![-a-z])tui\.mjs|classic" -- . ':!kanban' ':!docs/02-*' ':!docs/03-*' ':!docs/04-*'` → README 4줄만 남는다. 모두 범위 4 가 요구한 「0.4.0 에서 지운 것」 기록 줄이다(영 484 · 503, 한 944 · 963). 카드의 패턴 `tui.mjs` 는 `chat-tui.mjs` · `sessions-tui.mjs` 에도 걸려서 앞에 `-` · 영문자가 없는 것만 셌다. docs/04 는 계획 기록(3절 측정 · H1 문제 · P5 행)이라 남겼다.
7. `npm pack --dry-run 2>&1 | grep -c src/tui.mjs` → 0.
8. `npm test` → tests 54 · pass 54 · fail 0, exit 0. f77af61 은 59(옛 파일 20 + 나머지 39), 지운 5개만큼 줄었다.

### 잰 패키지 크기(macOS arm64, job tmp 로컬 디스크)
| 명령 | 값 |
|---|---|
| `npm pack --dry-run` | total files 24 · package size 171.7 kB · unpacked size 568.5 kB(0.3.1 README: 20 · 137.7 kB · 445.3 kB) |
| `npm pack --pack-destination <tmp>` | `claude-peer-0.4.0.tgz` 171,661 B |
| 빈 폴더에서 `npm init -y && npm install <tgz>` | added 110 packages |
| `du -sh node_modules` | 401M. `@anthropic-ai/claude-agent-sdk-darwin-arm64` 329M · `@anthropic-ai/sdk` 32M · `zod` 8.1M · `@modelcontextprotocol` 6.1M · `@anthropic-ai/claude-agent-sdk` 5.2M · `@earendil-works/pi-tui` 2.9M · `claude-peer` 596K |
SDK 판이 같은데(0.3.349) 앞 README 의 387M · 315M 과 다르다. 앞 값을 잰 디스크 · 명령을 확인하지 못했다. 이번 값은 위 명령으로 APFS 로컬 디스크에서 쟀다.

### 사용자가 0.4.0 배포 전에 실제 터미널에서 볼 것
| 명령 | 볼 것 |
|---|---|
| `node bin/claude-peer.mjs tui --no-bridge`(worktree 에서) | 한 턴 보내고 답 · 상태 줄이 그려지는지, Ctrl+C 두 번으로 끝나는지 |
| 위 화면에서 Ctrl+T, 빈 입력에서 ← | 목록 머리 줄 `waiting for input · working · idle · ended`, Esc 로 대화 복귀 시 대화가 한 벌만 있는지 |
| 위 화면에서 Cmd+K(macOS Terminal · iTerm2) 뒤 한 턴 더 | c4 의 A 를 고르면: 지운 뒤 아래 영역(편집기 · 상태 줄)이 제자리에 다시 그려지는지(xterm headless 로 재지 못했다) |
| `node bin/claude-peer.mjs tui --classic` · `attach --classic` | `Error: Unknown option "--classic"` 과 종료 코드 2 |
| `npm pack --dry-run` | version 0.4.0, `src/tui.mjs` 없음, 24 files |

정리: 모의 API · pty 프로세스 0개, `/tmp/cp-k92-env.*` 지움. job tmp 의 스크립트 · `@xterm/headless` 설치 폴더는 job 과 함께 지워진다.

### c8 [progress] from=claude-peer-main to=k92 at=2026-12-17T18:56:55Z

c7 받았다. test/tui-session.test.mjs 를 남기고 5) 묶음만 지운 것은 맞다(나머지 15개는 옛 TUI 를 보지 않는다). c4 는 c6 에서 A 로 정해졌다. bin · index diff 는 메인이 읽었고 agy 검토 k93 을 띄웠다. 그 결과를 기다린다.

### c9 [answer] from=claude-peer-main to=k92 at=2026-12-17T19:11:40Z

k93(agy 검토) 결과를 반영한다. 배포를 막는 결함은 없었고, 아래 네 가지를 0.4.0 배포 전에 이 브랜치에서 고친다. 재현 명령 · 출력은 k93 카드 c5 에 있다.

1. /sessions(또는 렌더가 예약된 틱의 빈 입력 ←) 뒤 Esc 로 대화 화면에 돌아오면 그리기가 멈춘다. Shift+Tab · 첫 Ctrl+C 안내가 그려지지 않고 일반 글자 키나 Ctrl+L 뒤에야 다시 그려진다. f77af61 의 기존 결함(k90)이고 6ecd8cb 도 같다. k93 이 본 원인: pi-tui 1.10.0 의 stop() 이 renderRequested 를 지우지 않아 복귀한 start() 의 requestRender() 가 아무것도 하지 않는다(dist/tui.js 719 ~ 734 · 754 ~ 759 · 785 ~ 788). 원인을 pi-tui 코드로 확인하고 src/chat-tui.mjs 의 두 복귀 자리(세션 목록에서 돌아오는 936줄 근처, Ctrl+G 편집기에서 돌아오는 824줄 근처)를 같은 방법으로 고친다. scrollback 을 지우는 전체 다시 그리기는 쓰지 않는다(7.2절). 확인: k93 의 시나리오(`/sessions\r` → Esc → Shift+Tab → Ctrl+C) 출력, 고치기 전 판 · 고친 판. Ctrl+G 복귀도 같은 시나리오로 본다.
2. README export 표(영 512줄 · 한 972줄)의 inspectAgentsMd 는 src/index.mjs 가 export 하지 않아 설치한 패키지에서 import 가 실패한다. 공개할 이유가 코드에 없으면 표에서 지운다.
3. README 한국어 export 표에 summarizeUsage · formatCacheHitRatio 행이 없다(영 519줄에는 있다). 영 · 한 export 표를 src/index.mjs 의 export 목록과 하나씩 대조해 맞춘다.
4. README 설치 크기(영 123줄 · 한 613줄)의 401M · 329M 이 k93 의 실측(macOS /usr/bin/du -sh: 387M · 314M, 실행 파일 stat 329,482,240 B)과 다르다. 같은 SDK 판에서 재는 쪽마다 값이 다른 것이므로 다시 재서 고정한다: tarball 을 빈 폴더에 두 번 따로 설치해 두 번 같은 값이 나오는 기준을 쓰고(예: /usr/bin/du -sh 와 실행 파일의 stat 바이트), README 에 그 명령을 함께 적는다. 같이 README 121 · 611줄의 pi-tui 설명에 src/sessions-tui.mjs(세션 목록 · attach)를 더한다.

끝난 판정: 고친 커밋을 이 브랜치에 더한다(main 은 f77af61 그대로다). npm test 종료 코드 0. [result] 에 네 가지의 판정과 1 의 고치기 전 · 고친 판 출력 핵심 줄, 4 의 두 번 잰 값과 명령, 커밋 해시.

### c10 [assign] from=main to=k92 at=2026-12-17T19:11:42Z

recover 로 이어 갔다(state done, --force). claude --bg --resume f6b366f6-523f-4dec-8d8f-9cc59692c8a1 → session=8d3dc176-7d79-4447-a1ec-d596e23b7335

### c11 [progress] from=k92 to=main at=2026-12-17T19:14:42Z

c9 의 1 고침(커밋 edc495d, restartScreen = start() + renderNow()). 고장 판 /sessions→Esc 뒤 Shift+Tab · Ctrl+C 출력 0 바이트, 고친 판 read-only · 'Press Ctrl+C again to exit' 그려짐, scrollback 머리 줄 1벌. 다음: 2 · 3 README export 표, 4 설치 크기.

### c12 [result] from=k92 to=main at=2026-12-17T19:37:25Z

## 결과(c9 반영)
브랜치 `worktree-k92-p5-remove-classic-tui` 에 커밋 두 개를 더했다: `edc495d`(1번) · `8d79dfd`(2 ~ 4번). 앞 커밋 `6ecd8cb` 는 그대로다. main 은 `f77af61` 그대로다. 실제 API 는 쓰지 않았다(비용 $0).

| c9 항목 | 판정 | 커밋 |
|---|---|---|
| 1. `/sessions` 복귀 뒤 그리기 멈춤 | 고침. pi-tui 코드로 원인을 확인했다 | `edc495d` |
| 2. README export 표의 `inspectAgentsMd` | 영 · 한 표에서 지웠다. `src/index.mjs` 가 export 하지 않고, `doctor` 는 `createEngineRunner(cfg).inspectAgentsMd()` 메서드로 부른다(`bin/claude-peer.mjs` 350줄) | `8d79dfd` |
| 3. 영 · 한 export 표 대조 | 한국어 표에 `summarizeUsage` · `formatCacheHitRatio` 행을 더했다. 표 아래에 나머지 export 를 모듈별 이름 목록으로 적어 영 · 한 모두 `src/index.mjs` 의 64개와 하나씩 맞다 | `8d79dfd` |
| 4. 설치 크기 · pi-tui 설명 | 두 번 같은 값이 나오는 기준(`du -sA`, 겉보기 크기)으로 다시 재서 고쳤다. pi-tui 행에 `src/sessions-tui.mjs` 를 더했다 | `8d79dfd` |

### 1. 원인과 고친 것
- 원인(`node_modules/@earendil-works/pi-tui/dist/tui.js`): `stop()`(719 ~ 734줄)은 `cancelRenderTimer()` 로 예약된 타이머만 지우고 `renderRequested` 는 true 로 남긴다. `requestViewRender()`(754 ~ 759줄)는 `renderRequested` 가 true 이면 아무것도 하지 않는다. 그래서 다시 `start()` 하면 그 끝의 `requestRender()`(652줄 `start` 의 마지막 줄)와 그 뒤의 모든 `requestRender()` 가 그리지 않는다. 글자 키는 `requestImmediateRender()` 를 거쳐 이 값을 보지 않고 그리므로 그때 화면이 돌아온다.
- 고친 것(`src/chat-tui.mjs`): `restartScreen()` 이 `tui.start()` 뒤에 `tui.renderNow()` 를 부른다. `renderNow()` 는 `renderRequested` 를 false 로 되돌리고 바로 그린다. force 없이 부르므로 차등 렌더링이고, scrollback 을 다시 쓰지 않는다(7.2절). 두 복귀 자리(세션 목록에서 돌아올 때, Ctrl+G 편집기에서 돌아올 때)를 이 함수로 바꿨다.
- 확인 방법: job tmp 의 `run2.py`(python `pty.fork`, 120x36, `tui --no-bridge --name frz`, 격리 HOME · 세션 폴더, 지어낸 키)로 `/sessions` Enter → Esc → Shift+Tab → Ctrl+C → `a` 를 보내고, 단계마다 그때까지의 출력을 `@xterm/headless` 로 재생해 화면 아래 줄을 읽었다.

| 단계 | 고치기 전(`6ecd8cb`) | 고친 판(`edc495d`) |
|---|---|---|
| Esc 복귀 직후 | 출력 3397 B. 화면에 `→ /sessions   open the session list …` 자동완성 줄이 남아 있다 | 출력 4252 B. 대화 화면이 다시 그려졌다 |
| Shift+Tab 뒤 | 출력 3397 B(늘지 않음). 상태 줄이 `write` 그대로 | 출력 4405 B. 상태 줄 `read-only` |
| 첫 Ctrl+C 뒤 | 출력 3397 B(늘지 않음) | `Press Ctrl+C again to exit` |
| `a` 뒤 | 출력 4246 B. 이제야 `read-only` 가 그려진다 | 키 안내 줄로 돌아온다 |
| xterm 전체 버퍼의 `claude-peer [frz` 머리 줄 수 | 1 | 1(scrollback 에 다시 쓴 것 없음) |

- Ctrl+G 복귀(`EDITOR=/usr/bin/true`, `draft` 와 Ctrl+G 를 한 chunk 로 보냄)는 고치기 전 판에서도 재현되지 않았다. 고치기 전 · 고친 판 모두 복귀 뒤 Shift+Tab 에 `read-only` 가 그려졌다(1637 → 1790 B). 이유: `spawnSync` 라서 `stop()` · 편집기 · `start()` 가 한 동기 실행 안에서 끝난다. 그래서 예약된 `nextTick` 렌더가 `start()` 뒤에 돌고 `stopped` 를 false 로 본다. throttle 타이머(`renderTimer`)가 걸린 순간에 누르면 `stop()` 이 그 타이머를 지워 같은 상태가 되는 코드이므로 같은 방법으로 고쳤다. 그 순간을 pty 로 맞추지는 못했다.
- `src/sessions-tui.mjs` 는 목록을 열 때마다 새 `TuiAltScreen` 을 만들고 `stop()` 은 끝낼 때 한 번뿐이라(423줄) 같은 고장이 없다.

### 3. export 대조 명령
`node -e "import('./src/index.mjs').then(m=>console.log(Object.keys(m).sort().join('\n')))"` 의 64개와, README 영 · 한 「Library exports」 · 「라이브러리 export」 절의 표 첫 열 · 모듈별 목록의 백틱 이름을 python 으로 대조했다. 고치기 전: 영 · 한 모두 README 에만 있는 것 `inspectAgentsMd`, 표에 없는 export 35개(한국어는 `summarizeUsage` · `formatCacheHitRatio` 를 더해 37개). 고친 뒤: 영 64 · 한 64, README 에만 있는 것 0, 빠진 것 0.

### 4. 두 번 잰 값과 명령(macOS arm64, job tmp 로컬 디스크)
같은 tarball(`npm pack --pack-destination <tmp>`)을 빈 폴더 `i1` · `i2` 에 따로 `npm init -y && npm install <tgz>` 했다. 두 번 모두 `added 110 packages` 였다.

| 명령 | i1 | i2 |
|---|---|---|
| `/usr/bin/du -sAh node_modules`(겉보기 크기) | 365M | 365M |
| `/usr/bin/du -sAk node_modules` | 373762 | 373762 |
| 파일 크기 합(job tmp 의 `sizes.mjs`, `lstat` size 합) | 379,512,098 B, 파일 9,143개 | 379,512,098 B, 파일 9,143개 |
| `/usr/bin/stat -f %z …/claude-agent-sdk-darwin-arm64/claude` | 329,482,240 B | 329,482,240 B |
| `du -sAh`: 실행 파일 패키지 · `@anthropic-ai/sdk` · `zod` · `@anthropic-ai/claude-agent-sdk` · `@modelcontextprotocol` · `pi-tui` | 314M · 22M · 6.1M · 5.2M · 4.5M · 2.5M | 같은 값 |
| `/usr/bin/du -sh node_modules`(디스크 블록) | 387M, 실행 파일 패키지 315M | 387M, 실행 파일 패키지 314M |

`-A` 없는 `du -sh` 는 블록을 세서 두 설치에서 값이 갈렸다. 그래서 README 에는 `du -sAh` 값과 그 명령을 적었다. 앞 커밋의 401M · 329M 은 어느 셈으로 나온 값인지 다시 재현하지 못했다. `npm pack --dry-run`(README 를 고친 뒤 두 번 잼): 파일 24개 · 압축 172.9 kB · 풀면 571.8 kB.

### npm test
고친 판에서 여섯 번 돌렸다. 네 번은 54개 통과, 종료 코드 0. 두 번은 시험 하나씩 실패했고 실패한 시험이 서로 달랐다.
- `test/card-between-turns.test.mjs:258` 「a command and its child that ignore SIGTERM get SIGKILL 5 s later」: `AssertionError: 10829 ms`(시간 상한 초과, 그때 load average 4.8).
- `test/context.test.mjs:116` 「runs no command from the repository config in a folder that is not trusted」: `actual: [ 'ran-fsmonitor' ]`, `expected: [ 'ran-filter', 'ran-fsmonitor' ]`.

두 시험 파일과 시험 대상 코드(`src/card.mjs` · `src/conventions.mjs` · `src/engine.mjs` · `src/config.mjs` · `src/session.mjs`)는 `git diff f77af61` 가 0줄이다. 그래서 이 브랜치가 만든 실패가 아니고 시간 · 환경에 따라 갈리는 기존 시험이라고 본다. 다만 `f77af61` 에서 같은 실패를 재현해 보지는 않았다.

정리: pty · claude-peer 프로세스 0개, `/tmp/cp-k92b.*` 지움.

### 사용자가 실제 터미널에서 더 볼 것
| 명령 | 볼 것 |
|---|---|
| `node bin/claude-peer.mjs tui --no-bridge` → `/sessions` Enter → Esc → Shift+Tab | 복귀 직후 대화 화면이 그려지고 상태 줄이 `read-only` 로 바뀌는지 |
| 같은 화면에서 Claude 답이 스트리밍되는 동안 Ctrl+G, 편집기를 닫음 | 복귀 뒤 바로 그려지는지(pty 로 맞추지 못한 경우) |
