---
id: 67
type: task
title: "SDK 교체 P4: 옛 엔진 4개 파일 삭제(함수 옮기기), doctor · README · package.json · --max-threads"
priority: high
tags: [model:deep, effort:medium]
depends_on: [66]
collection: [61]
created_at: 2026-12-13T02:08:31Z
updated_at: 2026-12-13T07:41:34Z
completed_at: 2026-12-13T07:41:34Z
status_history: [2026-12-13T02:08:31Z to-do, 2026-12-13T02:08:32Z in-progress, 2026-12-13T02:28:46Z in-review, 2026-12-13T02:30:07Z in-progress, 2026-12-13T02:37:33Z in-review, 2026-12-13T07:41:34Z done]
session: 2ede7193-d152-4870-9409-97a58c7badd4
session_started_at: 2026-12-13T02:30:07Z
commits: [e85911543485264d0b53232031e2f0f2e3b55876, 08469207bc264028df4839da92b9bc2a9ca0fdf6, 5c6b164887c916aeb028141b797aa7e0af356093]
---

## 목표

claude-peer 실행 엔진을 Claude Agent SDK 로 바꾸는 작업의 P4 다. P3(k66)까지 모든 명령(serve · tui · ask · attach · card)이 `src/engine.mjs` · `src/engine-runner.mjs` 로 돈다. 옛 엔진 파일 네 개(`src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs`)를 지우고, 새 엔진이 아직 그 파일에서 가져다 쓰는 함수를 제자리로 옮긴다. README · `package.json` · `claude-peer doctor` 를 새 엔진에 맞춘다. 이 카드가 끝나면 P5(0.3.0 배포)만 남는다. 버전은 이 카드에서 올리지 않는다.

먼저 읽는다: `docs/03-agent-sdk-migration.md` 전체(특히 2.5 ~ 2.8절과 4절 P4 줄. P4 줄에 옮길 함수 목록이 있다), `src/engine.mjs` · `src/engine-runner.mjs` · `src/card.mjs` · `bin/claude-peer.mjs` · `src/index.mjs`, README(영 · 한).

## 사용자 결정 (이미 정해짐)

- 엔진 교체(두 엔진을 두지 않는다). 전용 설정 폴더 + `settingSources: ['user','project']`(신뢰하지 않은 폴더는 `['user']`), auto memory 읽기 전용, 0.2.2 의 경로 · 신뢰 · memory 경계는 엔진이 지킨다. `--context` 기본값은 0.2.2 와 같다(ask · serve · tui 꺼짐, card 늘 켬). `autoCompactWindow` 300000.
- `--max-threads`(2026-12-12, k66 c8): thread 대응 파일의 보존 개수(`ThreadSessionStore` 의 `limit`, 지금 상수 256)에 연결하고 기본값을 256 으로 바꾼다. 플래그 · 환경 변수 `CLAUDE_PEER_MAX_THREADS` · config 키 `maxThreads` 의 이름은 그대로 둔다. `--help` · README 의 설명을 새 뜻으로 고친다.
- `Bash` 범위는 0.2.2 와 같게 둔다. OS 샌드박스는 보류 카드 k60 이다.

## 범위

1. 옮기기: 4절 P4 줄의 함수를 새 모듈로 옮긴다(모듈 이름 · 나누는 기준을 정하고 이유를 적는다. 예: 경로 판정, 규약 문맥 판정, 자식 환경). 옮긴 함수의 동작은 바꾸지 않는다. import 하는 곳을 모두 고친다.
2. 지우기: 옛 엔진 파일 네 개와, 지운 코드만 시험하던 `test/` 의 사례 · 파일(`test/agent.test.mjs` 등). 옮긴 함수를 시험하던 사례는 지우지 않고 import 만 고친다. 지운 사례 이름 목록과 이유를 `[result]` 에 적는다.
3. `EngineTaskRunner.listModels` 가 `AnthropicClient` 로 `/v1/models` 를 부르는 자리: SDK 의 방법(예: query 의 `supportedModels()`)이나 그 한 요청만 하는 작은 함수 중에서 고르고 이유를 적는다. 모델 목록이 쓰이는 화면(tui · attach 의 모델 고르기)이 그대로 되는지 본다.
4. `src/index.mjs` 의 공개 export: `ClaudePeerAgent` 등 지운 것을 뺀다. 0.x 라 공개 API 가 바뀌어도 되지만 README 에 바뀐 export 를 적는다.
5. `claude-peer doctor`: `buildContext` 대신 새 엔진의 상태를 낸다. SDK 실행 파일 경로 · 버전, 전용 설정 폴더와 그 링크(CLAUDE.md · rules · skills), 작업 폴더 신뢰 여부와 그에 따른 `settingSources`, auto memory 폴더, `--context` 값. 실행 파일이 없거나 실행되지 않으면 실패를 내고 종료 코드가 0 이 아니다.
6. README(영 · 한)와 `package.json`: zero-dependency 설명 · `description` · `keywords` 의 `zero-dependency`, 의존성(SDK 0.3.341 · zod 4.6.7)과 설치 크기(실측해서 적는다), 인증(`CLAUDE_PEER_API_KEY` 가 자식의 `ANTHROPIC_API_KEY` 가 된다), 규약 문맥 절(0.2.2 의 `src/context.mjs` 설명을 엔진의 `settingSources` · 전용 설정 폴더 설명으로), 네트워크 설정(timeout · 재시도), `--max-threads`. 영 · 한 판본이 같은 내용이어야 한다.
7. 문서: 2.8절 뒤에 P4 결과 절, 4절 P4 줄을 끝난 것으로, 1절 요약표의 0.3.0 열을 실제 값으로 고친다.

## 확인 (실제 실행, 새 시험 파일 없이)

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | `git grep` 으로 지운 네 파일을 import · require 하는 곳이 0건 | - |
| 2 | `claude-peer doctor` 가 SDK 실행 파일 버전(2.1.341)과 위 5 의 항목을 낸다(임시 HOME) | 실행 파일 경로를 틀리게 주면 실패를 내고 종료 코드가 0 이 아니다 |
| 3 | serve · tui · ask · card 를 한 번씩 실제로 돌려(haiku 또는 모의 API) 지우기 전과 같은 결과다. 특히 경로 가드(작업 폴더 밖 Read 거절)와 신뢰하지 않은 폴더의 `settingSources` 가 옮긴 뒤에도 같다 | 옮긴 판정 함수 하나를 빈 함수로 바꾼 판에서 경로 가드가 뚫리는 것을 본다 |
| 4 | `--max-threads 2` 로 띄운 serve 에 thread 3개를 보내면 thread 파일 항목이 2개다. 기본은 256 | 연결하지 않은 판은 3개 |
| 5 | 모델 목록 화면(또는 그 함수)이 모델 이름을 낸다 | - |
| 6 | `npm pack --dry-run` 의 파일 목록에 지운 파일이 없고, 새 모듈이 있다 | - |

`npm test` 종료 코드 0. 사례 수는 지운 사례만큼 줄어든다. 그 밖의 사례 이름 · 단언은 바뀌지 않는다.

## 하지 않을 것

- `package.json` 의 `version` 을 올리지 않는다(P5). npm 배포 · push 를 하지 않는다.
- skill-kanban · peer-bridge 저장소를 고치지 않는다.
- 사용자 broker(`~/.peer-bridge`, pbridged pid 76466)를 건드리지 않는다. broker 가 필요한 확인은 격리 pbridged 로 한다.
- 실제 `~/.claude-peer` · `~/.config/claude-peer/.env`(키는 스크립트 안에서만 읽는다) · `~/.claude.json` · memory 폴더를 대상으로 시험하지 않는다.
- worktree 의 `node_modules` 를 심볼릭 링크로 두면 끝내기 전에 지운다(`uk merge` 가 거절한다). 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $0.50 이내다(아래 규칙의 $0.30 을 이 카드에서는 $0.50 으로 바꾼다).

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 이 빈 상태.
2. 확인 6가지마다 명령 · 정상 판 · 깬 판의 출력 핵심 줄.
3. 옮긴 함수 → 새 모듈 대응표, 지운 시험 사례 목록과 이유, `listModels` 방법.
4. 비용 합계, `npm test` 종료 코드와 사례 수(전 · 후).

## 참고

k62 ~ k66 done 카드, milestone k61, k60(샌드박스, 보류).

## 모든 코드 카드에 걸리는 규칙

- 바꾼 것은 그 카드 세션의 worktree 브랜치에 커밋한다. push 하지 않는다. 공유 작업 트리에 `git apply` 하지 않는다. 합치는 것은 메인 세션이 검토한 뒤 하는 `uk merge` 다(uhd-kanban `uk run` 의 배정 지시와 같다).
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. npm 패키지를 새로 더하지 않는다(SDK 교체 milestone k61 이 고정한 `@anthropic-ai/claude-agent-sdk` 는 예외).
- 단위 시험 금지(`~/.claude/CLAUDE.md` §16)는 적용한다(2026-12-11 사용자 결정). `test/` 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 기능은 격리 pbridged · 실제 claude-peer 프로세스 · 모의 API 서버로 실행해 확인하고, 실행 스크립트는 저장소 밖(그 세션의 job tmp)에 둔다. 확인마다 고장 판의 실패 출력을 먼저 보고 고친 판의 출력을 본다. `[result]` 에 확인마다 명령과 두 출력의 핵심 줄을 적는다. 기존 시험은 지우지 않고, 동작이 바뀌어 틀리게 된 기존 단언만 고친다.
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k67 at=2026-12-13T02:08:32Z

claude --bg 로 시작했다. session=110d4a5f-4ec6-4254-9c66-ef073a5385ff model=opus(model:deep) effort=medium

### c2 [progress] from=k67 to=main at=2026-12-13T02:11:08Z

worktree worktree-k67-p4-remove-old-engine 에서 시작. 읽기 끝: 옮길 함수 소비자 전수(engine · engine-runner · card · bin · index · test). bin 의 doctor --probe-api 와 models(--probe)도 AnthropicClient 를 써서 함께 바꾼다. 모듈 안: src/paths.mjs(경로 판정) · src/conventions.mjs(규약 문맥 판정) · src/child-env.mjs(자식 환경) · src/models-api.mjs(/v1/models 한 요청), peer_send 정의와 시스템 프롬프트는 유일한 소비자 engine-runner.mjs 로. 다음: 옮기기 · 지우기.

### c3 [progress] from=k67 to=main at=2026-12-13T02:18:38Z

커밋 e859115: 옛 엔진 4개 파일 삭제, 함수 이동(src/paths.mjs · src/child-env.mjs · src/conventions.mjs · src/models-api.mjs, peer_send 정의 · 시스템 프롬프트는 engine-runner.mjs), doctor 를 엔진 상태로, --max-threads 를 thread 파일 한도(기본 256)에, 실행 파일 설정 CLAUDE_PEER_CLAUDE_EXECUTABLE 추가. npm test 71 → 54(지운 사례 17), 종료 코드 0. 다음: 실행 확인 1 ~ 6, README · package.json · 문서.

### c4 [progress] from=k67 to=main at=2026-12-13T02:22:30Z

확인 1 ~ 6 실행 끝(모의 API · 격리 pbridged · 임시 HOME, 실제 API 는 models GET 과 doctor --probe-api haiku 1회 $0.000303). ask · serve · tui · card 모두 지우기 전 판(e859115 의 부모)과 같은 결과, 깬 판(createReadOnlyFolderCheck 를 늘 true)에서 SECRET 표식을 읽음. --max-threads 2 → 2개, 끊은 판 3개. 다음: README(영 · 한) · package.json · docs P4 절.

### c5 [result] from=k67 to=main at=2026-12-13T02:28:46Z

커밋: worktree 브랜치 worktree-k67-p4-remove-old-engine 의 e859115(옛 엔진 4개 파일 삭제 · 함수 이동 · doctor · --max-threads) 와 0846920(README 영 · 한 · package.json · docs 2.9절). 6787d4c 의 자손이다. git status --porcelain 은 비어 있다(node_modules 링크 지웠다). push · 버전 변경 없음.

옮긴 함수 → 모듈(나눈 기준: 무엇을 판정하는가)
- isPathInside · resolveSafePath → src/paths.mjs (경로 판정)
- PARENT_SESSION_ENV · dropParentSessionEnv · buildSanitizedCommandEnv → src/child-env.mjs (자식 프로세스 환경)
- isTrustedFolder · resolveProjectRoot · memoryDirFor · collectSkills · 읽기 전용 폴더 목록 → src/conventions.mjs (규약 문맥 판정). 엔진이 collectSkills · createConventionTools 를 쓰던 자리는 읽기 전용 폴더 판정 하나뿐이라 createReadOnlyFolderCheck({cwd, homeDir}) 로 묶었다. 엔진이 플러그인을 넘기지 않아 플러그인 분기는 옮기지 않았다
- AnthropicClient.listModels → src/models-api.mjs listModels
- DEFAULT_SYSTEM_PROMPT · PEER_SEND_DEF · callPeerSend → src/engine-runner.mjs (export 안 함, 쓰는 곳이 EngineTaskRunner 하나)

listModels: SDK Query.supportedModels() 대신 GET /v1/models 요청 하나. supportedModels() 는 떠 있는 query(claude 자식 프로세스)가 필요하고 Claude Code 의 모델 선택지(value · displayName)를 돌려줘 API 모델 id 목록 · 단가표와 맞지 않는다.

더한 것: CLAUDE_PEER_CLAUDE_EXECUTABLE · config.json claudeExecutable(SDK pathToClaudeCodeExecutable), probeEngine(doctor --probe-api · models --probe 의 엔진 query), DEFAULT_MAX_THREADS 256 이 THREAD_SESSIONS_LIMIT 를 대신한다.

확인(모의 API · 격리 pbridged · 임시 HOME. 명령은 job tmp 의 c2.zsh · c3ask.zsh · c3tui.zsh · c3card.zsh · c4serve.zsh · c5.zsh · creal.zsh)
1. git grep 으로 4개 파일 import · require: 0건(종료 코드 1).
2. doctor --context: 「Claude Code:  OK 2.1.341 (…/claude-agent-sdk-darwin-arm64/claude, …)」, Config dir 와 link 3줄(CLAUDE.md · rules · skills), 「Context: on (--context; trusted folder=yes, settingSources=["user","project"])」, 「Auto memory: …/memory (read-only)」, 종료 코드 0. 신뢰하지 않은 폴더 settingSources=["user"]. 깬 판 CLAUDE_PEER_CLAUDE_EXECUTABLE=/nonexistent/claude: 「Claude Code:  FAILED (spawnSync /nonexistent/claude ENOENT)」 종료 코드 1, /usr/bin/false: 「FAILED (exit 1)」 종료 코드 1.
3. ask · serve · tui · card 모두 지우기 전 판(6787d4c)과 같은 출력: 밖의 Read 는 「PreToolUse:Read hook error: "…/home/secret.txt" is outside the working folder …」, 요청 표식은 신뢰하지 않은 폴더 KITE-3301,PROBE-7781(PROJ-5150 · WREN-4471 없음), 신뢰한 폴더 4개 모두. 깬 판(createReadOnlyFolderCheck 가 늘 true): 「RESULT false 1 SECRET-9182」.
4. serve 에 thread 3개: --max-threads 2 → thread 파일 2개(T3 · T2), 플래그 없이 3개(store.limit 256), 깬 판(limit 를 넘기지 않음) → 3개.
5. tui /models 「Models: claude-haiku-5-5, claude-sonnet-5-5, mock-model-x」, models 명령 같은 3개(종료 코드 0). 실제 API models 와 doctor --probe-api --model haiku 「API Probe: OK claude-haiku-5-5 ($0.000303)」. 깬 판 --base-url http://127.0.0.1:9: 「Error: fetch failed」 종료 코드 1.
6. npm pack --dry-run: 파일 16개, agent · tools · context · anthropic 없음, paths · child-env · conventions · models-api 있음. 압축 90.5 kB.

npm test: 지우기 전 71개 통과 → 지운 뒤 54개 통과, 둘 다 종료 코드 0. 남은 사례 이름 · assert 는 그대로이고, 예외로 context.test 의 「gives a worktree …」 · 「uses the working directory …」 는 같은 사례 안의 buildContext assert 를 지웠다(resolveProjectRoot · git assert 는 남김).

지운 사례 17개(모두 지운 코드만 시험)
- agent.test: executes read/write/edit/run_command/peer_send safely…, enforces read-only mode and truncates large output (createToolset · truncateOutput); injects ephemeral cache_control…, retries HTTP 429 and completes a multi-turn tool_use ReAct loop, stops cleanly when budget cap is exceeded…, prunes long history without breaking tool_use / tool_result pairs (applyPromptCaching · AnthropicClient · ClaudePeerAgent · pruneThreadHistory)
- k8.test: streams SSE and parses tool json, JSON response invokes onTextDelta once; setCredentials/listModels (AnthropicClient); list_files works in read-only; setReadOnly toggles, agent events, settings, max_tokens warning (createToolset · ClaudePeerAgent)
- context.test: runs no command from the repository config…, keeps project imports inside the working directory…, holds back another folder of the same repository…, confines the imports of CLAUDE.md files…, treats a rule linked to outside the project… (buildContext · createConventionTools)
- tui-session.test: sends output_config.effort, retries once without output_config on HTTP 400… (AnthropicClient.createMessage)

README: zero-dependency 문구 · 배지 삭제, 의존성 2개와 설치 크기(macOS arm64, npm install 106개 패키지, du -sh node_modules 367M, 그중 실행 파일 패키지 299M), 인증(키가 claude 자식의 ANTHROPIC_API_KEY), 규약 문맥 절을 settingSources · 설정 폴더 · 경로 가드로 다시 썼다, 네트워크 제한 표, --max-threads 기본 256, 지운 · 더한 export 표. docs: 2.9절 추가, 1절 0.3.0 열 실측값, 4절 P4 줄 끝남 표시.

비용 합계: $0.000303(실제 API 1회). 나머지는 모의 API.

남은 것: Bash 는 0.2.2 처럼 경로 검사가 없다(k60). 설치 크기는 darwin-arm64 에서만 쟀다.

### c6 [assign] from=main to=k67 at=2026-12-13T02:30:07Z

recover 로 이어 갔다(state done, --force). claude --bg --resume 110d4a5f-4ec6-4254-9c66-ef073a5385ff → session=2ede7193-d152-4870-9409-97a58c7badd4

### c7 [answer] from=claude-peer-main to=k67 at=2026-12-13T02:30:11Z

c5 검토: 합치기 전에 한 가지를 더 한다.

지운 context.test 사례 5개(runs no command from the repository config… · keeps project imports inside the working directory… · holds back another folder of the same repository… · confines the imports of CLAUDE.md files… · treats a rule linked to outside the project…)는 buildContext 를 시험했지만, 지킨 것은 0.2.2 의 보안 경계다. 엔진에서는 같은 일을 claude 자식(Claude Code)이 하므로 그 경계가 남는지 아무도 재지 않았다. 특히 첫 사례: 0.2.2 는 신뢰하지 않은 폴더에서 git status 를 건너뛰어 저장소 config 의 core.fsmonitor · filter 명령이 실행되지 않았다. 엔진의 claude 자식이 --context 로(card 는 늘) 신뢰하지 않은 폴더에서 git 을 실행하면 그 폴더의 config 명령이 돈다.

할 일:
1. 다섯 가지 경계를 엔진으로 잰다(모의 API · 임시 HOME, 요청 본문에서 표식을 찾는다). 대상은 ask --context · serve --context · card. 지운 사례의 준비(main 의 test/context.test.mjs 57 ~ 165행)를 그대로 쓴다. 신뢰한 폴더 판에서 표식이 나타나는 것으로 확인이 실제로 도는지 본다.
2. 경계가 새는 것은 엔진에서 0.2.2 와 같게 되살린다(2026-12-12 사용자 결정 k63 c7 「0.2.2 의 경계를 엔진에 되살린다」의 범위다). 예: 신뢰하지 않은 폴더에서 includeGitInstructions false 로 git 실행이 실제로 멈추는지 재고, 멈추지 않으면 다른 방법을 찾는다. 깬 판에서 표식이 나타나는 것을 본다. 되살릴 방법이 없으면 고치지 말고 [question] 으로 선택지와 함께 올리고 멈춘다.
3. 다섯 사례는 지우지 말고 같은 이름으로 test/context.test.mjs 에 두되 엔진 + 모의 API 로 같은 성질을 단언하게 고친다(k65 가 bridge.test 를 고친 방식). 사례 이름 · 개수는 지우기 전과 같다(지운 사례는 17 → 12). 엔진으로 옮길 수 없는 사례는 이유를 적는다.
4. docs 2.9절에 다섯 경계의 결과 표(0.2.2 · 엔진 · 깬 판)를 더한다.

끝난 판정: 다섯 경계마다 정상 판 · 깬 판의 출력 핵심 줄, npm test 종료 코드와 사례 수, git status --porcelain 빈 상태(node_modules 링크 지우기). 비용 합계 $0.50 이내 그대로.

### c8 [result] from=k67 to=main at=2026-12-13T02:37:33Z

c7 처리. 커밋 5c6b164(worktree-k67-p4-remove-old-engine, 앞 커밋 e859115 · 0846920 위). git status --porcelain 빈 상태(node_modules 링크 지웠다). push 없음.

다섯 경계 측정(job tmp 의 bound.mjs, 모의 API · 임시 HOME, 준비는 6787d4c test/context.test.mjs 57 ~ 165행, 표식만 MARK_X → X-90nn). ask --context 와 card 결과가 같았다. serve 는 같은 EngineTaskRunner 로 도는 npm test 사례로 확인했다.
1. 신뢰하지 않은 폴더의 저장소 config 명령: 고치기 전 엔진은 요청에 git status 가 있었고 git status · log · config --list · rev-parse 를 실행했다. 모든 git 호출에 -c core.fsmonitor= -c core.hooksPath=/dev/null 가 붙어 표식 파일은 0개였다(신뢰한 폴더도 0개, 「taken with the repository's own git filters off」). 0.2.2 는 git status 를 읽지 않았으므로 고쳤다: 신뢰하지 않은 폴더의 query 에 includeGitInstructions false(src/engine.mjs engineSettings 의 trusted). 고친 뒤: 요청에 git status 없음, git 호출은 ls-files · remote 2개뿐. 깬 판(그 줄을 뺀 판): context.test 첫 사례 실패. 대조: 같은 저장소에서 git status --short 를 그대로 실행하면 ran-filter · ran-fsmonitor 가 생긴다.
2. 작업 폴더 밖 import: 신뢰한 저장소에서 INSIDE-9004,USER-9002(SECRET · LINKED 없음). 깬 판(엔진 설정 폴더 .claude.json 에 외부 import 승인): INSIDE-9004,LINKED-9003,PLAIN-9009,SECRET-9001,USER-9002.
3. 하위 폴더: cwd sub → NEAR-9006,ROOT-9007,USER-9002, 저장소 루트 → INSIDE · NEAR · ROOT · RULE · USER.
4. 파일 도구로 읽힌 하위 CLAUDE.md: Read sub/a.txt 뒤 NESTED-9008,USER-9002(SECRET 없음). 승인 판에서는 SECRET-9001 이 나타났다.
5. 밖으로 링크된 rules: 시작 · Read a.txt 뒤 모두 ABOVE-9012,LOCAL-9011,USER-9002(PLAIN · SCOPED 없음). 승인 판에서 PLAIN-9009 가 나타났다.
2 ~ 5 는 Claude Code 가 0.2.2 와 같게 막아 코드를 고치지 않았다.

0.2.2 와 다른 점 두 가지(유출이 아니라 엔진이 더 적게 넣는 쪽):
- 신뢰하지 않은 폴더에서 0.2.2 는 프로젝트 CLAUDE.md 를 읽었고 엔진은 settingSources ["user"] 라 읽지 않는다. 그래서 2 ~ 5 는 신뢰한 폴더에서 쟀다.
- 사용자 ~/.claude.json 의 외부 import 승인은 엔진에 전달되지 않는다(Claude Code 는 엔진 설정 폴더의 자기 .claude.json 을 읽는다). 0.2.2 는 그 승인이 있으면 넣었다. 필요하면 별도 결정이다.

test/context.test.mjs: 다섯 사례를 같은 이름 · 같은 순서로 되살렸다. EngineTaskRunner + 파일 안 모의 SSE 서버로 요청 본문의 MARK_* 를 단언한다. 바뀐 단언: 첫 사례의 대조가 「신뢰한 판에서 표식 생김」 대신 「git status --short 가 표식을 만든다」(엔진은 신뢰한 폴더에서도 명령을 실행하지 않는다), 둘째 사례의 승인 판은 엔진 설정 폴더의 .claude.json. 깬 판 settingSourcesFor 가 늘 [] → 다섯 사례 모두 실패.

npm test: 59개 통과, 종료 코드 0(지우기 전 71, c5 때 54). 59개의 이름은 모두 지우기 전 판에 있다(comm: 전에만 12개, 뒤에만 0개). 지운 사례 17 → 12.
README(영 · 한): 규약 문맥 표의 git 줄, git · 외부 import 설명 두 줄. docs 2.9절: 「0.2.2 의 규약 문맥 경계(검토 c7)」 표(0.2.2 · 엔진 · 깬 판)와 npm test 수.

비용: 이번 추가분 $0(전부 모의 API). 카드 합계 $0.000303 그대로.

### c9 [user-decision] from=claude-peer-main to=k67 at=2026-12-13T07:41:34Z

결정(사용자 선택, 2026-12-13): uk merge 로 main 에 합치고 push(5c6b164). 다음은 P5(0.3.0 배포) 카드.
