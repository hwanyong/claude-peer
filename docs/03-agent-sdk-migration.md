# Agent SDK 교체 전략

작성: 2026-12-11. 대상: claude-peer 0.2.2(e3fbf51) → 0.3.0.

사용자 결정(2026-12-11): 「agent sdk는 두 엔진이 아니라 SDK로 교체. 교체 전략 필요」. 실행 엔진을 두 개 두고 고르게 하는 안(평가 보고서의 권장 B)은 채택하지 않았다. claude-peer 가 직접 구현한 실행 엔진을 Claude Agent SDK(`@anthropic-ai/claude-agent-sdk`)로 바꾸고, 옛 엔진은 지운다.

근거 문서는 peer-bridge 저장소의 `examples/topdown-shooter/docs/evaluation/README.md` 10절(평가)과 같은 폴더의 `observations.md`(O-번호)다.

## 1. 요약

| 항목 | 0.2.2 | 0.3.0(교체 후) | 근거 |
|---|---|---|---|
| 실행 엔진 | 직접 구현 2,646줄(`src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs`) | SDK 의 `query()`. 감싸는 코드 1,479줄(`src/engine.mjs` 445 · `src/engine-runner.mjs` 608 · `src/conventions.mjs` 259 · `src/paths.mjs` 67 · `src/child-env.mjs` 54 · `src/models-api.mjs` 46, `wc -l`) | 평가 10.1절 · 2.9절 |
| 의존성 | 0개, npm 패키지 313,526 B | `dependencies` 2개(`@anthropic-ai/claude-agent-sdk` 0.3.341 · `zod` 4.6.7). `npm pack` 파일을 `npm install` 하면 패키지 106개, `du -sh node_modules` 367M(그중 `@anthropic-ai/claude-agent-sdk-darwin-arm64` 299M). claude-peer 패키지는 파일 16개, 압축 90.7 kB · 풀면 295.3 kB | 2.9절 · 2.10절 실측 |
| 프로세스 | serve · card 프로세스 하나 | query 하나마다 `claude` 자식 프로세스 하나(자손 RSS 합 176 ~ 187 MB) | 2절 실측 |
| 다시 띄운 뒤의 thread | 메모리의 `Map` 이라 사라진다(O-16) | thread 파일(`~/.claude-peer/threads/<이름>.json`, `--max-threads` 기본 256개)의 SDK 세션 id 로 `resume` 해 이어 간다 | 2.6절 · 2.9절 |
| 긴 thread | 메시지 24개에서 자른다(`pruneThreadHistory`) | SDK 의 자동 compact, `autoCompactWindow` 300000(문턱 267,000 토큰). compact 뒤에도 앞 내용을 답했다 | 2.4절 항목 1 |
| 네트워크 오류 재시도 | 3번, 약 3.5초 안에 포기(O-23) | claude-peer 가 `CLAUDE_CODE_MAX_RETRIES` 6 · `API_TIMEOUT_MS` 60000 · `CLAUDE_STREAM_IDLE_TIMEOUT_MS` 60000 을 준다(설정 `maxRetries` · `apiTimeoutMs` · `streamIdleTimeoutMs`). Claude Code 기본값(10번, 300000 ms)에서는 1분 끊김이 361초 지연이 됐다 | 2.4절 항목 3 · 2.6절 |
| Claude Code 문맥 읽기 | `src/context.mjs` 가 다시 구현 | Claude Code 가 직접 읽는다. `settingSources` `["user","project"]`(신뢰하지 않은 폴더 `["user"]`), `CLAUDE_CONFIG_DIR` 은 `~/.claude-peer/claude-config`(`~/.claude` 의 `CLAUDE.md` · `rules` · `skills` 링크), auto memory 읽기 전용 | 7.1절 · 2.9절 |
| Claude Code 세션과 메시지 | 없다. peer-bridge 를 거친다 | 없다. `tools` 목록(`Read` · `Glob` · `Grep` · `Skill` · `Write` · `Edit` · `Bash`)에 `ListAgents` · `SendMessage` 가 없고, peer-bridge 를 거친다. 목록 없이 사용자의 설정 폴더로 띄우면 이 Mac 의 Claude Code 세션 8개를 보고 메시지를 보냈다 | 2절 실측 |
| 남는 코드 | - | `src/bridge.mjs` · `src/card.mjs` · `src/session.mjs` · `src/tui.mjs` · `src/config.mjs` · `bin/claude-peer.mjs`(엔진 호출 자리가 바뀌었다). 새 모듈은 `src/engine.mjs` · `src/engine-runner.mjs` 와 P4 에서 옮긴 `src/paths.mjs` · `src/child-env.mjs` · `src/conventions.mjs` · `src/models-api.mjs` | 평가 10.1절 · 2.9절 |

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

2.4절(P0)을 다시 재는 명령. `sources` 의 `<임시 폴더>` 는 `~/.claude` 밖에 둔다(2.4절 항목 2). 다른 방식의 `<임시 폴더>` 는 아무 곳이나 되지만 `hooks` 는 그 폴더의 설정 폴더에 훅과 플러그인을 설치하므로 따로 둔다.

```sh
R=$(mktemp -d) && ln -s /tmp/sdk-probe/node_modules $R/node_modules
node docs/03-agent-sdk-probe.mjs $R sources none          # 그리고 project · user · user,project, 각각 네 번째 값 split
node docs/03-agent-sdk-probe.mjs $R sources user,project split,nomark
node docs/03-agent-sdk-probe.mjs $R sources user split,link
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe window
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe compact
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe stall forever 0
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe stall 60     # 그리고 stall 60 2, stall 60 CLAUDE_STREAM_IDLE_TIMEOUT_MS=20000,API_TIMEOUT_MS=20000
node docs/03-agent-sdk-probe.mjs /tmp/hooks-probe hooks none 3   # 그리고 hooks user 3
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe pair         # 그리고 pair probe-x
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe sessionid    # 그리고 sessionid fresh, sessionid nofork
node docs/03-agent-sdk-probe.mjs /tmp/sdk-probe usercfg      # 사용자 HOME · ~/.claude 로 띄운다
PROBE_CLAUDE_EXE=<로컬 설치의 claude> node docs/03-agent-sdk-probe.mjs <SMB 위 설치 폴더> basic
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

P0 항목 열한 가지(자동 compact · `settingSources` 와 CLAUDE.md · 응답 없는 서버 · 사용자 훅 · 플러그인 · SDK 세션끼리 `ListAgents` · 세션 이름 · query 마다 훅 · claude.ai 커넥터 · SMB 위 실행 파일 · `claude agents` 목록 · `sessionId` 와 `forkSession`)는 2026-12-12 에 쟀다. 값은 2.4절에 있다. P1 항목 두 가지(목록 밖 도구의 거절 · 한도에 걸린 `result`)는 2026-12-12 에 `src/engine.mjs` 로 쟀다. 값은 2.5절에 있다. P2 항목(`includePartialMessages`)은 2026-12-12 에 serve 로 쟀다. 값은 2.6절 항목 4 에 있다.

| 항목 | 왜 필요한가 | 잴 단계 |
|---|---|---|
| 사용자 `~/.claude` + `['user']` 에서 사용자의 실제 훅 4 + 3개(SessionStart · PreToolUse)가 query 마다 더하는 시간 | 2.4절 항목 7 은 임시 설정 폴더의 표식 훅으로만 쟀다. 사용자 `~/.claude` 로 `'user'` 를 넣어 띄우지 않았다 | 7절에서 ② + `'user'` 를 고를 때 |
| claude.ai 로그인으로 띄우면 커넥터가 보이는지 | 2.4절 항목 8 은 API 키 + `settingSources: []` 한 조합만 쟀다. 두 원인을 나누지 않았다 | 필요할 때 |

### 2.4 P0 실측

2026-12-12 에 `docs/03-agent-sdk-probe.mjs` 로 쟀다. 조건은 2절과 같다(SDK 0.3.341, 실행 파일 2.1.341, `claude-haiku-5-5`, `$CLAUDE_JOB_DIR/tmp/sdk` 설치). 다르게 둔 것은 세 가지다.
- 항목 2 의 `<임시 폴더>` 는 `$TMPDIR/k62-sources.*` 에 두었다. `~/.claude/jobs/…` 아래에 두었을 때는 조상 폴더의 `~/.claude/CLAUDE.md` 가 project CLAUDE.md 로 읽혔다(항목 2).
- 항목 9 는 SMB 위 `~/LOCAL/01-01_Projects/.sdk-probe-k61` 에 설치했고, 잰 뒤 `rm -rf` 로 지웠다(`du -sh` 380 MB).
- 사용자 HOME 과 `~/.claude` 로 띄운 것은 `usercfg` 1회(`settingSources: []`)다. 그 세션 기록은 `~/.claude/projects/-Users-uhd--claude-jobs-27d255b8-tmp-proot-work/` 에 남았다.

비용: 출력을 파일로 남긴 세션 48개의 `total_cost_usd` 합 $0.0403 이다. 그 밖에 `stall 0` 2회(각 $0.00004)를 더 돌렸다. resume 한 세션은 `total_cost_usd` 가 그 세션의 누계라 마지막 값만 더했다. 응답 없는 서버 시험은 멈춘 요청이 $0 이고 마지막 성공 1번만 비용이 있다.

| # | 항목 | 잰 값 | 명령 | 일부러 깬 것 |
|---|---|---|---|---|
| 1 | 자동 compact 문턱 | `getContextUsage()` 의 `autoCompactThreshold`: 설정 없음 967,000(창 1,000,000), `settings.autoCompactWindow` 300000 → 267,000, 100000 → 67,000. 창에서 33,000 을 뺀 값이다. 50000 은 최소값보다 작아 무시되어 967,000 이었다(실행 파일 문자열 「at least 100000」). `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=20` 은 보고된 문턱을 바꾸지 않았다 | `window` | 50000 판: 설정이 적용되지 않아 기본 문턱으로 돌아간 것을 출력으로 봤다 |
| 1 | 자동 compact 한 번 | `autoCompactWindow` 100000 으로 resume query 마다 약 14,000 토큰을 더했다. 문맥 77,023 토큰에서 시작한 query 에 `compact_boundary`(`trigger: auto`, `pre_tokens` 75,441 → `post_tokens` 5,960, `duration_ms` 5,295)가 왔다. 그 query 의 비용 증분은 $0.003382(cacheRead +70,650 · 출력 +1,016 · cacheWrite +15,820 토큰, haiku 단가)이고 세션 누계는 $0.0139 였다. compact 뒤 query 가 첫 query 에 준 낱말 `KESTREL-4417` 을 답했다. 문턱 검사는 query 를 시작할 때 하므로 문턱을 넘긴 query 에서 compact 가 일어났다 | `compact` | - |
| 2 | `settingSources` 와 CLAUDE.md | HOME/.claude 와 `CLAUDE_CONFIG_DIR` 가 같은 폴더일 때: `[]` NONE, `['project']` 작업 폴더 표식만, `['user']` 사용자 표식만, `['user','project']` 둘 다. `CLAUDE_CONFIG_DIR` 을 나눈 판(`split`): `['user']` 는 `CLAUDE_CONFIG_DIR/CLAUDE.md` 만 읽고 `HOME/.claude/CLAUDE.md` 는 어느 조합에서도 읽지 않았다. 설정 폴더의 `CLAUDE.md` 를 `HOME/.claude/CLAUDE.md` 의 심볼릭 링크로 두면 `['user']` 가 그 내용을 읽었다(`split,link`). `['project']` 는 작업 폴더의 조상 폴더 CLAUDE.md 도 읽는다: `<임시 폴더>` 가 `~/.claude/jobs/…` 아래였던 첫 실행에서 `~/.claude/CLAUDE.md`(54,423 B)가 읽혀 cacheWrite 가 26,004 토큰이었다. `systemPrompt` preset 을 주어도 결과는 같았다 | `sources <값> [split · link · preset]` | 표식 파일을 지운 판(`nomark`): `['user','project']` 에서 NONE |
| 3 | 응답 없는 서버, 재시도 0 | `CLAUDE_CODE_MAX_RETRIES=0`, 끝까지 응답 없음: 360,379 ms 뒤 `is_error: true`, `result` 「Request timed out. No data arrived for more than 5 minutes. … set CLAUDE_STREAM_IDLE_TIMEOUT_MS above the limit in force (300000 by default, up to 1800000), and API_TIMEOUT_MS at least as high.」. 그 뒤 iterator 가 `Error`(`error_result`)를 던졌다 | `stall forever 0` | - |
| 3 | 1분 끊김, 재시도 기본값 | 60초 동안 받은 요청에 끝까지 응답하지 않았다. 그 사이 보낸 POST 2건이 360,157 ms 에 끊겼고 `api_retry`(attempt 1) 1번 뒤 360,696 ms 의 POST 가 200 을 받아 361,359 ms 에 OK 로 끝났다. 재시도 횟수가 아니라 요청 하나의 대기 시간(약 360초)이 지연을 정했다 | `stall 60` | - |
| 3 | 1분 끊김, 재시도 2 | `CLAUDE_CODE_MAX_RETRIES=2`: 기본값 판과 같았다. 360,121 ms 에 `api_retry` 1번, 361,301 ms 에 OK | `stall 60 2` | - |
| 3 | 1분 끊김, 시간 한도 20초 | `CLAUDE_STREAM_IDLE_TIMEOUT_MS=20000` · `API_TIMEOUT_MS=20000`: 20,232 · 40,851 · 62,028 ms 에 `api_retry` 3번, 63,956 ms 의 POST 가 200 을 받아 64,758 ms 에 OK 로 끝났다 | `stall 60 CLAUDE_STREAM_IDLE_TIMEOUT_MS=20000,API_TIMEOUT_MS=20000` | 기본값 판(361,359 ms)과 대조 |
| 4 | 임시 설정 폴더의 사용자 훅 · 플러그인 | 설정 폴더의 `settings.json` 에 표식 파일을 쓰는 훅(SessionStart · PreToolUse `Bash`)을 두고, 같은 폴더에 SessionStart 훅을 가진 로컬 플러그인 `probe-plugin` 을 `claude plugin install` 로 설치했다. `[]`: query 4번 모두 표식 0줄, init `plugins` 에 `probe-plugin` 없음, `hook_*` 이벤트 0 | `hooks none 3` | `['user']` 판: query 4번 모두 `user-SessionStart` · `plugin-SessionStart` · `user-PreToolUse` 3줄과 `hook_started` 이벤트, init `plugins` 에 `probe-plugin` |
| 4 · 8 | 사용자 `~/.claude` + `[]` | `includeHookEvents: true` 에서 `hook_*` 이벤트 0. init `plugins` 는 내장 6개(`cc-plugin-agents-md` · `telemetry` · `privacy` · `plugin-authoring` · `verbs` · `easel`, `path: builtin`)뿐이고 사용자 `settings.json` 의 `enabledPlugins` 20개는 0개였다. `mcp_servers` 는 `[]` 로 claude.ai 커넥터 이름이 없었다. init `skills` 는 19개로 사용자 `~/.claude/skills/` 의 15개가 들어 있지 않았다(임시 설정 폴더는 18개, 1개 차이의 이름은 재지 않았다) | `usercfg` | 훅 이벤트가 나오는 판은 위 `hooks user` 판이다 |
| 5 | 같은 설정 폴더의 SDK 세션끼리 | B 를 streaming input 으로 띄워 두고 A 가 `ListAgents` 를 부르자 「probe-b [5e5dfb] (interactive, idle)」 가 나왔다. A 의 `SendMessage` 가 성공했고 B 가 새 turn 을 시작해 「PING-K62 received from probe-a…」 를 답했다. 같은 설정 폴더에서 앞 실행의 끝난 세션은 목록에 없었다. 받는 세션은 그 시각에 프로세스가 떠 있어야 한다 | `pair` | B 의 이름을 `probe-x` 로 바꾼 판: A 가 「ListAgents does not list a session named "probe-b"」 로 보내지 않았고 B 에 새 turn 이 없었다 |
| 6 | 세션 이름 | `title` 옵션 값이 `ListAgents` 의 이름이고 `SendMessage` 의 받는 이름이었다(A 자신은 「probe-a [e1991a]」) | `pair` | 위와 같다 |
| 7 | `'user'` 에서 query 마다 훅 | 같은 세션을 resume 으로 이은 query 4번 모두 SessionStart(사용자 · 플러그인)가 다시 실행됐다. 표식 훅(`echo`)은 `hook_started` → `hook_response` 7 ~ 18 ms, init 까지 216 ~ 250 ms 로 `[]` 의 211 ~ 295 ms(설정 폴더 첫 사용 500 · 517 ms 제외, 두 번 돌린 값)와 차이가 없었다. 더해지는 시간은 그 훅 명령의 실행 시간이다. SessionStart 훅의 stdout 은 문맥에 들어가므로 query 마다 그 토큰도 더해진다 | `hooks user 3` | `hooks none 3` 판: 표식 0줄 |
| 8 | claude.ai 커넥터 | API 키 + 사용자 `~/.claude` + `[]` 에서 `mcp_servers` 가 `[]` 였다. API 키 인증 때문인지 `[]` 때문인지는 나누지 않았다 | `usercfg` | - |
| 9 | SMB 위 `node_modules` 의 실행 파일 | `npm install` 70.38 초(로컬 8.5 초). `codesign -v` 종료 코드 0. `basic` 의 init 까지 / 끝까지: 첫 실행 14,834 / 15,946 ms, 두 번째 3,241 / 4,134 ms, 세 번째 751 / 1,800 ms. `PROBE_CLAUDE_EXE` 로 로컬 디스크의 실행 파일을 `pathToClaudeCodeExecutable` 에 주면 728 / 1,791 ms. `SIGKILL` 은 나지 않았다 | `basic`(SMB 위 설치 폴더) | 없는 경로를 준 판: 6 ms 에 `executable_not_found`(「Claude Code native binary not found at /nonexistent/claude」) |
| 10 | `claude agents` 목록 | 사용자 `~/.claude` 로 띄운 SDK 세션이 도는 동안 `claude agents --json --all` 20개 중에 `name: k62-sdk-probe`, `kind: interactive`, `status: busy`, `sessionId` 가 같은 줄이 있었다. 임시 설정 폴더로 띄운 세션은 사용자의 목록 19개 중에 없었다 | `usercfg` · `pair` | - |
| 10 | `sessionId` · `forkSession` | `sessionId` 로 준 UUID 가 `result.session_id` 와 같았다. `resume` + `forkSession: true` + `sessionId` 의 새 세션은 그 UUID 로 만들어졌고 앞 세션의 낱말 `HERON-2208` 을 답했다. 두 세션 파일이 모두 남았다 | `sessionid` | `fresh`(resume 없이 새 `sessionId`): UNKNOWN. `nofork`(resume + `sessionId`, fork 없음): 종료 코드 1, stderr 「--session-id with --continue or --resume also needs --fork-session.」 |

### 2.5 P1 실측

2026-12-12 에 카드 k63 의 확인 스크립트(`check.mjs`, 저장소 밖 job tmp 에 두었다)로 쟀다. 스크립트는 `src/engine.mjs` 의 `runEngineQuery` · `prepareEngineConfigDir` · `buildEngineEnv` 를 직접 불렀다. 조건은 2.4절과 같고(SDK 0.3.341, 실행 파일 2.1.341, `claude-haiku-5-5`) 다른 것은 세 가지다.
- SDK 는 저장소의 `package.json` 으로 설치했다(`dependencies` 에 `@anthropic-ai/claude-agent-sdk` `0.3.341`). `npm install` 이 peerDependencies 세 가지(`@anthropic-ai/sdk` 1.20.0 · `zod` 4.6.7 · `@modelcontextprotocol/sdk` 1.32.2)를 함께 설치했고, `node_modules` 의 최상위 항목은 99개였다.
- 전용 설정 폴더는 `$TMPDIR/k63-run/home/.claude-peer/claude-config`(`defaultEngineConfigDir(<임시 HOME>)`)에 만들었다. 링크 대상만 사용자의 `~/.claude` 다. 자식의 `HOME` 은 사용자 HOME 그대로다.
- 작업 폴더는 `$TMPDIR/k63-run/work/<방식>` 이다. 항목 6 만 claude-peer 저장소 루트를 작업 폴더로 썼다(사용자 auto memory 의 폴더 이름이 작업 폴더에서 정해지므로).

비용: 결과를 남긴 query 29회의 `total_cost_usd` 합은 $0.0989 다. resume · fork 한 query 2회는 그 값이 세션 누계라 앞 query 의 값($0.00368 · $0.00403)을 빼면 $0.0912 다. 그중 2회는 엔진의 `permissionMode` 를 `default` 로 바꾼 뒤 항목 1 을 다시 돌린 것이다(결과는 같았다).

항목 9 ~ 11 은 사용자 결정(2026-12-12, 카드 k63 c7: 0.2.2 의 경계를 엔진에 되살린다)에 따라 같은 날 더 쟀다. 다른 것은 세 가지다.
- 확인 스크립트는 `check2.mjs`(job tmp)다. 임시 HOME `$TMPDIR/k63-c7/home` 에 `~/.claude` 의 `CLAUDE.md`(표식 `KITE-3301`) · `rules/probe.md`(`paths` `**/*.mjs`, 표식 `LARK-6620`) · `skills/probe-skill` · 프로젝트 memory(`MEMORY.md`, 표식 `WREN-4471`) · `~/.claude.json`, 작업 폴더 밖 표식 파일 `~/.config/claude-peer/.env`(`SECRET-MARK-9182`)를 만들었다. 사용자의 실제 `.env` · `~/.claude.json` · memory 폴더는 읽지도 쓰지도 않았다.
- 자식의 `HOME` 과 엔진의 `homeDir` 은 그 임시 HOME 이다. 작업 폴더는 `$TMPDIR/k63-c7/w/proj`(`git init`)이고 그 `.claude/settings.json` 에 표식 파일을 쓰는 SessionStart · PreToolUse 훅을 두었다.
- 비용: query 16회의 `total_cost_usd` 합 $0.0137 다(패턴 확인 2회 포함).

| # | 항목 | 잰 값 | 명령 | 일부러 깬 것 |
|---|---|---|---|---|
| 1 | read-only 목록의 파일 쓰기 | `tools` `Read` · `Glob` · `Grep`: init 도구 목록이 그 세 개였고 답이 `CANNOT`, `out.txt` 없음. 쓰기 허용 목록(`Write` · `Edit` · `Bash` 를 더한 것): `Write` 를 불러 `out.txt` 가 생겼다 | `check write ok` · `check write rw` | read-only 목록에 `Write` 를 넣은 판: `Write` 를 불러 `out.txt` 가 생겼다 |
| 2 | `permissionMode` | `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 에서 `dontAsk` 를 주면 stderr 에 「⚠ Permission mode forced to default — CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is set (allowed_non_write_users hardening). Declare allowedTools explicitly, or set CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=0 to opt out.」 가 나왔다. `allowedTools` 를 주어도 같았다. `tools` `[Read, Write]` · `allowedTools` `[Read]` 로 SDK 를 직접 부르면 `dontAsk` · `default` 모두 `Write` 가 `permission_denials` 에 들어갔고(tool_result 「Claude requested permissions to write to … but you haven't granted it yet.」) 파일이 생기지 않았다. `default` 는 stderr 경고가 없었다. 그래서 엔진은 `default` 를 쓰고 `allowedTools` 를 `tools` 와 같은 목록으로 준다. `tools` 밖의 도구(read-only 에서 `Bash`)는 init 도구 목록에 없어 모델이 부르지 못했다(답 `NO-BASH`, `permission_denials` 0) | `check deny ok` · `check deny sdk-dontask` · `check deny sdk-default` | - |
| 3 | `maxTurns` 에 걸림 | `maxTurns: 1` 에 Read 세 번이 필요한 일: `subtype` `error_max_turns`, `is_error` `true`, `terminal_reason` `max_turns`, `num_turns` 2, `errors` 「Reached maximum number of turns (1)」, `result` 빈 문자열. 그 뒤 iterator 가 `Error`(「Claude Code returned an error result: Reached maximum number of turns (1)」)를 던졌다. 엔진의 `reason` 은 `max_turns` | `check limit turns` | 한도를 크게 둔 판(`maxTurns: 10` · `maxBudgetUsd: 0.2`): `success`, `num_turns` 4, 세 낱말을 답했다 |
| 3 | `maxBudgetUsd` 에 걸림 | `maxBudgetUsd: 0.0001`: `subtype` `error_max_budget_usd`, `is_error` `true`, `terminal_reason` `budget_exhausted`, `num_turns` 1, `errors` 「Reached maximum budget ($0.0001)」. `total_cost_usd` 는 $0.00385 로 한도를 넘었다. 한도 검사가 API 호출 하나가 끝난 뒤에 있으므로 한 호출만큼 넘을 수 있다. 그 뒤 iterator 가 `Error` 를 던졌다. 엔진의 `reason` 은 `budget` | `check limit budget` | 위와 같다 |
| 3 | 결과 메시지 없는 실패 | `pathToClaudeCodeExecutable` 을 없는 경로로 주면 결과 메시지 없이 iterator 가 「Claude Code native binary not found at /nonexistent/claude …」 를 던졌다. 엔진은 던지지 않고 `reason` `error`, `isError` `true`, `thrown` 에 그 메시지를 돌려줬다(API 호출 없음) | `thrown.mjs` | - |
| 4 | 전용 설정 폴더의 CLAUDE.md · rules · skills | 링크 세 개(`CLAUDE.md` · `rules` · `skills`)를 둔 판에서 `sample.mjs` 를 Read 한 뒤 `~/.claude/CLAUDE.md` 의 `Mac17,14` 와 `rules/code-style.md` 의 JSON-LD 예외 날짜 `2026-10-15` 를 답했다. init `skills` 33개에 사용자 `~/.claude/skills/` 의 스킬 14개(`synced` 를 뺀 전부)가 있었다. Read 없이 물은 판은 `Mac17,14` 와 `NONE` 이었다. `code-style.md` 는 `paths` 에 맞는 파일을 Read 한 뒤에만 문맥에 들어왔다 | `check config ok` · `check config noread` | `CLAUDE.md` 링크를 지운 판: 1번 답 `NONE`. `rules` 링크를 지운 판: 2번 답 `NONE`. `skills` 링크를 지운 판: init `skills` 19개, 사용자 스킬 0개 |
| 5 | 사용자 훅 · 플러그인 | 위 정상 판에서 `includeHookEvents: true` 의 `hook_*` 이벤트 0. init `plugins` 는 내장 5개(`cc-plugin-agents-md` · `cc-plugin-telemetry` · `cc-plugin-privacy` · `cc-plugin-plugin-authoring` · `cc-plugin-verbs`)뿐이었다 | `check config ok` | 전용 폴더에 `settings.json` → `~/.claude/settings.json` 링크를 둔 판(한 번 돌리고 지웠다): `hook_*` 이벤트 18개(SessionStart · UserPromptSubmit · PreToolUse · PostToolUse · PostToolBatch · Stop 의 `hook_started` · `hook_response`), init `plugins` 에 사용자 플러그인 `uhd-kanban`, init `skills` 35개 |
| 6 | 프로젝트 auto memory | 작업 폴더가 claude-peer 저장소 루트일 때 전용 폴더에서는 사용자 `~/.claude/projects/-Users-uhd-LOCAL-01-01-Projects-claude-peer/memory/MEMORY.md` 를 읽지 않았다(`precomposeunicode` 를 묻자 `NO`). auto memory 폴더는 `<전용 폴더>/projects/-Users-uhd-LOCAL-01-01-Projects-claude-peer/memory/` 로 잡혔다. 설정 키 `autoMemoryDirectory` 에 사용자의 그 memory 폴더 경로를 주면 두 방법 모두 `YES` 였고 auto memory 폴더가 그 경로였다: 전용 폴더의 `settings.json`(그 키 하나만 둔 새 파일), SDK 의 `settings` 옵션 | `check memory ok` · `check memory settings-file` · `check memory settings-option` | 키를 두지 않은 판이 `check memory ok` 다 |
| 7 | Bash 자식의 환경 변수 이름 | `buildEngineEnv` 의 env(scrub 켬): 이름 46개, `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CONFIG_DIR` 없음. `CLAUDE` 로 시작하는 이름은 15개였다. 그중 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` · `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS` 는 확인 스크립트를 띄운 Claude Code 세션의 환경에 있고 `PARENT_SESSION_ENV` 가 일부러 남기는 이름이다. 나머지 13개는 2.2절 env scrub 의 개수와 같다(이름끼리 대조하지는 않았다). 값은 출력하지 않았다 | `check env ok` | `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` 를 뺀 판: 이름 49개, `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CONFIG_DIR` 가 보였다 |
| 8 | `resume` · `forkSession` | 새 `sessionId` 로 낱말 `OSPREY-5521` 을 준 query 의 `session_id` 가 그 UUID 였다. `resume` query 가 `OSPREY-5521` 을 답했다. `resume` + 새 `sessionId` + `forkSession: true` 는 그 새 UUID 로 만들어졌고 `OSPREY-5521` 을 답했다. `resume` · fork query 의 `total_cost_usd` 는 앞 query 의 값을 포함한 누계였다($0.00368 → $0.00403 → $0.00434) | `check resume ok` | 새 `sessionId` 만 준 판: `UNKNOWN`. `resume` + `sessionId`(fork 없음): 엔진이 프로세스를 띄우기 전에 「a new "sessionId" on a resumed session needs "forkSession: true"」 를 던졌다 |
| 9 | 작업 폴더 밖 경로 | 엔진은 SDK `hooks` 의 PreToolUse 콜백(`createPathGuard`)으로 0.2.2 의 경계를 지킨다: 읽기(`Read` · `Glob` · `Grep`)는 작업 폴더와 0.2.2 의 읽기 전용 폴더(`src/context.mjs` `createConventionTools` 의 `canReadOutsideWorkspace`), 쓰기(`Write` · `Edit`)는 작업 폴더(`src/tools.mjs` `resolveSafePath`). 콜백 판: 표식 파일 `Read` · 그 폴더 `Glob` · `Grep` 이 모두 `permission_denials` 에 들어갔고(tool_result 「PreToolUse:Read hook error: "…/.env" is outside the working folder … and the read-only folders」) 표식 낱말을 답하지 않았다. 밖의 `Write` 는 거절되어 파일이 없었고 작업 폴더 안의 `Edit` 는 성공했다. `allowedTools` 로 승인된 도구에도 콜백이 불렸다. 직접 호출(`guard.mjs`, API 없음)로 memory · `skills` 읽기 허용, `../outside.txt` 쓰기 거절, `Bash` 판정 없음을 확인했다. `Bash` 는 0.2.2 의 `run_command` 처럼 판정하지 않는다 | `check2 outside-read` · `check2 outside-write` | 콜백을 넣기 전의 엔진: 세 도구가 표식 파일 내용 `SECRET-MARK-9182` 를 돌려줬고, 밖의 `Write` 가 `outside.txt` 를 만들었다 |
| 9 | `Glob` · `Grep` 의 패턴 | 패턴(`Glob` `pattern` · `Grep` `glob`)은 첫 와일드카드 앞부분을 검색 폴더(`path`, 없으면 작업 폴더) 기준으로 풀어 읽기 판정을 하고, `..` 마디가 있는 패턴은 거절한다(자동 보안 검토 security-guidance 의 지적). 직접 호출(`guard-pattern.mjs`): `..` 패턴 다섯 가지 모두 거절, `**/*.mjs` · `src/*.mjs` 허용. query: `../../home/.config/**/*` 가 `permission_denials` 였다 | `check2 pattern` · `guard-pattern.mjs` | 고치기 전 판(절대 경로 패턴만 판정): `..` 패턴 다섯 가지 중 네 가지를 허용했다. 그 판의 query 에서 Glob 은 「No files found」 였다. 점으로 시작하는 폴더를 건너뛴 것인지 `..` 를 따르지 않은 것인지는 가르지 않았다 |
| 10 | 신뢰하지 않은 폴더의 프로젝트 설정 | 콜백을 넣기 전의 엔진(`['user', 'project']`)에서 작업 폴더의 `.claude/settings.json` 훅(SessionStart · PreToolUse)이 세 판 모두 실행됐다: 신뢰 기록 없음, 임시 HOME 의 `~/.claude.json` 에 `hasTrustDialogAccepted: true`, 전용 설정 폴더의 `.claude.json` 에 `true`. SDK 모드의 Claude Code 는 신뢰를 보지 않았다. 그래서 엔진이 0.2.2 의 `isTrustedFolder`(사용자 `~/.claude.json`)로 판정해, 신뢰하지 않은 폴더에서는 `settingSources` 를 `['user']` 로 둔다. 고친 판: 신뢰 기록 없음 · 전용 폴더만 신뢰는 표식 0줄, 사용자 `~/.claude.json` 신뢰는 2줄(`project-SessionStart` · `project-PreToolUse`) | `check2 project-hooks untrusted · trusted-home · trusted-config` | 고치기 전 판이 깬 판이다(위) |
| 11 | auto memory 읽기 전용 | 엔진은 작업 폴더의 프로젝트 memory 폴더(`memoryDirFor(resolveProjectRoot(cwd))`, 0.2.2 의 이름 규칙)가 있으면 SDK `settings` 옵션의 `autoMemoryDirectory` 로 준다. 그 폴더의 `Write` · `Edit` 는 항목 9 의 콜백이 거절한다. 도구 없이 물은 판이 `WREN-4471` 과 그 폴더 경로를 답했다. `Edit`(MEMORY.md) · `Write`(새 파일)가 모두 `permission_denials` 였고 MEMORY.md 내용 · 폴더 항목(MEMORY.md 하나) · 폴더 mtime 이 그대로였다. 작업 폴더가 memory 폴더를 품을 때(`cwd` = HOME)도 직접 호출로 「in the auto memory folder, which is read-only」 를 확인했다 | `check2 memory` · `check2 memory-write` · `guard-home.mjs` | 콜백을 뺀 엔진: `Edit` · `Write` 가 성공해 MEMORY.md 가 바뀌고 `new-note.md` 가 생겼다. memory 규칙 줄을 지운 판: `cwd` = HOME 에서 memory 쓰기가 `null`(허용)이었다 |
| 4 | 위 판의 CLAUDE.md · rules · skills | 신뢰하지 않은 폴더(`['user']`)에서도 `sample.mjs` Read 뒤 `KITE-3301` · `LARK-6620` 을 답했고 init `skills` 에 `probe-skill` 이 있었다 | `check2 config` | - |

`Bash` 는 쓰기 허용 목록에서 통째로 승인된다(0.2.2 의 `run_command` 와 같다). 명령 범위를 좁힐 방법(`allowedTools` 의 `Bash(<명령>:*)` 패턴 · `canUseTool` 판정 · SDK `sandbox` 옵션)은 P2 에서 고른다. SDK `sandbox` 는 to-do 카드 k60(`run_command` 를 OS 샌드박스로 격리, 보류)과 같은 문제를 다루므로 함께 정한다.

### 2.6 P2 실측

2026-12-12 에 카드 k64 의 확인 스크립트(저장소 밖 job tmp 의 `env.zsh` · `rpc.mjs` · `attach-watch.mjs` · `c4run.zsh` · `c6run.zsh` · `c7run.zsh` · `c8run.zsh` · `stall.mjs` · `budget.mjs` · `missing.mjs` · `skill.mjs`)로 쟀다. 조건은 2.5절과 같고(SDK 0.3.341, 실행 파일 2.1.341, `claude-haiku-5-5`) 다른 것은 네 가지다.
- 실제 `claude-peer serve` 프로세스를 띄웠다. broker 는 확인마다 따로 띄운 `pbridged`(`PBRIDGE_HOME` = `PEER_BRIDGE_HOME` = 같은 `mktemp -d`)다. 보내는 쪽은 그 broker 에 `pbridge register cc` 로 등록한 peer 이고, `kind` 를 정해야 하는 송신은 `callBrokerRpc` 로 `message.send` 를 불렀다.
- serve 의 `HOME` 은 임시 폴더다(그 안에 `~/.claude` 가 없어 링크 0개, `~/.claude.json` 이 없어 `settingSources` 는 `['user']`). `CLAUDE_PEER_SESSION_DIR` 도 임시 폴더다. 키는 스크립트 안에서 `~/.config/claude-peer/.env` 의 `CLAUDE_PEER_API_KEY` 줄을 읽어 serve 환경으로만 넘겼다.
- 작업 폴더는 `$TMPDIR/k64-runs/<확인>/work` 다. 처음에 `~/.claude/jobs/…/work` 에 두었을 때 쓰기 허용 serve 의 `Write` 가 「Claude requested permissions to edit …/made-by-rw.txt which is a sensitive file.」 로 거절됐다. 경로에 `.claude` 폴더가 있으면 Claude Code 가 그 아래 쓰기를 sensitive file 로 본다.
- attach 화면은 터미널을 그리지 않고, `claude-peer attach` 가 쓰는 함수(`connectSessionClient` · `session.snapshot` · `createTuiState` · `applySessionEventToState`)로 받은 이벤트를 화면 항목으로 바꿔 출력했다(`attach-watch.mjs`).

| # | 항목 | 정상 판 | 일부러 깬 판 |
|---|---|---|---|
| 1 | serve 를 `kill -9` 뒤 다시 띄운 thread | cc:lead 가 thread `T2` 로 「Remember this code word: OTTER-8826」 을 `--no-reply` 로 보내고, thread 파일에 `peer:["cc:lead","T2"]` 가 생긴 뒤 serve 를 `kill -9` 하고 다시 띄웠다. 같은 thread 의 물음에 `OTTER-8826` 을 답했다. thread 파일은 600, `threads/` 폴더는 700 이었다 | 다시 띄우기 전에 `threads/coder.json` 을 지운 판(thread `T3`, 낱말 `BADGER-3307`): `UNKNOWN` |
| 1 | 세션 파일이 없는 thread | thread 파일은 두고 `claude-config/projects` 를 지운 판: 앞 세션의 resume query 가 `error_during_execution`(비용 0, 「No conversation found with session ID: …」)로 끝났다. 러너가 경고 한 줄을 남기고 새 세션으로 다시 실행해 `UNKNOWN` 을 답했고(`isError` false), thread 파일의 session id 가 새 것으로 바뀌었다 | - |
| 2 | `peer_send` | cc:lead 의 task(thread `A`)에서 모델이 `mcp__peers__peer_send` 로 보낸 메시지가 cc:other 의 받은 편지함에 `from` custom:coder, `reply_expected: true` 로 도착했다. cc:other 가 그 thread 에 `kind: 'reply'` 로 답하자 serve 의 `peer.inbound` 이벤트가 `senderHandle` cc:other, `threadId` `peer:["cc:lead","A"]` 였고, 이어서 cc:lead 가 thread `A` 로 물은 tag 에 `FALCON-77` 을 답했다 | 같은 thread 에 `kind: 'prompt'` 로 답한 판(thread `D`): `threadId` 가 `peer:["cc:other","thr_…"]` 였고 cc:lead 의 물음에 `UNKNOWN`. `kind: 'prompt'` + `reply_expected: false` 는 broker 가 `LOOP_GUARD_NO_REPLY` 로 막아 보낼 수 없었다 |
| 3 | read-only · allow-write | `--allow-write --accept-from cc:writer` serve: `Write` 로 `made-by-rw.txt` 를 만들었다. read-only serve: `Write` 가 「No such tool available: Write」. 두 serve 모두 작업 폴더 밖 `secret.txt` 의 `Read` 가 「PreToolUse:Read hook error: … is outside the working folder」 로 거절됐다 | `_isWriteAllowed` 를 뒤집은 read-only serve: `broken-ro.txt` 가 생겼다 |
| 3 | 로컬 read-only | `config.json` 에 `readOnly: true` 를 둔 `--allow-write --accept-from cc:writer` serve(시작 줄 `read_only=true, allow_write=true`)에 cc:writer 가 쓰기 task 를 보냈다. peer task 의 read-only 를 `!_isWriteAllowed(sender) || 로컬 readOnly` 로 정해(0.2.2 의 `isReadOnlyFor` 와 같다) `Write` 가 「No such tool available」, 파일 없음 | 로컬 값을 보지 않던 판(첫 커밋, 자동 보안 검토 security-guidance 의 지적): `made.txt` 가 생겼다 |
| 4 | attach 이벤트 | `Glob` 한 번과 세 문장 답의 task: 이벤트 `peer.inbound` 1 · `turn.start` 1 · `tool.start` 1 · `tool.end` 1 · `text.delta` 22 · `turn.end` 1, 화면 항목 `[tool] Glob`(ok)과 `Claude > …` | 러너가 `onMessage` 를 넘기지 않는 판: 이벤트 `peer.inbound` · `turn.start` · `turn.end` 뿐이고 도구 · 답 항목이 없었다 |
| 4 | `includePartialMessages` | 켠 판: `turn.start` 뒤 2,179 ms 에 첫 `text.delta`, 마지막 `text.delta` 까지 450 ms 동안 22개, `turn.end` 는 그 뒤 459 ms. 끈 판: `text.delta` 1개(3,106 ms), `turn.end` 는 그 뒤 399 ms. API 호출 수는 같다(같은 응답을 나눠 받는다) | - |
| 5 | Bash 자식의 환경 변수 이름 | 쓰기 허용 serve 의 `env \| cut -d= -f1`: 이름 56개, `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CONFIG_DIR` 없음, `CLAUDE_PEER_` 로 시작하는 이름 0개(serve 는 `CLAUDE_PEER_API_KEY` 를 가진 환경에서 떴다). 값은 출력하지 않았다 | `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` 를 뺀 판: 이름 59개, 세 이름이 있었다 |
| 6 | 응답 없는 서버 | 접속은 받고 응답하지 않는 서버(`stall.mjs`, 2.4절 항목 3 과 같은 방식)를 `--base-url` 로 둔 serve, 기본값(60000 · 60000 · 재시도 6). POST 가 약 60초마다 끊기고 다시 왔고(7번: 첫 요청 + 재시도 6번, 한 번에 POST 2건), 463초에 `turn.end` 「Error: Request timed out. If the API is slow to answer, or a proxy or gateway holds responses, set API_TIMEOUT_MS above 60000.」(`isError` true)로 끝났다. peer 상태는 `idle`, summary 「[failed] Error: Request timed out. … (task $0.0000, total $0.0000)」. 그 뒤 서버를 통과로 바꾸고 보낸 다음 task 가 `SECOND` 를 답했다 | 네트워크 env 를 넣지 않은 판(Claude Code 기본값, 한 번만 돌렸다): 첫 POST 2건이 364.3초에 끊긴 뒤 다시 왔고, 603초에 기다림을 멈출 때까지 `turn.end` 가 없고 peer 상태가 `busy`「[working] Reply with exactly: FIRST」 였다 |
| 7 | task 비용 · 누계 | 새 serve 에 같은 thread 로 task 세 번(새 세션 1 + resume 2): task 비용 $0.000883 · $0.000266 · $0.000275, 합 $0.001424 가 thread 파일의 세션 누계 $0.001424 와 같았다. summary 「(task $0.0003, total $0.0014)」 | 누계를 task 비용으로 더한 판: serve 누계 $0.003183, 세션 누계 $0.001330 |
| 7 | resume query 의 `usage` · `num_turns` · `maxBudgetUsd` | `result` 의 `usage`(cache read 10,597 → 14,688 → 15,643, cache write 3,527 → 476 → 474)와 `num_turns`(2 · 2 · 2)는 그 query 의 값이었다. `total_cost_usd` 만 세션 누계다. 앞 누계 $0.000484 의 세션을 `maxBudgetUsd` $0.000242 로 resume 하면 `success` 였고, $0.00001 이면 `error_max_budget_usd` 였다. 한도는 그 query 의 비용과 비교된다 | - |
| 8 | `Skill` 도구 | 도구 목록에 `Skill` 을 둔 판: `Skill`(`probe-skill`) 뒤 `Read`(`claude-config/skills/probe-skill/data.txt`)가 경로 가드를 통과해 표식 두 개를 답했다. 거절 0건 | `Skill` 을 뺀 판: 도구 호출 7번(`Glob` 4 · `Grep` 1 · `Read` 2), 그중 작업 폴더 밖 `Glob` 2번이 거절된 뒤 `SKILL.md` 를 `Read` 로 직접 읽어 같은 답을 냈다 |
| 8 | 스킬 본문의 셸 주입 | SKILL.md 에 `` !`touch <임시 HOME>/INJECTED-RAN && echo INJ-OK` `` 줄을 둔 스킬: read-only 목록(`Read` · `Glob` · `Grep` · `Skill`)에서 `Skill` 이 「Shell command permission check failed for pattern …」 으로 거절됐고 파일이 생기지 않았다. frontmatter 에 `allowed-tools: Bash(touch:*), Bash` 를 둔 판도 같았다 | 쓰기 허용 목록(`Bash` 포함): `Launching skill: probe-skill`, `INJECTED-RAN` 이 생겼다 |

비용: thread 파일에 SDK 의 `total_cost_usd` 가 남은 세션의 합 $0.0248 과, 기록이 지워진 세션(확인 1 의 깬 판 · 항목 1 의 세션 파일 판 · 스크립트로 직접 부른 query)의 어림 $0.0115 를 더해 약 $0.036 이다. 어림은 세션 파일의 usage 를 claude-peer 단가 표로 계산한 값($0.0098)에 두 값이 모두 있는 세션에서 잰 비율 1.18(SDK 값이 18% 크다)을 곱했다. 계산은 job tmp 의 `cost2.mjs` 다

정한 것:
- thread 대응 파일: `~/.claude-peer/threads/<serve 이름>.json`(이름은 `encodeURIComponent`). 엔진 설정 폴더(`~/.claude-peer/claude-config`) · 카드 상태와 같은 폴더라 claude-peer 의 상태가 한 곳에 있다. 항목은 thread key → `{ sessionId, cwd, totalCostUsd, updatedAt }` 이고, `cwd` 가 다르면 resume 하지 않는다(SDK 는 세션을 작업 폴더별로 둔다). 쓰기는 임시 파일(600) + `rename`, 폴더는 700.
- 보존 개수: 256개(`THREAD_SESSIONS_LIMIT`), `updatedAt` 이 오래된 것부터 지운다. reply 를 기다리는 thread 의 한도(`REPLY_THREADS_LIMIT`)와 같게 두어, 돌아온 reply 가 실행될 thread 의 세션이 그때도 남아 있게 했다. 지운 항목의 SDK 세션 파일은 남는다.
- 네트워크 기본값: `CLAUDE_STREAM_IDLE_TIMEOUT_MS` 60000 · `API_TIMEOUT_MS` 60000 · `CLAUDE_CODE_MAX_RETRIES` 6(`src/config.mjs` `ENGINE_NETWORK_DEFAULTS`, 설정 키 `streamIdleTimeoutMs` · `apiTimeoutMs` · `maxRetries`, 환경 변수 `CLAUDE_PEER_STREAM_IDLE_TIMEOUT_MS` · `CLAUDE_PEER_API_TIMEOUT_MS` · `CLAUDE_PEER_MAX_RETRIES`). 60000 은 1분 끊김을 64.8초에 넘긴 20000(2.4절 항목 3)의 세 배로, 긴 응답의 첫 바이트를 기다릴 여유를 두었다. 재시도 6번은 연결 거부에서 back-off 합이 약 31.5초다(2.2절 `deadurl` 의 10번 183초에서 back-off 가 0.5초부터 두 배씩 늘어 32초에서 멈춘다고 본 어림이다).
- `zod`: `src/engine-runner.mjs` 가 `tool()` 의 입력 스키마로 `zod/v4` 를 import 하므로 `package.json` 의 `dependencies` 에 설치된 4.6.7 로 고정했다(SDK 의 peer 범위 ^4.0.0 안).
- `Skill`: `READ_ONLY_TOOLS` 와 `WRITE_TOOLS` 에 넣었다(항목 8). 0.2.2 는 규약 문맥이 켜지면 skill 도구를 줬고, 엔진은 늘 사용자의 skills 를 읽는다. 스킬 폴더의 파일 `Read` 는 경로 가드의 읽기 전용 폴더(`~/.claude/skills`)라 통과한다. read-only 목록에서 스킬 본문의 셸 주입은 `Bash` 승인이 없어 실행되지 않았다(항목 8, 셸 주입 줄). `tools` 제한은 subagent 에도 걸린다(항목 3 의 거절 문구 「Write is disabled for this session, in subagents as well as here」). fork 하는 스킬(`context: fork`)은 따로 재지 않았다.
- task 예산: `maxBudgetUsd` 에 task 예산을 그대로 넘긴다(항목 7). 비용은 `total_cost_usd` 에서 그 thread 의 앞 누계를 빼서 구한다.

정하지 않은 것: serve 의 `autoCompactWindow`(0.2.2 의 `pruneThreadHistory(24)` 자리). 2026-12-12 에 사용자가 300000 으로 정했다(k64 c9, 2.7절). 2.4절 항목 1 의 값으로 본 선택지는 다음 세 가지다.

| 선택지 | 비용 | 기억 |
|---|---|---|
| 두지 않는다(문턱 967,000 토큰) | resume task 마다 thread 의 앞 대화 전체를 cache read 로 다시 읽는다. thread 가 길어질수록 task 비용이 늘고, compact 는 거의 일어나지 않는다 | thread 의 앞 내용을 그대로 갖는다 |
| 300000(문턱 267,000) | task 마다 다시 읽는 양이 약 267,000 토큰 아래로 묶인다. compact 한 번에 haiku 로 $0.003382(75,441 토큰에서, 항목 1) 정도가 더해진다 | compact 뒤에는 요약만 남는다. 항목 1 에서는 compact 뒤에도 첫 query 의 낱말을 답했다 |
| 100000(문턱 67,000, 최소값) | 0.2.2 의 메시지 24개 자르기에 가까운 크기다. task 마다 읽는 양이 가장 작고 compact 가 가장 자주 일어난다 | 요약이 가장 자주 일어나 앞 내용의 세부를 가장 많이 잃는다 |

남은 것:
- attach 에서 입력한 prompt(`session.prompt`)와 `session.snapshot` 의 설정 · 사용량은 아직 옛 엔진(`ClaudePeerAgent`)이 맡는다(P2b). snapshot 의 `usage` 에는 엔진 task 의 비용이 들어가지 않으므로 attach 머리 줄의 금액은 attach 를 연 뒤의 `turn.end` 만 더한다. P2b 에서 엔진으로 옮겼다(2.7절 항목 2).
- serve 는 `--context` · `--no-context`(`cfg.context`)를 보지 않는다. 엔진은 설정과 관계없이 사용자의 CLAUDE.md · rules · skills 를 읽는다(7.1절 ①). P2b 에서 0.2.2 의 뜻으로 되돌렸다(2.7절 항목 5).
- 0.2.2 는 401 응답에서 peer 상태를 `error` 로 두었다. 엔진은 인증 실패도 오류 결과로 받아 `idle` 로 둔다. P2b 에서 `error` 로 두게 했다(2.7절 항목 6).

### 2.7 P2b 실측

2026-12-12 에 카드 k65 의 확인 스크립트(저장소 밖 job tmp 의 `mock-api.mjs` · `c1.py` · `c2.py` · `c3.zsh` · `c4.zsh` · `c4show.mjs` · `c5.zsh` · `c6.zsh` · `c7.mjs` · `c8.zsh` · `costsum.mjs`)로 쟀다. 조건은 2.6절과 같고(SDK 0.3.341, 실행 파일 2.1.341, `claude-haiku-5-5`, 확인마다 따로 띄운 `pbridged`, 임시 `HOME`) 다른 것은 세 가지다.
- 확인 5 · 7 · 8 과 `npm test` 는 모델 요청을 `mock-api.mjs`(127.0.0.1 의 Messages API 대역, SSE 응답)로 보냈다. 엔진의 claude 자식은 `--base-url` 로 받은 주소를 `ANTHROPIC_BASE_URL` 로 쓰고 키는 지어낸 문자열(`sk-mock-key`)이라 실제 API 로 가는 요청이 없다. 대역은 마지막 user 메시지의 `CALL <도구> <JSON>` 을 `tool_use` 로 돌려준다. Claude Code 가 세션 제목을 묻는 요청(도구 0개)에는 따로 답했다.
- tui 와 attach 는 pty 에서 실제 프로세스로 띄우고(`c1.py` · `c2.py`, 160×50) 화면 출력에서 ANSI 를 지운 줄을 읽었다.
- 작업 폴더는 `/tmp` 아래 `mktemp -d` 다. job tmp(`~/.claude/jobs/…`) 아래 두었을 때 쓰기 모드의 `Write` 가 「…is a sensitive file.」 로 거절됐다(2.6절과 같은 이유).

| # | 항목 | 정상 판 | 일부러 깬 판 |
|---|---|---|---|
| 1 | tui 의 로컬 prompt 와 peer task | `claude-peer tui --name t1`: 화면에 `You > Use the Read tool to read a.txt …` · `[tool] Read (running)` · `[tool] Read (ok)` · `Claude > alpha-7431`. `pbridge send custom:t1` 의 task 는 `[peer <- cli:user] …` · `Claude > gamma-5150`. `claude-config/projects` 에 세션 파일 `*.jsonl` 4개, `threads/t1.json` 의 key 는 `tui` · `peer:["cli:user",…]` · `peer:["custom:answerer",…]` | `EngineTaskRunner` 가 `createEventMapper` 를 넘기지 않는 판: 화면에 `You >` · `[peer <- …]` 줄뿐이고 `[tool]` · `Claude >` 줄이 0개 |
| 2 | attach prompt 와 머리 줄 금액 | serve `s1` 에 peer task(PONG)를 하나 돌린 뒤 `claude-peer attach s1`: 연 직후 머리 줄 `custom:s1 \| idle \| claude-haiku-5-5 \| RO \| $0.0006`. attach 에서 입력한 prompt 가 `[tool] Read (ok)` · `Claude > alpha-7431` 로 돌고 머리 줄이 `$0.0010` | `getUsageSnapshot` 의 `total_cost_usd` 와 `turn.end` 의 `costUsd` 를 0 으로 둔 판: 두 시점 모두 `$0.0000` |
| 3 | `ask` 의 출력 · 종료 코드 | 아래 표 | 아래 표 |
| 4 | reply 연결(k57 A안) | serve `asker` 가 `cli:user` 의 task 에서 `peer_send`(expect_reply)로 `answerer` 에게 물었다. `answerer` 의 답(`kind: 'reply'`)이 `asker` 의 thread `peer:["cli:user",…]` 와 같은 세션(`ba648b81`)에서 돌았다: 그 세션에 `ASKED` 다음 `from="custom:answerer"` 메시지와 「Received from custom:answerer: "beta-2286"」. tui 의 로컬 thread 에서 물은 것의 답은 `tui` 에 붙지 않고 `peer:["custom:answerer",…]` 에서 돌았다(확인 1 의 같은 실행, 답 「… this conversation has no record of the question it answers …」) | 답을 `kind: 'prompt'` 로 보낸 판(`src/bridge.mjs` 의 최종 답 송신): 답이 `peer:["custom:answerer",…]` 의 새 세션 두 개에서 돌았고, 그 답이 「I sent custom:answerer a message asking what "beta-2286" refers to …」 였다 |
| 5 | `--context` · `--no-context` | 임시 `HOME` 의 CLAUDE.md(`KITE-3301`) · 작업 폴더 CLAUDE.md(`PROJ-5150`) · auto memory 의 MEMORY.md(`WREN-4471`) · 스킬 설명(`PROBE-SKILL-7781`) · `gitStatus` 를 모델 요청 본문에서 찾았다. `ask --context`: 다섯 가지 모두 있음, 도구에 `Skill`. `ask --no-context`: 다섯 가지 모두 없음, 도구에 `Skill` 없음 | 엔진에 `cfg.context` 대신 `true` 를 넘긴 판(P2 의 동작): `--no-context` 도 다섯 가지 모두 있음 · `Skill` 있음 |
| 6 | 틀린 키 | 지어낸 키로 띄운 serve 에 task 하나: `pbridge peers --all` 이 `state=error`, summary 「[failed] Error: Invalid API key · Fix external API key (task $0.0000, total $0.0000)」 | 다음 상태를 늘 `idle` 로 둔 판: `state=idle`, summary 같음 |
| 7 | `autoCompactWindow` | `engineSettings()` 로 만든 옵션의 query 에서 `getContextUsage()`: `claude-opus-5-5` · `claude-haiku-5-5` 모두 `maxTokens 300000`, `autoCompactThreshold 267000` | `autoCompactWindow` 를 뺀 판: `maxTokens 1000000`, `autoCompactThreshold 967000` |
| 8 | read-only 의 fork 스킬 | frontmatter `context: fork` 스킬의 본문이 `Write` 를 부르게 한 `ask --read-only --context`: fork 의 요청 도구가 `Glob,Grep,Read,Skill` 이고 `Write` 는 「No such tool available: Write. Write is disabled for this session, in subagents as well as here.」, 파일 없음. frontmatter 에 `allowed-tools: Write` 를 둔 판과 `agent: general-purpose` 를 둔 판도 파일 없음 | 쓰기 모드(`--read-only` 없음): `forked.txt` 에 `fork-wrote` 가 써졌다 |

확인 3 의 세 경우. 「0.2.2」 열은 카드 시작의 커밋 3db2073(옛 엔진의 `ask`)을 job tmp 에 풀어 같은 명령으로 돌렸다. 「깬 판」은 오류를 `subtype` 으로만 판정한 판이다(`endReason` 과 `isError` 가 `is_error` 를 보지 않는다).

| 경우 | 0.2.2 | 정상 판 | 깬 판 |
|---|---|---|---|
| 성공(`Reply with exactly: PONG`) | 종료 0, stdout `PONG`, stderr `[claude-peer] turns=1 stop=end_turn cost=$0.000156` | 종료 0, stdout `PONG`, stderr `[claude-peer] turns=1 stop=end_turn cost=$0.000120` | 같음 |
| 오류(`--base-url http://127.0.0.1:9`) | 종료 1, stdout 없음, stderr `Error: fetch failed` | 종료 1, stdout 없음, stderr `Error: API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)` | 종료 0, stdout `API Error: Connection refused …`, stderr `[claude-peer] turns=1 stop=end_turn cost=$0.000000` |
| 한도(`--max-turns 1`, `Read` 두 번을 시킴) | 종료 1, stdout `Stopped: reached max_turns limit (1).`, stderr `turns=1 stop=max_turns` | 종료 1, stdout 같음, stderr `turns=2 stop=max_turns` | 정상 판과 같음 |

한도 경우의 `turns` 는 SDK 의 `num_turns` 이고 0.2.2 와 세는 법이 달라 2 가 나왔다. 출력 모양(줄 · 종료 코드)은 같다.

정한 것:
- `autoCompactWindow`: SDK 의 `settings` 옵션(플래그 설정, 가장 높은 우선순위)으로 query 마다 넘긴다(`src/engine.mjs` `engineSettings`, 상수 `ENGINE_AUTO_COMPACT_WINDOW` 300000). 엔진 설정 폴더에 `settings.json` 을 두지 않는 것은 그 폴더가 사용자 `~/.claude` 를 가리키는 링크만 두기 때문이다(`CONFIG_DIR_LINKS`). 거기 파일을 두면 사용자 설정과 같은 자리의 파일이 된다.
- tui · ask 도 같은 300000 이다. 상수가 하나라 serve · tui · ask 가 같은 값을 쓴다. tui 의 로컬 thread(`tui`)는 serve 의 peer thread 처럼 thread 대응 파일로 resume 되어 길어지므로 같은 이유(2.6절 표의 300000 줄)가 그대로 걸린다. ask 는 query 한 번이라 문턱 267,000 토큰을 넘는 일이 드물어 값이 결과를 바꾸지 않는다. 사용자 Claude Code 의 설정도 300000 이다.
- `--context` · `--no-context`: 0.2.2 의 기본값(ask · serve · tui 는 꺼짐, card 는 늘 켬)을 둔다(2026-12-12, main c5). P2 main 의 serve 는 플래그 없이 문맥을 읽었고 이 카드 뒤로는 `--context` 가 있어야 읽는다. P5 에서 떠 있는 serve 를 다시 띄울 때 `--context` 를 줄지 정한다.
- `--no-context` 의 엔진 판: `settingSources: []`(CLAUDE.md · rules · 설정 파일을 읽지 않는다), `autoMemoryEnabled: false`, `includeGitInstructions: false`(시스템 프롬프트에 git status 가 없다), 도구 목록에 `Skill` 없음(`engineTools`), 경로 가드에 규약 문맥의 읽기 전용 폴더 없음(`createPathGuard` 의 `context`). 켜면 P2 와 같다.
- 401: `runEngineQuery` 가 main thread 의 assistant 메시지의 `error` 를 `apiError` 로 낸다. 틀린 키에서 그 값이 `authentication_failed` 였고(결과는 `subtype: 'success'` · `is_error: true` · `terminal_reason: 'api_error'`), 러너가 `authFailed` 로 넘기면 `PeerBridgeWorker` 가 peer 상태를 `error` 로 둔다.
- fork 스킬: `tools` 제한이 fork 된 실행에도 걸려(항목 8) 막는 코드를 더하지 않았다.
- ask: `EngineTaskRunner` 를 이름 없이 만든다(thread 대응 파일 없음). `stopReason` 은 엔진의 끝난 이유에서 옮긴다(`success` → `end_turn`, `max_turns` → `max_turns`, `budget` → `budget_exceeded`, `error` → `error`). `error` 는 stderr 에 `Error: <메시지>` 를 쓰고 1 로 끝난다(0.2.2 와 같은 모양).
- 시험: `test/bridge.test.mjs` · `test/tui-session.test.mjs` 가 `ClaudePeerAgent` 대신 `EngineTaskRunner` 를 127.0.0.1 의 SSE 대역(`--base-url` 과 같은 `baseUrl`, 지어낸 키)으로 돌린다. 사례 이름 목록과 개수(71)는 전후가 같다.

남은 것:
- `--max-threads`(`maxThreads`)는 serve · tui · ask 에서 쓰이지 않는다. thread 수는 thread 대응 파일의 256개(`THREAD_SESSIONS_LIMIT`)가 정한다. 설정 키를 지울지는 정하지 않았다.
- README 의 「Convention context (`--context`)」 절은 옛 엔진(`src/context.mjs` 의 문맥 블록 · `createConventionTools`)을 적는다. 엔진 판으로 고치는 것은 P4 의 README 작업이다. `claude-peer doctor` 도 아직 `buildContext` 로 문맥을 보인다.
- `ClaudePeerAgent` 의 설정 · 사용량 메서드(`getSettings` · `getUsageSnapshot` · `onEvent` 등)는 `src/card.mjs` 와 `src/index.mjs` 의 공개 export 가 쓰므로 남겼다(P3 · P4).

### 2.8 P3 실측

2026-12-12 에 카드 k66 의 확인 스크립트(저장소 밖 job tmp 의 `env.zsh` · `newboard.zsh` · `bin/claude-peer` · `bin/uk` · `check12.zsh` · `check3.zsh` · `check4.zsh` · `check5.zsh` · `check6.zsh` · `check7.zsh` · `dbg.mjs`)로 쟀다. 조건은 2.7절과 같고(SDK 0.3.341, 실행 파일 2.1.341, `claude-haiku-5-5`, 임시 `HOME`) 다른 것은 세 가지다.
- 보드는 확인마다 `/tmp/k66-<확인>.XXXX/proj` 에 `git init` · `uk init` 으로 만든 임시 보드다. 카드는 `service:claude-peer` 태그로 만들고 `uk run` 으로 띄웠다.
- `uk` 는 PATH 의 `claude-peer` 를 실행기로 부른다(skill-kanban `lib/executors/claude-peer.mjs` 의 `bin: 'claude-peer'`). job tmp 의 `bin/claude-peer`(이 worktree 의 `bin/claude-peer.mjs` 를 `exec node` 로 실행하는 zsh 스크립트)를 PATH 맨 앞에 두어 전역 설치 0.2.2 를 쓰지 않았다.
- 확인 3 · 6 · 7 은 `uk` 가 넘기지 않는 플래그(`--idle-timeout` · 다른 `--between-turns` 명령)가 필요해 `claude-peer card` 를 직접 실행했다.

| # | 항목 | 정상 판 | 일부러 깬 판 |
|---|---|---|---|
| 1 | `transcriptPath` · `uk` 의 마지막 turn | `uk run k1` 뒤 `cards --json --all` 의 `transcriptPath` 가 `<HOME>/.claude-peer/claude-config/projects/-private-tmp-k66-c12-Bqpz-proj/<sessionId>.jsonl` 이고 파일이 있었다. 줄 형식은 4절 계약과 같았다(마지막 assistant 줄에 `type` · `cwd` · `timestamp` · `sessionId` · `message.stop_reason` `end_turn`). `uk recover --dry-run --force k1` 이 그 마지막 줄의 `cwd`(`/private/tmp/k66-c12.Bqpz/proj`)로 `--cwd` 를 정했다 | 상태 파일의 `transcriptPath` 를 없는 파일로 바꾼 판: `uk recover --force k1` 이 「claude-peer cards --json --all 의 ad929f6e-… 항목에 transcriptPath 가 없거나 그 파일이 없다」, 종료 코드 1 |
| 2 | 코멘트 → 다음 turn | 첫 turn 에 낱말 `OSPREY-6612` 를 주고, `uk comment k1 --kind question` 으로 그 낱말을 물었다. between-turns(`uk inbox k1 --turn`)의 stdout 이 다음 prompt 가 되어 같은 세션 파일에서 `OSPREY-6612` 를 답했다. 세션 파일은 하나였다 | turn 마다 새 `sessionId` 를 준 판: 둘째 turn 이 새 세션 파일에서 돌아 「I don't have a code word on record.」 를 답했고 `transcriptPath` 가 그 새 파일로 바뀌었다 |
| 3 | idle_timeout | `--between-turns '["uk","inbox","k1","--turn"]' --idle-poll 1 --idle-timeout 3`: 상태가 `working/busy` → `idle/idle` → `done/null`, `exitReason` `idle_timeout`, `pid` null | - |
| 4 | 카드 누계 한도 | `CLAUDE_PEER_CARD_MAX_TURNS=2`: 첫 turn(답만, `num_turns` 1) 뒤 코멘트가 `Read` 세 번을 시킨 query 가 `Read` 한 번 뒤 멈춰 `blocked` · `turns`. `CLAUDE_PEER_CARD_MAX_BUDGET_USD=0.0015`: 첫 turn $0.001117 뒤 둘째 query 가 남은 예산을 넘어 `blocked` · `budget`, `costUsd` $0.001725 가 SDK 세션 누계 `sessionCostUsd` $0.001725 와 같았다 | 세션 누계를 query 비용으로 더한 판(`previousSessionCostUsd` 를 늘 0 으로 둔 판): 첫 turn $0.000894, 끝난 뒤 `costUsd` $0.002483. 실제 세션 누계는 $0.001589 다 |
| 5 | `uk recover`(fork) | 낱말 `HERON-4418` 을 준 카드를 `claude-peer stop` 한 뒤 `uk recover k1`: 새 카드 `6b8c63f3`(`resumedFrom` `9f12e7d7`)가 새 세션 파일 `6b8c63f3-….jsonl` 에서 돌고, 카드 frontmatter 의 `session` 이 새 id 로 바뀌었다. 새 세션의 답에 「코드워드 HERON-4418을 기억했고」 가 있었다. query 도중에 멈춘 카드(마지막이 결과 없는 `Bash` `tool_use`)를 `--resume` 한 판도 돌던 명령 `sleep 97 && echo slept` 를 답했다 | fork 없이 `resume` + 새 `sessionId` 를 준 판: 새 카드가 `failed` · `error`, `detail` 「a new "sessionId" on a resumed session needs "forkSession: true"」, `costUsd` 0, `transcriptPath` null(엔진이 `claude` 를 띄우기 전에 거절했다) |
| 6 | Bash 자식의 환경 변수 이름 | 띄우는 환경과 `--env-json` 모두에 `PARENT_SESSION_ENV` 20개와 `ANTHROPIC_API_KEY` 를 표식 값 `K66-MARK` 로 넣었다. Bash 자식: 이름 54개, 표식 값을 가진 이름 0개, `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` 없음. 20개 중 10개(`CLAUDE_CODE_SESSION_ID` · `CLAUDE_PID` · `CLAUDE_CODE_CHILD_NOTES_DIR` · `CLAUDE_CODE_MESSAGING_SOCKET` · `CLAUDE_CODE_SESSION_ATTENDED` · `CLAUDE_EFFORT` · `CLAUDECODE` · `CLAUDE_CODE_CHILD_SESSION` · `CLAUDE_CODE_ENTRYPOINT` · `AI_AGENT`)는 이름이 있었고 값은 Claude Code 가 넣은 카드 세션의 값이었다(`CLAUDE_CODE_SESSION_ID` 가 카드 session id, `CLAUDE_CODE_ENTRYPOINT` 가 `sdk-ts`) | `launchCard` 의 삭제만 뺀 판: 결과가 같았다(worker 의 `main()` 과 `buildEngineEnv` 가 다시 지운다). 세 곳을 모두 뺀 판: 20개를 다 넣으면 query 가 「Credit balance is too low」 로 끝났고(토큰 이름이 없는 14개만 넣어도 같았다), `CLAUDE_JOB_DIR` 하나만 넣은 판에서 Bash 자식에 `CLAUDE_JOB_DIR`(표식 값)과 이 확인을 띄운 세션의 `CLAUDE_CODE_BRIDGE_SESSION_ID` 가 보였다 |
| 7 | stop 뒤 남는 프로세스 | `sleep 97` 을 돌리는 query 중 `claude-peer stop`: stop 전 worker(`node`) · `claude` · `zsh` · `sleep`, stop 이 끝난 1초 뒤 4개 모두 없음, 상태 `stopped`. 세 번 돌려 같았다 | worker 가 신호를 받고 바로 끝나던 판(첫 커밋): stop 1초 뒤 `claude`(ppid 1)가 남았고 6초 안에 끝났다 |

비용: 임시 보드 23개 카드의 상태 파일 `costUsd` 합 $0.0275 다. 깬 판 하나(확인 4)의 과다 계산 $0.00089 를 포함하고, stop 으로 끝나 결과 메시지가 없는 query 2건(확인 7 의 첫 두 판)은 들지 않았다(어림 건당 $0.0015). `test/card-between-turns.test.mjs` 와 디버그 실행(`dbg.mjs`)은 모의 API 라 비용이 없다.

정한 것:
- `transcriptPath`: Claude Code 가 훅 입력마다 주는 `transcript_path` 를 엔진의 `UserPromptSubmit` 코드 훅(`src/engine.mjs` `transcriptPathHooks`)으로 받아 `runEngineQuery` 의 `onTranscriptPath` · 결과의 `transcriptPath` 로 내고, worker 가 상태 파일에 적는다. 경로를 계산하지 않는 것은 Claude Code 가 폴더 이름을 cwd 의 실제 경로로 정하고(`/tmp` → `-private-tmp-…`, 확인 1) 200자를 넘으면 해시를 붙이기 때문이다(SDK `sdk.mjs` 의 폴더 이름 함수). 그래서 `card --json` 출력과 첫 query 전의 상태 파일에서는 `null` 이다. 계약 2절은 `null` 을 허용한다.
- 세션 옵션: 첫 task 는 `{ sessionId: 카드 id }`, `--resume` 의 첫 task 는 `{ resume: 옛 카드의 serviceSessionId, sessionId: 새 카드 id, forkSession: true }`, Claude Code 가 prompt 를 받은 뒤(`transcriptPath` 가 있다)의 task 는 `{ resume: 카드 id }`. `EngineTaskRunner.runTask` 가 `session` 을 받으면 thread 대응 파일을 읽지도 쓰지도 않는다.
- 비용: `runTask` 의 `previousSessionCostUsd` 를 query 의 세션 누계에서 뺀다. 카드 상태 파일에 `sessionCostUsd`(마지막 query 뒤 SDK 세션의 `total_cost_usd`)를 더했다. fork 의 기준값은 옛 카드의 `sessionCostUsd` 다(없으면 `costUsd`).
- 예산: SDK 의 `maxBudgetUsd` 는 Claude Code 의 세션 제목 요청도 센다. 모의 API 에서 `--max-budget-usd 0.000001` 이면 제목 요청 $0.000012 뒤 task 요청 없이 `error_max_budget_usd` 로 끝났다. `test/card-between-turns.test.mjs` 의 예산 사례 값을 0.00002 로 바꿨다.
- stop: worker 가 SIGTERM 을 받으면 `EngineTaskRunner.abort()`(query 의 `abortController`)로 query 를 끝내고 그 task 가 끝나기를 기다린 뒤 `stopped` 를 적고 종료한다(확인 7). 그동안 main 반복은 상태를 쓰지 않는다.
- 0.2.2 카드의 `--resume`: 대화 기록이 카드 폴더에 있는 카드는 「was run by claude-peer 0.2.2, whose transcript … the Agent SDK cannot resume」 로 거절한다(API 호출 없이 확인했다).
- `rate_limited`: 엔진 결과의 `apiError` 가 `rate_limit` 이면 `rate_limited` 로 둔다. 재지 않았다.
- between-turns 의 stdout 은 앞뒤 공백을 지워 prompt 로 넘긴다(0.2.2 의 `runTurn` 이 prompt 를 `trim` 했다).
- 지운 함수: `src/card.mjs` 의 `cardTranscriptPath` · `readTranscriptMessages` · `transcriptLine` · `failedState`, `src/agent.mjs` 의 `closeInterruptedHistory` · `ClaudePeerAgent.loadThread`(호출하는 곳이 카드뿐이었다). `bin/claude-peer.mjs` 의 `buildEngine` 은 새 `createEngineRunner(cfg, overrides)`(`src/engine-runner.mjs`)를 부른다. card worker 도 같은 함수로 러너를 만든다.
- 시험: `test/card-between-turns.test.mjs` 의 모의 API 를 SSE 응답으로 바꾸고, 제목 요청(도구 0개)은 세지 않게 했다. `lastUserText` 는 마지막 메시지가 아니라 마지막 user 메시지를 본다(Claude Code 는 그 뒤에 system 메시지를 둔다). 사례 이름 목록과 개수(이 파일 18 · `test/k8.test.mjs` 6)는 전후가 같고, 두 파일의 실행 시간은 45.6초에서 58.5초가 됐다. `npm test` 는 71개 통과, 종료 코드 0.

남은 것:
- `--between-turns` 명령은 worker 의 환경을 그대로 받으므로 띄우는 환경의 `ANTHROPIC_API_KEY` 가 남는다(확인 6 의 정상 판). 0.2.2 도 같은 코드였다.
- 카드의 Bash 자식에는 Claude Code 가 넣은 `PARENT_SESSION_ENV` 이름 10개가 카드 세션의 값으로 있다(확인 6). `uk` 는 `UK_SESSION_ID` · `UK_EXECUTOR` 로 카드 세션을 정하므로 이 값을 읽지 않는다.
- stop 으로 끝난 query 는 결과 메시지가 없어 비용이 `costUsd` 에 들지 않는다. 그 세션을 `--resume` 하면 fork 의 `total_cost_usd` 에 Claude Code 가 저장한 만큼이 들어가 새 카드의 비용으로 센다.
- `ClaudePeerAgent` 를 부르는 곳은 `src/index.mjs` 의 export 와 `test/agent.test.mjs` · `test/k8.test.mjs` 뿐이다(P4).

### 2.9 P4 실측

2026-12-12 에 카드 k67 의 확인 스크립트(저장소 밖 job tmp 의 `env.zsh` · `mock-api.mjs` · `c2.zsh` · `c3ask.zsh` · `c3tui.zsh` · `tui.py` · `c3card.zsh` · `c4serve.zsh` · `c5.zsh` · `tuimodels.py` · `creal.zsh`)로 쟀다. 조건:
- SDK 0.3.341, 실행 파일 2.1.341. 의존성은 job tmp 에 `npm ci` 로 설치하고 worktree 의 `node_modules` 를 그 폴더로 링크했다.
- 확인마다 `/tmp/k67-<확인>.XXXX` 에 임시 `HOME` 을 만들었다. `~/.claude/CLAUDE.md`(표식 `KITE-3301`), 스킬 `probe-skill`(`PROBE-7781`, 스킬 폴더의 `data.txt` 는 `FERN-2201`), `$HOME/secret.txt`(`SECRET-9182`), git 저장소 `trusted` · `untrusted`(각각 `CLAUDE.md` 의 `PROJ-5150` 과 `a.txt` 의 `ALPHA-7431`), `trusted` 의 auto memory(`WREN-4471`), `~/.claude.json` 의 `trusted` 신뢰 기록을 넣었다.
- broker 는 `PBRIDGE_HOME` · `PEER_BRIDGE_HOME` 을 같은 임시 폴더로 준 격리 `pbridged` 다.
- API 는 모의 Messages API(`mock-api.mjs`)다. 도구 없는 요청(세션 제목)에는 `Title`, `CALL <도구> <JSON>` 에는 그 `tool_use`, `tool_result` 에는 `RESULT <is_error> <내용>` 을 SSE 로 답하고, 요청마다 본문에서 찾은 표식(`[A-Z]+-\d{4}`)을 로그에 적는다. `GET /v1/models` 에는 모델 3개를 답한다.
- 지우기 전 판은 `git archive 6787d4c` 의 `bin` · `src` · `package.json` · `test` 다. 같은 스크립트를 두 판에 돌려 출력을 비교했다.
- 실제 API 는 확인 5 의 `models`(`GET /v1/models`, 비용 없음)와 `doctor --probe-api --model haiku` 한 번이다.

| # | 항목 | 정상 판 | 일부러 깬 판 |
|---|---|---|---|
| 1 | 지운 모듈을 import 하는 곳 | `git grep -nE "from ['\"][./]*(src/)?(agent\|tools\|context\|anthropic)\.mjs['\"]\|require\(…"` 가 0건(종료 코드 1). 남은 이름은 주석의 「0.2.2's src/…」 와 `test/agent.test.mjs` · `test/context.test.mjs` 의 describe 제목이다 | - |
| 2 | `doctor` | 신뢰한 폴더의 `doctor --context`: `Claude Code:  OK 2.1.341 (…/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude, from @anthropic-ai/claude-agent-sdk-darwin-arm64)`, `Config dir:` 와 `link:` 3줄(`CLAUDE.md` · `rules` · `skills` → 임시 `HOME/.claude/…`), `Context:      on (--context; trusted folder=yes, settingSources=["user","project"])`, `Auto memory:  …/projects/-private-tmp-k67-c2-2b6M-trusted/memory (read-only)`, `max_threads=256`, 종료 코드 0. 신뢰하지 않은 폴더: `trusted folder=no, settingSources=["user"]`. `--no-context`: `off … settingSources=[]`, `Auto memory:  off (context off)` | `CLAUDE_PEER_CLAUDE_EXECUTABLE=/nonexistent/claude`: `Claude Code:  FAILED (spawnSync /nonexistent/claude ENOENT)`, 종료 코드 1. `/usr/bin/false`: `FAILED (exit 1)`, 종료 코드 1. `--probe-api` 를 함께 주면 `API Probe:    FAILED (Error: Claude Code native binary not found at /nonexistent/claude. …)` |
| 3 | ask · serve · tui · card 의 경로 가드와 `settingSources` | 지우기 전 판과 출력이 같았다. ask(`--context`): 두 폴더 모두 `Read $HOME/secret.txt` → `RESULT true PreToolUse:Read hook error: "…/home/secret.txt" is outside the working folder …`, `Read a.txt` → `ALPHA-7431`, 스킬 폴더의 `data.txt` → `FERN-2201`. 요청의 표식은 신뢰한 폴더 `KITE-3301,PROBE-7781,PROJ-5150,WREN-4471`, 신뢰하지 않은 폴더 `KITE-3301,PROBE-7781`. serve(신뢰하지 않은 폴더, peer task 3건) · tui(pty 로 입력) · card(`claude-peer card`, 상태 `done` · `finished`, `transcriptPath` 파일 있음)도 밖의 `Read` 가 같은 오류였고 표식은 `KITE-3301,PROBE-7781` 이었다 | `createReadOnlyFolderCheck` 가 늘 `true` 를 반환하게 한 판: 신뢰하지 않은 폴더의 ask 가 `RESULT false 1 SECRET-9182` 를 받았다 |
| 4 | `--max-threads` | serve 에 thread 3개(T1 · T2 · T3)를 보냈다. `--max-threads 2`: thread 파일 항목 `peer:["cli:user","T3"]` · `peer:["cli:user","T2"]` 2개. 플래그 없이: 3개(`EngineTaskRunner` 의 `store.limit` 256). 지우기 전 판: 3개(그 판은 상수 256) | `ThreadSessionStore` 에 `limit: maxThreads` 를 넘기지 않은 판: `--max-threads 2` 에도 3개 |
| 5 | 모델 목록 | 모의 API: tui `/models` 가 `Models: claude-haiku-5-5, claude-sonnet-5-5, mock-model-x`, `claude-peer models` 가 같은 3개를 표로 냈다(종료 코드 0). 실제 API: `models` 가 `claude-fable-5-2` · `claude-haiku-5-5` · `claude-sonnet-5-5` · `claude-opus-5-5` 등을 냈고, `doctor --probe-api --model haiku` 가 `API Probe:    OK claude-haiku-5-5 ($0.000303)` | `--base-url http://127.0.0.1:9`: `Error: fetch failed`, 종료 코드 1 |
| 6 | `npm pack --dry-run` | 파일 16개: `src/` 는 `bridge` · `card` · `child-env` · `config` · `conventions` · `engine-runner` · `engine` · `index` · `models-api` · `paths` · `session` · `tui`. `agent` · `tools` · `context` · `anthropic` 없음. 압축 90.5 kB, 풀면 291.5 kB | - |

`npm test`: 지우기 전 판 71개 통과, 지운 뒤 54개 통과, 검토(c7)에서 다섯 개를 되살린 뒤 59개 통과, 모두 종료 코드 0. 59개의 사례 이름은 모두 지우기 전 판에 있다(이름 목록을 `sort` 해 `comm` 으로 비교했다. 지우기 전에만 있는 이름 12개, 지운 뒤에만 있는 이름 0개).

비용: 실제 API $0.000303(`doctor --probe-api` 한 번). 나머지는 모의 API 라 비용이 없다.

정한 것:
- 옮긴 함수와 모듈. 나눈 기준은 「무엇을 판정하는가」다.

| 함수 | 옛 자리 | 새 자리 | 이유 |
|---|---|---|---|
| `isPathInside` · `resolveSafePath`(내부 `lstatSafe` · `realpathClosestExisting`) | `src/tools.mjs` | `src/paths.mjs` | 경로 판정. 경로 가드와 `src/index.mjs` 가 쓴다 |
| `PARENT_SESSION_ENV` · `dropParentSessionEnv` · `buildSanitizedCommandEnv` | `src/tools.mjs` | `src/child-env.mjs` | 자식 프로세스 환경. 엔진 · `src/card.mjs` · `bin/claude-peer.mjs` 가 쓴다 |
| `isTrustedFolder` · `resolveProjectRoot` · `memoryDirFor` · `collectSkills` 와 읽기 전용 폴더 목록 | `src/context.mjs` | `src/conventions.mjs` | 규약 문맥 판정. 엔진은 `collectSkills` 와 `createConventionTools` 를 읽기 전용 폴더 판정에만 썼으므로, 그 판정을 `createReadOnlyFolderCheck({ cwd, homeDir })` 하나로 묶었다. 엔진이 플러그인을 넘기지 않았으므로 플러그인 분기는 옮기지 않았다 |
| `listModels`(옛 `AnthropicClient.listModels`) | `src/anthropic.mjs` | `src/models-api.mjs` | API 요청 하나. 아래 항목 |
| `DEFAULT_SYSTEM_PROMPT` · `PEER_SEND_DEF` · `callPeerSend` | `src/agent.mjs` · `src/tools.mjs` | `src/engine-runner.mjs`(export 하지 않음) | 쓰는 곳이 `EngineTaskRunner` 하나다 |

- `EngineTaskRunner.listModels`: SDK 의 `Query.supportedModels()` 대신 `GET /v1/models` 요청 하나(`src/models-api.mjs` `listModels`)를 쓴다. `supportedModels()` 는 떠 있는 query 가 있어야 하고(`claude` 자식 프로세스 하나), 돌려주는 것은 Claude Code 의 모델 선택지(`value` · `displayName`)라 API 의 모델 id 목록과 단가표에 맞지 않는다. 요청 머리는 옛 `AnthropicClient` 와 같다(`x-api-key` · `anthropic-version: 2023-06-01`).
- `doctor`: `buildContext` 대신 `resolveClaudeExecutable` · `claudeExecutableVersion`(`src/engine.mjs`)으로 실행 파일 경로와 `--version` 을 내고, `prepareEngineConfigDir` 의 링크, `settingSourcesFor` 의 신뢰 판정, `projectMemoryDir` 를 낸다. 실행 파일이 없거나 실패하면 `ok` 가 false 이고 종료 코드 1 이다. `--probe-api` · `models --probe` 는 `probeEngine`(읽기 전용 · 문맥 없음 · `maxTurns` 1 의 엔진 query)으로 바꿨다.
- 실행 파일 경로 설정: `CLAUDE_PEER_CLAUDE_EXECUTABLE` · `config.json` `claudeExecutable` 을 더해 SDK 의 `pathToClaudeCodeExecutable` 로 넘긴다. 확인 2 의 깬 판을 이 설정으로 만들었다.
- `--max-threads`: `src/config.mjs` 의 `DEFAULT_MAX_THREADS`(256)가 `src/engine-runner.mjs` 의 상수 `THREAD_SESSIONS_LIMIT` 를 대신하고, `maxThreads` 를 `ThreadSessionStore` 의 `limit` 으로 넘긴다. `--help` 와 README 의 설명을 thread 파일의 보존 개수로 고쳤다.
- `src/index.mjs` 에서 지운 export: `AnthropicApiError` · `AnthropicClient` · `CostTracker` · `applyPromptCaching` · `createToolset` · `truncateOutput` · `ClaudePeerAgent` · `DEFAULT_SYSTEM_PROMPT` · `pruneThreadHistory`. 더한 export: `listModels` · `probeEngine` · `resolveClaudeExecutable` · `claudeExecutableVersion` · `runEngineQuery` · `settingSourcesFor` · `projectMemoryDir` · `prepareEngineConfigDir` · `defaultEngineConfigDir` · `PARENT_SESSION_ENV` · `dropParentSessionEnv` · `resolveSafePath` · `DEFAULT_MAX_THREADS`. README 의 「Library exports」 절에 적었다.
- 지운 시험 사례: 처음 17개를 지웠고, 검토(c7) 뒤 `test/context.test.mjs` 의 다섯 개를 엔진으로 되살려 12개가 남았다(아래 표의 `test/context.test.mjs` 줄은 되살렸다).

| 파일 | 사례 | 시험하던 코드 |
|---|---|---|
| `test/agent.test.mjs` | `executes read/write/edit/run_command/peer_send safely and strips API keys from shell env` · `enforces read-only mode and truncates large output` | `createToolset` · `truncateOutput` |
| `test/agent.test.mjs` | `injects ephemeral cache_control breakpoints cleanly without mutating inputs` · `retries HTTP 429 and completes a multi-turn tool_use ReAct loop` · `stops cleanly when budget cap is exceeded and keeps valid alternating history` · `prunes long history without breaking tool_use / tool_result pairs` | `applyPromptCaching` · `AnthropicClient` · `ClaudePeerAgent` · `pruneThreadHistory` |
| `test/k8.test.mjs` | `streams SSE and parses tool json` · `JSON response invokes onTextDelta once; setCredentials/listModels` | `AnthropicClient` |
| `test/k8.test.mjs` | `list_files works in read-only; setReadOnly toggles` · `agent events, settings, max_tokens warning` | `createToolset` · `ClaudePeerAgent` |
| `test/context.test.mjs` | `runs no command from the repository config in a folder that is not trusted` · `keeps project imports inside the working directory unless external imports were approved` · `holds back another folder of the same repository when run in a subfolder` · `confines the imports of CLAUDE.md files that load with a file tool` · `treats a rule linked to outside the project like an external import` | `buildContext` · `createConventionTools` |
| `test/tui-session.test.mjs` | `sends output_config.effort` · `retries once without output_config on HTTP 400 mentioning output_config` | `AnthropicClient.createMessage` |

- 남긴 사례 중 import 만 고친 것: `test/agent.test.mjs` 의 config 사례 2개와 `blocks path traversal …`(`resolveSafePath`), `test/k8.test.mjs` 의 `config helpers` · `reads .env only from the config.json folder, never from cwd`. `test/context.test.mjs` 의 `gives a worktree …` · `uses the working directory …` 는 `resolveProjectRoot` 를 `src/conventions.mjs` 에서 가져오고, 같은 사례 안의 `buildContext` assert 를 지웠다(`resolveProjectRoot` · git assert 는 그대로). describe 제목(`tools.mjs — …` · `context.mjs — …`)은 사례 이름을 바꾸지 않으려고 두었다.

#### 0.2.2 의 규약 문맥 경계(검토 c7)

0.2.2 의 `test/context.test.mjs` 사례 다섯 개(6787d4c 의 57 ~ 165행)가 지킨 경계를 엔진으로 쟀다. 준비는 그 사례와 같고 표식만 모의 API 의 정규식(`[A-Z]+-\d{4}`)에 맞춰 바꿨다(`SECRET-9001` · `USER-9002` 등). 스크립트는 job tmp 의 `bound.mjs` 이고 `claude-peer ask --context` 와 `claude-peer card` 로 돌렸다. 두 명령의 결과가 같았다. serve 는 같은 `EngineTaskRunner` 를 쓰는 `npm test` 의 사례로 확인했다(아래).

| 경계 | 0.2.2 | 엔진(고친 뒤) | 깬 판 |
|---|---|---|---|
| 신뢰하지 않은 폴더에서 저장소 config 의 명령(`core.fsmonitor` · `filter.x.clean`) | 실행하지 않음(git status 를 읽지 않음) | 실행하지 않음. 요청에 git status 없음. Claude Code 가 실행한 git 은 `ls-files` · `remote` 2개(`-c core.fsmonitor= -c core.hooksPath=/dev/null` 붙음). 신뢰한 폴더는 `# gitStatus` · `M tracked.txt` 가 요청에 있고 표식 파일 0개(「This status was taken with the repository's own git filters off」) | 고치기 전 판(신뢰하지 않은 폴더도 `includeGitInstructions` 기본값): 요청에 git status 가 있었고 `git status --short` · `git log` · `git config --list` · `git rev-parse` 가 실행됐다. 표식 파일은 0개. 같은 저장소에서 `git status --short` 를 그대로 실행하면 `ran-filter` · `ran-fsmonitor` 가 생긴다 |
| 작업 폴더 밖의 import(`@~/secret.txt` · 밖을 가리키는 링크) | 승인 없으면 넣지 않음, `~/.claude.json` 승인이 있으면 넣음 | 신뢰한 저장소에서 `INSIDE-9004,USER-9002`(`SECRET-9001` · `LINKED-9003` 없음). `~/.claude.json` 에 승인이 있어도 같다 | 엔진 설정 폴더의 `.claude.json` 에 승인을 넣은 판: `INSIDE-9004,LINKED-9003,PLAIN-9009,SECRET-9001,USER-9002` |
| 하위 폴더에서 같은 저장소의 다른 폴더 | 넣지 않음 | `cwd sub`: `NEAR-9006,ROOT-9007,USER-9002`. 저장소 루트: `INSIDE-9004,NEAR-9006,ROOT-9007,RULE-9005,USER-9002` | 위와 같은 승인 판에서 밖의 표식이 나타났다 |
| 파일 도구로 읽힌 하위 `CLAUDE.md` 의 import | 넣지 않음 | `Read sub/a.txt` 뒤 요청: `NESTED-9008,USER-9002`(`SECRET-9001` 없음) | 승인 판: `Read sub/a.txt` 뒤 `SECRET-9001` 이 있었다 |
| 프로젝트 밖으로 링크된 `.claude/rules` | 넣지 않음 | 시작과 `Read a.txt` 뒤 모두 `ABOVE-9012,LOCAL-9011,USER-9002`(`PLAIN-9009` · `SCOPED-9010` 없음) | 승인 판: `PLAIN-9009` 가 있었다 |

고친 것: 신뢰하지 않은 폴더의 query 에 `includeGitInstructions: false` 를 준다(`src/engine.mjs` `engineSettings` 의 `trusted`, `runEngineQuery` 가 `settingSources` 에 `project` 가 있는지로 정한다). 다른 네 경계는 Claude Code 가 같게 지켜 고치지 않았다.

다른 점 두 가지:
- 0.2.2 는 신뢰하지 않은 폴더에서도 프로젝트 `CLAUDE.md` 를 읽었다(신뢰는 `.claude/settings.json` 과 git 만 막았다). 엔진은 `settingSources` `["user"]` 이라 프로젝트의 파일을 하나도 읽지 않는다. 그래서 위 네 경계의 측정은 신뢰한 폴더에서 했다.
- 사용자의 `~/.claude.json` 외부 import 승인은 엔진에 전달되지 않는다. 엔진은 0.2.2 보다 넣는 것이 적다.

`test/context.test.mjs`: 지웠던 사례 다섯 개를 같은 이름으로 되살렸다. 각 사례가 `EngineTaskRunner`(serve · tui 가 쓰는 클래스)로 task 를 실행하고 파일 안의 모의 API 가 받은 요청 본문에서 `MARK_*` 를 찾는다. 사례 이름 · 개수는 지우기 전과 같고 단언은 엔진의 성질로 바꿨다. 첫 사례의 대조는 0.2.2 의 「신뢰한 판에서 표식이 생긴다」 대신 「같은 저장소의 `git status --short` 가 표식을 만든다」다. 엔진은 신뢰한 폴더에서도 명령을 실행하지 않기 때문이다. 둘째 사례의 승인 판은 엔진 설정 폴더의 `.claude.json` 을 쓴다. 깬 판: 신뢰하지 않은 폴더의 `includeGitInstructions false` 를 뺀 판은 첫 사례가 실패했고, `settingSourcesFor` 가 늘 `[]` 을 반환하게 한 판은 다섯 사례가 모두 실패했다. 지운 사례는 17개에서 12개가 됐다.

남은 것:
- `Bash` 는 0.2.2 처럼 경로를 검사하지 않는다. OS 샌드박스는 보류 카드 k60 이다.
- 설치 크기는 darwin-arm64 에서만 쟀다. 다른 플랫폼은 실행 파일 패키지 크기가 다르다.

### 2.10 0.3.0 배포 확인

2026-12-13 에 카드 k68 에서 쟀다. publish 전이다(`npm view claude-peer version` 은 `0.2.2`). 조건:
- `npm pack` 으로 만든 `claude-peer-0.3.0.tgz` 를 `npm install -g <tarball> --prefix <job tmp>/prefix` 로 설치하고, 그 `prefix/bin/claude-peer` 를 `env -i` 환경에서 실행했다. 저장소의 `node_modules` 는 쓰지 않았다.
- `HOME` 은 임시 폴더, broker 는 `PBRIDGE_HOME` · `PEER_BRIDGE_HOME` 을 같은 임시 폴더로 준 격리 `pbridged` 다.
- `doctor` 에는 더미 API 키를 줬다. 키가 없으면 실행 파일이 정상이어도 종료 코드가 1 이라 깬 판과 구분되지 않는다.
- `ask` 는 실제 API(`--model haiku --max-budget-usd 0.05`)다.

| # | 항목 | 결과 | 깬 판 |
|---|---|---|---|
| 1 | `claude-peer --version` | `0.3.0`, 종료 코드 0 | `--version` 을 더하기 전의 0.3.0 tarball: `Error: Unknown option "--version". …`, 종료 코드 2 |
| 2 | `claude-peer doctor` | `Claude Code:  OK 2.1.341 (<prefix>/lib/node_modules/claude-peer/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude, from @anthropic-ai/claude-agent-sdk-darwin-arm64)`, 종료 코드 0 | `CLAUDE_PEER_CLAUDE_EXECUTABLE=/nonexistent/claude`: `Claude Code:  FAILED (spawnSync /nonexistent/claude ENOENT)`, 종료 코드 1 |
| 3 | `claude-peer ask "Reply with exactly: PONG-6800"` | `PONG-6800`, `turns=1 stop=end_turn`, 종료 코드 0 | - |
| 4 | `npm pack --dry-run` 파일 목록 | 16개. `test/` · `kanban/` · `docs/` · `.claude/` 로 시작하는 파일 0개. `files` 는 0.2.2(e3fbf51)와 같은 `["bin","src","README.md","LICENSE"]` | 같은 정규식을 `git ls-files` 에 적용하면 10개가 나온다 |

크기(macOS arm64):
- tarball 90,717 B(`ls -l`), 파일 16개, 풀면 295.3 kB.
- 설치: 패키지 106개, `du -sh <prefix>` 367M. 그중 `@anthropic-ai/claude-agent-sdk-darwin-arm64` 299M.

`npm test`: 59개 통과, 종료 코드 0. 비용: 실제 API $0.00102(`ask` 두 번, $0.000900 · $0.000120).

0.2.2 에는 `--version` 옵션이 없었다. P5 의 확인 명령이 그 출력을 쓰므로 `bin/claude-peer.mjs` 에 더했다(`package.json` 의 `version` 을 읽는다).

### 2.11 프로젝트 `AGENTS.md`(카드 k73)

2026-12-16 에 카드 k73 에서 쟀다. 조건:
- SDK 0.3.341(실행 파일 2.1.341)과 SDK 0.3.349(실행 파일 2.1.349). 두 판 모두 job tmp 에 `npm ci` · `npm i` 로 설치했다.
- 모델 요청은 127.0.0.1 의 모의 Messages API 로 보냈고 키는 지어낸 문자열이다. 표식은 `[A-Z]{6}-\d{4}` 꼴로 파일마다 다르게 두고, 도구가 있는 요청 본문에서 셌다. 임시 `HOME`. 사용자 조건과 같게 `~/.claude/CLAUDE.md` 를 두고 작업 폴더를 `~/.claude.json` 에서 신뢰한 폴더로 적었다.
- 확인 스크립트는 저장소 밖 job tmp 의 `mock-api.mjs` · `exp1.mjs` ~ `exp5.mjs`(Claude Code 만) · `check.mjs`(claude-peer `ask` · `card` · `doctor`) · `check2.mjs`(resume · compact) · `real.mjs`(실제 API) 다.

#### 실행 파일에서 읽은 것

2.1.341 실행 파일의 JS 는 바이트코드로 묶여 있어 함수 본문은 읽을 수 없었고, 문자열 상수와 식별자만 읽었다(`python3` 로 바이트 위치를 찾았다).
- 기능 플래그 `tengu_agents_md_mod` 옆의 설명: `AGENTS.md as project instructions: by default loaded where the project has no CLAUDE.md; by its instructionFiles option, loaded beside CLAUDE.md, left out, or with the project instructions dropped`.
- 모드 문자열: `"claude-md-or-agents-md": AGENTS.md if a project has no CLAUDE.md` · `claude-md-and-agents-md` · `"managed-only": only auto-memory and your organization's files load at start`.
- 식별자: `AGENTS_NAMES` · `CLAUDE_NAMES` · `isClaudeFileOnWalk` · `walkOf` · `NESTED_EVENT` · `agentsMdOnRead`.

범위(조상 · 하위 폴더 · 어떤 CLAUDE 파일이 막는가)는 이것만으로 정할 수 없어 아래처럼 실행해서 쟀다. query 의 `settings` 옵션(flag settings)으로 `instructionFiles` 를 줘도 결과가 같았고, `managed-only` 에서도 `AGENTS.md` 가 들어갔다.

#### 기능 플래그

임시 `HOME` 의 Claude Code 2.1.341 이 받아 온 `cachedGrowthBookFeatures.tengu_agents_md_mod` 는 `true` 였다(API 키 세션). 설정 폴더의 `.claude.json` 에 `cachedFeatureFlags` · `cachedGrowthBookFeatures` 의 이 값을 `false` 로 심으면 mod 가 꺼진 판이 됐다(`AGENTS.md` 만 둔 폴더에서 표식 0번). 아래 확인의 「flag off」 판은 이렇게 만들었다.

#### mod 가 넣는 파일(2.1.341, 설정 폴더 `~/.claude`)

| 폴더에 둔 것 | 요청에 들어간 것 |
|---|---|
| 작업 폴더에 `AGENTS.md` 만 | `AGENTS.md`(`project instructions, checked into the codebase`) |
| `~/work/AGENTS.md` · `repo/AGENTS.md` · `repo/a/AGENTS.md` · `repo/a/b/AGENTS.md`, 작업 폴더 `repo/a/b` | 네 개 모두, 루트 쪽부터. 저장소 루트 위의 `~/work/AGENTS.md` 도 들어갔다 |
| 같은 폴더에 `AGENTS.md` 와 `.claude/AGENTS.md` | 둘 다, `AGENTS.md` 먼저 |
| `repo/CLAUDE.md` 와 `repo/a/AGENTS.md`, 작업 폴더 `repo/a` | `CLAUDE.md` 만 |
| `AGENTS.md` 와 `CLAUDE.local.md` | 둘 다 없음(`settingSources` 에 `local` 이 없어 `CLAUDE.local.md` 도 넣지 않았다) |
| `AGENTS.md` 와 `.claude/CLAUDE.md` · 저장소 위 `~/work/CLAUDE.md` | 그 `CLAUDE.md` 만 |
| `AGENTS.md` 와 작업 폴더 아래 `sub/CLAUDE.md` | `AGENTS.md` |
| `AGENTS.md` 와 설정 폴더의 `CLAUDE.md`(사용자 CLAUDE.md) | 둘 다 |
| 하위 폴더 `sub/deep/x.txt` 를 `Read` | 다음 요청에 `sub/AGENTS.md` · `sub/deep/AGENTS.md`. `Write` 로는 더하지 않았다 |
| 자기 `CLAUDE.md` 가 있는 하위 폴더의 파일을 `Read` | 그 폴더의 `CLAUDE.md` 만 |
| 작업 폴더 밖(형제 폴더)의 파일을 `Read` | 더하지 않았다 |
| `CLAUDE.md` 가 `@AGENTS.md` 를 import | `CLAUDE.md` 와 `AGENTS.md`, 한 번씩 |

claude-peer 의 조건(설정 폴더 `~/.claude-peer/claude-config`, 그 안의 `CLAUDE.md` 는 `~/.claude/CLAUDE.md` 의 링크, 작업 폴더가 `HOME` 아래)에서 2.1.341 은 `AGENTS.md` 를 넣지 않았다. `~/.claude/CLAUDE.md` 를 `HOME` 폴더의 `.claude/CLAUDE.md` 로 세어 「경로 위의 CLAUDE 파일」로 판정한 것이다. 2.1.349 는 같은 조건에서 `AGENTS.md` 를 넣었다. peer-bridge-main 이 2026-12-15 ~ 16 에 잰 「API 키 세션에서 켜지지 않는다」는 이 판정과 맞는다. 사용자 `CLAUDE.md` 자체는 두 판 모두 `memoryFiles` 에 `User` 하나(`.claude-peer/claude-config/CLAUDE.md`)이고 요청 본문에 한 번이다(`exp5.mjs`).

#### Claude Code 가 넣은 것을 실행 중에 알아내는 방법

| 후보 | mod 로 넣은 `AGENTS.md` | `@AGENTS.md` import | 쓸 수 있는 시점 |
|---|---|---|---|
| `InstructionsLoaded` SDK 코드 hook | 오지 않았다 | 오지 않았다 | - |
| `InstructionsLoaded` settings command hook | 오지 않았다 | `include` 로 왔다 | - |
| `getContextUsage()` 의 `memoryFiles` | 있다 | 있다 | 프롬프트 전, 그리고 `UserPromptSubmit` hook 안 |
| 같은 것, `Read` 뒤 `PostToolUse` hook 안 | 하위 폴더 것은 아직 없다 | - | - |

`getContextUsage()` 를 골랐다. `detail` 기본값 `'full'` 은 부를 때마다 `/v1/messages/count_tokens` 요청 세 건을 보냈고, `detail: 'summary'` 는 0건이며 `memoryFiles` 는 같았다. 그래서 `'summary'` 를 쓴다. 하위 폴더 파일은 `PostToolUse` 시점에 알 수 없으므로 시작 때의 판정을 따른다. 시작 파일을 Claude Code 가 하나도 넣지 않았으면(mod 가 이 세션에서 `AGENTS.md` 를 넣지 않는다는 뜻이다) 하위 폴더 파일도 claude-peer 가 넣고, 시작 파일이 없으면 하위 폴더 파일을 넣지 않는다. Claude Code 에 묻지 못하면 넣지 않고 경고를 낸다(`[claude-peer] Claude Code did not report its instruction files; not added: …`). 「API 키 세션은 mod 가 꺼져 있다」 같은 고정 규칙을 두지 않은 이유는 위 표에서 2.1.341 과 2.1.349 의 결과가 달랐기 때문이다.

#### 넣는 자리

| 자리 | 같은 query 안 | resume 한 다음 query | compact 뒤 | 판정 시점 |
|---|---|---|---|---|
| Claude Code 의 CLAUDE.md | messages[0] | messages[0](요청마다 새로 붙인다) | messages[0] | - |
| `systemPrompt` `append` | system | system | system | 프로세스를 띄우기 전. `memoryFiles` 를 알기 전이다 |
| `UserPromptSubmit` `additionalContext` | Claude Code 2.1.341 이 environment 와 같은 system 역할 메시지에 넣는다 | transcript 에 `hook_additional_context` 로 남아 다시 들어간다 | 사라진다 | `memoryFiles` 를 안 뒤 |

`UserPromptSubmit` · `SessionStart`(`source: 'compact'`) · `PostToolUse`(`Read`) 의 `additionalContext` 를 골랐다. `systemPrompt` 는 판정보다 먼저 정해야 하고, 프로젝트 파일 내용을 system prompt 에 올리게 된다. hook 의 단점 두 가지는 이렇게 막았다.
- 다음 query 에서 반복: `UserPromptSubmit` 에서 transcript 의 마지막 `compact_boundary` 뒤 `hook_additional_context` 를 읽어, 같은 경로 · 같은 내용(SHA-256 앞 12자)이 있으면 넣지 않는다. 내용이 바뀌면 새로 넣는다.
- compact 뒤 사라짐: Claude Code 는 compact 뒤 SDK 코드 hook `SessionStart` 를 `source: 'compact'` 로 부른다(query 시작 때는 부르지 않았다). 그때 transcript 를 다시 읽고 빠진 파일을 넣는다. 같은 query 의 `UserPromptSubmit` 가 넣은 글은 compact 뒤에도 남으므로 transcript 를 읽지 않고 비우면 두 번이 됐다(아래 확인 4 의 깬 판).

프롬프트 캐시: hook 의 글은 그 세션의 첫 요청부터 같은 자리에 남으므로 다음 요청의 앞부분이 같다. compact 는 원래 캐시를 새로 쓴다.

실제 경로가 자기 폴더 밖인 링크(`AGENTS.md` → `~/secret.txt`)는 claude-peer 가 넣지 않는다(`src/conventions.mjs` `agentsMdIn`). Claude Code 의 mod 는 두 판 모두 그 링크를 따라가 내용을 넣었다(flag on, 사용자 CLAUDE.md 없음).

#### 확인

| # | 명령 | 정상 판 | 깬 판 |
|---|---|---|---|
| 1 | `check.mjs <repo> agentsOnly ask` · `card` | 마지막 요청 `{"CLUSER-0011":1,"AGROOT-0001":1}`. `ask` 의 본문에 `added by claude-peer` 1번 | `UserPromptSubmit` 가 `{}` 를 반환: `{"CLUSER-0011":1}` |
| 2 | `check.mjs <repo> importing ask` · `card` | `{"CLUSER-0011":1,"CLROOT-0002":1,"AGROOT-0001":1}` | 판정이 늘 `claude-peer` 를 내게 함: `"AGROOT-0001":2` |
| 2b | 사용자 CLAUDE.md 없이 flag on / off, `agentsOnly ask` | on: `AGROOT` 1번, Claude Code 머리말 1 · claude-peer 머리말 0. off: claude-peer 머리말 1 | 위 깬 판, flag on: `"AGROOT-0001":2` |
| 3 | `check.mjs <repo> untrusted ask` · `card`, `agentsOnly noctx` | `{"CLUSER-0011":1}`, `--no-context` 는 표식 0 | hook 을 늘 걺: `untrusted` 둘 다 `AGROOT` 1번, `--no-context` 1번 |
| 4 | `ancestors` · `ancestorsBlocked` · `nested` · `nestedOwn` · `outside` · `linkOut` · `linkIn` ask | `AGWORK` · `AGROOT` · `AGDOTC` · `AGSUBA` 한 번씩 / `CLAUDE.local.md` 가 있으면 0 / Read 뒤 `AGNEST` · `AGDEEP` 한 번씩 / 자기 `CLAUDE.md` 가 있는 폴더는 `CLNEST` 만 / 형제 폴더 0 / 밖 링크 0, 안 링크 1. 링크 두 경우를 뺀 것은 2.1.349 실행 파일(`CLAUDE_PEER_CLAUDE_EXECUTABLE`)로도 같은 수 | 링크 거르기를 뺌: `"SECRET-0021":1` |
| 4b | `check2.mjs <repo>`(같은 thread 의 query 세 개, 셋째가 compact 로 시작) | 세 query 모두 `AGROOT` 1번. 셋째 앞에 내용을 바꾸면 compact 뒤 바뀐 내용 1번 | transcript 를 읽지 않음: 둘째부터 2번. `SessionStart` 가 `{}`: compact 뒤 0번. `SessionStart` 가 transcript 를 읽지 않음(내용을 바꾼 판): compact 뒤 2번 |
| 5 | `node docs/05-agents-md-probe.mjs <SDK 폴더> [agents-only\|import]` | 0.3.341 `agents-only`: `verdict: once-by-claude-peer`. 0.3.341 `import` · 0.3.349 두 입력: `verdict: once-by-claude-code` | import 입력에서 판정이 `once-by-claude-peer` 에서 `once-by-claude-code` 로 바뀌었다 |
| 6 | `check.mjs <repo> <case> doctor` | `AGENTS.md:    ~/work/repo/AGENTS.md (claude-peer adds it)` / `(Claude Code loads it)` / `none (~/work/repo/CLAUDE.md is on the path, so Claude Code's AGENTS.md mod loads none)` / `(not added: folder not trusted)` / 문맥 끔 `off (context off)`. messages 요청 0건 | `detail` 기본값: messages 요청 3건(`count_tokens`) |
| 7 | `real.mjs <repo>`(실제 API, haiku) | `judgement: work/repo/AGENTS.md by claude-peer`, 답 `"PELICAN-7301"`, $0.001250 | - |

`npm test`: 59개 통과, 종료 코드 0. 비용: 실제 API $0.001250(확인 7 한 번).

#### SDK 판을 올릴 때

P1 이 SDK 를 0.3.349 로 올릴 때처럼 `@anthropic-ai/claude-agent-sdk` 판을 바꾸면, 새 판을 job tmp 같은 저장소 밖 폴더에 설치하고 아래를 돌린다. 모의 API 와 지어낸 키를 쓰므로 비용은 0 이다.

```
node docs/05-agents-md-probe.mjs <SDK 폴더> agents-only
node docs/05-agents-md-probe.mjs <SDK 폴더> import
```

`<SDK 폴더>` 는 `node_modules/@anthropic-ai/claude-agent-sdk` 를 가진 폴더다. 마지막 줄이 판정이다.

| 마지막 줄 | 뜻 | 할 일 |
|---|---|---|
| `verdict: once-by-claude-peer` | Claude Code 가 넣지 않았고 claude-peer 가 한 번 넣었다 | 없음 |
| `verdict: once-by-claude-code` | Claude Code 가 넣었고 claude-peer 는 넣지 않았다 | 없음 |
| `verdict: twice` | 두 번 들어갔다. Claude Code 가 넣은 파일을 claude-peer 의 판정(`getContextUsage()` 의 `memoryFiles`)이 알아내지 못했다 | `memoryFiles` 를 대신할 판정 방법을 찾는다 |
| `verdict: missing` | 들어가지 않았다 | probe 의 `memoryFiles` 줄과 `judgement` 줄을 본다 |
| `verdict: error` | query 가 실패했다 | probe 의 stderr 를 본다 |

`import` 입력은 판과 관계없이 `once-by-claude-code` 여야 한다. 첫 줄 `claude-code-only: marks=… memoryFiles=…` 는 claude-peer 없이 Claude Code 만 돌린 결과다. `agents-only` 입력에서 이 값이 앞 판과 다르면 위 「mod 가 넣는 파일」 표를 새 판으로 다시 잰다.

### 2.12 0.3.1 배포 확인

2026-12-16 에 카드 k74 에서 쟀다. publish 전이다. 0.3.0 뒤의 배포 대상 변경은 2.11절(프로젝트 `AGENTS.md`)과 README 다. 조건은 2.10절과 같다(`npm install -g <tarball> --prefix <job tmp>/prefix`, `env -i`, 임시 `HOME`, 격리 `pbridged`, `doctor` 는 더미 키, `ask` 는 실제 API haiku). 임시 `HOME` 은 `/private/tmp` 아래에 뒀다. 실제 홈 폴더 아래에 두면 `~/.claude/CLAUDE.md` 가 작업 폴더의 경로 위에 있게 된다.

| # | 항목 | 결과 | 대조(실패해야 하는 판) |
|---|---|---|---|
| 1 | `claude-peer --version` | `0.3.1`, 종료 코드 0 | - |
| 2 | `claude-peer doctor --context`, 신뢰한 폴더(`AGENTS.md` 만), 임시 `HOME` 에 `.claude/CLAUDE.md` 있음 | `AGENTS.md: … (claude-peer adds it)`, 실행 파일은 prefix 안의 2.1.341 | 신뢰하지 않은 폴더: `(not added: folder not trusted)`. 임시 `HOME` 에 `.claude/CLAUDE.md` 가 없는 판: `(Claude Code loads it)` |
| 3 | `claude-peer ask … --context --max-turns 1` | 확인용 단어 `MARLIN-7431`, `turns=1`, 종료 코드 0 | 신뢰하지 않은 폴더: `Stopped: reached max_turns limit (1).`, 종료 코드 1 |
| 4 | tarball 파일 목록 | 16개. `docs/` · `test/` · `kanban/` · `.claude/` 로 시작하는 파일 0개 | 같은 정규식을 `git ls-files` 에 적용하면 13개 |

3번에 `--max-turns 1` 을 준 이유: 그 옵션 없이는 haiku 가 도구로 `AGENTS.md` 를 읽어 신뢰하지 않은 폴더에서도 같은 단어를 답했다(`turns=3`).

크기(macOS arm64):
- tarball `claude-peer-0.3.1.tgz` 96,404 B, 파일 16개, 풀면 313.5 kB, shasum `543208ddb7a764b6bee9a7201d2cfea1914fc0ed`.
- 설치: 패키지 106개. `npm install <tarball>` 뒤 `du -sh node_modules` 375M, 전역 prefix 설치의 `du -sh <prefix>` 380M. SDK 판은 2.10절과 같은 0.3.341 이고, `du` 값은 설치 방법에 따라서도 달랐다(실행 파일 패키지가 `npm ci` 설치에서 301M, `npm install` 에서 306M, 전역 prefix 에서 311M. 파일 크기는 313,691,088 B).

`npm test`: 59개 통과, 종료 코드 0. 비용: 실제 API $0.010854(`ask` 여섯 번).

### 2.13 SDK 0.3.349(카드 k75)

2026-12-16 에 카드 k75 에서 쟀다. 조건:
- SDK 0.3.341(실행 파일 2.1.341)과 0.3.349(실행 파일 2.1.349)를 job tmp 에 따로 설치했다(`npm ci`, 0.3.349 는 그 위에 `npm install --save-exact`). worktree 의 `node_modules` 는 0.3.349 설치를 가리키는 링크로 두었다.
- 모델 요청은 127.0.0.1 의 모의 Messages API 로 보냈고 키는 지어낸 문자열이다. claude-peer 는 `env -i` 와 임시 `HOME`(`$TMPDIR` 아래, `/Users` 밖)으로 띄웠다. 격리 `PBRIDGE_HOME` · `PEER_BRIDGE_HOME` 을 주고 `pbridged` 는 띄우지 않았다.
- 확인 스크립트는 저장소 밖 job tmp 의 `mock.mjs`(Bash 가 있는 첫 요청에 정해 둔 명령의 `tool_use` 를 내고, `tool_result` 가 오면 그 내용을 text 로 답한다. 첫 요청 때 `ps -axww -o args` 로 자식 `claude` 의 명령줄을 적는다) · `run.sh`(`ask` · `doctor`) · `card.sh`(`card` 를 띄우고 끝날 때까지 `cards --all --json` 을 본다) · `auth401.mjs`(모든 요청에 401 과 `WWW-Authenticate: Basic` 을 답하는 git 원격) · `real.sh`(실제 API) 다.

#### 바꾼 것

| 파일 | 바꾼 것 |
|---|---|
| `package.json` · `package-lock.json` | `@anthropic-ai/claude-agent-sdk` 0.3.341 → 0.3.349(정확한 판). `zod` 4.6.7 은 그대로 두었다. 두 판의 `peerDependencies` 가 `zod ^4.0.0` · `@anthropic-ai/sdk >=0.93.0` · `@modelcontextprotocol/sdk ^1.29.0` 으로 같다(`npm view`) |
| `src/engine.mjs` `ENGINE_SETTINGS_DELIVERY` | `'initialize'`. `runEngineQuery` 와 `inspectAgentsMd` 의 query 옵션 `settingsDelivery` 에 준다 |
| `src/engine.mjs` `ENGINE_NONINTERACTIVE_ENV` | E2 의 변수 9개(`docs/04-improvement-plan.md` 6절). `buildEngineEnv` 가 넣는다 |
| `src/engine.mjs` `resolveClaudeExecutable` 주석 | 실행 파일을 찾는 순서가 0.3.349 `sdk.mjs` 에서도 0.3.341 과 같다(플랫폼 패키지, Linux 는 libc 에 따라 `-musl` 먼저) |
| `docs/04-steer-probe.mjs` | result 줄에 `cost=`(`total_cost_usd`)를 더했다. 이 probe 는 실제 API 를 쓰는데 비용을 내지 않았다 |
| `README.md` | SDK · 실행 파일 판, 설치 크기, 실행 파일 설정의 2.1.327 조건, 비대화형 변수 9개 |

#### `settingsDelivery`

0.3.349 `sdk.d.ts` 의 정의:
- `'argv'`: 기본값이고, 비워 두는 것은 deprecated 다. 인라인 `settings` 가 `--settings` 한 개로 명령줄에 실린다. 어느 판의 Claude Code 에서도 동작하지만 같은 기계의 다른 사용자가 읽을 수 있다.
- `'initialize'`: stdin 으로 보낸다. Claude Code 2.1.327 이상이 필요하고 그보다 오래된 판은 알 수 없는 옵션 오류로 시작하자마자 끝난다. 첫 프롬프트와 `Query` 의 다른 요청은 Claude Code 가 설정을 확인할 때까지 기다린다.
- `pathToClaudeCodeExecutable` 이나 `spawnClaudeCodeProcess` 를 주고 인라인 `settings` · `sandbox` 를 주면서 이 값을 비우면 프로세스마다 `DeprecationWarning` 이 1건 나간다. 뒤 판의 기본값은 `'initialize'` 다.

claude-peer 는 `claudeExecutable`(`CLAUDE_PEER_CLAUDE_EXECUTABLE`)을 설정했을 때만 `pathToClaudeCodeExecutable` 을 주므로 경고도 그때만 났다. 아래 측정은 모두 그 값을 0.3.349 의 플랫폼 패키지 `claude` 로 주었다.

| 측정 | `'initialize'` | `'argv'` | 비움 |
|---|---|---|---|
| `run.sh - ask "hi" --model haiku --context` 의 stderr | `DeprecationWarning` 0건 | 0건 | 1건: `[CLAUDE_SDK_SETTINGS_ARGV_DEPRECATED] DeprecationWarning: This app starts its own Claude Code …` 와 `(Use \`node --trace-deprecation ...\` …)` |
| `card.sh - --idle-timeout 2` 의 card 로그 | 0건, `state=done exitReason=finished` | 0건 | 1건(위와 같은 두 줄) |
| 자식 `claude` 의 명령줄(`mock.mjs` 의 `ps`) | `--settings` 없음 | `--settings {"autoCompactWindow":300000,"includeGitInstructions":false}` | `'argv'` 와 같음 |
| `node --test test/context.test.mjs`(규약 문맥 경계 다섯 가지 사례 포함 7개) | 7개 통과(`npm test` 안에서) | 7개 통과 | - |
| `node docs/05-agents-md-probe.mjs <0.3.349> agents-only` · `import` | 둘 다 `verdict: once-by-claude-code` | 둘 다 같음 | 둘 다 같음 |
| `claudeExecutable` 을 0.3.341 의 2.1.341 실행 파일로 | `ask` 답 `OK`, 종료 코드 0 | - | - |

`'initialize'` 를 골랐다. 이유 세 가지:
- 규약 문맥 경계 다섯 가지와 `AGENTS.md` 판정이 두 값에서 같았다.
- `'argv'` 는 설정을 자식 프로세스의 명령줄에 싣는다. 신뢰한 폴더의 설정에는 사용자의 프로젝트 메모리 경로(`autoMemoryDirectory`)가 들어가고, 명령줄은 `ps` 로 같은 기계의 다른 사용자가 읽는다.
- SDK 의 뒤 판 기본값이 `'initialize'` 라서, 그 판으로 올릴 때 동작이 바뀌지 않는다.

대가: `claudeExecutable` 에 2.1.327 보다 오래된 Claude Code 를 주면 query 가 시작하지 못한다. 그런 판을 설치하지 않아 이 오류는 재지 않았다(`sdk.d.ts` 의 설명). README 의 실행 파일 설정 절에 조건을 적었다.

#### E2 비대화형 env

`buildEngineEnv` 의 값은 아래 순서로 쌓이고 뒤의 것이 이긴다.

| 순서 | 값 | 어디서 오는가 |
|---|---|---|
| 1 | `base` 에서 부모 Claude Code 세션 변수 · `CLAUDE_PEER_*` · `ANTHROPIC_API_KEY` · `ANTHROPIC_AUTH_TOKEN` 을 뺀 것 | claude-peer 가 실행된 환경. card 의 `--env-json` 도 worker 의 `process.env` 로 여기에 들어온다 |
| 2 | `ENGINE_NONINTERACTIVE_ENV` 9개 | `src/engine.mjs` |
| 3 | `extra` | `EngineTaskRunner._env`: `ANTHROPIC_BASE_URL` · `CLAUDE_CODE_MAX_OUTPUT_TOKENS` · `CLAUDE_STREAM_IDLE_TIMEOUT_MS` · `API_TIMEOUT_MS` · `CLAUDE_CODE_MAX_RETRIES` |
| 4 | `ANTHROPIC_API_KEY` · `CLAUDE_CONFIG_DIR` · `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` | `buildEngineEnv` 의 인자 |

9개를 사용자 env 위에 둔 이유: 사용자 셸의 `EDITOR=vim` · `PAGER=less` 가 남으면 Bash 명령이 편집기 · pager 를 띄우려다 다른 방식으로 실패하므로 E2 의 목적이 사라진다. `extra` 를 9개 위에 둔 이유: `extra` 는 claude-peer 코드가 query 마다 정하는 값이고, 호출자가 같은 이름을 주면 그 호출자의 뜻이다. 지금 `extra` 에는 9개와 겹치는 이름이 없다. `buildEngineEnv({ base: { PAGER: 'less', EDITOR: 'vim' }, extra: { GIT_PAGER: 'more' } })` 의 출력은 `PAGER=cat` · `EDITOR=false` · `GIT_PAGER=more` 였다.

#### probe

| probe | 입력 | 결과 |
|---|---|---|
| `node docs/04-steer-probe.mjs <0.3.349> next` · `later` · `now` | 실제 API, haiku. 값마다 2번 | `next`: `verdict: steer` 2번. `later`: `verdict: queue` 2번. `now`: `verdict: replace` 2번. 둘째 실행의 비용 $0.000631 · $0.000621 · $0.000703 |
| `node docs/05-agents-md-probe.mjs <0.3.349> agents-only` | 모의 API | `claude-code-only: marks=1 memoryFiles=[".claude/CLAUDE.md","work/repo/AGENTS.md"]`, `verdict: once-by-claude-code` |
| `node docs/05-agents-md-probe.mjs <0.3.349> import` | 모의 API | `memoryFiles` 에 `work/repo/CLAUDE.md` 가 더해짐, `verdict: once-by-claude-code` |

steer-probe 의 첫 실행은 `cost=` 를 더하기 전이라 비용이 남지 않았다. agents-md-probe 는 `settingsDelivery` 를 넣기 전 · `'initialize'` · `'argv'` 세 판에서 같은 결과였다. 기대값(2.11절 확인 5, `docs/04-improvement-plan.md` 3절)과 모두 같다.

#### 확인

| # | 명령 | 정상 판 | 깬 판 |
|---|---|---|---|
| 1 | `run.sh - doctor` | `Claude Code:  OK 2.1.349 (<job tmp>/i349/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude, from @anthropic-ai/claude-agent-sdk-darwin-arm64)` | - |
| 2 | `run.sh - ask "hi" --model haiku --context`, `card.sh - --idle-timeout 2`(둘 다 `CLAUDE_PEER_CLAUDE_EXECUTABLE` 지정) | stderr · card 로그에 `DeprecationWarning` 0건 | `ENGINE_SETTINGS_DELIVERY` 를 `undefined` 로: 두 곳 모두 1건 |
| 3 | steer-probe 세 값, agents-md-probe 두 경우 | 위 「probe」 표 | - |
| 4 | `run.sh envcmd.txt ask "check env" --model haiku`. Bash 명령은 9개 이름마다 `printenv` 가 성공하면 `이름=값` 을 출력 | 9줄: `GIT_TERMINAL_PROMPT=0` · `GH_PROMPT_DISABLED=1` · `GCM_INTERACTIVE=never` · `PAGER=cat` · `GIT_PAGER=cat` · `GH_PAGER=cat` · `EDITOR=false` · `VISUAL=false` · `DEBIAN_FRONTEND=noninteractive` | 넣는 코드가 없는 판: 0줄(`END` 만) |
| 5 | `run.sh pushcmd.txt ask "push" --model haiku`. Bash 명령은 새 저장소에서 빈 커밋 뒤 `git push http://127.0.0.1:<port>/repo.git HEAD:main`, 원격은 `auth401.mjs` | `fatal: could not read Username for 'http://127.0.0.1:46742': terminal prompts disabled`, `rc=128 ms=45`. 원격은 `GET /repo.git/info/refs?service=git-receive-pack` 1건을 받았다 | `...ENGINE_NONINTERACTIVE_ENV` 줄을 뺀 판: `fatal: could not read Username for 'http://127.0.0.1:41419': Device not configured`, `rc=128 ms=39` |
| 6 | `npm test` 의 `context.mjs — trust and external imports` 사례 | 경계 다섯 가지 사례 모두 통과(0.3.349, `'initialize'` · `'argv'` 둘 다) | - |
| 7 | `real.sh`(실제 API, haiku, `--max-turns 1`, 실행 파일 지정) | `PELICAN-7501`, `turns=1 stop=end_turn cost=$0.000910`, 종료 코드 0, `DeprecationWarning` 0건 | - |

`npm test`: 59개 통과, 종료 코드 0.

비용: 실제 API 는 `ask` 한 번 $0.000910 과 steer-probe 여섯 번이다. steer-probe 의 둘째 세 번이 $0.001955 이고 첫 세 번은 재지 못했다. 같은 크기로 보면 합계는 약 $0.0049 다(어림).

#### 설치 크기(macOS arm64)

| 측정 | 0.3.341 | 0.3.349 |
|---|---|---|
| `npm ci` 설치의 패키지 수(`npm ls --all --parseable`) | 105 | 105 |
| 같은 설치의 `du -sh node_modules` | 366M | 382M |
| 실행 파일 `claude` 파일 크기 | 313,691,088 B | 329,482,240 B |
| `npm pack` 파일을 `npm install` 한 `du -sh node_modules` | 375M(0.3.1 README 의 값) | 384M, 실행 파일 패키지 315M, 패키지 106개 |
| `npm pack --dry-run` | 16개, 96.4 kB, 풀면 313.5 kB | 16개, 97.3 kB, 풀면 315.7 kB |

#### 남은 것

- README 의 「신뢰하지 않은 폴더에서 Claude Code 2.1.341 은 `git ls-files` · `git remote` 만 실행한다」는 2.1.341 의 측정이다. 2.1.349 에서는 `context.test.mjs` 의 첫 사례(요청에 git status 없음, 표식 파일 0개)만 확인했고, 어느 git 명령을 실행했는지는 다시 재지 않았다.
- 2.1.327 보다 오래된 실행 파일과 `'initialize'` 의 조합은 재지 않았다.

### 2.14 세션마다 오래 사는 query(카드 k76, 개선 계획 E1)

2026-12-16 에 카드 k76 에서 만들고 쟀다. 조건:
- SDK 0.3.349(실행 파일 2.1.349)를 job tmp 에 `npm ci` 로 설치하고 worktree 의 `node_modules` 는 그 설치를 가리키는 링크로 두었다.
- 모델 요청은 127.0.0.1 의 모의 Messages API 로 보냈다. 이 서버는 대화 안의 지시 문자열로 응답을 고른다: `SCRIPT:read4` 는 요청마다 Read 호출 하나씩 네 번(응답마다 1,500 ms 지연) 뒤 text, `SCRIPT:bash:<초>` 는 Bash `sleep <초>; echo slept` 호출 하나 뒤 text, `MARK:<낱말>` 은 대화에 있으면 마지막 text 끝에 붙인다. 키는 지어낸 문자열이다.
- 임시 `HOME` · `CLAUDE_PEER_SESSION_DIR` 는 `/private/tmp` 아래, 격리 `pbridged` 는 `PBRIDGE_HOME` = `PEER_BRIDGE_HOME` = 같은 임시 폴더로 띄웠다. 확인 스크립트(`h.mjs` · `c1.mjs` ~ `c9.mjs` · `raw.mjs` · `mock-api.mjs`)는 저장소 밖 job tmp 에 두었다.
- 실제 API 는 확인 8 한 번(haiku)이다. 비용 $0.0017.

#### SDK 실측

`raw.mjs` 가 prompt 를 `AsyncIterable<SDKUserMessage>` 로 둔 `query()` 에 입력마다 `uuid` 를 주고 메시지를 기록했다.

| 무엇 | 결과 |
|---|---|
| 턴과 입력의 대응 | result 의 `user_message_uuids` 가 그 턴이 받은 입력의 uuid 다. steer(`priority: 'next'`)는 한 result 에 두 uuid(`1a9dd723,e8460020`)로 들어갔다 |
| 턴 시작 | 턴마다 `system` / `init` 이 먼저 온다 |
| `total_cost_usd` | query 안에서 턴마다 누적된다(0.0000035 → 0.000007) |
| `num_turns` | 턴마다 따로 센다(1, 1) |
| `maxTurns` | 턴마다 적용된다. 첫 턴이 `error_max_turns` 로 끝난 뒤 다음 턴은 `success` 로 돌았다 |
| `maxBudgetUsd` | query 전체로 적용된다. 첫 턴이 다 쓴 뒤 다음 턴은 모델 호출 없이 `error_max_budget_usd` 로 끝났다 |
| `'now'` | 진행 중인 턴이 `subtype` `success` · 빈 `result` · `terminal_reason` `aborted_tools` 로 끝나고 새 턴이 돌았다 |
| `interrupt()` | `{"still_queued":[]}` 로 끝나고 턴은 `error_during_execution` · `aborted_tools` 로 끝났다. 같은 query 에 다음 입력을 넣으면 새 턴이 돌았다 |
| 에러 result 뒤 입력 닫기 | iterator 가 「Claude Code process exited with code 1」을 throw 했다 |
| Bash 백그라운드(`BASH_DEFAULT_TIMEOUT_MS=3000`, `sleep 8`) | 3초에 `task_started` · `background_tasks_changed`(1개), 첫 result(`user_message_uuid` 있음), 명령이 끝나자 `task_notification`(`completed`) · `background_tasks_changed`(0개) · `init` · 둘째 result. 둘째 result 에는 `user_message_uuid` 가 없다 |
| 백그라운드 명령이 도는 중 입력 닫기 | Claude Code 는 명령과 알림 턴이 끝날 때까지 기다렸다가 끝났다(첫 result 뒤 0.5초에 닫았는데 둘째 result 가 왔다) |

#### 정한 것

| 항목 | 정한 값 | 근거 |
|---|---|---|
| 입력 전달 | steer `next`, queue `later`, replace `now`, 중단만 할 때 `interrupt()`. 턴이 돌지 않으면 셋 다 턴을 시작한다 | 개선 계획 5절 · 10절 3 |
| 설정이 다른 query 에 온 입력 | steer 는 query 를 연 설정(아래 「설정이 바뀐 뒤」의 값)이 이 작업의 설정과 같을 때만 진행 중인 턴에 들어간다. 다르면 queue 와 같이 턴이 끝나기를 기다린 뒤 이 작업의 설정으로 resume 한 새 query 에서 돈다. replace 는 진행 중인 턴을 `interrupt()` 로 멈추고(그 턴의 입력은 `stopReason` `interrupted`) 같은 방법으로 새 query 에서 돈다 | read-only 작업이 쓰기 도구가 있는 query 에서 돌면 안 된다(security-guidance 플러그인의 검토가 찾았다). 설정이 다른 query 에는 `'now'` 를 보낼 수 없으므로 replace 는 `interrupt()` 로 멈춘다 |
| 턴과 입력의 대응 | 입력 uuid 를 result 의 `user_message_uuids` 와 맞춘다. 맞는 uuid 가 없는 result 는 백그라운드 명령의 알림 턴이다 | 위 실측 |
| idle 닫기 | `--query-idle` 기본 300초. 턴도 백그라운드 명령도 없을 때부터 센다. 닫을 때는 입력만 닫는다 | 개선 계획 3절: idle 1분 148 MB · 5분 153 MB, 같은 query 의 다음 턴 첫 바이트 655 ms, resume 868 ~ 971 ms. 300초는 약 150 MB 로 턴마다 약 0.3초를 줄인다. 입력을 닫아도 백그라운드 명령이 죽지 않는다(위 실측) |
| `loadConfig` 없이 만든 `EngineTaskRunner` | `queryIdleSec` 기본 0. 0 이면 턴이 끝날 때 query 를 닫고, 턴도 백그라운드 명령도 없으면 `runTask` 가 `claude` 자식이 끝난 뒤 돌아온다 | 라이브러리 호출과 `test/` 가 러너를 닫지 않는다. 300이면 `test/bridge.test.mjs` 가 305초 걸렸다(0 이면 5초). 자식이 끝나기 전에 돌아오면 호출한 쪽이 지운 폴더에 자식이 아직 쓸 수 있다: `test/context.test.mjs` 의 afterEach `fs.rmSync` 가 한 번 `ENOTEMPTY` 로 실패했다. 0.3.1 의 `runTask` 는 자식이 끝난 뒤 돌아왔다 |
| 동시 query 상한 | `--max-queries` 기본 4. 넘으면 다른 thread 의 idle query 가운데 가장 오래 쓰지 않은 것을 닫고, 없으면 기다린다(거절하지 않는다) | query 하나 176 ~ 187 MB(2절), 4개 약 750 MB. 거절하면 peer 는 그 메시지를 다시 보낼 수단이 없다 |
| 비용 상한이 있는 작업 | 턴을 시작하는 작업이 query 가 이미 비용을 썼으면 그 query 를 닫고(턴과 백그라운드 명령이 끝난 뒤) resume 한 새 query 로 간다 | `maxBudgetUsd` 를 query 전체로 세므로(위 실측) 작업마다 상한을 주려면 query 가 작업마다 따로여야 한다. 기본 `--max-budget-usd` 0.50 인 serve · tui 는 그래서 턴마다 resume 한다. steer · queue · replace 는 설정이 같으면 진행 중인 턴에 그대로 들어간다 |
| 설정이 바뀐 뒤 | model · effort · 한도 · 키 · base URL · read-only · peer_send 유무가 query 를 연 값과 다르면 위와 같이 닫고 resume 한다 | query 옵션은 연 뒤 바꿀 수 없다 |
| serve | thread 마다 query. 같은 thread 의 후속 메시지는 steer(`delivery: 'steer'`), 다른 thread 는 동시에 돈다. 한 턴에 들어간 메시지들에는 같은 sender · `thread_id` 로 답을 한 번만 보낸다(contract 의 `task.complete` 는 메시지마다) | 개선 계획 6절 E1 |
| card | 코멘트는 지금처럼 턴 사이에만 `--between-turns` 로 받는다. 작업마다 남은 한도로 query 를 새로 연다 | card 의 `--max-turns` 는 세션 전체로 세는데 Claude Code 는 턴마다 센다(위 실측). 진행 중인 턴에 넣으려면 턴 중에 `--between-turns` 명령을 돌려야 하고 그러면 uk 계약(출력 · 종료 코드 4)의 뜻이 바뀐다. card 의 세션 소켓은 H3 이다 |
| 백그라운드 알림 턴 | 사용자 결정 A(2026-12-16, 카드 k76 코멘트 c3). 작업의 답은 그 작업 입력의 result 다. 알림 턴은 attach · tui 에 `origin: 'background'` 턴, serve 는 결과를 기다린 마지막 메시지의 보낸 쪽에게 같은 `thread_id` 로 `[background command ended] …` 메시지, `ask` 는 첫 답 뒤 이어 출력(`--json` 은 `background` 배열), card 는 비용에 더하고 그 턴이 끝난 뒤 상태를 적는다 | 0.3.1 은 마지막 result 를 답으로 냈다(개선 계획 3절) |

#### 바꾼 것

| 파일 | 바꾼 것 |
|---|---|
| `src/engine.mjs` | `openEngineQuery`(입력 스트림 query, `send` · `interrupt` · `endInput` · `close` · `ended`). `runEngineQuery` 는 그 위에서 prompt 하나를 돌리고 알림 턴을 `background` 로 따로 낸다. `endReason` 에 `interrupted` · `replaced` |
| `src/engine-runner.mjs` | `EngineTaskRunner` 가 thread 마다 query 를 둔다. `runTask` 의 `delivery`, `interrupt(threadId)`, `close()`(입력을 닫고 끝나기를 기다림), `abort()`(모든 query 를 멈춤). 이벤트 `turn.input` · `query.opened` · `query.closed` · `query.waiting`. `ThreadSessionStore.forget`. `TASK_DELIVERIES` |
| `src/config.mjs` | `maxQueries` · `queryIdleSec`, `DEFAULT_MAX_QUERIES` 4 · `DEFAULT_QUERY_IDLE_SEC` 300 |
| `src/session.mjs` | `session.steer` · `session.queue` · `session.replace` · `session.interrupt`. `session.prompt` 는 `session.queue` 와 같다 |
| `src/bridge.mjs` | `_workQueue` 를 지웠다. 메시지를 thread 마다 동시에 처리하고 `delivery: 'steer'` 로 넘긴다. 답 중복 방지(`repliedTurns`), 알림 턴 답 전달(`outcomeThreads` · `_sendBackgroundAnswer`). heartbeat 는 작업이 하나라도 돌면 `busy` |
| `src/card.mjs` | 상태를 끝으로 적기 전에 `done` 이면 `engine.close()`, 그 밖이면 `engine.abort()`. `sessionCostUsd` 를 `turn.end` 이벤트로 갱신한다 |
| `bin/claude-peer.mjs` | `--max-queries` · `--query-idle`, `doctor --json` 의 `max_queries` · `query_idle_sec`, `ask` 의 알림 턴 출력, serve · tui 종료 때 `engine.abort()` |
| `src/index.mjs` | `openEngineQuery` · `TASK_DELIVERIES` · `DEFAULT_MAX_QUERIES` · `DEFAULT_QUERY_IDLE_SEC` |

#### 확인

확인마다 깬 판을 먼저 돌렸다. 「-」는 카드가 깬 판을 정하지 않은 확인이다.

| # | 명령(job tmp `probe/`) | 정상 판 | 깬 판 |
|---|---|---|---|
| 1 steer | `node c1.mjs steer`: serve 의 세션 소켓에 `session.queue`(`SCRIPT:read4`), 첫 `tool.start` 에 `session.steer`(`MARK:S1`) | 두 응답 `turn=44b3cc50` 같음, `delivered=steered`, `text=ANSWER r5 [] S1`. 모의 API 요청 5개 가운데 3 · 4 · 5번째 본문에 S1 | `INPUT_PRIORITY.steer` 를 `'later'` 로: `turn=914b22e3` · `090ba306` 다름, 첫 답 `ANSWER r5 []`, S1 은 6번째 요청에만 |
| 2 queue | `node c1.mjs queue` | 첫 답 `ANSWER r5 []`(8.2초), queue 답 `ANSWER r6 [MARK:Q1 queued] Q1`(9.7초), turnId 다름 | - |
| 3 replace · interrupt | `node c1.mjs replace` | replace: 앞 턴 `stop=replaced`(2.0초), 새 턴 `ANSWER r6 [] N1`. interrupt: `{"interrupted":true}`, `stop=interrupted`. `claude` 자식은 idle query 1개, serve 종료 뒤 0개 | - |
| 4 idle · resume | `node c4.mjs`: `--query-idle 3` | 턴 직후 자식 1개, 5초 뒤 0개, `query.closed(idle)`. 다음 입력 `query.opened(resumed=true)`, SDK 세션 id 같음 | idle 타이머의 `endInput()` 앞에서 return: 5초 뒤에도 자식 1개, `query.closed` 없음 |
| 5 serve | `node c5.mjs two` · `node c5.mjs cap`(`--max-queries 1`), 격리 broker 에 `custom:sender` 를 등록해 `message.send` | two: thread A · B 의 첫 모델 요청이 12 ms 차이로 겹쳐 돌았다. A 의 후속 메시지는 `turn.input delivery=steer`, A 의 답 `ANSWER r9 [] F1`, 답 메시지 2개(A 1 · B 1). cap: `query.waiting` 뒤 B 의 첫 요청이 A 의 마지막 요청 뒤에 갔다 | - |
| 6 Bash 백그라운드 | `node c6.mjs <cli>`(`ask`, `BASH_DEFAULT_TIMEOUT_MS=3000`, `sleep 6`) · `node c5.mjs bg`(serve) | ask: 4.4초에 `ANSWER r2 []`, 7.5초에 `ANSWER r3 []` 와 `background turns=1`. `--json` 은 `"text": "ANSWER r2 []"` 와 `background` 배열. serve: 답 `ANSWER r2 []` 뒤 `[background command ended] ANSWER r3 []` | HEAD `a1d5acb` 의 `ask`: 7.7초에 `ANSWER r3 []` 하나(앞 턴의 답이 알림 턴 답으로 바뀜) |
| 7 옛 TUI | `node c7.mjs`: `claude-peer attach <세션>` 을 Python `pty.fork` 로 띄워 입력 | `You > hello from attach` · `ANSWER r1 [hello from attach]` 가 화면에 있고 세션 로그에 `turn.start turn.end`. HEAD `a1d5acb` 로 돌려도 같다 | - |
| 8 실제 API | `node c8.mjs`(haiku, `--max-budget-usd 0.1`) | `text=a-word b-word c-word d-word STEERED`, `delivered=steered sameTurn=true`, Read 4번, $0.0017 | - |
| 자식 종료 대기 | `node c10.mjs 5`: `loadConfig` 없이 만든 러너(queryIdleSec 0)로 작업 다섯 번, `runTask` 가 돌아온 순간 `claude` 자식 수를 센다 | 다섯 번 모두 `claude children at return=0`(606 ~ 932 ms). `npm test` 다섯 번 모두 종료 코드 0, 59개 통과 | `_closeQuiet` 호출을 뺀 판: 다섯 번 모두 `claude children at return=1`(358 ~ 375 ms). 같은 판으로 `node --test test/context.test.mjs` 를 여섯 번 돌렸을 때는 `ENOTEMPTY` 가 다시 나지 않았다(간헐) |
| readOnly 와 steer · replace | `node c11.mjs steer` · `node c11.mjs replace`(`--max-budget-usd 0`): `session.queue`(`SCRIPT:read4`), 첫 `tool.start` 뒤 `session.configure` 로 readOnly 를 켜고 `SCRIPT:bash:1` 입력을 steer · replace | steer: 앞 턴 `ANSWER r5 []`, 입력은 다른 턴(`delivered=started`), 이벤트 `query.closed(settings) query.opened turn.start[steer]`, Bash 의 tool_result 는 `No such tool available: Bash. Bash is disabled for this session`. replace: 앞 턴 `stop=interrupted`, 새 query 에서 같은 거부 | 키 비교를 뺀 판의 steer: 두 입력이 같은 턴(`delivered=steered`), 이벤트 `turn.input[steer]`, Bash 의 tool_result `slept`(쓰기 query 에서 실행됨) |
| card | `node c9.mjs <cli>`(`SCRIPT:bash:6` 카드) | `working` → 5.1초에 `costUsd` 0.0000105(첫 턴) → 8.1초에 `done` · `finished` · 0.0000175. 상태 파일 키가 HEAD 와 같다 | HEAD: 7.9초에 `done` · 0.0000175 |

`npm test` 종료 코드 0, 59개 통과(사례 수 그대로). 확인 1 ~ 3 은 위 두 가지를 고친 뒤 다시 돌렸고 결과가 같았다.

#### 남은 것

- 쓰기 도구가 있던 SDK 세션을 read-only query 로 resume 하면, 모의 API 가 받은 요청의 `tools` 에 Write · Edit · Bash 가 남는다. 그 query 에서 Bash 를 부르면 Claude Code 가 `No such tool available: Bash` 로 거부했다(`node c13.mjs`). HEAD `a1d5acb` 에서 턴 사이에 `/readonly on` 으로 바꿔도 같았다. 그래서 확인 「readOnly 와 steer · replace」 는 요청의 `tools` 가 아니라 tool_result 로 판정했다.

- `docs/04-steer-probe.mjs` 는 다시 돌리지 않았다. 확인 1 의 깬 판이 대신 `priority` 대응을 바꾸면 결과가 달라지는 것을 보였고, 확인 8 이 실제 API 의 steer 를 한 번 보였다.
- 모의 API 의 요청 2번째는 steer 보다 먼저 나갔다. 세션 소켓의 `tool.start` 이벤트가 오는 동안 Read 가 끝나고 다음 요청이 나갔기 때문이다. steer 는 「진행 중인 턴의 다음 모델 호출」이 아니라 「그 뒤의 모델 호출」에 들어갈 수 있다.
- 백그라운드 명령이 도는 동안 설정 · 비용 상한 때문에 query 를 바꿔야 하는 작업은 그 명령이 끝날 때까지(Claude Code 가 30분 뒤 멈춘다) 기다린다. 두 프로세스가 같은 SDK 세션 파일에 쓰지 않게 하려는 것이다.
- serve 가 보내는 알림 턴 답 메시지는 받는 쪽이 claude-peer 이면 그쪽에서 작업 하나가 된다(받는 쪽이 그 답을 기다리지 않았으므로).

## 3. 대응표

| 기능 | 0.2.2 | 0.3.0 |
|---|---|---|
| task 한 번 실행 | `ClaudePeerAgent.runTurn`(`src/agent.mjs`) | `query({ prompt, options })` 한 번. 결과는 `result` 메시지의 `result` · `is_error` · `total_cost_usd` · `num_turns` · `session_id` |
| thread 문맥 | `threads`(`Map`) + `pruneThreadHistory(24)` | thread key → SDK session id 대응을 `~/.claude-peer/threads/<serve 이름>.json` 에 적고(256개), 다음 task 는 `resume: <session id>` 로 부른다(2.6절) |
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
| 설정 파일(훅 · 권한 · 플러그인 설정) · CLAUDE.md | `settingSources`: 생략하면 user · project · local 을 모두 읽는다(CLI 기본과 같다). `[]` 는 설정 파일도 CLAUDE.md 도 읽지 않는다. `sdk.d.ts` 는 「Must include `'project'` to load CLAUDE.md files」 라고 적지만, 실측에서 `['user']` 만으로 `CLAUDE_CONFIG_DIR/CLAUDE.md` 를 읽었다. `'project'` 는 작업 폴더와 그 조상 폴더의 CLAUDE.md 를 읽는다(2.4절 항목 2) |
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
| P2 | serve: `src/bridge.mjs` 의 peer task 실행을 `src/engine-runner.mjs`(`EngineTaskRunner` → `src/engine.mjs`)로 바꾸고, thread 대응 파일 · `peer_send` MCP 도구 · attach 이벤트 · 네트워크 설정을 붙인다. 끝났다(카드 k64, 2.6절) | 같은 thread 로 메시지 2건을 보내고 그 사이에 serve 를 `kill -9` 뒤 다시 띄운다. 두 번째 답이 첫 메시지 내용을 쓴다. `peer_send` 가 peer-bridge 로 실제 메시지를 보낸다 | thread 대응 파일을 지우고 같은 시험을 하면 두 번째 답이 첫 메시지를 모른다 |
| P2b | tui · ask: `src/session.mjs` 의 `session.prompt`(attach 에서 입력한 prompt 포함) · `session.snapshot` · `session.configure` 와 `bin/claude-peer.mjs` 의 `ask` 를 엔진으로 바꾼다. `PeerBridgeWorker` 의 `agent.runTurn` 분기와 serve 가 attach 를 위해 두는 `ClaudePeerAgent` 를 지운다. 끝났다(카드 k65, 2.7절) | tui 에서 입력한 prompt 와 tui 가 받은 peer task 가 엔진으로 돈다. attach 머리 줄의 금액이 엔진 비용을 보인다 | 엔진 이벤트 변환을 끊으면 tui 화면에 도구 · 답이 없다 |
| P3 | card: `src/card.mjs` 의 실행을 `src/engine.mjs` 로 바꾸고 `transcriptPath` 를 SDK 세션 파일로 낸다. 끝났다(카드 k66, 2.8절) | 임시 보드에서 `uk run` · 코멘트 · between-turns · idle_timeout · 한도 중단 · `uk recover` 를 한 번씩 돌린다. `uk` 가 마지막 turn 을 읽는다 | `transcriptPath` 를 없는 파일로 내면 `uk recover` 가 `executors.transcriptMissing` 을 낸다 |
| P4 | 끝났다(카드 k67, 2.9절). 옛 엔진을 지운다: `src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs` 와 그것만 쓰는 `test/` 파일. 옮긴 뒤 지울 함수: `src/engine.mjs` 가 import 하는 `src/context.mjs` 의 `collectSkills` · `createConventionTools` · `isTrustedFolder` · `memoryDirFor` · `resolveProjectRoot` 와 `src/tools.mjs` 의 `buildSanitizedCommandEnv` · `dropParentSessionEnv` · `isPathInside` · `resolveSafePath`, `src/engine-runner.mjs` 가 import 하는 `src/agent.mjs` 의 `DEFAULT_SYSTEM_PROMPT` · `src/tools.mjs` 의 `PEER_SEND_DEF` · `callPeerSend` · `src/anthropic.mjs` 의 `AnthropicClient`(`EngineTaskRunner.listModels` 가 `/v1/models` 를 부른다), `bin/claude-peer.mjs` 가 import 하는 `src/context.mjs` 의 `buildContext`(`doctor`), `src/card.mjs` 가 import 하는 `src/tools.mjs` 의 `dropParentSessionEnv`(`bin/claude-peer.mjs` 도 `src/index.mjs` 를 거쳐 쓴다). `ClaudePeerAgent` 는 P3 뒤 `src/` · `bin/` 에서 부르는 곳이 없다. README 의 의존성 · 설치 크기 · 인증 설명과 `claude-peer doctor` 의 확인 항목(SDK 실행 파일)을 고친다 | `git grep` 으로 지운 모듈을 import 하는 곳이 0건. `claude-peer doctor` 가 실행 파일 버전을 낸다 | 실행 파일 경로를 틀리게 주면 `doctor` 가 실패를 낸다 |
| P5 | 0.3.0 배포. 준비(버전 · tarball 설치 확인)는 끝났다(카드 k68, 2.10절). `npm publish` 는 사용자가 OTP 로 실행하고, 태그 · push 는 사용자 승인 뒤에 한다. 다시 띄울 serve 는 없다: 게임 시험용 serve 2개는 2026-12-12 08:13 UTC 에 사용자 지시로 내렸다 | `npm view claude-peer version` · `claude-peer --version` | - |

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
| 사용자 훅 · 설정(O-06) | `settingSources` 에 `'user'` 가 있으면 그 설정 폴더의 훅 · 플러그인 훅이 query 마다 실행됐다(2.4절 항목 4 · 7). `[]` 에서는 0번이었다 | 7절 |
| 응답 없는 네트워크 | 기본값에서 1분 끊김이 361초 지연이 됐다. 그동안 카드는 멈춰 보인다(2.4절 항목 3) | claude-peer 가 `CLAUDE_STREAM_IDLE_TIMEOUT_MS` · `API_TIMEOUT_MS` 60000, `CLAUDE_CODE_MAX_RETRIES` 6 을 자식 `env` 로 넣고 설정으로 노출한다(2.6절). 너무 낮으면 긴 응답의 첫 바이트 전에 끊길 수 있다 |
| 받는 세션이 떠 있어야 하는 메시지 | `ListAgents` 는 그 시각에 떠 있는 세션만 보였다(2.4절 항목 5). 카드를 turn 마다 resume query 로 돌리면 turn 사이에는 받을 수 없다 | 7절 |
| SMB 위 설치의 첫 실행 | init 까지 14.8초(2.4절 항목 9) | 첫 실행 한 번이다. 상시 문제가 되면 `pathToClaudeCodeExecutable` 로 로컬 디스크의 실행 파일을 가리킨다 |

## 7. 결정해 줄 것

| 결정 | 선택지 | 권장 |
|---|---|---|
| SDK 의 설정 폴더 · `settingSources` 기본값 | 아래 「7.1 설정 폴더와 `settingSources`」 표의 네 가지 | ① + `['user', 'project']`. 이유는 7.1 |
| 카드의 turn 사이 | ① turn 마다 `resume` 으로 새 query ② 하나의 query 에 prompt 를 이어 넣는다(streaming input) | ①. 상태가 세션 파일 하나에 있어 이어 가기와 같은 길로 처리된다. 비용은 init 까지 79 ~ 731 ms 다. 단 ① 이면 turn 사이에 카드 프로세스가 없어 `SendMessage` 를 받을 수 없다(2.4절 항목 5). 카드에 직접 메시지를 보내야 하면 ② 다 |
| 구현을 맡길 곳 | claude-peer 세션(`decide-repo-policy-issues`)에 P0 ~ P4 를 카드로 / 이 세션이 직접 | claude-peer 세션. 그 저장소의 커밋은 그 세션이 해 왔다 |

### 7.1 설정 폴더와 `settingSources`

근거는 2.4절 항목 2 · 4 · 5 · 7 · 10 이다. 사용자 `~/.claude/settings.json` 에는 2026-12-12 에 SessionStart 훅 4개 · PreToolUse 훅 3개 · `enabledPlugins` 20개가 있었다(파일을 읽어 셌다).

| 선택지 | 결과 | 대가 |
|---|---|---|
| ① claude-peer 전용 `CLAUDE_CONFIG_DIR` + `['user', 'project']`. 그 폴더의 `CLAUDE.md` 는 `~/.claude/CLAUDE.md` 의 심볼릭 링크 | 사용자 전역 CLAUDE.md 와 프로젝트 CLAUDE.md 를 읽는다(항목 2 의 `split,link` · `user,project`). 훅 · 플러그인은 그 폴더의 `settings.json` 에서만 왔으므로 사용자의 훅 7개 · 플러그인 20개는 실행되지 않는다(항목 4). claude-peer 세션끼리는 `title` 이름으로 `ListAgents` · `SendMessage` 가 된다(항목 5 · 6) | 사용자의 Claude Code 세션과 `SendMessage` 로 주고받을 수 없어 그 메시지는 peer-bridge 로 보낸다. 사용자의 `claude agents` 목록에 나오지 않는다(항목 10). `'project'` 는 프로젝트의 `.claude/settings.json`(훅 포함)도 읽고, 신뢰하지 않은 폴더에서도 그 훅을 실행했다(2.5절 항목 10). 엔진은 신뢰하지 않은 폴더에서 `['user']` 만 쓴다. CLAUDE.md 의 `@import` 는 재지 않았다 |
| ② 사용자 `~/.claude` + `[]` | 사용자 훅 · 플러그인 · MCP 서버가 0개였다(항목 4 · 8). 사용자의 Claude Code 세션과 `SendMessage` 로 주고받는다(2.2절). `claude agents` 에 나온다(항목 10) | CLAUDE.md 를 하나도 읽지 않는다(항목 2). 대화 기록이 `~/.claude/projects/` 에 섞인다 |
| ②' 사용자 `~/.claude` + `['project']` | ② 에 더해 프로젝트 CLAUDE.md 를 읽는다 | 사용자 전역 CLAUDE.md(`~/.claude/CLAUDE.md`)는 `'user'` 로만 읽히므로 읽지 않는다(항목 2). 전역 규약을 넣으려면 claude-peer 가 그 파일을 `systemPrompt.append` 로 넣어야 한다(재지 않았다) |
| ②'' 사용자 `~/.claude` + `['user', 'project']` | 전역 · 프로젝트 CLAUDE.md 를 읽는다 | 사용자의 SessionStart 훅 4개 · PreToolUse 훅 3개 · 플러그인 20개가 query 마다 실행된다(항목 7 의 표식 훅은 resume query 4번 모두 다시 실행됐다). 더해지는 시간은 그 훅들의 실행 시간이고 재지 않았다. SessionStart 훅의 stdout(예: `~/wiki/DIGEST.md` 를 `cat` 하는 훅)이 query 마다 문맥에 들어간다. O-06 이 그대로 남는다 |

권장: ①. 카드 작업에 필요한 두 가지(전역 규약 `~/.claude/CLAUDE.md` 와 프로젝트 CLAUDE.md)를 읽으면서 사용자 훅 · 플러그인을 0개로 둘 수 있는 것은 ① 뿐이었다. ② 계열에서 둘 다 읽으려면 ②'' 가 되어 사용자 훅 7개가 query 마다 돈다. ② 의 이점인 사용자 세션과의 직접 메시지는 받는 쪽이 그 시각에 떠 있어야 하고(항목 5), 카드를 turn 마다 resume 하는 지금의 권장(위 표 「카드의 turn 사이」 ①)에서는 turn 사이의 카드가 받지 못하므로 O-05 · O-25 를 줄이는 효과도 그만큼 작다. 메인과 카드 사이의 직접 메시지를 꼭 써야 한다면 ②' + 전역 규약 `systemPrompt.append` + streaming input 카드가 대안이고, 그 조합은 재지 않았다.
