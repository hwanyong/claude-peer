# claude-peer 개선 계획: 헤드리스 · Agent SDK · 새 TUI

작성 · 결정 2026-12-16. 작성 기준은 claude-peer 0.3.0(main `c66a553`), `@anthropic-ai/claude-agent-sdk` 0.3.341, 그 SDK 가 가져오는 Claude Code 엔진 2.1.341 이다. 지금 상태(2026-12-17, main `8d79dfd`, claude-peer 0.4.0, SDK 0.3.349 · 엔진 2.1.349): P0 ~ P5 합침, 0.4.0 을 npm 에 배포했고 태그 `v0.4.0`(`8d79dfd`)을 push 했다. P3a(k81) · P3b(k82) 는 사용자가 실제 터미널 확인을 마쳤다(1절 「진행 상황」 표). 결정은 10절에 있다.

사용자 지시(2026-12-16): Claude API 전용 워커 역할을 유지하면서 헤드리스 모드 · Agent SDK 사용 · TUI 의 완성도를 높인다. Cline 같은 오픈소스 CLI 코딩 에이전트를 벤치마킹해 개선안을 낸다. TUI 는 지금 것을 고치지 않고 처음부터 다시 만든다.

## 1. 요약

| 묶음 | 항목 | 벤치마킹 근거 |
|---|---|---|
| 엔진 | E1 세션마다 오래 사는 `query()` 와 입력 전달 세 가지(steer · queue · 중단 후 교체) | Pi `steer` · `follow_up`, Codex `turn/steer`, OpenCode `delivery` |
| 엔진 | E2 Bash 도구의 비대화형 env | Gemini CLI · Crush · Codex 의 셸 env |
| 엔진 | E3 묻기 권한 모드와 거부 사유 반환(`canUseTool`) | OpenCode `PERMISSION_REJECTED_FEEDBACK`, Cline TTY 거부, Codex 승인 목록 |
| 헤드리스 | H1 이벤트 스키마를 모듈 하나에 정의, `ask --output-format stream-json` | Codex `exec --json`, Gemini `-o stream-json`, Pi `--mode json` |
| 헤드리스 | H2 종료 이유 · 종료 코드 표 | Cline `finishReason`, Gemini 종료 코드, Pi `agent_settled` |
| 헤드리스 | H3 card 세션에 세션 소켓(attach · steer) | Claude Code agent view, OpenCode · Crush 서버 |
| 헤드리스 | H4 usage 에 캐시 적중률 · 컨텍스트 사용량 | Pi `get_session_stats`, Codex `thread/tokenUsage/updated` |
| TUI | T1 ~ T4 새 TUI(7절) | Codex · Claude Code · Pi · Gemini CLI |

진짜 작업이 아닌 것:

| 항목 | 처리 |
|---|---|
| Gemini 조사의 틀린 주장 | 4절에서 정정했다 |
| 조사용 소스 clone 9개(`du -sh` 합 약 1.8 GB) | job 임시 폴더에 있다. 이 계획이 확정되면 지운다 |
| 옛 TUI(`src/tui.mjs` 325줄 · `test/tui-session.test.mjs` 466줄) | P5(k92)에서 `src/tui.mjs` 와 시험 파일의 옛 TUI 묶음(`5) TUI state & renderer`, 시험 5개)을 지웠다. 시험 파일의 나머지 묶음 세 개(모델 단가 · SessionHost IPC · serve 등록, 시험 15개)는 옛 TUI 를 보지 않아 남겼다 |

### 진행 상황

2026-12-17 main `8d79dfd` 기준(`git log --oneline` · 칸반 카드 대조):

| 단계 | 상태 | 카드 · 커밋(main) |
|---|---|---|
| P0 | 완료 | k71(`535bd75` · `3a0706d` · `6b04821`, 3절 측정 · E2 9개 범위), k72(`d2bf34a` · `6c8d135` · `02f2de2`, T0 시제품 · 7.10절) |
| P1 | 완료 | k75(`a1d5acb`, SDK 0.3.349 고정 · E2), k76(`79d5d64` · `0675c17`, E1), k77(`59c4904`, E3 · H2) |
| P2 | 완료 | k78(`e6b6efe`, H1), k79(`4983d78` · `42701f7`, H3 · k87 검토 결함 수정), k80(`07c5365` · `d776a3b`, H4), k85(`ea385cf`, k84 검토 결함 수정) |
| P3 | 완료 | P3a 합침: k81(`386f8d0` · `d23bf96` · `67f3deb` · `9403ddf` · `8142908`, 새 TUI 대화 화면 · k86 결함 수정 · `session.context`) · 사용자 터미널 확인 완료(2026-12-17) · P3b 합침(main `7c267b5`, k82 새 TUI 슬래시 명령 · 히스토리 · 외부 편집기 · 자동완성 · k89 검토 결함 수정) |
| P4 | 완료 | P4 합침(main `f77af61`): k90(`3bfb6a3`, 세션 목록 · peek · attach · `/sessions`) · k91 검토 결함 수정(`f77af61`) |
| P5 | 완료 | P5 합침(main `8d79dfd`, 0.4.0 npm 배포 · 태그 `v0.4.0`): k92(`6ecd8cb` 옛 TUI · `--classic` 지움 · README · 0.4.0, `edc495d` `/sessions` · Ctrl+G 복귀 뒤 그리기 멈춤 수정, `8d79dfd` README export 목록 · 설치 크기) · k93 검토(배포를 막는 결함 0건, 고칠 것 네 가지를 k92 가 고쳤다) |

## 2. 유지할 역할

| 역할 | 지금 구현 | 바꾸지 않는 것 |
|---|---|---|
| peer-bridge 워커 | `serve` 가 peer-bridge 브로커 UDS 에 `custom:<name>` 으로 등록한다. 기본 읽기 전용, `--accept-from` 의 발신자만 쓰기 도구를 받는다 | 등록 방식, 읽기 전용 기본값 |
| uk 카드 실행기 | uk 의 `lib/executors/claude-peer.mjs` 가 `card` 로 띄우고 `cards --json --all` 로 상태를 읽고 `stop` 으로 멈춘다 | 인자 · 종료 코드 · `cards --json` 필드(필드는 더하기만 한다) |
| 세션마다 모델 · effort | `--model` · `--effort`, TUI 설정 | - |
| 이어 가기 | `card --resume <id>` 가 `resume` + `forkSession: true` + 새 `sessionId` 로 부른다(`src/card.mjs:686`) | uk recover 계약 |
| 격리 | `CLAUDE_CONFIG_DIR` 은 `~/.claude-peer/claude-config`, API 키는 자식 env 의 `ANTHROPIC_API_KEY` 로만, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, `PARENT_SESSION_ENV` 20개 제거, 경로 검사 hook | 전부 |

## 3. 지금 상태(2026-12-16 실측)

| 항목 | 값 | 확인 방법 |
|---|---|---|
| 패키지 | 파일 16개, 압축 90.7 kB, 풀면 295.3 kB, `dependencies` 2개 | `npm pack --dry-run` |
| SDK 사용 | task 하나가 문자열 prompt 의 `query()` 한 번이다. `Query` 의 `streamInput` · `interrupt()` · `setModel()` · `getContextUsage()` · `rewindFiles()` 와 옵션 `canUseTool` · `sandbox` · `outputFormat` · `enableFileCheckpointing` 을 쓰지 않는다 | `src/engine.mjs` · `sdk.d.ts` 를 읽었다 |
| SDK 판 | 측정 당시 설치 0.3.341, npm 최신 0.3.349. 뒤에 바뀜(k75, `a1d5acb`): `package.json` 에 `@anthropic-ai/claude-agent-sdk` 0.3.349(엔진 2.1.349) 고정 | `npm view @anthropic-ai/claude-agent-sdk version`, `package.json` |
| 헤드리스 출력 | `ask --json` 은 끝난 뒤 JSON 객체 하나(`text` · `isError` · `usage` · `costUsd` · `sessionId` · `transcriptPath` 등)를 낸다. 진행 이벤트 출력과 stdin 입력 스트림이 없다 | `bin/claude-peer.mjs` `runAsk` |
| serve 의 메시지 처리 | 모든 peer 메시지를 `_workQueue` 하나로 차례대로 처리한다(`src/bridge.mjs:505`). 작업 중에 온 메시지는 thread 가 달라도 앞 작업이 끝날 때까지 기다린다 | 코드를 읽었다 |
| card | 세션 소켓이 없어 attach 할 수 없다. 코멘트는 턴 사이의 `--between-turns` 로만 받는다. `exitReason` 은 `finished` · `idle_timeout` · `budget` · `turns` · `stopped` · `error` 6가지 | `src/card.mjs` |
| Bash 도구 env | 비대화형 변수(`GIT_TERMINAL_PROMPT` · `PAGER` 등)가 0개다. API 키는 scrub 으로 빠진다 | `git grep` |
| 옛 TUI | `node:readline` 과 ANSI 문자열. alternate screen(`?1049`)을 쓰고, 그릴 때마다 항목 전체를 다시 줄바꿈해 화면 전체를 쓴다(`renderTuiFrame`). 폭을 `String.length` 로 재서(`src/tui.mjs:20` `fit`) 2칸을 차지하는 한글 한 글자를 1칸으로 센다. 세션 소켓 RPC 4개 · 이벤트 8종 | 코드를 읽었다 |
| SDK 0.3.349 변경 | 실행 파일 2.1.349. E1 · E3 이 쓸 `streamInput` · `interrupt()` · `priority` · `setModel()` · `getContextUsage()` · `canUseTool` 의 시그니처는 같다. 동작 변경 네 가지: prompt 스트림 · `streamInput()` 에 control 메시지를 넣으면 `TypeError` 로 query 가 끝난다(0.3.346). 턴 시작과 겹친 `setModel()` 이 한 턴 동안 무시되던 것을 고쳤다(0.3.345). 인라인 `settings` 를 주고 `pathToClaudeCodeExecutable` 을 주면서 `settingsDelivery` 를 비우면 프로세스마다 `DeprecationWarning` 이 1번 나간다(0.3.345, 기본값은 뒤 판에서 `'initialize'` 로 바뀐다). `$` 등이 든 Bash 명령을 `canUseTool` 로 보내는 breaking change(0.3.347)는 `allowedTools` 에 `Bash` 가 있으면 걸리지 않았다(`echo "home=$HOME" \| wc -c` 가 0.3.341 · 0.3.349 모두 실행됐다) | 두 판의 `sdk.d.ts` diff(519줄), GitHub `anthropics/claude-agent-sdk-typescript` 의 `CHANGELOG.md` 0.3.342 ~ 0.3.349(0.3.342 ~ 0.3.344 는 「parity」 한 줄뿐), `claude --version` |
| `priority` 를 0.3.349 로 | `next` steer, `later` queue, `now` replace. 0.3.341 과 같다(값마다 1번, `later` · `now` 는 1번 더) | `node docs/04-steer-probe.mjs <0.3.349 설치 폴더> next`(`later` · `now`) |
| `Options.env` 의 비대화형 변수 12개(6절 E2) | `buildEngineEnv` 의 `extra` 로 넣고 `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 에서 Bash 자식에 10개가 보였다. `GIT_ASKPASS` · `SSH_ASKPASS` 는 값이 `''` 이든 `/usr/bin/false` 이든 보이지 않았다(scrub 을 끄면 `''` 로 보였다). `GIT_EDITOR` 는 넣지 않아도 `true` 이고 `false` 를 넣어도 `true` 였다(Claude Code 가 덮는다). 넣지 않은 판에서는 `GIT_EDITOR` 를 뺀 11개가 없었다 | Bash 에서 이름마다 `env \| grep -q "^$n="`, 이름만 출력. SDK 0.3.341 · 0.3.349 |
| Bash 시간 제한 | 기본 120,000 ms. 넘으면 명령을 멈추지 않고 백그라운드로 옮기고, 모델은 「Command did not complete within its 120s timeout and was moved to the background (ID: …). Output is being written to: … If it is still running after 30m in the background, it will be stopped」를 받는다. `BASH_DEFAULT_TIMEOUT_MS=5000` 이면 5초에 옮겼다. 모델이 `timeout` 600000 을 주면 `BASH_MAX_TIMEOUT_MS=8000` 만으로는 줄지 않았고(30초 명령이 끝까지 돌았다) `BASH_DEFAULT_TIMEOUT_MS=3000` 과 함께 주면 8초에 옮겼다. 문자열 prompt 의 query 도 옮긴 명령이 끝나면 result 를 하나 더 내고 그때 끝났다(124초 · 202초에 result 2개). `runEngineQuery` 는 마지막 result 를 돌려주므로 앞의 답이 뒤의 알림 턴 답으로 바뀐다 | Bash `python3 -c "import time; time.sleep(200)"`, 0.3.341 · 0.3.349 같음 |
| Bash 출력 한도 | 기본 30,000자. `seq 1 6200`(29,893 B)은 그대로, `seq 1 6300`(30,393 B)은 `<persisted-output>` 「Output too large (29.7KB). Full output saved to: <CLAUDE_CONFIG_DIR>/projects/<cwd>/<세션 id>/tool-results/<id>.txt」와 「Preview (first 2KB)」(tool_result 약 2,340자)가 됐다. `BASH_MAX_OUTPUT_LENGTH=2000` 이면 `seq 1 5000`(23.3KB)도 같은 형식이 됐다 | `seq 1 N`, 0.3.341 · 0.3.349 같음 |
| 자격 증명 없는 원격의 git | 변수를 넣지 않은 지금 엔진에서도 기다리지 않았다. 닫힌 포트 원격(`http://127.0.0.1:9/repo.git`)의 `git push` 는 「Failed to connect」, 401 을 내는 로컬 http 원격의 `git fetch` · `git push` 는 「fatal: could not read Username for 'http://127.0.0.1:18471': Device not configured」로 50 ms 안에 끝났다. 12개를 넣은 판은 문구가 「terminal prompts disabled」로 바뀌고 시간은 같았다. 메시지 없는 `git commit` 은 두 판 모두 「Aborting commit due to empty commit message.」(편집기를 열지 않음). Bash 명령에는 제어 터미널이 없고(`tty` 가 「not a tty」) stdin 이 EOF 다(`cat` 이 바로 끝남, `read` 종료 코드 1, `python3 -c "print(input())"` 는 `EOFError`). 측정 스크립트를 `script -q /dev/null` 의 pty 에서 띄워도 같았다 | 임시 bare 저장소, 401 을 내는 node http 서버, SDK 0.3.341 |
| SDK `sandbox`(macOS) | `{ enabled: true }` 만으로 추가 권한 · 설치 없이 켜졌다. 작업 폴더 쓰기는 됐고, 밖(임시 폴더 · 임시 HOME)은 「(eval):1: operation not permitted: <경로>」(종료 코드 1), `curl https://example.com` 은 「curl: (56) CONNECT tunnel failed, response 403」과 `<sandbox_violations> deny network-outbound example.com:443 (user denied)` 를 받았다. Bash 호출 하나(curl 제외)가 14 ~ 34 ms 에서 124 ~ 172 ms 로 늘었다. `autoAllowBashIfSandboxed` · `failIfUnavailable` 을 더해도 결과가 같았다 | 끈 판(`enabled: false`)은 세 곳 모두 쓰고 curl 200. 0.3.341 · 0.3.349 같음 |
| 오래 사는 `query()` | prompt 가 `AsyncIterable` 인 query 의 `claude` 자식 RSS: 첫 턴 직후 182 MB, idle 1분 148 MB, idle 5분 153 MB. 5분 idle 뒤 같은 query 의 다음 턴 첫 바이트 655 ms. 입력을 닫으면 자식 프로세스가 없어졌다. 같은 세션 `resume` 3번의 첫 바이트 957 · 971 · 868 ms, 새 세션 2번 850 · 1,134 ms | `ps -axo pid,ppid,rss` 로 자손 RSS 합, 첫 바이트는 `includePartialMessages` 의 첫 `content_block_delta` 까지. SDK 0.3.341 |
| `canUseTool`(6절 E3) | `tools` `[Read, Write, Bash]` · `allowedTools` `[Read]` · `permissionMode: 'default'` · scrub 켬에서 Write 호출마다 불렸다. `suggestions` 는 `[{"type":"setMode","mode":"acceptEdits","destination":"session"}]` 하나였다(도구 하나의 허용 규칙이 아니라 세션 전체의 모드 변경이다). `deny` 의 `message` 가 tool_result(`is_error: true`) 문구 그대로 모델에 갔고 result 의 `permission_denials` 에 들어갔다. callback 이 없으면 「Claude requested permissions to write to <경로>, but you haven't granted it yet.」. `allowedTools` 의 이름(Read)마다 SDK 가 `[CLAUDE_SDK_CAN_USE_TOOL_SHADOWED]` 경고를 stderr 에 냈다 | `deny` · `allow` · callback 없음 세 판, 0.3.341. `deny` 는 0.3.349 도 같음 |

첫 요청의 입력 토큰(`input_tokens` + `cache_creation_input_tokens` + `cache_read_input_tokens`, haiku, 「OK」 한 번, `claude-peer ask --json`):

| 조건 | 입력 토큰 |
|---|---|
| `--read-only --no-context`(Read · Glob · Grep · Skill + `peer_send`) | 5,444 |
| `--no-context`(Write · Edit · Bash 추가) | 7,221 |
| `--context`(`~/.claude` 의 CLAUDE.md · rules · skills, 쓰기 도구 포함) | 39,909 |

쓰기 도구 3개가 1,777 토큰, 규약 문맥이 32,688 토큰이다. 시작 비용의 대부분은 도구 목록이 아니라 규약 문맥이다.

위 표의 「SDK 0.3.349 변경」부터 「`canUseTool`」까지 아홉 줄은 2026-12-16 카드 k71 이 쟀다. 조건: SDK 0.3.341(실행 파일 2.1.341)과 0.3.349(2.1.349)를 job 임시 폴더에 설치, 모델 `claude-haiku-5-5`, 임시 `HOME` · `CLAUDE_CONFIG_DIR`, env 는 `src/engine.mjs` 의 `buildEngineEnv`(scrub 켬), `settingSources: []`. 측정 스크립트는 저장소 밖에 두었다(`docs/04-steer-probe.mjs` 만 저장소에 있다). 측정 실행의 `total_cost_usd` 합은 약 $0.04 다.

## 4. Gemini 조사 대조

| 주장 | 확인 결과 | 근거 |
|---|---|---|
| claude-peer 파일 16개 · 90.7 kB | 맞다 | `npm pack --dry-run` |
| 의존성 `@anthropic-ai/claude-agent-sdk` · `zod` | 맞다 | `package.json` |
| `PARENT_SESSION_ENV` 19개 | 틀리다. 20개 | `src/child-env.mjs` 를 import 해 배열 길이를 셌다 |
| serve 기본 읽기 전용 · `--accept-from` · USD 한도 | 맞다 | `claude-peer --help` |
| NDJSON · RPC · UNIX socket · HTTP 로 구동 | 일부 틀리다. HTTP 는 없다. peer-bridge 브로커 연결과 세션 소켓 둘 다 UDS 위의 JSON 줄이다 | `src/bridge.mjs` · `src/session.mjs` |
| 개선안 「`uk recover --fork --model --effort`」 | claude-peer 쪽은 이미 있다. `card --resume` 이 fork 하고 `--model` · `--effort` 를 함께 받는다. 남은 것은 uk 쪽 인자다 | `src/card.mjs:686`, help |
| Pi 패키지 `@earendil-works/pi-coding-agent` | 맞다. 1.10.0(2026-12-11) | `npm view` |
| 시작 토큰 Claude Code 약 17.5k · Pi 약 2.3k | Pi 는 맞다. Upstash 표(2026-12-14 수정판)는 Claude Code 17,639 · OpenCode 7,240 · fx 6,102 · Pi 2,382 이다. 「17.5k」는 이 표와 맞지 않는다. 표에 센 방법이 적혀 있지 않다 | https://upstash.com/blog/claude-code-vs-opencode-vs-pi-vs-fx |
| Pi 도구 4개 | 같은 표는 5개 | 위와 같음 |
| Cline 「auto sandbox」 | 틀리다. `--data-dir` · `CLINE_SANDBOX=1` 은 상태 폴더 격리이고 OS 샌드박스는 없다 | cline `apps/cli/src/utils/helpers.ts:571-600` |
| Cline 패키지 | npm `cline` 3.0.77. `@cline/cli` 는 실험용 0.0.13 이다 | `npm view` |
| OpenCode 설정 격리 `XDG_CONFIG_HOME` | 다르다. `OPENCODE_CONFIG_DIR` · `OPENCODE_CONFIG_CONTENT` · `OPENCODE_DISABLE_PROJECT_CONFIG` | opencode `packages/cli/src/server-process.ts:124` |
| Crush UNIX socket 서버 | 맞다. `crush server --host unix://`(HTTP + SSE) | crush `internal/cmd/server.go` |
| Goose `CLAUDE_THINKING_TYPE` | 확인하지 못했다. 소스의 effort 변수는 `GOOSE_THINKING_EFFORT` 다 | goose `crates/goose` |
| Kilo Code CLI 는 OpenCode fork | 맞다 | kilocode `cli.md:379` |
| OpenHands CLI 중단 | 확인하지 않았다 | - |

## 5. 벤치마킹 결과

조사한 판: Codex CLI 0.178.0 · Pi 1.10.0 · OpenCode 2.5.1 · Gemini CLI 0.74.0 · Goose 1.63.0 · Cline 3.0.77 · Crush 1.0.0 · Kilo Code CLI 7.9.0 · Aider 0.86.2. 각 저장소의 2026-12-10 ~ 16 커밋과 공식 문서를 읽었다. 아래 표는 claude-peer 에 쓸 기능만 옮겼다.

| 기능 | Codex | Pi | OpenCode | Gemini CLI | claude-peer 0.3.0 |
|---|---|---|---|---|---|
| 한 번 실행의 출력 | `exec --json`(JSONL) | `--mode json` | `run --format json` | `-o stream-json` | `ask --json`(끝에 객체 하나) |
| 상주 모드 | `app-server` stdio · unix · ws JSON-RPC | `--mode rpc`(stdin JSONL) | `serve`(HTTP + SSE) · `acp` | `--acp` | `serve`(peer-bridge) · 세션 소켓 |
| 실행 중 입력 | `turn/steer{expectedTurnId}` | `steer` · `follow_up` | `delivery: "steer"` · `"queue"` | 앞 프롬프트를 abort 하고 교체 | 없다. serve 는 차례대로 |
| 헤드리스 승인 요청 | 거부, 종료 코드 1 | 승인 기능이 없다 | 거부하고 사유 문구를 모델에 돌려줌 | `ask_user` 를 deny 로 | `tools` 목록으로 미리 제한 |
| 셸 시간 제한 | 10,000ms(종료 코드 124) | 없다 | 2분 뒤 백그라운드 | 무출력 300초 | 120,000 ms 뒤 백그라운드로 옮기고 30분 뒤 멈춤. `BASH_DEFAULT_TIMEOUT_MS` 를 따른다(3절) |
| 셸 출력 한도 | `truncation_policy` | 2,000줄 · 50KB, 전문은 임시 파일 | 2,000줄 · 50 KiB | 40,000자, 전문은 파일 | 30,000자. 넘으면 전문은 파일, 모델에는 앞 2KB(3절). `BASH_MAX_OUTPUT_LENGTH` 를 따른다 |
| 비대화형 셸 env | 고정 10개 | 없다 | 없다 | 13개 + git config | 0개. `GIT_EDITOR=true` 는 Claude Code 가 넣는다. Bash 명령에 tty 가 없고 stdin 이 EOF 다(3절) |
| 세션 ID 지정 · fork | `exec fork <id>` | `--session-id` · `--fork` | `-s` · fork API | `--session-id` | card 가 `sessionId` 로 지정, `--resume` 이 fork |
| TUI 렌더링 | ratatui, `tui.alternate_screen = auto`, inline 이면 끝난 항목을 scrollback 에 쓴다 | pi-tui, main screen · alternate screen 두 방식 | OpenTUI, alternate screen | Ink fork, 기본 inline | readline, alternate screen, 매번 전체 |

Agent SDK 의 입력 `priority` 를 2026-12-16 에 실측했다(SDK 0.3.341, haiku, 값마다 2번, 두 번 모두 같은 결과). 0.3.349 에서 값마다 다시 재 같은 결과를 얻었다(3절). 첫 `Read` 도구 호출을 받은 순간 「최종 답 끝에 STEERED 를 붙여라」를 입력 스트림에 넣었다. 스크립트는 `docs/04-steer-probe.mjs` 이고, 마지막 줄에 `verdict: steer|queue|replace|unknown` 을 낸다.

| `priority` | 결과 | 다른 도구의 같은 기능 |
|---|---|---|
| 지정 안 함 · `'next'` | result 1개, 답에 STEERED 가 있다. 진행 중 턴의 다음 모델 호출에 반영됐다 | Pi `steer`, OpenCode `delivery: "steer"` |
| `'later'` | result 2개. 첫 답에는 없고 둘째 답에만 있다. 턴이 끝난 뒤 실행됐다 | Pi `follow_up`, OpenCode `delivery: "queue"` |
| `'now'` | 진행 중 턴이 빈 답으로 끝나고 새 턴이 처음부터 다시 돌았다 | Gemini ACP 의 교체 |

## 6. 개선 항목

### E1 세션마다 오래 사는 `query()` 와 입력 전달 세 가지

- 문제: task 하나가 `query()` 한 번이라 진행 중인 턴에 입력을 넣을 수 없다. serve 는 같은 thread 의 후속 메시지도, 다른 thread 의 메시지도 앞 작업이 끝날 때까지 기다린다. TUI 는 작업 중에 입력을 받지 못한다.
- 해결: 세션(TUI 세션 · serve 의 thread · card)마다 `AsyncIterable<SDKUserMessage>` 를 prompt 로 둔 `query()` 하나를 유지한다. 입력 전달은 세 가지로 정한다: steer 는 `priority: 'next'`, queue 는 `'later'`, 중단 후 교체는 `'now'`. 중단만 할 때는 `interrupt()` 를 부른다. 세션이 idle 로 정한 시간을 넘기면 `query()` 를 닫고, 다음 입력에서 지금처럼 thread 파일의 SDK 세션 id 로 `resume` 한다. serve 는 thread 마다 `query()` 를 두어, 같은 thread 의 후속 메시지는 steer 로 넣고 다른 thread 는 따로 돈다(동시 실행 수 상한을 둔다).
- 결과: TUI 의 작업 중 입력, serve 의 후속 메시지, card 코멘트가 모두 진행 중인 턴에 반영된다.
- 구현: k76(`79d5d64` · `0675c17`). 계획과 다르게 정한 것: Claude Code 가 `maxBudgetUsd` 를 query 전체로 세므로 작업당 예산 상한이 있으면(serve · tui 기본 `--max-budget-usd 0.50`) 턴을 시작하는 작업마다 query 를 `resume` 으로 새로 연다(진행 중 턴의 steer · queue · replace 는 그대로 들어감; `--query-idle` 기본 300초, `--max-queries` 기본 4). `steer` 는 설정(`readOnly` · 모델 · 한도 등)이 같은 진행 중 query 에만 넣고 다르면 앞 턴이 끝난 뒤 새 query 로 연다(`replace` 는 중단 뒤 새 query). card 의 `--between-turns` 는 지금처럼 턴 사이에만 돌리고, 백그라운드 명령 알림 턴은 serve 는 원 발신자에게 같은 `thread_id` 로, ask 는 이어 출력(`--json` 은 `background` 배열), attach · tui 는 `origin: "background"` 턴으로 처리한다(k76 c5 · c9).

### E2 Bash 도구의 비대화형 env

- 문제: Bash 도구의 명령에는 제어 터미널이 없고 stdin 이 EOF 라서, 터미널 프롬프트(git 자격 증명 · ssh 암호 · `read`)는 지금도 기다리지 않고 바로 실패한다(3절 「자격 증명 없는 원격의 git」: 50 ms 안에 「could not read Username …: Device not configured」). 남은 것은 두 가지다. 오류 문구가 원인(대화형 프롬프트를 막았다는 것)을 말하지 않는다. tty 밖의 프롬프트(Git Credential Manager 의 GUI 창 등)는 tty 가 없어도 뜰 수 있는데 이 Mac 에 GCM 이 없어 재지 않았다. `buildEngineEnv`(`src/engine.mjs:268`)는 그런 변수를 하나도 넣지 않는다.
- 해결: `buildEngineEnv` 에 3절에서 Bash 자식에 그 값으로 보인 9개를 넣는다: `GIT_TERMINAL_PROMPT=0` · `GH_PROMPT_DISABLED=1` · `GCM_INTERACTIVE=never` · `PAGER=cat` · `GIT_PAGER=cat` · `GH_PAGER=cat` · `EDITOR=false` · `VISUAL=false` · `DEBIAN_FRONTEND=noninteractive`. 시간 제한은 엔진의 `BASH_DEFAULT_TIMEOUT_MS` · `BASH_MAX_TIMEOUT_MS` 를 따른다(3절 「Bash 시간 제한」: 기본 120,000 ms 뒤 백그라운드로 옮긴다).
- 넣지 않는 것: `GIT_ASKPASS=` · `SSH_ASKPASS=` 는 `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 이 값과 관계없이 지워 Bash 자식에 보이지 않았다. `GIT_EDITOR=false` 는 Claude Code 가 `true` 로 덮어 값이 바뀌지 않았다(메시지 없는 `git commit` 은 이미 「Aborting commit due to empty commit message.」로 끝난다). 셋 다 효과가 없는 값이라 넣지 않는다.
- 결과: git 자격 증명 오류가 「terminal prompts disabled」로 원인을 말하고, GCM 이 있는 Mac 에서 GUI 창을 띄우지 않는다.
- 결정: 2026-12-16 카드 k71 의 질문(c4)에 메인 세션이 이 범위(9개)로 답했다(c5).
- 구현: k75(`a1d5acb`). 9개 변수를 `buildEngineEnv` 에 넣고 SDK `0.3.349` 고정과 `settingsDelivery: 'initialize'` 를 함께 적용했다. 계획에 없던 우선순위 규칙: `base`(사용자 env · card `--env-json` 포함) < 비대화형 9개 < `extra` < 키 · `CLAUDE_CONFIG_DIR` · `SCRUB` 순으로 덮어 사용자 `EDITOR` · `PAGER` 등이 9개를 가리지 않게 했다(k75 c4).

### E3 묻기 권한 모드와 거부 사유

- 문제: 지금 권한은 두 가지(읽기 전용 · 쓰기)이고 `tools` 목록으로만 정한다. TUI 에서 쓰기 도구를 한 번씩 승인할 방법이 없다.
- 해결: TUI 에 세 번째 모드 「묻기」를 둔다. 쓰기 도구를 `tools` 에 넣고 `allowedTools` 에서는 빼서, 요청이 `canUseTool` 로 오게 한다. TUI 는 승인 대화를 띄우고(7.6절), 헤드리스(serve · card · ask)는 묻기 모드를 쓰지 않는다. 경로 검사 hook 이 거부한 것은 거부 사유를 모델에 돌려주고, 거부 수를 result 에 적는다.
- 결과: TUI 사용자가 쓰기를 한 번씩 허용할 수 있고, 헤드리스는 지금처럼 기다리지 않는다.
- 구현: k77(`59c4904`, `docs/executor-contract.md` 3 · 4절). 계획과 다르게 정한 것: 「이 세션에서 같은 요청 허용」(`allow_session`)은 `canUseTool` 의 `suggestions` 를 돌려주지 않고, 스레드마다 `(도구 이름, 대상)` 정확 일치 목록으로 `canUseTool` 안에서 판정한다(3절 `canUseTool` 행이 그 이유다: `suggestions` 가 세션 전체 모드 변경 `setMode acceptEdits` 하나였고, `addRules` 도 형식 불일치 · glob 패턴 문제가 있었다). 목록은 query 를 닫고 `resume` 해도 유지하고, 프로세스 종료 · 새 SDK 세션 시작 때 비운다. 묻기 모드 query 에서는 `allowedTools` 를 `[]` 로 두고 읽기 전용 도구 · MCP 도구(`peer_send`)를 콜백이 바로 허용해 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 경고를 없앴다. 경로 검사 hook 의 거부 사유는 이미 모델에 가고 있어 이번에 더한 것은 턴별 거부 수(`denials`)와 `session.permission` · `permission.request` / `permission.resolved` 다(k77 c4).

### H1 이벤트 스키마 한 곳과 `ask --output-format stream-json`

- 문제: 세션 소켓 이벤트(`turn.start` · `text.delta` · `tool.start` · `tool.end` · `turn.end` · `peer.inbound` · `peer.rejected` · `config.updated`)의 모양이 `src/engine-runner.mjs` 와 `src/tui.mjs` 에 나뉘어 있다. `ask` 는 진행을 내지 않는다.
- 해결: 이벤트 이름 · 필드를 모듈 하나(`src/events.mjs`)에 정의하고, 세션 소켓 · card 소켓(H3) · `ask --output-format stream-json` 이 같은 정의를 쓴다. 마지막 줄은 `result` 이벤트(`finish_reason` · `usage` · `cost_usd` · `session_id`)다. 이벤트에 `protocol` 판 번호를 둔다. SDK 메시지를 그대로 내보내지 않는다: SDK 판마다 모양이 바뀌고, TUI 가 이미 읽는 이벤트와 두 벌이 된다.
- 결과: TUI 와 헤드리스 호출자가 같은 이벤트를 읽는다. `ask --json` 은 그대로 둔다.
- 구현: k78(`e6b6efe`) · k85(`ea385cf`, k84 검토 결함 수정), `docs/executor-contract.md` 6 · 7절. `src/events.mjs`(`SESSION_PROTOCOL` 2 · `SESSION_EVENT_METHOD` `'session.event'` · `EVENTS` 15종 · `EVENT_FIELDS` · `TURN_EVENTS` · `makeEvent` · `resultEvent`)와 `ask --output-format text|json|stream-json` 을 구현했다. 계획과 다르게 정한 것: `stream-json` 은 `TURN_EVENTS` 만 내고(`query.*` · `config.updated` · `peer.*` 제외) `turn.end` 마다 `result` 를 내며, API 키 없음(1) · 사용법 오류(2) · 두 번째 신호(130)는 `result` 없이 끝난다(k78 c3). k85 에서 파이프 출력 잘림(`exitAfterFlush`), `result` 의 `ts`, `EVENT_FIELDS` 동결 · `Object.hasOwn` 검사, 백그라운드 대기 · 알림 턴 중 첫 신호(SIGINT · SIGTERM) 즉시 종료(130 · `origin: "background"` `result`)를 고쳤다(k85 c4).

### H2 종료 이유 · 종료 코드 표

- 문제: card 는 `exitReason` 6가지를 상태 파일에 적지만 `ask` 의 종료 코드는 성공 · 실패 두 가지다.
- 해결: `finish_reason` 을 card 의 `exitReason` 과 같은 값으로 두고 `ask` 에 `interrupted` · `denied` 를 더한다. `ask` 의 종료 코드를 이유별로 나눈다. 값은 P1 에서 정해 `docs/executor-contract.md` 에 적는다.
- 결과: 호출자가 stderr 를 읽지 않고 종료 코드로 원인을 가른다.
- 구현: k77(`59c4904`, `docs/executor-contract.md` 1 · 2절). `finishReason`(`src/engine-runner.mjs`) 한 곳에서 7가지(`finished` · `denied` · `budget` · `turns` · `interrupted` · `rate_limited` · `error`)를 정하고 card 의 `finalState` 도 같은 함수를 쓴다(card 는 `denied` → `done`/`finished`, `interrupted` → `failed`/`error` 로 바꿔 기존 계약을 유지한다). `ask` 종료 코드는 `finished` 0 · `error` 1 · 사용법 2 · `budget` 3 · `turns` 4 · `rate_limited` 5 · `denied` 6 · `interrupted` 130 이다. 계획과 다르게 정한 것: `finish_reason` 에 `rate_limited` 를 더했고(card `exitReason` 과 같은 낱말), 턴 한도는 `max_turns` 가 아니라 `turns` 로 맞췄다(k77 c4; 백그라운드 대기 · 알림 턴 중 첫 신호의 130 처리는 k85 `ea385cf` 에서 보완).

### H3 card 세션에 세션 소켓

- 문제: card 는 세션 소켓이 없어 attach 할 수 없고, 진행을 보려면 transcript 파일을 읽어야 한다.
- 해결: card worker 가 serve · tui 처럼 `SessionHost` 를 띄운다. 새 TUI 의 세션 목록(T3)이 card 를 보이고 attach · steer 한다. card 코멘트는 지금처럼 `--between-turns` 로도 받는다.
- 결과: card 세션을 TUI 에서 보고, 작업 중에 지시를 넣는다.
- 구현: k79(`4983d78` · `42701f7` k87 검토 결함 수정, `docs/executor-contract.md` 8절). 카드 worker 가 `SessionHost` 를 열고 상태 파일에 `sockPath` 를 적는다(종료 · `stop` SIGKILL 정리 시 `null`, 소켓 열기 실패 시 키 생략, `cards --json` 기존 22개 필드는 변경 없음). 계획에 없던 세부 동작: 진행 중 턴이 받지 않은 steer 는 `openEngineQuery` 의 `recallLateSteers`(`interrupt({ cancelQueued: true })`)로 거둬들여(`delivered: "recalled"`) 카드 대기열 맨 앞으로 돌려 다음 작업으로 실행한다. 대기열 · 거둬들인 steer 는 다음 작업 시작 전에 남은 `maxTurns` · `maxBudgetUsd` 를 검사해 한도를 넘으면 `card session <shortId> is blocked: <turns|budget>`(-32000) 오류로, 종료가 정해지면 `ended`(-32000) 오류로 끝낸다. `session.replace`(-32602) · `session.configure`(-32601)는 거절한다(k79 c3 · c6).

### H4 usage 보고

- 문제: `cards --json` 은 비용만 낸다. 캐시 적중 여부와 컨텍스트 사용량을 볼 수 없다.
- 해결: card 상태 파일과 `cards --json` 에 누계 `input_tokens` · `output_tokens` · `cache_read_input_tokens` · `cache_creation_input_tokens` 와 `cache_hit_ratio` 를 더한다. TUI 상태 줄은 `getContextUsage({ detail: 'summary' })` 로 컨텍스트 사용률을 보인다. uk 카드에 이 값을 적는 것은 uhd-kanban 변경이라 이 계획에 넣지 않는다.
- 결과: 카드마다 캐시 적중률을 수로 본다.
- 구현: k80(`07c5365` · `d776a3b`, `docs/executor-contract.md` 5절). 공통 함수 `summarizeUsage`(`src/engine-runner.mjs`)로 카드 상태 파일과 `cards --json` 끝에 `usage`(`input_tokens` · `output_tokens` · `cache_read_input_tokens` · `cache_creation_input_tokens` · `cache_hit_ratio`, 분모 0 이면 `null`, `usage` 키가 없는 옛 상태 파일은 `usage: null`)를 더하고 stderr 요약 줄 끝에 `cache=<비율>` 을 붙였다. 계획과 다르게 정한 것: `ask --json` 의 기존 `usage`(그 턴 값, `turns` 포함)와 `background[].usage` 는 그대로 두고 실행 전체 누계를 새 키 `usage_total` 로 분리했다(`stream-json` 의 `result` 는 턴별 `usage` 만 낸다). TUI 상태 줄의 `getContextUsage({ detail: 'summary' })` 연동은 P3a(k81, `session.context`) 몫으로 남겼다(k80 c4 · c8).

### 채택하지 않는 것

| 후보 | 출처 | 이유 |
|---|---|---|
| 역할별 최소 도구 프로파일(`--profile reviewer\|coder`) | Gemini 개선안 1 | 쓰기 도구 3개가 1,777 토큰이고 규약 문맥이 32,688 토큰이다(3절). 줄일 곳은 도구 목록이 아니라 `--context` 다 |
| 도구 출력 잘라내기 hook 과 전문 파일 | Gemini 개선안 5 | 엔진이 이미 한다. 30,000자를 넘는 Bash 출력은 전문을 파일에 쓰고 모델에 앞 2KB 와 파일 경로를 준다(3절) |
| `claude-peer rpc`(세션 RPC 를 stdio 로) | Pi `--mode rpc`, Codex app-server | 쓸 프로그램이 없다. peer-bridge 는 claude-peer 를 띄우지 않고 claude-peer 가 등록한다 |
| ACP(Agent Client Protocol) | Gemini CLI · Goose · OpenCode · Cline | 쓸 편집기 연동 요청이 없다 |
| OS 샌드박스 | Gemini 개선안 3, Codex Seatbelt | SDK `sandbox` 옵션이 있다. 칸반 카드 k60 으로 따로 둔다. macOS 에서 `{ enabled: true }` 만으로 작업 폴더 밖 쓰기와 네트워크가 막혔다(3절) |

## 7. 새 TUI

### 7.1 구조

- TUI 는 세션 소켓의 클라이언트다. `tui` 는 같은 프로세스에서 `SessionHost` 를 띄우고 자기 소켓에 붙는다. `attach` 는 serve · card 의 소켓에 붙는다. 이 나눔은 지금과 같고 Codex(app-server) · OpenCode(serve) · Crush(server) 와 같다.
- 세션 소켓 프로토콜은 판 2(`SESSION_PROTOCOL` 2, JSON-RPC 알림 메서드 `session.event`, `src/events.mjs`, k78 `e6b6efe`)다.
  - RPC(`src/session.mjs`): 기존 `session.snapshot` · `session.prompt`(`session.queue` 와 같음) · `session.configure` · `session.models` 에, 판 2 에서 `session.steer` · `session.queue` · `session.replace`(`{prompt, threadId}`) · `session.interrupt` · `session.permission`(`{requestId, decision, message}`, k76 · k77)과 `session.context`(k81 `386f8d0`)를 더했다. P3b(k82)에서 `session.resumable`(`{limit}` → `{sessions: [{sessionId, summary, lastModified}]}`)과 `session.resume`(`{sdkSessionId, threadId}`)을 더했다. 계획의 `session.resume{sdkSessionId}` 에 `threadId`(기본값 `tui`)를 더했고, 이 폴더의 세션(`session.resumable` 의 최근 100개)이 아닌 `sdkSessionId` 와 이름이 아닌 `threadId` 는 -32602 로 거절한다(k89 검토 2번). `session.configure` 응답에 엔진이 받지 않은 키 `ignored` 를 더했고 저장은 받은 키만 한다(k89 검토 14번). P4(k90 · k91 검토 반영)는 새 RPC 없이 `session.snapshot` 에 `kind` · `threadId` · `configurable` · `busy` · `activeThreads` · `createdAt` · `lastActivityAt` · `lastTurn` 을 더하고, 목록 폴링용 요약 매개변수 `{ summary: true }`(`recentEvents` · `lastTurn` 생략)를 더했다(`docs/executor-contract.md` 6절).
  - 이벤트(`src/events.mjs` `EVENTS` 15종): 기존 `turn.start` · `text.delta` · `tool.start` · `tool.end` · `turn.end`(`finish_reason` 추가) · `config.updated` · `peer.inbound` · `peer.rejected` 에, 판 2 에서 `turn.input` · `permission.request` · `permission.resolved` · `query.opened` · `query.closed` · `query.waiting` · `result`(`ask --output-format stream-json` 전용)을 더했고, 모든 이벤트와 `session.snapshot` 에 `protocol: 2` 를 싣는다(k76 · k77 · k78). 처음 계획의 `queue.changed` · `usage.updated` 이벤트는 만들지 않았다(k78 c3 · k81 c6 2절).
- 옛 `src/tui.mjs` 의 코드는 옮기지 않는다.

### 7.2 화면 두 가지

| 화면 | 터미널 모드 | 내용 | 참고 |
|---|---|---|---|
| 대화 | main screen(inline) | 끝난 메시지 · 도구 호출은 터미널 scrollback 에 한 번만 쓴다. 다시 그리는 것은 아래쪽 영역(스트리밍 중인 마지막 메시지, 입력 편집기, 상태 줄)뿐이다 | Codex `insert_history.rs`, pi `TuiMainScreen`, Aider `live_window`, Ink `<Static>` |
| 세션 목록 | alternate screen(`TuiAltScreen`, `stop({ preserveScreen: true })`) | serve · tui · card 세션을 상태별(입력 대기 · 작업 중 · idle · 끝남)로 묶고 행마다 이름 · 종류 · 상태 · 작업 폴더 · 모델 · 마지막 활동 시각을 보인다(`src/sessions-tui.mjs`). 살아 있는 세션은 2초 폴링에서 `session.snapshot({ summary: true })` 로 요약만 읽고, 2초 안에 답하지 않는 살아 있는 세션은 메타 파일 기반 「응답 없음」 행으로 유지해 선택 이동 · `peekConn` 끊김을 막는다(끊긴 요청은 결과 모름 알림). 끝난 card 는 `cards --all` 상태 파일과 `<엔진 설정 폴더>/projects/<프로젝트>/<sessionId>.jsonl`(`O_NOFOLLOW` · `fstat`)을 읽는다. Space 로 최근 출력(마지막 턴 답 · 도구 줄 · 승인 요청)을 아래에 live peek 하고 그 자리 입력 줄로 답한다(작업 중이면 steer, 쉬면 prompt, 승인 요청이면 strict 표기와 `[세션명 · 스레드명]` 승인 대화). `/` 필터 입력과 peek 입력 모두 `ChatInput`(`CURSOR_MARKER`)으로 hardware cursor 를 caret 에 두며, 8행 미만 낮은 터미널에서도 머리 줄과 footer 를 유지한다. 대화 ↔ 목록 전환 시 같은 세션 복귀는 main screen `stop({ preserveScreen: true })` · `start()` 로 scrollback 중복 없이 복원하고, 다른 세션 attach 시 아래 라이브 영역만 지운다. 비대화형 CLI `claude-peer peek <name\|session_id> [--json]` 이 같은 페이로드를 내며 텍스트 출력은 `displayText`(승인은 strict)를 거친다(`src/session-peek.mjs`). `attach` 는 새 TUI 다(`--classic` 은 P5 에서 지웠다). P4 합침(main `f77af61`) | Claude Code agent view |

대화 화면을 inline 으로 두면 터미널의 검색 · 복사 · scrollback 을 그대로 쓴다. 옛 TUI 는 alternate screen 이라 종료하면 대화가 화면에서 사라진다. 예외가 두 가지 있다. 터미널 크기가 바뀔 때와 화면 위의 줄이 바뀔 때 pi-tui 1.10.0 은 `CSI 3 J` 로 scrollback 을 지우고 대화 전체를 다시 출력한다(7.10절 「다른 점」 1).

사용자 메시지(보냄 · steer · queue)는 배경색 블록으로 그려 답변과 구분한다. pi-tui `Box`(paddingX 1 · paddingY 1)에 256색 배경 238(#444444) · 글자색 255(#eeeeee)를 쓴다. 글자색까지 정하므로 어두운 · 밝은 배경 터미널에서 대비가 같고, 256색이라 truecolor 를 받지 않는 터미널(macOS Terminal.app)에서도 같은 색이다. 블록 안 마크다운이 내는 `CSI 0 m` 뒤마다 두 색을 다시 건다. 2026-12-16 사용자 요구이고, 시제품 판(`docs/04-t0/prototype.mjs`, main `6c8d135`, 원래 `3330430`)을 2026-12-16 사용자가 실제 터미널에서 보고 P3 에 넣기로 했다(k70 c1).

### 7.3 렌더링 규칙

- 프레임마다 동기화 출력으로 감싼다: BSU `CSI ? 2026 h` · ESU `CSI ? 2026 l`. pi-tui 1.10.0 은 지원 여부를 DECRQM `CSI ? 2026 $ p` 로 묻지 않고 늘 쓴다. 지원하지 않는 터미널은 모르는 DEC private mode 를 무시하므로 화면 결과가 같아 묻지 않는다(7.10절).
- 차등 렌더링: 바뀐 첫 줄부터 다시 쓴다. 다시 그리는 영역은 화면 높이 안에 둔다(pi-tui 는 바뀐 첫 줄이 화면에 보이는 범위보다 위에 있으면 전체를 다시 그린다). 터미널 크기가 바뀌어도 전체를 다시 그린다. 메시지 2,000개에서 한 번에 257,036 ~ 297,606 B 다(7.10절).
- 폭은 Unicode East Asian Width 로 잰다.
- 컴포넌트에 넘기는 모든 텍스트(응답 · 도구 출력 · 붙여넣기)를 NFC 로 정규화한다. `Markdown` 은 공개 옵션 `transform` 에서, 나머지는 claude-peer 가 텍스트를 받는 자리에서 한다. pi-tui 는 조합형 낱자모 `U+1100 U+1161 U+11A8` 을 grapheme 한 개 2칸으로 세지만, 낱자모를 합치지 않고 코드 포인트마다 East Asian Width 칸을 쓰는 터미널에서는 4칸이 되어 줄이 넘친다(7.10절 「다른 점」 4). macOS 는 파일 이름을 NFD 로 저장하므로(이 저장소의 `kanban/` 카드 파일 이름이 그렇다) 도구 출력의 한국어 경로가 낱자모로 오는 것이 흔한 경우다.
- NFC 로 합칠 수 없는 조합형 낱자모(옛한글 · 홀로 쓴 중성 · 종성, `U+1100 ~ U+11FF` · `U+A960 ~ U+A97F` · `U+D7B0 ~ U+D7FF`)는 화면에 보일 때만 대응하는 호환 자모(`U+3131 ~ U+318E`, 2칸)로 바꾸고, 대응이 없으면 `U+XXXX` 표기로 바꾼다. 복사 · SDK 로 보내는 원문은 바꾸지 않는다.
- 스트리밍 마크다운은 줄바꿈 단위로 확정해 내보낸다. 코드 펜스와 표는 닫힐 때까지 보류한다(Codex `code_fence.rs` · `table_holdback.rs`).
- 도구 호출은 한 줄로 접어 보이고 Ctrl+O 로 펼친다.

### 7.4 입력 편집기와 한국어 IME

터미널은 IME 조합 이벤트를 프로그램에 보내지 않고, 조합 중인 글자를 hardware cursor 자리에 그린다. 그래서 아래 규칙을 지킨다.

| 규칙 | 지키지 않은 도구의 이슈 |
|---|---|
| 렌더가 끝날 때마다 hardware cursor 를 입력 caret 자리로 옮긴다(pi `CURSOR_MARKER`) | Claude Code 2.0.68 · 2.1.84 변경 기록 |
| 입력 chunk 를 동기식 편집 버퍼에 차례대로 적용한 뒤 Enter 를 판정한다 | Gemini CLI #30126(확정 글자와 `\r` 이 같은 chunk 로 와서 마지막 음절이 빠짐) |
| 붙여넣기는 bracketed paste(`CSI ? 2004 h`)로만 판정한다. 시간 기반 판정을 하지 않는다 | Gemini CLI `bufferFastReturn`, pi #11177 |
| 단축키는 Kitty keyboard protocol flag 4(base layout key)의 물리 키로 판정한다 | OpenCode #21163(한글 입력 모드에서 Ctrl+C 가 Ctrl+ㅊ 로 입력됨) |

편집기 기능: 여러 줄(Ctrl+J 는 모든 터미널, Shift+Enter 는 Kitty 프로토콜 터미널), 10줄 넘는 붙여넣기는 `[paste #1 +50 lines]` 로 접어 보임, Ctrl+R 히스토리 검색, Ctrl+G 외부 편집기, `@` 파일 · `/` 명령 자동완성.

### 7.5 키

| 키 | 동작 |
|---|---|
| Enter | 보낸다. 작업 중이면 steer(E1, `priority: 'next'`) |
| Tab | 자동완성 목록이 없고 작업 중이면 queue(`'later'`) |
| Esc | 진행 중 턴을 중단한다(`interrupt()`) |
| Ctrl+C | 입력을 비운다. 빈 입력에서 두 번이면 종료 |
| Shift+Tab | 권한 모드를 돈다: 읽기 전용 → 묻기 → 쓰기 |
| Ctrl+O | 도구 출력 펼치기 |
| Ctrl+T | 세션 목록 화면 |
| Ctrl+L | 다시 그리기 |

슬래시 명령: `/model`(`setModel()` 로 세션을 다시 띄우지 않고 바꾼다) · `/effort` · `/resume`(SDK `listSessions()`) · `/config`(API 키 · base URL · 한도. 옛 설정 폼을 대신한다) · `/sessions`.

P3b(k82 c5, k89 검토 반영)가 7.4 · 7.5 와 다르게 정한 것:

| 계획 | P3b | 이유 · 한계 |
|---|---|---|
| `/model` 만 `setModel()` | `/effort` 도 열린 query 에 적용한다(SDK `applyFlagSettings({ effortLevel })`). model · effort 는 query 를 다시 여는 기준(`_queryKey`)에서 뺐다 | 같은 `claude` 프로세스가 이어진다. 작업당 한도(기본 $0.50/task)가 있으면 비용을 쓴 query 는 작업마다 새로 열리므로 프로세스가 같은 것은 `--max-budget-usd 0` 일 때다 |
| `/resume`(SDK `listSessions()`) | `listSessions()` 를 엔진 config 폴더를 `CLAUDE_CONFIG_DIR` 로 준 worker thread 에서 부른다. worker 는 답 · 오류 · 답 없는 종료 · 30 s 중 먼저 온 것에서 끝낸다. 턴이 도는 동안과 이 폴더의 세션이 아닌 id 는 거절한다. 고르면 그 스레드의 `allow_session` 허용을 비우고 상태 줄의 context 를 지운다. 비용 기준은 `~/.claude-peer/threads/*.json` 중 그 세션을 적은 파일의 `totalCostUsd` | 이 프로세스의 env 를 바꾸지 않는다. 스레드 파일에 없는 세션(card · `ask` 가 만든 것)을 이어 가면 첫 턴 비용에 그 세션의 앞선 비용이 들어간다 |
| `/config`(키 · base URL · 한도) | 키 · base URL · 작업당 한도 · 최대 턴 · 최대 토큰과 동작 세 가지(세션에 적용 · `.env` 저장 · `config.json` 저장). 모델 · effort · 읽기 전용은 `/model` · `/effort` · Shift+Tab 이 갖는다. 키는 `*` 로(최대 40개, 줄 폭 안), 세션 키는 `apiKeyMasked` 로만 보인다. 한도 칸은 숫자만 받고, 세션이 받지 않은 값은 알리고 저장하지 않는다. 빈 base URL 은 지운다 | 저장은 `session.configure` 의 `persist` 그대로다(`saveEnvConfig`: 폴더 700 · 파일 600) |
| `@` 파일 자동완성 | pi-tui `CombinedAutocompleteProvider` 대신 `src/chat-complete.mjs` 의 `ChatCompletions`. `/` · `~` · `..` 로 밖을 가리키면 빈 목록, 밖을 가리키는 심볼릭 링크는 빼고, 링크된 폴더는 목록에만 넣고 들어가지 않는다. 깊이 4 · 3,000개(한 폴더 안에서도) · `.git` · `node_modules` 제외. 제어 문자 · 양방향 서식 문자가 든 이름은 뺀다. 공백이 든 폴더는 `@"my dir/` 로 넣어 그 안을 이어 찾는다 | `CombinedAutocompleteProvider` 는 `fd` 실행 파일이 있어야 하고 `~/` · `/` · `../` 를 받는다 |
| Tab: 목록이 없고 작업 중이면 queue | 목록이 있으면 고르기. 없고 작업 중이면 queue 하되, 승인 대화가 기다리는 동안과 목록이 아직 오지 않은 `@` · `/` 낱말 바로 뒤에서는 queue 하지 않는다. 쉬는 중이면 `@` 낱말에서만 목록을 연다 | pi-tui 기본은 아무 낱말이나 경로로 완성한다. 목록은 debounce · 폴더 읽기 뒤에 온다 |
| 입력 chunk 규칙(자동완성 언급 없음) | 고를 때 지금 글의 prefix 가 목록의 prefix 와 같을 때만 그 목록의 항목을 넣는다. 다르면 지금 글로 바로 찾은 첫 항목을 넣고(`@` · 명령 이름 · `/effort`), 바로 찾을 수 없는 목록(`/model`)이면 글을 그대로 둔다 | pi-tui 는 목록을 비동기로 다시 받아, 같은 chunk 의 글자 뒤 Enter 가 옛 목록을 골랐다(k82 실측 `/conf@한글.md`, k89 실측 `/effort lowdefault `) |
| Ctrl+R | 이 프로세스에서 보낸 입력만 찾는다(저장하지 않는다). 명령 입력도 들어간다. 검색어가 바뀌면 키를 처리하기 전에 가장 최근 일치로 돌아간다 | - |
| Ctrl+G | `/bin/sh -c '<$VISUAL 또는 $EDITOR> "$1"'` 로 띄운다. 화면은 `stop({ preserveScreen })` · `start()` 로 이어 그린다. 편집기가 도는 동안 SIGINT 는 무시한다(SIGTERM · SIGHUP 은 그대로 끝낸다). 종료 코드가 0 이 아니거나 파일을 읽지 못하면 입력을 바꾸지 않는다 | 화면이 멈추면 터미널이 raw mode 가 아니어서 Ctrl+C 가 이 프로세스에도 SIGINT 로 간다 |
| 7.3 「SDK 로 보내는 원문은 바꾸지 않는다」(k81 이 어겼다) | 입력 listener 의 NFC 변환을 지웠다. 편집기는 받은 그대로 갖고 render 만 NFC 로 그린다. 키 입력의 NFD(k86 검토 15번)도 같다 | 조합되지 않는 옛 낱자모를 붙여넣으면 줄이 넘칠 수 있다(k89 검토 16번, 고치지 않음) |
| 계획에 없음 | 알 수 없는 `/낱말` 은 글로 보낸다. 승인 요청이 오면 열린 Panel 을 닫고, 응답을 기다리던 목록(`/model` · `/resume`)은 승인 대화가 있으면 열지 않는다. Ctrl+R · Ctrl+G 는 승인 대화 중에 받지 않는다 | `/Users/...` 경로 입력. 승인 대화의 숫자 키를 Panel 이 가져가지 않게 |
| 계획에 없음(k82 c2 보안) | 승인 대화 머리 줄에 `tui` 가 아닌 스레드 이름을 `[이름]` 으로 보인다. 본문의 양방향 서식 문자와, 승인 대화에서는 보이지 않는 문자(U+200B ~ U+200D · U+2060 ~ U+2064 · U+FEFF)까지 `U+XXXX` 로 보인다. 승인 대화의 줄바꿈 축약은 공백 · 탭만 함께 지운다 | 본문의 ZWJ 는 이모지 연결에 쓰여 그대로 둔다 |

### 7.6 승인 대화(E3)

묻기 모드에서 `canUseTool` 요청(`permission.request`)이 오면 네 선택지 목록을 띄우고 `session.permission` 으로 답한다: 이번만 허용(`allow_once`) · 이 세션에서 같은 요청 허용(`allow_session`: `canUseTool` 의 `suggestions` 를 `updatedPermissions` 로 돌려주지 않고 E3 과 같이 스레드마다 `(도구 이름, 대상)` 정확 일치 목록으로 판정한다, k77 `59c4904`) · 거부(`deny`) · 거부하고 지시 입력(`deny_with_instruction`). 항목마다 숫자 단축키를 둔다(Codex `approval_overlay.rs`). 승인 대화 중 한국어 입력도 같은 편집기를 쓴다(Claude Code 2.1.339 가 고친 문제). 대화가 뜬 직후 편집기에 치던 입력이 그대로 승인으로 눌리는 것을 막기 위해, 대화가 뜬 뒤 잠깐(400 ms) 키(숫자 · Enter · `↑`/`↓`)를 받지 않고 처음에는 아무 항목도 고르지 않은 상태로 시작한다(첫 `↑`/`↓` 는 `deny` 를 고르고, Enter 는 방향키로 고른 뒤에만 답하며, 확정은 CR · Kitty Enter(CSI 13 u) · 숫자 패드 Enter(SS3 M)만 받고 LF(`Ctrl+J`)는 받지 않는다, k81 c6 2절 · c11 1절 · k86 c4 결함 2 · 3, `9403ddf`).

### 7.7 상태 줄

모델 · effort · 권한 모드 · 컨텍스트 사용률(`session.context` 로 `getContextUsage({ detail: 'summary' })` 호출, k81) · 세션 비용(`session.snapshot` `usage` 시작 + `turn.end` `costUsd` 합)과 작업당 한도(`maxBudgetUsd`) · peer-bridge 핸들 · queue 에 쌓인 입력 수. queue 수는 `queue.changed` 이벤트 대신 클라이언트가 자기 `session.queue` 요청 가운데 아직 시작하지 않은 것을 세어 보인다(같은 스레드의 `turn.end` 마다 앞의 것 하나를 시작으로 본다; SDK 가 queue 입력 여러 개를 한 턴에 묶으면 그 턴 동안 1 크게 보일 수 있음, 측정 안 함, k81 c6 2절).

### 7.8 렌더링 기반

| 안 | 장점 | 단점 |
|---|---|---|
| A. `@earendil-works/pi-tui` 1.10.0 정확한 판 고정 | main screen · alternate screen 두 방식, DEC 2026, bracketed paste, `CURSOR_MARKER`, Kitty 키, 마크다운(`marked` + `marked-cjk-friendly`)이 있다. ESM JS 라 빌드가 없다. MIT | `dependencies` 가 3개 늘고(`get-east-asian-width` · `marked` · `marked-cjk-friendly`) native prebuild 가 들어온다. 1.0.0(2026-10-01) 뒤 1.1.0 · 1.2.0 · 1.6.0 에서 breaking change. Node ≥22.19.0(claude-peer 는 지금 ≥22.13.0) |
| B. 직접 구현 | 의존성이 늘지 않는다 | 렌더러 · 편집기 · 마크다운 · 폭 계산을 새로 쓴다. 전용 모듈이 있는데 다시 구현하는 것이 된다 |
| C. Ink 8.0.0 | 사용자가 많다 | React ≥19.3 peer 의존성, JSX 변환 또는 `createElement`. React 상태가 비동기로 반영돼 IME 마지막 음절 누락 사례가 있다(Gemini CLI #30126). Claude Code · Gemini CLI 둘 다 렌더러를 고치거나 fork 했다 |
| 제외 | OpenTUI 0.9.18(Node ≥26.4.0, Zig native, 0.x), neo-blessed(마지막 릴리스 2018-06-13), terminal-kit | - |

권장은 A 다. P0 의 T0 시제품으로 한국어 IME · 긴 scrollback · 깜빡임을 잰 뒤 확정한다. 2026-12-16 에 T0 결과(7.10절)로 A 를 확정했다(10절).

### 7.9 확인 방법

단위 시험을 쓰지 않는다(사용자 전역 규약 §16). 단계마다 실제 실행으로 확인한다.

- 실제 터미널: Doghoodie 1.1 Test 빌드의 탭에서 `claude-peer tui --no-bridge` 를 띄우고 화면 텍스트를 읽어 확인한다.
- 한국어 IME: pty 에 문자열을 쓰는 방식은 터미널의 IME 조합 단계를 거치지 않으므로, 조합 표시와 마지막 음절은 사용자가 실제 키보드로 확인한다. 단계마다 확인 항목을 적어 둔다.
- 일부러 깨 보기: 확인하는 화면 상태가 실패를 보이는지 한 번 깨서 본다(예: hardware cursor 이동을 끄면 조합 글자가 다른 자리에 그려지는지).

### 7.10 T0 결과

2026-12-16 에 쟀다. 시제품은 `docs/04-t0/prototype.mjs` 이고 `docs/04-t0/package.json` 이 `@earendil-works/pi-tui` 를 `1.10.0` 으로 고정한다(claude-peer 루트 `package.json` 과 `files` 밖이다. `npm pack --dry-run` 의 목록 16개 파일에 `docs/04-t0` 가 0건이다). API 는 부르지 않는다. 가짜 스트리밍이 한국어 · 영어 · 이모지 · 결합 문자 · 코드 펜스 · 표가 섞인 마크다운을 조각 12개로 40 ms 마다 흘린다.

재는 방법: python `pty.fork()` 로 시제품을 띄워 출력 바이트를 기록하고, 단계마다 바이트 위치를 적었다. 측정 도구가 Kitty 질의(`CSI ? u`)에 `CSI ? 7 u` 를, DA1(`CSI c`)에 `CSI ? 62;22 c` 를 답한다. 화면은 `@xterm/headless` 6.0.0 으로 재생해 읽었다. 시제품의 `T0_LOG` 는 stdin 원본 chunk(`stdin`) · pi-tui 가 나눈 입력(`input`) · 제출(`submit`) · 키 판정(`key`)을 JSON 줄로 적는다. 측정 도구와 산출물은 저장소 밖(job 임시 폴더)에 두었다. 사용자 화면에는 창이나 탭을 띄우지 않았다.

| 번호 | 잰 것 | 방법 | 값 | 7.8절 기대 |
|---|---|---|---|---|
| 1 | main screen 에서 끝난 메시지를 한 번만 쓰는가 | 80x24, `T0_FLOOD=2000` 으로 메시지 2,000개를 더한 뒤 한 글자 · 스트리밍 · 폭 변경 | 첫 렌더 253,922 B. 한 글자 프레임 130 · 131 · 130 B. 스트리밍 응답 1개 14프레임 16,266 B(프레임 평균 1,162 B). 폭 변경 전까지 출력 바이트에 `메시지 1000:` 이 1번, 스트리밍 구간에 `메시지 1999:` 가 0번 나온다. 렌더 시간(모의 터미널, 같은 프로세스) 중앙값 0.086 ms(메시지 2,000개) · 0.217 ms(10,000개) | 맞다. 단 터미널 크기가 바뀌면 다시 쓴다(아래 「다른 점」 1) |
| 2 | DEC 2026 BSU · ESU 짝, DECRQM | 출력 바이트에서 `CSI ? 2026 h` · `CSI ? 2026 l` · `CSI ? 2026 $ p` 를 셌다 | 메시지 2,000개 실행에서 BSU 19 · ESU 19, 구간마다 짝이 맞다. DECRQM 0건. `dist/` 에 `$p` 질의가 없다. hardware cursor 이동은 ESU 뒤에 쓴다(`tui-main-screen.js:640`) | DEC 2026 은 맞다. DECRQM 은 7.3절 규칙과 다르다(「다른 점」 2) |
| 3 | 차등 렌더링 | 한 글자 입력의 `CSI 2 K` 수. 80x8 과 80x12 에서 스트리밍 | 한 글자에 1줄. 80x12 는 스트리밍 14프레임 15,523 B 로 전체 다시 그리기가 없다. 80x8 은 표의 열 폭이 바뀌어 화면 위의 줄이 바뀌고, 전체 다시 그리기 1번(`CSI 2 J` · `CSI 3 J` 뒤 메시지 2,000개를 다시 출력, 270,074 B) | 맞다(7.3절이 적은 동작) |
| 4 | East Asian Width 로 접기 | 30x40 · 80x24 에서 입력과 스트리밍 뒤 xterm 버퍼의 soft wrap 줄(`isWrapped`) 수. Unicode 6 과 Unicode 11(`@xterm/addon-unicode11`) 두 가지 | 0줄. 30칸에서 표는 셀 안에서 접히고, 코드 줄의 마지막 한글은 다음 줄로 넘어간다. 깬 판(30칸에 31칸 줄 `가`x15 + `x`)은 1줄. xterm.js 는 기본(Unicode 6)에서 🚀 ✅ 를 1칸으로 그려 pi-tui(2칸)보다 좁게 세므로, 이모지 넘침은 Unicode 11 판으로만 본다. 조합형 낱자모 `U+1100 U+1161 U+11A8` 은 xterm.js 와 pi-tui 가 둘 다 2칸이라 이 측정으로는 넘침이 나지 않았다 | 맞다. 단 사용자 터미널에서 낱자모 줄이 넘쳤다(「다른 점」 4) |
| 5 | hardware cursor 가 caret 자리에 있는가 | 60x12 에서 `가나다라` 입력, ← 두 번, 스트리밍 뒤 `한` 입력. xterm 의 cursorX · cursorY | x=8 → x=4 → x=2(y=9, 입력 줄). 깬 판 `T0_BREAK_CURSOR=1`(`positionHardwareCursor` 를 커서 숨김만 하게 바꿈)은 세 자리 모두 x=60 | 맞다. 커서는 기본으로 숨긴 채 옮긴다(`showHardwareCursor` 기본 `false`, `tui.js:253`) |
| 6 | bracketed paste | `CSI 200 ~ 첫 줄\r둘째 줄\r셋째 줄 CSI 201 ~` 를 쓰고 Enter. 12줄 붙여넣기. 깬 판은 표시 없이 같은 글자 | 편집기에 3줄로 들어가고 Enter 에 `submit` 1번(`"첫 줄\n둘째 줄\n셋째 줄"`). 12줄은 `[paste #1 +12 lines]` 로 접혀 보이고 제출 값은 12줄 전부. 깬 판은 `submit` 3번(`첫 줄` · `둘째 줄` · `셋째 줄`). 판정은 표시 문자열로만 한다(`stdin-buffer.js` 290 ~ 335). 타이머는 끝나지 않은 escape sequence 에만 쓴다(`stdin-buffer.js:354`) | 맞다 |
| 7 | Kitty keyboard protocol flag 4, 한글 입력 모드의 Ctrl+C | 시작 출력의 `CSI > 7 u`. `한글` 입력 뒤 `CSI 12618::99;5 u`(ㅊ, base layout `c`, Ctrl) 재생. 깬 판은 base layout 없는 `CSI 12618;5 u` | flags 7(1 · 2 · 4)을 켠다(`terminal.js:13`). base layout 이 있으면 `key ctrl+c` 로 판정해 입력을 비운다. 깬 판은 판정하지 않고 `한글` 이 남는다. Kitty 응답이 없으면 modifyOtherKeys(`CSI > 4;2 m`)를 켜고 `\x03` 을 Ctrl+C 로 판정한다 | 맞다. 단 input listener 가 key release 도 받는다(「다른 점」 3) |
| 8 | 확정 글자와 `\r` 이 한 chunk | `가나다\r` 를 write 1번. `x가나다라마\rx` 도 1번 | stdin chunk 1개 → `submit "가나다"`. 두 번째는 `submit "x가나다라마"` 뒤 편집기에 `x` 가 남는다 | 맞다 |
| 9 | 의존성 | `npm install` · `npm ls --all` · `du -sk` · `npm view` · `file` · `codesign -dv` | 패키지 4개: pi-tui 1.10.0 · `marked` 18.0.11 · `marked-cjk-friendly` 0.1.2 · `get-east-asian-width` 1.6.0, 모두 MIT, install script 0개. `node_modules` 3,544 KB(unpacked: pi-tui 2,549,181 B · marked 479,846 B · marked-cjk-friendly 23,700 B · get-east-asian-width 14,592 B). Node 하한 pi-tui ≥22.19.0 · marked ≥20 · 나머지 ≥18 | 맞다 |

native prebuild(pi-tui 패키지 안에 들어 있고 빌드하지 않는다):

| 파일 | 크기 | 쓰는 곳 |
|---|---|---|
| `native/darwin/prebuilds/darwin-arm64/darwin-platform.node` | 52,024 B | 클립보드 읽기(`getNativeClipboard`), Apple Terminal 의 Shift+Enter 판정(`terminal.js:305`). ad-hoc linker-signed Mach-O |
| `native/darwin/prebuilds/darwin-x64/darwin-platform.node` | 22,784 B | 같다 |
| `native/linux/prebuilds/linux-arm64/linux-platform-x11.node` | 67,240 B | X11 클립보드. `DISPLAY` 가 있을 때만 읽는다 |
| `native/linux/prebuilds/linux-x64/linux-platform-x11.node` | 18,008 B | 같다 |
| `native/win32/prebuilds/win32-arm64/win32-platform.node` | 9,216 B | 클립보드, 콘솔 VT 입력(`terminal.js:330`) |
| `native/win32/prebuilds/win32-x64/win32-platform.node` | 8,704 B | 같다 |

#### 다른 점

1. **터미널 크기가 바뀌면 scrollback 을 지우고 대화 전체를 다시 출력한다.** 폭이 바뀌면 언제나, 높이가 바뀌면 Termux 가 아닐 때(`TERMUX_VERSION` 이 없을 때) `CSI 2 J` · `CSI H` · `CSI 3 J` 를 쓰고 모든 줄을 다시 쓴다(`tui-main-screen.js` 의 `fullRender(true)`). 메시지 2,000개에서 폭 80 → 100 이 297,606 B, 높이 12 → 20 이 257,036 B 다. 시제품을 띄우기 전에 셸이 출력한 60줄(`SHELL-HISTORY-1` ~ `60`)이 폭 변경 뒤 xterm 버퍼에서 0줄이 되었다. 7.2절은 「끝난 메시지는 터미널 scrollback 에 한 번만 쓴다」 「터미널의 검색 · 복사 · scrollback 을 그대로 쓴다」를 기대했다. 평소에는 맞고, 크기 변경과 화면 위 줄의 변경(7.3절)에서는 맞지 않는다. 끄는 옵션은 1.10.0 에 없다. 사용자 터미널(184x66)에서는 확인 목록 5번에서 시제품 시작 전 셸 출력 `1` ~ `50` 이 폭 변경 뒤에도 scrollback 에 남았다. `CSI 3 J` 를 따르는 정도가 터미널 앱마다 다르므로, 다른 터미널에서는 지워질 수 있다(9절 위험).
2. **DECRQM 으로 2026 지원을 묻지 않는다.** BSU · ESU 를 늘 쓴다. 7.3절은 「지원 여부는 DECRQM `CSI ? 2026 $ p` 로 묻는다」였다. 지원하지 않는 터미널은 모르는 DEC private mode 를 무시하므로 화면 결과는 같다.
3. **input listener(`tui.addInputListener`)는 Kitty key release 를 받는다.** flag 2 를 켜므로 터미널이 release(`CSI 12618::99;5:3 u`)를 보내고, `matchesKey(data, 'ctrl+c')` 가 release 에도 참이다. 거르지 않은 판에서 Ctrl+C 를 한 번 누르고 뗀 것이 두 번으로 세어져, 빈 입력에서 한 번에 종료했다. 포커스된 컴포넌트에는 TUI 가 거른다(`tui.js:869`). 시제품은 listener 첫 줄에서 `isKeyRelease(data)` 를 거른다. 거른 판에서는 release 뒤에도 종료하지 않았다. 이것은 pi-tui 를 쓰는 쪽의 규칙이고 7.8절의 기대와는 어긋나지 않는다. P3 의 키 처리(7.5절)는 이 규칙을 따른다.

4. **조합형 낱자모의 폭이 터미널마다 다르다.** 시제품 응답의 `한글 자모 ᄀ+ᅡ+ᆨ`(`U+1100 U+1161 U+11A8`)이 든 줄이 사용자 터미널(184x66)에서 두 번 그려지고 다음 줄 끝에 구분선이 겹쳤다. 그 터미널은 세 글자를 합치지 않고 따로 그린다. pi-tui 1.10.0 은 세 코드 포인트를 `Intl.Segmenter` 로 grapheme 한 개로 묶고 첫 코드 포인트의 East Asian Width 만 세어 2칸으로 잰다(`dist/utils.js` 의 `clusterWidth`). 낱개의 East Asian Width 는 `U+1100` 2 · `U+1161` 1 · `U+11A8` 1 이다. 코드 포인트마다 East Asian Width 칸을 쓰는 터미널 모형(결합 표시 `Mn` · `Me` 는 0칸)으로 그 문단을 렌더하면 폭 184 · 80 · 60 모두 그 줄이 2칸 넘친다(pi-tui 184칸, 모형 186칸). 텍스트를 NFC 로 정규화하면 0줄이다. pi-tui 안에서 막으려면 내부 함수 `clusterWidth` 를 바꿔야 하고 옵션 · 공개 훅이 없으므로, claude-peer 가 출력 전에 NFC 로 정규화한다(7.3절).

#### 사용자 메시지 블록

2026-12-16 사용자 요구로 시제품에 더했다(커밋 `3330430`, 7.2절). `T0_USER_BLOCK=0` 이 블록 없는 판이다. 40x60 pty 에서 긴 한국어 · 이모지 메시지와 steer · queue 를 보낸 뒤 xterm 버퍼를 셌다(Unicode 11).

| 판 | 블록 줄의 배경 238 칸 | soft wrap 줄 | BSU · ESU |
|---|---|---|---|
| 블록(기본) | 40/40, 굵은 글자 뒤 포함 | 0 | 27 · 27 |
| `T0_USER_BLOCK=0` | 0/40 | 0 | 27 · 27 |
| 깬 판(`CSI 0 m` 뒤 색을 다시 걸지 않는 `bgFn`) | 4/40 | - | - |

연달아 보낸 steer · queue 블록은 위아래 padding 줄끼리 붙어 한 덩어리로 보인다. 2026-12-16 사용자가 실제 터미널에서 보고 P3 에 넣기로 했다(k70 c1).

#### 사용자 확인 목록

pty 에 문자열을 쓰는 측정은 터미널의 IME 조합 단계를 거치지 않으므로 아래는 실제 키보드로 본다. `~/LOCAL` 은 SMB 공유라 `node_modules` 를 거기 만들지 않고 로컬 임시 폴더에 복사해 설치한다. 이 절이 main 에 합쳐진 뒤 실행하는 명령이다.

```sh
D="$TMPDIR/claude-peer-t0" && rm -rf "$D" && mkdir -p "$D" && cp ~/LOCAL/01-01_Projects/claude-peer/docs/04-t0/{package.json,package-lock.json,prototype.mjs} "$D"/ && cd "$D" && npm ci --no-audit --no-fund && T0_LOG="$D/t0.log" node prototype.mjs
```

깬 판은 마지막의 `node prototype.mjs` 앞에 `T0_BREAK_CURSOR=1` 을, 블록 없는 판은 `T0_USER_BLOCK=0` 을 붙인다. 종료는 빈 입력에서 Ctrl+C 두 번 또는 `/quit` 이다. `$D/t0.log` 에 입력 · 제출 · 키 판정이 남으므로 결과와 함께 이 파일을 보내 주면 대조한다.

2026-12-16 사용자 결과(Kitty 키보드 프로토콜을 보내는 터미널 앱, 199x136 · 184x66, 블록을 넣기 전 판 `8f95497`)는 「결과」 열에 적었다.

| 번호 | 할 일 | 통과 | 결과 |
|---|---|---|---|
| 1 | 한글 입력 모드에서 `한글` 을 천천히 친다 | 조합 중인 글자가 입력 줄의 caret 자리(앞 글자 바로 뒤)에 그려진다. 깬 판에서는 다른 자리(줄 끝 · 다른 줄)에 그려진다 | 통과. 줄 가운데로 caret 을 옮겨 조합한 입력이 `가래쟈더나다 좋은데?` 로 보내졌다 |
| 2 | `가나다` 를 치고 조합을 끝내지 않은 채 바로 Enter | 대화에 `나: 가나다` 가 더해진다. 로그의 `submit` 값이 `가나다` 다 | 보지 않음 |
| 3 | 한글 입력 모드에서 글자를 친 뒤 Ctrl+C, 빈 입력에서 Ctrl+C 한 번, 다시 한 번 | 첫 번째는 입력이 비워지고 `ㅊ` 이 입력되지 않는다. 빈 입력의 첫 번째는 「한 번 더 누르면 종료」를 보이고 종료하지 않는다. 두 번째에 종료한다 | 통과. 빈 입력 Ctrl+C 두 번에 `key` 이벤트가 한 번씩 찍히고 두 번째에 종료했다(key release 로 두 번 세지 않음) |
| 4 | 3줄을 복사해 붙여넣는다. 12줄 이상도 붙여넣는다 | 3줄은 편집기에 3줄로 들어가고 보내지지 않는다. 12줄 이상은 `[paste #1 +N lines]` 로 보인다. Enter 에 한 번 보내진다 | 통과. 15줄 넘는 붙여넣기가 Enter 한 번에 한 메시지로 보내졌다 |
| 5 | 시제품을 띄우기 전에 셸에서 `seq 1 50` 을 실행하고, 띄운 뒤 `/flood 200` 을 보내고 창 폭을 바꾼다 | 기록용 항목이다. 폭을 바꾼 뒤 scrollback 을 올려 `1` ~ `50` 이 남는지 적는다(「다른 점」 1 이 터미널 앱에서도 일어나는지) | 통과. 폭 변경 뒤에도 `1` ~ `50` 이 scrollback 에 남았다 |
| 6 | `/stream` 을 보내고 스트리밍 중에 글자를 친 뒤 Enter, 다시 친 뒤 Tab | Enter 는 `[steer]`, Tab 은 `[queue]` 로 대화에 더해진다. 응답이 끝나면 `queue → 보냄` 이 이어진다 | 보지 않음 |

시제품의 Enter · Tab 은 라벨만 붙이고 엔진에 연결하지 않는다(P3).

## 8. 단계

| 단계 | 하는 일 | 확인 | 일부러 깨 볼 자리 |
|---|---|---|---|
| P0 | 측정만 한다: SDK 0.3.349 변경 내용, `Options.env` 의 변수가 Bash 도구 env 에 보이는지, `BASH_DEFAULT_TIMEOUT_MS` · `BASH_MAX_OUTPUT_LENGTH` 의 동작, `sandbox` 옵션의 macOS 동작, idle 인 `query()` 의 메모리와 닫고 `resume` 하는 시간. T0: pi-tui 로 대화 화면 시제품 | 이 문서 3절에 값을 더한다 | - |
| P1 | E1 · E2 · E3 · H2 | TUI 없이 세션 소켓으로 steer · queue · 중단을 보낸다. Bash 에서 `git push`(자격 증명 없는 원격)가 바로 실패한다 | `priority` 대응을 바꾸면 `docs/04-steer-probe.mjs` 의 `verdict` 가 달라지는지 본다 |
| P2 | H1 · H3 · H4 | `ask --output-format stream-json` 의 마지막 줄이 `result`. `attach <card>` 로 붙고 steer 를 보낸다. `cards --json` 에 캐시 필드 | card 소켓을 끄면 attach 가 실패를 낸다 |
| P3a | 새 TUI 대화 화면 · 상태 줄 · 승인 대화 · `session.context`(7.2 ~ 7.7, 세션 목록 · 슬래시 명령 제외, k81). 새 TUI 는 `claude-peer tui`, 옛 TUI 는 P5 까지 `tui --classic`(`attach` 는 P4 까지 옛 TUI) | 7.9절 | hardware cursor 이동을 끈다 |
| P3b | 슬래시 명령(`/model` · `/effort` · `/resume` · `/config`) · 히스토리(Ctrl+R) · 외부 편집기(Ctrl+G) · `@`/`/` 자동완성 · 10줄 넘는 붙여넣기 접기 · 붙여넣은 원문 보존(7.4 · 7.5, k82, k81 뒤). P3b 합침(main `7c267b5`) | 7.9절 | 붙여넣기 접기 · 키 가림 · 원문 보존을 끈다 |
| P4 | 세션 목록 화면(`src/sessions-tui.mjs`, `TuiAltScreen`) · live peek(Space) · CLI `claude-peer peek <name\|id> [--json]`(`src/session-peek.mjs`, 텍스트 `displayText` + strict) · 새 TUI `attach` · `/sessions` · Ctrl+T · 빈 입력 `←`(scrollback 중복 없음) · `session.snapshot` 확장 및 `{ summary: true }` 요약 폴링 · 「응답 없음」 행 유지 · `src/turn-state.mjs` 공통 턴 상태(2 MiB 바이트 한도) · `projects/<project>/<sessionId>.jsonl` + `O_NOFOLLOW` 검사 · README 갱신(`session.resume` 은 P3b 에서 만들었다). P4 합침(main `f77af61`) | serve · tui · card(실행 중 · 끝남) 4묶음, peek steer/prompt/승인, 같은 프로세스 attach 왕복(scrollback 1벌)·종료 복구, `peek --json` 일치·`od -c` ESC 0개·>64 KB 파이프, 2M자 요약 폴링, `kill -STOP` 응답 없음 행, forged transcript 차단, 30x6 화면, IME hardware cursor | snapshot 읽기를 끄면 상태·모델이 틀림 |
| P5 | 옛 TUI 지움(`src/tui.mjs` · `test/tui-session.test.mjs`, `tui --classic` 제거), README, 0.4.0. P5 합침(main `8d79dfd`, 0.4.0 배포). `test/tui-session.test.mjs` 는 옛 TUI 묶음만 지우고 파일은 남겼다(나머지 시험 15개가 옛 TUI 를 보지 않는다) | `git grep` 으로 옛 export 를 부르는 곳이 0건 | - |

## 9. 위험

| 위험 | 크기 | 대응 |
|---|---|---|
| 오래 사는 `query()` 의 메모리 | query 하나에 `claude` 자식 176 ~ 187 MB(`docs/03-agent-sdk-migration.md` 2절). idle 1분 148 MB · 5분 153 MB 로 늘지 않았다. 닫은 뒤 `resume` 의 첫 바이트 868 ~ 971 ms 로 새 세션(850 ~ 1,134 ms)과 차이가 없었다(3절) | idle 시간 뒤 닫고 다음 입력에 `resume` 한다. serve 의 동시 thread 수에 상한을 둔다 |
| `priority` 의 뜻이 SDK 판마다 바뀔 수 있다 | 2026-12-16 에 0.3.341 로 값마다 2번, 0.3.349 로 값마다 1 ~ 2번 쟀고 결과가 같았다 | SDK 판을 정확히 고정하고, 올릴 때 `docs/04-steer-probe.mjs` 를 다시 돌린다 |
| pi-tui breaking change | 1.0.0 뒤 3번 | 정확한 판 고정. 올릴 때 7.9절 확인을 다시 한다 |
| uk 계약 | `card` 인자 · `cards --json` · 종료 코드 | 필드를 더하기만 한다. 종료 코드를 바꾸면 uk 쪽 문서도 함께 고친다(uhd-kanban 승인 필요) |
| 터미널 앱마다 다른 동작 | 크기 변경 때의 `CSI 3 J` 는 사용자 터미널에서 scrollback 을 지우지 않았고 xterm.js 는 지웠다. 조합형 낱자모 3자를 xterm.js 는 2칸으로 그렸고, 사용자 터미널은 따로 그려 줄이 넘쳤다(7.10절) | NFC 정규화(7.3절). P3 의 7.9절 확인을 Doghoodie 와 사용자 터미널 두 곳에서 한다 |
| Node 하한 | pi-tui 가 ≥22.19.0 | `engines` 를 올린다. 이 Mac 은 v26.10.0 |

## 10. 결정

2026-12-16 에 사용자가 아래 네 가지를 권장안대로 정했다.

1. TUI 렌더링 기반: A pi-tui. 필요한 터미널 처리가 이미 있고 빌드가 없다. 대가는 의존성 3개와 잦은 breaking change 다. P0 의 T0 시제품 결과가 7.8절의 기대와 다르면 다시 정한다.
   - 2026-12-16 T0 결과(7.10절)로 다시 물었고, 사용자가 A 유지를 골랐다. 근거: 아홉 가지 측정(main screen · DEC 2026 짝 · 차등 렌더링 · 폭 · `CURSOR_MARKER` · bracketed paste · Kitty flag 4 · 입력 chunk · 의존성)이 7.8절 기대와 맞았다. 사용자 확인 목록 1 · 3 · 4 · 5 가 실제 터미널에서 통과했고, 크기 변경 때의 scrollback 지움은 사용자 터미널에서 일어나지 않았다. 다른 점은 계획을 실측대로 고쳐 받아들인다: DECRQM 을 묻지 않음(7.3절), 크기 변경 때 전체 다시 출력(7.2 · 7.3절, 9절 위험), 낱자모 폭은 NFC 정규화로 막음(7.3절). 크기 변경 처리를 하위 클래스로 덮어쓰는 안(B)과 직접 구현(C)은 고르지 않았다.
2. 대화 화면 모드: inline. 터미널 scrollback · 검색 · 복사를 그대로 쓴다.
3. 작업 중 Enter: steer. 진행 중인 턴의 다음 모델 호출에 반영된다. queue 는 Tab 에 둔다.
4. 구현 진행: claude-peer 칸반 카드로 나눠 claude-peer 세션이 진행한다.

결정 뒤에 정한 것:

- 2026-12-16(k71 c5 · c8, k75 c5): SDK 는 `@anthropic-ai/claude-agent-sdk` `0.3.349` 정확한 판으로 고정(`settingsDelivery: 'initialize'`)하고, E2 는 Bash 자식에 보이는 9개 변수로 좁혔다.
- 2026-12-16(k70 c1): T0 시제품의 사용자 메시지 배경색 블록(256색 238 배경 · 255 글자, `6c8d135`)을 사용자가 실제 터미널에서 보고 P3 에 그대로 넣기로 했다.
- 2026-12-16(k70 c2, k76 c10): 작업당 예산 상한(serve · tui 기본 `--max-budget-usd 0.50`)이 있으면 `maxBudgetUsd` 가 query 전체로 세어져 턴마다 `resume` 으로 새 query 를 열므로 기본값에서는 턴 사이 query 유지 이득이 없다. 이 관계는 P3 에서 다시 본다.
- 2026-12-16(k70 c3, k77 c5): 7.1 RPC 는 k76 · k77 이 만든 이름(`session.steer` · `session.queue` · `session.replace` · `session.permission`)을 쓰고, 7.6 「이 세션에서 같은 요청 허용」은 k77 의 스레드별 `(도구, 대상)` 정확 일치 목록(`allow_session`)으로 한다. P3 은 P3a(k81) · P3b(k82)로 나누고, 새 TUI 는 `claude-peer tui`, 옛 TUI 는 P5 까지 `tui --classic` 으로 둔다. P2 ~ P5 는 Claude Code 와 agy 에 나눠 구현 · 교차 검토하고, 메인 세션이 검토 결과를 확인한 뒤 `uk merge` · push 한다(npm 배포는 따로 묻는다).
