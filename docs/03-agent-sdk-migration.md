# Agent SDK 교체 전략

작성: 2026-12-11. 대상: claude-peer 0.2.2(e3fbf51) → 0.3.0.

사용자 결정(2026-12-11): 「agent sdk는 두 엔진이 아니라 SDK로 교체. 교체 전략 필요」. 실행 엔진을 두 개 두고 고르게 하는 안(평가 보고서의 권장 B)은 채택하지 않았다. claude-peer 가 직접 구현한 실행 엔진을 Claude Agent SDK(`@anthropic-ai/claude-agent-sdk`)로 바꾸고, 옛 엔진은 지운다.

근거 문서는 peer-bridge 저장소의 `examples/topdown-shooter/docs/evaluation/README.md` 10절(평가)과 같은 폴더의 `observations.md`(O-번호)다.

## 1. 요약

| 항목 | 0.2.2 | 0.3.0(교체 후) | 근거 |
|---|---|---|---|
| 실행 엔진 | 직접 구현 2,646줄(`src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs`) | SDK 의 `query()` | 평가 10.1절 |
| 의존성 | 0개, npm 패키지 313,526 B | 105개, `node_modules` 372 MB(그중 Claude Code 실행 파일 304 MB) | 2절 실측 |
| 프로세스 | serve · card 프로세스 하나 | query 하나마다 `claude` 자식 프로세스 하나(자손 RSS 합 176 ~ 187 MB) | 2절 실측 |
| 다시 띄운 뒤의 thread | 메모리의 `Map` 이라 사라진다(O-16) | SDK 세션 파일에서 `resume` 으로 이어 간다 | 2절 실측 |
| 긴 thread | 메시지 24개에서 자른다(`pruneThreadHistory`) | SDK 의 자동 compact | 실측하지 않았다(P0) |
| 네트워크 오류 재시도 | 3번, 약 3.5초 안에 포기(O-23) | `CLAUDE_CODE_MAX_RETRIES`(기본 10번), 연결 거부에서 183초 동안 다시 시도했다 | 2절 실측 |
| Claude Code 문맥 읽기 | `src/context.mjs` 가 다시 구현 | `settingSources` · `CLAUDE_CONFIG_DIR` 로 Claude Code 가 직접 읽는다 | 결정 필요(7절) |
| Claude Code 세션과 메시지 | 없다. peer-bridge 를 거친다 | SDK 세션에 `ListAgents` · `SendMessage` 도구가 있다. 사용자의 설정 폴더로 띄우면 이 Mac 의 Claude Code 세션 8개를 보고 메시지를 보냈다 | 2절 실측 |
| 남는 코드 | - | `src/bridge.mjs` · `src/card.mjs` · `src/session.mjs` · `src/tui.mjs` · `src/config.mjs` · `bin/claude-peer.mjs`(엔진 호출 자리만 바뀐다) | 평가 10.1절 |

## 2. 실측

2026-12-11 에 `docs/03-agent-sdk-probe.mjs` 로 쟀다. 조건은 다음과 같다.
- 환경: Mac Studio(darwin-arm64), Node 26.10.0, `@anthropic-ai/claude-agent-sdk` 0.3.341(같이 설치된 실행 파일 `claude --version` 은 2.1.341), 모델 `claude-haiku-5-5`.
- 격리: 자식 `claude` 의 환경을 `env` 로 모두 정했다(`HOME` · `CLAUDE_CONFIG_DIR` 은 임시 폴더, `settingSources: []`). 사용자의 `~/.claude/projects` 에 생긴 세션 파일은 0개였다.
- 인증: `CLAUDE_PEER_API_KEY` 의 값을 자식 환경의 `ANTHROPIC_API_KEY` 로 넣었다.
- 비용: 결과를 남긴 11회(연결 거부 3회는 $0)의 `total_cost_usd` 합은 $0.0072 다. `env scrub` 1회와 `kill -9` 로 끝낸 `remember` 1회는 비용을 기록하지 않았다.
- 예외: `messaging user-config` 와 `send` 는 사용자의 `HOME` 과 기본 설정 폴더(`~/.claude`)로 띄웠다(`settingSources: []` 는 같다). 그 두 세션의 대화 기록은 `~/.claude/projects/` 에 남았다.

다시 재는 명령:

```sh
mkdir -p /tmp/sdk-probe && cd /tmp/sdk-probe && npm init -y && npm install @anthropic-ai/claude-agent-sdk@0.3.341
cd <claude-peer 저장소>
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe basic
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe env          # 그리고 env scrub
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe mcp
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe messaging     # 그리고 messaging user-config
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe send <세션 이름>
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe deadurl 0    # 그리고 2, 값 없이(기본값)
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe remember &   # sleep 90 이 시작되면 그 node 를 kill -9
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe resume <session id>
```

### 2.1 설치

| 항목 | 값 |
|---|---|
| `npm install` | 105개 패키지, 8.5초 |
| `node_modules` 전체 | 372 MB |
| `@anthropic-ai/claude-agent-sdk-darwin-arm64`(Claude Code 실행 파일) | 304 MB |
| `@anthropic-ai/sdk` · `zod` · `@modelcontextprotocol` · SDK 본체 | 31 MB · 8.1 MB · 6.1 MB · 5.0 MB |
| 플랫폼 패키지(`optionalDependencies`) | 8개: darwin-arm64 · darwin-x64 · linux-x64 · linux-arm64 · linux-x64-musl · linux-arm64-musl · win32-x64 · win32-arm64 |
| `peerDependencies` | `zod` ^4.0.0 · `@anthropic-ai/sdk` >=0.93.0 · `@modelcontextprotocol/sdk` ^1.29.0 |
| `engines.node` | >=18.14.0 |

### 2.2 실행

| 시험 | 결과 |
|---|---|
| `basic`(「OK」 한 마디) | init 메시지까지 2,295 ~ 2,607 ms(설정 폴더를 처음 쓸 때), 끝까지 4,156 ~ 4,370 ms. 같은 설정 폴더로 다시 실행하면 init 까지 79 ~ 731 ms 였다. 자손 프로세스는 `claude` 1개, RSS 합 최대 181 MB |
| `env`(Bash 도구 자식의 환경 변수 이름) | `ANTHROPIC_API_KEY` · `CLAUDECODE` · `CLAUDE_CODE_SESSION_ID` · `CLAUDE_CODE_CHILD_SESSION` · `CLAUDE_CODE_MESSAGING_SOCKET` · `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CONFIG_DIR` · `CLAUDE_PID` 와 호출자가 넣은 `PROBE_MARKER` 가 들어 있었다 |
| `env scrub`(`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`) | `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CONFIG_DIR` 가 빠졌다. `CLAUDE` 로 시작하는 변수 13개는 남았다(`CLAUDECODE` · `CLAUDE_CODE_SESSION_ID` · `CLAUDE_CODE_CHILD_SESSION` · `CLAUDE_CODE_MESSAGING_SOCKET` · `CLAUDE_PID` 등). 그중 9개는 0.2.2 의 `PARENT_SESSION_ENV`(`src/tools.mjs`, 20개)에 있고, `CLAUDE_AGENT_SDK_VERSION` · `CLAUDE_CODE_EXECPATH` · `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS` · `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` 4개는 없다 |
| `mcp`(`createSdkMcpServer` + `tool('peer_send')`) | init 의 도구 목록에 `mcp__peers__peer_send` 1개, MCP 서버 상태 `connected`(source `sdk`). handler 가 `{ to: 'review', text: 'hello' }` 로 1번 불렸다 |
| `remember` 뒤 `kill -9`, 그다음 `resume` | node 를 `kill -9` 로 끝내고 2초 뒤(`pgrep`)에 자식 `claude` 가 부모 1(launchd)로 남아 있었고 그 Bash 자식 `sleep 90` 도 돌고 있었다. 이어서 `resume` 을 끝낸 시점(`ps`)에는 둘 다 없었다. 정확히 언제 끝났는지는 재지 않았다. `resume` 은 같은 session id 로 이어 갔고, 앞에서 준 낱말 `ZEBRA-7341` 을 답했다($0.00106) |
| `deadurl`(`ANTHROPIC_BASE_URL=http://127.0.0.1:9`, 연결 거부) | `CLAUDE_CODE_MAX_RETRIES` 0: 1,222 ms, 2: 3,027 ms, 지정하지 않음(기본 10): 183,234 ms 뒤에 끝났다 |
| 오류 결과의 모양 | `result` 메시지의 `subtype` 이 `success` 이고 `is_error` 가 `true` 였다(`result`: `API Error: Connection refused …`). 그 메시지 뒤에 async iterator 가 `Error`(`errorClass: 'error_result'`)를 던졌다 |
| `messaging`(임시 설정 폴더) | init 의 도구 23 ~ 24개에 `ListAgents` · `SendMessage` 가 있었다. `ListAgents` 는 다른 세션을 0개 보였다(「No reachable agents」) |
| `messaging user-config`(사용자의 설정 폴더) | `ListAgents` 가 이 Mac 의 Claude Code 세션 8개(`decide-repo-policy-issues` · `skill-kanban-handoff` · 이 문서를 쓴 세션 등)를 보였다. SDK 세션 자신의 이름은 `work-d1` 로 정해졌다 |
| `send`(사용자의 설정 폴더) | `SendMessage` 로 이 문서를 쓴 Claude Code 세션에 한 줄을 보냈고, 그 세션에 `cross-session-message` 로 도착했다(보낸 쪽 이름은 SDK 세션이 스스로 정한 이름이었다). `SendMessage` 는 지연 로드 도구라 처음에 `tool_reference` 를 거쳐 turn 이 3개였다 |
| 세션 파일 | `CLAUDE_CONFIG_DIR/projects/<cwd 를 바꾼 이름>/<session id>.jsonl`. `remember` · `resume` 의 파일은 59줄이고 그중 `type` 이 `user` · `assistant` 인 줄 12줄이 모두 문자열 `cwd` · `timestamp` · `sessionId` 와 `message.role` 을 가졌고, `assistant` 줄은 `message.stop_reason`(`tool_use` · `end_turn`)을 가졌다. uhd-kanban `docs/executor-contract.md` 4절의 대화 기록 형식과 같다 |

### 2.3 재지 않은 것

| 항목 | 왜 필요한가 | 잴 단계 |
|---|---|---|
| 자동 compact 가 시작되는 문맥 크기와 그 비용 | 메인 thread 가 이 시험에서 가장 비싼 몫이었다(평가 5절) | P0 |
| `settingSources: ['project']` 가 사용자 `~/.claude/CLAUDE.md` 를 읽는지 | 7절의 결정이 이 값에 달렸다 | P0 |
| 인터넷이 1분 끊길 때(연결 거부가 아니라 응답 없음)의 동작 | O-23 의 실제 상황이다 | P0 |
| `settingSources: []` 로 사용자의 설정 폴더를 쓸 때 사용자 훅 · 플러그인이 실행되지 않는지 | 7절 첫 결정의 ② 가 이 값에 달렸다 | P0 |
| 같은 임시 설정 폴더를 쓰는 SDK 세션끼리 `ListAgents` 로 서로 보이는지 | ① 을 고르면 메인과 카드 사이의 메시지 수단이 된다 | P0 |
| SDK 세션의 이름을 호출자가 정하는 방법 | `SendMessage` 의 받는 이름이 된다(지금은 SDK 세션이 스스로 정했다). `sdk.d.ts` 에 `title` 옵션이 있다 | P0 |
| `settingSources` 에 `'user'` 를 넣을 때 사용자 훅(SessionStart 등)이 query 마다 실행되는지와 그 시간 | query 마다 `claude` 프로세스가 새로 뜬다. 사용자 `~/.claude/settings.json` 에 훅이 있다 | P0 |
| API 키로 띄운 SDK 세션에 claude.ai 커넥터(MCP)가 보이는지 | 게임 시험의 효과음 피어(cc:shooter-sound)가 claude.ai 의 ElevenLabs 커넥터를 썼다 | P0 |
| 저장소의 `node_modules`(SMB 공유 `~/LOCAL` 위)에 설치한 SDK 의 `claude` 실행 파일이 실행되는지 | 2절의 실측은 로컬 디스크(`$CLAUDE_JOB_DIR/tmp`)에 설치해서 했다. SMB 위에 새로 쓴 실행 파일은 처음 실행에서 `SIGKILL (Code Signature Invalid)` 로 끝난 사례가 있다. 실패하면 `pathToClaudeCodeExecutable` 로 로컬 디스크의 실행 파일을 가리키는 방법을 잰다 | P0 |
| SDK 세션이 `claude agents` 목록에 나오는지 | 사용자가 background 세션 목록에서 claude-peer 의 세션을 보고 정리할 수 있는지 정한다 | P0 |
| `sessionId`(호출자가 정하는 UUID)와 `resume` + `forkSession` | 카드 session id 를 SDK 세션 id 로 그대로 쓰려면 필요하다(3절) | P0 |
| `permissionMode: 'dontAsk'` 에서 목록 밖 도구가 거절되는지 | read-only 를 `tools` 목록만으로 지키는지 확인 | P1 |
| `maxBudgetUsd` · `maxTurns` 에 걸렸을 때의 `result` 모양 | 카드 `exitReason`(`budget` · `max_turns`)을 정한다 | P1 |
| `includePartialMessages` 로 attach 화면에 글자를 흘려 보내는 것 | `src/tui.mjs` | P2 |

## 3. 대응표

| 기능 | 0.2.2 | 0.3.0 |
|---|---|---|
| task 한 번 실행 | `ClaudePeerAgent.runTurn`(`src/agent.mjs`) | `query({ prompt, options })` 한 번. 결과는 `result` 메시지의 `result` · `is_error` · `total_cost_usd` · `num_turns` · `session_id` |
| thread 문맥 | `threads`(`Map`) + `pruneThreadHistory(24)` | thread_id → SDK session id 대응을 파일(예: `~/.claude-peer/threads/<handle>.json`)에 적고, 다음 task 는 `resume: <session id>` 로 부른다 |
| 읽기 도구 | `read_file` · `list_files` | `Read` · `Glob` · `Grep` |
| 쓰기 도구 | `write_file` · `edit_file` · `run_command` | `Write` · `Edit` · `Bash` |
| `peer_send` | 도구 정의와 handler(`src/tools.mjs`) | `createSdkMcpServer({ name: 'peers', tools: [tool('peer_send', …)] })`. 모델에게 보이는 이름은 `mcp__peers__peer_send` 이므로 시스템 프롬프트의 도구 이름도 바꾼다 |
| read-only · allow-write · accept-from | `src/bridge.mjs` 가 task 마다 정하고 toolset 이 따른다 | 판정은 `src/bridge.mjs` 에 남는다. 그 결과를 `tools` 목록으로 넘긴다: read-only 는 `Read` · `Glob` · `Grep` + `peer_send`, 쓰기 허용은 여기에 `Write` · `Edit` · `Bash`. `allowedTools` 는 자동 승인만 하므로 제한은 `tools` 로 한다 |
| 명령 실행 환경(O-04 · O-20) | `buildSanitizedCommandEnv` 가 `CLAUDE_PEER_*` · `ANTHROPIC_*` 를 지운다 | claude-peer 가 `env` 를 직접 만들어 넘기고(`env` 는 자식 환경을 통째로 바꾼다) `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 을 넣는다. 그래도 남는 `CLAUDE_*` 변수 13개는 Bash 자식이 띄우는 `claude-peer card` 가 자기 `env` 를 만들 때 지운다(지금 `src/card.mjs` 478 · 657행이 `PARENT_SESSION_ENV` 로 하는 일). 목록에 없는 4개(2.2절)를 더한다 |
| Claude Code 문맥 | `src/context.mjs`(CLAUDE.md · import · 메모리 · 스킬 목록 · 훅 · git status) | `settingSources` 와 `CLAUDE_CONFIG_DIR` 로 정한다(7절) |
| 인증 | `CLAUDE_PEER_API_KEY` → `x-api-key` 헤더 | 같은 값을 자식 `env` 의 `ANTHROPIC_API_KEY` 로 넣는다 |
| task 한도 | `--max-budget-usd` · `max_turns`(task 하나) | `maxBudgetUsd` · `maxTurns`(query 하나) |
| 카드 누계 한도 | `remainingLimits`(`src/card.mjs`) | 남는다. 남은 값을 query 마다 `maxBudgetUsd` · `maxTurns` 로 넘긴다 |
| 비용 표시 | `agent.totalCostUsd` | `total_cost_usd` 의 합. summary 에 task 비용과 누계를 따로 적는다(O-22) |
| 오류 판정 | `result.isError` | `is_error` 로 판정한다(`subtype` 이 `success` 여도 오류일 수 있다). iterator 가 던지는 `Error` 를 그 query 의 실패로 잡는다 |
| 네트워크 재시도 | `src/anthropic.mjs` 3번 | `CLAUDE_CODE_MAX_RETRIES`. 값을 설정(`config.json` 또는 `.env`)으로 노출한다 |
| 카드 대화 기록 | claude-peer 가 쓰는 JSONL(`cardTranscriptPath`) | SDK 세션 파일의 경로를 `cards --json` 의 `transcriptPath` 로 낸다. 카드 session id 를 `sessionId` 옵션으로 SDK 세션 id 로 쓴다 |
| 카드 이어 가기(`uk recover` → `--resume`) | 이전 transcript 를 복사하고 `closeInterruptedHistory` | `resume: <이전 id>`, `forkSession: true`, `sessionId: <새 카드 id>` |
| between-turns · idle | `src/card.mjs` 의 반복 | 남는다. 다음 prompt 는 같은 세션의 `resume` query 다 |
| attach 화면 | `agent.onEvent` | SDK 메시지(`assistant` · `user` 의 `tool_result` · `result`)를 같은 이벤트로 바꿔 넘긴다 |

### 3.1 SDK 옵션으로 가져가는 Claude Code 기능

SDK 0.3.341 의 `sdk.d.ts` 를 읽어 옮겼다. 실측하지 않은 줄은 2.3절에 있다.

| Claude Code 의 기능 | SDK 옵션 |
|---|---|
| 내장 도구 | `tools`: 이름 목록, `[]`(모두 끔), `{ type: 'preset', preset: 'claude_code' }`(Claude Code 기본 도구 전부) |
| Claude Code 시스템 프롬프트(작업 폴더 · auto memory · git status 포함) | `systemPrompt: { type: 'preset', preset: 'claude_code', append }` |
| 설정 파일(훅 · 권한 · 플러그인 설정) · CLAUDE.md | `settingSources`: 생략하면 user · project · local 을 모두 읽는다(CLI 기본과 같다). `[]` 는 설정 파일을 읽지 않는다. CLAUDE.md 는 `'project'` 가 있어야 읽는다 |
| 스킬 | `skills`: `'all'` 또는 이름 목록. 생략하면 CLI 기본을 따른다 |
| 플러그인 | `plugins`: `{ type: 'local', path }` 목록(로컬만) |
| 서브에이전트 | `agents` |
| 훅 | `hooks`(코드로 거는 콜백). 설정 파일의 훅은 `settingSources` 를 따른다 |
| MCP 서버 | `mcpServers`. `strictMcpConfig: true` 면 `.mcp.json` · 사용자 설정 · 플러그인의 서버를 읽지 않는다 |
| 권한 · 샌드박스 | `permissionMode`(default · acceptEdits · bypassPermissions · plan · dontAsk · auto) · `canUseTool` · `sandbox` |
| 세션 이름 | `title`(새 세션에만. `resume` 하면 저장된 이름을 쓴다) |

따라오지 않는 것: 터미널 화면(상태 줄 · 단축키 · mod 의 pane), `claude --bg` · `claude rm` 의 background 세션 관리. SDK 세션은 claude-peer 가 띄운 자식 프로세스다.

## 4. 단계

각 단계는 실제 API 로 실행해 확인한다(단위 시험을 새로 쓰지 않는다). 새 확인마다 그 자리를 일부러 깨서 실패하는 것을 출력으로 본 뒤 되돌린다.

| 단계 | 하는 일 | 확인 | 일부러 깨 볼 자리 |
|---|---|---|---|
| P0 | 2.3절의 P0 항목을 잰다. 코드는 바꾸지 않는다 | 이 문서 2절에 값을 더한다 | - |
| P1 | `src/engine.mjs` 를 만든다. 입력: prompt · session id(없으면 새로) · 도구 목록 · 한도 · cwd · env. 출력: 답 · `is_error` · 비용 · turn 수 · session id. `package.json` 에 SDK 를 정확한 버전으로 고정한다 | read-only 목록으로 파일 쓰기를 시키면 거절되고, 쓰기 허용 목록이면 파일이 생긴다. 한도에 걸린 결과를 받는다 | read-only 목록에 `Write` 를 넣으면 파일이 생기는 것을 본다 |
| P2 | serve: `src/bridge.mjs` 의 task 실행을 `src/engine.mjs` 로 바꾸고, thread 대응 파일 · `peer_send` MCP 도구 · attach 이벤트를 붙인다 | 같은 thread 로 메시지 2건을 보내고 그 사이에 serve 를 `kill -9` 뒤 다시 띄운다. 두 번째 답이 첫 메시지 내용을 쓴다. `peer_send` 가 peer-bridge 로 실제 메시지를 보낸다 | thread 대응 파일을 지우고 같은 시험을 하면 두 번째 답이 첫 메시지를 모른다 |
| P3 | card: `src/card.mjs` 의 실행을 `src/engine.mjs` 로 바꾸고 `transcriptPath` 를 SDK 세션 파일로 낸다 | 임시 보드에서 `uk run` · 코멘트 · between-turns · idle_timeout · 한도 중단 · `uk recover` 를 한 번씩 돌린다. `uk` 가 마지막 turn 을 읽는다 | `transcriptPath` 를 없는 파일로 내면 `uk recover` 가 `executors.transcriptMissing` 을 낸다 |
| P4 | 옛 엔진을 지운다: `src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs` 와 그것만 쓰는 `test/` 파일. README 의 의존성 · 설치 크기 · 인증 설명과 `claude-peer doctor` 의 확인 항목(SDK 실행 파일)을 고친다 | `git grep` 으로 지운 모듈을 import 하는 곳이 0건. `claude-peer doctor` 가 실행 파일 버전을 낸다 | 실행 파일 경로를 틀리게 주면 `doctor` 가 실패를 낸다 |
| P5 | 0.3.0 배포(사용자 승인 뒤). 떠 있는 serve 를 새 판으로 다시 띄운다 | `npm view claude-peer version` · `claude-peer --version` | - |

## 5. 되돌리기

엔진을 두 개 두지 않으므로 되돌리기는 판 단위다.
- P4 전까지 옛 모듈은 저장소에 남아 있고, P4 의 커밋을 되돌리면 옛 엔진이 돌아온다.
- 배포 뒤에는 `npm install -g claude-peer@0.2.2` 로 되돌린다. 0.2.2 는 npm 에 그대로 남는다.
- 상태 파일은 필드를 더하기만 한다. 카드 상태 파일에 새 필드를 더하고 옛 필드의 뜻을 바꾸지 않으면 0.2.2 가 0.3.0 의 카드 목록을 읽을 수 있다. thread 대응 파일은 0.3.0 에만 있고 0.2.2 는 읽지 않는다.

## 6. 위험

| 위험 | 크기(실측) | 대응 |
|---|---|---|
| 설치 크기 | 의존성 0개 → 105개, 372 MB | README 에 적는다. 플랫폼 패키지는 그 플랫폼 것 하나만 설치된다 |
| 동시 프로세스 메모리 | query 하나에 176 ~ 187 MB. serve 2개 + 카드 3개면 자식 5개 | `run.max_parallel` 과 함께 README 에 적는다 |
| `kill -9` 뒤 남는 자식 | 2초 뒤에 남아 있었고, `resume` 을 끝낸 시점에는 없었다 | `claude-peer card` 의 stop 은 지금처럼 프로세스 그룹에 신호를 보낸다 |
| Bash 자식의 환경 변수 | scrub 을 켜지 않으면 API 키가 보인다. 켜도 `CLAUDE_*` 변수 13개가 남는다 | `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 을 늘 넣고, P2 에서 `env` 이름 목록으로 확인한다 |
| 오류 결과의 모양 | `subtype` 이 `success` 인 오류가 있었다 | `is_error` 로 판정한다 |
| 버전 결합 | SDK 0.3.341 이 Claude Code 2.1.341 실행 파일을 함께 가져온다 | SDK 버전을 정확히 고정하고, 올릴 때 2절 시험을 다시 돌린다 |
| 인증 | API 키만 쓴다. claude.ai 로그인은 다른 제품에서 쓸 수 없다 | 지금과 같다(`CLAUDE_PEER_API_KEY`) |
| 사용자 훅 · 설정(O-06) | `settingSources` 를 비우지 않으면 사용자 훅이 claude-peer 의 도구 호출에도 걸린다 | 7절 |

## 7. 결정해 줄 것

| 결정 | 선택지 | 권장 |
|---|---|---|
| SDK 의 설정 폴더 | ① `CLAUDE_CONFIG_DIR` 을 claude-peer 전용 폴더로 둔다: 사용자의 `claude --resume` 목록과 섞이지 않는다. 대신 사용자의 Claude Code 세션이 `ListAgents` 에 보이지 않아 `SendMessage` 로 그 세션과 주고받을 수 없다 ② 사용자의 `~/.claude` 를 `settingSources: []` 로 쓴다: Claude Code 세션과 `SendMessage` 로 주고받는다(실측). 대화 기록이 `~/.claude/projects/` 에 섞인다 | ②. 이 시험에서 메인과 모니터 · 카드 사이의 메시지가 늦거나 빠진 문제(O-05 · O-25)를 peer-bridge 없이도 줄일 수 있다. 단 P0 에서 사용자 훅 · 플러그인이 실행되지 않는 것을 확인한 뒤 정한다(O-06) |
| `settingSources` 기본값 | `[]` / `['project']` / `['user', 'project', 'local']`(SDK 기본) | P0 에서 `['project']` 가 무엇을 읽는지 잰 뒤 정한다. 프로젝트 CLAUDE.md 는 카드 작업에 필요하다 |
| 카드의 turn 사이 | ① turn 마다 `resume` 으로 새 query ② 하나의 query 에 prompt 를 이어 넣는다(streaming input) | ①. 상태가 세션 파일 하나에 있어 이어 가기와 같은 길로 처리된다. 비용은 init 까지 79 ~ 731 ms 다 |
| 구현을 맡길 곳 | claude-peer 세션(`decide-repo-policy-issues`)에 P0 ~ P4 를 카드로 / 이 세션이 직접 | claude-peer 세션. 그 저장소의 커밋은 그 세션이 해 왔다 |
