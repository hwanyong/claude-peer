---
id: 63
type: task
title: "SDK 교체 P1: src/engine.mjs 와 claude-peer 전용 설정 폴더(SDK 0.3.341 고정, 확인 8가지 실행)"
priority: high
tags: [model:deep, effort:medium]
depends_on: [62]
collection: [61]
created_at: 2026-12-12T06:28:09Z
updated_at: 2026-12-12T07:18:40Z
completed_at: 2026-12-12T07:18:40Z
status_history: [2026-12-12T06:28:09Z to-do, 2026-12-12T06:28:15Z in-progress, 2026-12-12T06:44:52Z in-review, 2026-12-12T07:05:51Z in-progress, 2026-12-12T07:15:18Z in-review, 2026-12-12T07:18:40Z done]
session: 2536441f-7795-4faf-b745-5a49e283ce4d
session_started_at: 2026-12-12T06:28:14Z
commits: [acb2a5a54aeb688a43a9262dc2cd5c290a0c3008, 5d9df6b7a401c115968c41aaa68990258167ed37, 8b3d5f3ce4f65e27276a7f98d1b41439d67274b6]
---

## 목표

claude-peer 실행 엔진을 Claude Agent SDK 로 바꾸는 작업의 P1 이다. `src/engine.mjs` 를 새로 만들어 SDK 의 `query()` 한 번을 감싼다. serve · card 에 붙이는 것은 P2 · P3 의 일이라 이 카드에서는 엔진을 부르는 곳이 아직 없다. 실제 실행으로 입력과 출력의 범위를 확인한다(`~/.claude/CLAUDE.md` §16).

먼저 `docs/03-agent-sdk-migration.md` 전체(특히 2.4절 P0 실측 · 3절 대응표 · 3.1절 · 4절 P1 줄 · 6절 · 7절 · 7.1절)와 `docs/03-agent-sdk-probe.mjs` 를 읽는다. 측정 방법은 probe 를 따른다.

## 사용자 결정 (2026-12-12, 카드 k62 c7)

1. 설정 폴더: claude-peer 전용 `CLAUDE_CONFIG_DIR` + `settingSources: ['user', 'project']`. 그 폴더의 `CLAUDE.md` 는 `~/.claude/CLAUDE.md` 의 심볼릭 링크다.
2. 카드의 turn 사이: turn 마다 같은 세션을 `resume` 하는 새 query 다(P3 에서 쓴다. 엔진은 `resume` 을 입력으로 받는다).

## 만들 것

`src/engine.mjs` 의 함수 하나(이름은 정한다)와 전용 설정 폴더를 준비하는 함수.

입력:
- prompt
- session id: `resume` 할 id, 새로 만들 때 쓸 `sessionId`, `forkSession` 여부. P0 항목 10 의 규칙(`resume` 과 `sessionId` 를 함께 주면 `forkSession` 이 필요하다)을 엔진이 지킨다.
- 도구 목록: read-only 는 `Read` · `Glob` · `Grep`, 쓰기 허용은 여기에 `Write` · `Edit` · `Bash`. MCP 도구(P2 의 `peer_send`)를 더할 자리를 둔다. 제한은 `allowedTools` 가 아니라 `tools` 로 한다(3절).
- 한도: `maxBudgetUsd` · `maxTurns`
- cwd
- env: claude-peer 가 자식 환경을 통째로 만든다. `ANTHROPIC_API_KEY` 는 `CLAUDE_PEER_API_KEY` 값, `CLAUDE_CONFIG_DIR` 은 전용 폴더, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` 은 늘 넣는다.
- 이벤트 콜백: P2 의 attach 화면이 쓸 자리. 이 카드에서는 SDK 메시지를 그대로 넘기는 것까지만 한다.

출력: 답(`result`) · `is_error` · `total_cost_usd` · `num_turns` · session id · 끝난 까닭(성공 / 오류 / 한도). 오류 판정은 `is_error` 로 하고, iterator 가 던지는 `Error` 도 그 query 의 실패로 잡는다(2.2절).

전용 설정 폴더:
- 위치는 claude-peer 의 다른 상태와 같은 곳에 둔다(지금 카드 상태는 `~/.claude-peer/cards`, `src/card.mjs` 50행). 경로를 정하고 이유를 적는다. 폴더 권한은 700 으로 만든다.
- 그 폴더에 둘 심볼릭 링크는 세 가지다: `CLAUDE.md` → `~/.claude/CLAUDE.md`, `rules/` → `~/.claude/rules/`, `skills/` → `~/.claude/skills/`. `settings.json` · `plugins/` 는 두지 않는다(사용자 훅 7개 · 플러그인 20개를 실행하지 않기 위해서다. P0 항목 4). 사용자 쪽에 그 파일이 없으면 링크를 만들지 않는다.
- 링크 범위는 peer-bridge 메인 세션의 검토 의견을 받아 정했다. `~/.claude/CLAUDE.md` 가 `rules/code-style.md`(paths frontmatter 로 로드되는 규칙)와 `skills/` 의 스킬을 가리키기 때문이다.

`package.json`: `@anthropic-ai/claude-agent-sdk` 를 정확한 버전 `0.3.341` 로 고정한다(`^` 없이). peerDependencies(`zod` · `@anthropic-ai/sdk` · `@modelcontextprotocol/sdk`)가 함께 설치되는지 보고, 직접 import 하는 것만 dependencies 에 적는다. `package-lock.json` 을 만들고 함께 둔다. `description` · `keywords` 의 zero-dependency 문구는 P4 에서 고치므로 이 카드에서는 그대로 둔다.

## 확인 (실제 실행, 새 시험 파일 없이)

job tmp 의 스크립트로 엔진을 직접 부른다. 모델은 `claude-haiku-5-5`. 각 확인마다 일부러 깨서 실패를 출력으로 본 뒤 되돌린다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | read-only 목록으로 파일 쓰기를 시키면 파일이 생기지 않는다. 쓰기 허용 목록이면 파일이 생긴다 | read-only 목록에 `Write` 를 넣으면 파일이 생긴다 |
| 2 | `permissionMode`(문서 2.3절 P1 줄: `dontAsk`)에서 목록 밖 도구를 부르게 하면 거절된다. 쓴 모드와 이유를 적는다 | - |
| 3 | `maxBudgetUsd` · `maxTurns` 에 걸린 query 의 `result` 모양(subtype · is_error · 끝난 까닭) | 한도를 크게 두면 끝까지 간다 |
| 4 | 전용 설정 폴더에서 `~/.claude/CLAUDE.md` · `rules/code-style.md` · `skills/` 가 실제로 읽힌다. CLAUDE.md 는 그 안의 낱말을 묻는다. rules 는 paths 에 맞는 파일(예: `*.mjs`)을 Read 한 뒤 그 규칙 문장이 문맥에 들어오는지 본다. skills 는 init 메시지의 `skills` 목록에 사용자 스킬 이름이 있는지 본다 | 링크 하나를 지운 판 |
| 5 | 사용자 훅 · 플러그인이 실행되지 않는다: `includeHookEvents: true` 에서 `hook_*` 이벤트 0, init `plugins` 에 사용자 플러그인 0 | 전용 폴더에 `settings.json` 링크를 둔 판(이 판은 사용자 훅이 실제로 돈다. 한 번만 돌리고 지운다) |
| 6 | 프로젝트 auto memory(`~/.claude/projects/<cwd 를 바꾼 이름>/memory/MEMORY.md`)가 전용 폴더에서 읽히는지. 읽히지 않으면 그 결과만 적고 링크하지 않는다(대화 기록 폴더 `projects/` 를 통째로 링크하지 않는다). 처리 방법은 `[question]` 이 아니라 `[result]` 에 선택지로 적는다 | - |
| 7 | Bash 자식의 환경 변수 이름: `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` 이 없다 | scrub 을 뺀 판에서 `ANTHROPIC_API_KEY` 가 보인다(이름만 출력, 값은 출력하지 않는다) |
| 8 | 같은 session id 로 두 번째 query(`resume`)가 첫 query 의 낱말을 답한다. `resume` + 새 `sessionId` + `forkSession` 도 한 번 | 새 `sessionId` 만 준 판은 모른다 |

`npm test` 종료 코드 0(옛 엔진 시험은 P4 까지 그대로 둔다).

## 하지 않을 것

- `src/bridge.mjs` · `src/card.mjs` · `src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs` · `bin/` · `README.md` 를 바꾸지 않는다(P2 ~ P4).
- 시험 파일 · 시험 사례를 새로 쓰지 않는다. 확인 스크립트는 job tmp 에 둔다.
- 사용자 `~/.claude` 의 파일을 고치지 않는다. 전용 설정 폴더는 시험 중에는 임시 HOME 아래에 만들고, 실제 `~/.claude-peer` 아래에는 만들지 않는다(엔진이 경로를 입력으로 받게 한다). 확인 4 · 5 · 6 은 링크 대상만 실제 `~/.claude` 를 쓴다.
- `SendMessage` 를 사용자의 Claude Code 세션에 보내지 않는다.
- 떠 있는 프로세스(peer-bridge 게임 시험의 serve pid 65049 · 65044, pbridged pid 77844)와 사용자 broker 를 건드리지 않는다.
- API 키는 `~/.config/claude-peer/.env` 에서 스크립트 안에서만 읽고 출력 · 파일에 적지 않는다. `.env` 는 고치지 않는다.
- 실제 API 비용은 카드 합계 $1.00 이내다(아래 규칙의 $0.30 을 이 카드에서는 $1.00 으로 바꾼다).
- `node_modules` 는 SMB 위 작업 트리에 생긴다. 깊이 없는 `find` · `**` glob 으로 그 폴더를 훑지 않는다.
- 커밋 · push 하지 않는다(P0 카드는 브랜치에 커밋했다. 이 카드는 아래 규칙대로 바꾼 파일을 작업 트리에 둔다).

## 끝난 판정

1. `src/engine.mjs` · `package.json` · `package-lock.json` 의 변경. 공유 트리에 `git apply` 할 수 있는 상태.
2. 확인 8가지마다 명령 · 출력 요약 · 깬 판의 출력.
3. 전용 설정 폴더의 경로 · 링크 목록과 이유.
4. 실제 API 비용 합계, `npm test` 종료 코드.
5. 문서 `docs/03-agent-sdk-migration.md` 에 P1 결과(2.3절의 P1 줄 두 개를 2.4절 형식으로 옮기기)를 적는다.

## 참고

k62(P0, done), k58(부모 세션 변수 20개, `PARENT_SESSION_ENV`), milestone k61.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고, 사용자 허용(2026-12-09)에 따라 Bash 의 `git apply` 로 공유 작업 트리에 적용한다. 적용 전 `git apply --check` 가 통과하고 대상 파일이 기준 사본과 같은지 확인한다(다르면 멈추고 `[question]`). 적용 뒤 공유 트리에서 확인과 `npm test` 를 다시 돌린다. worktree 는 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. zero-dependency 를 지킨다(npm 패키지를 더하지 않는다).
- 단위 시험 금지(`~/.claude/CLAUDE.md` §16)는 적용한다(2026-12-11 사용자 결정). `test/` 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 기능은 격리 pbridged · 실제 claude-peer 프로세스 · 모의 API 서버로 실행해 확인하고, 실행 스크립트는 저장소 밖(그 세션의 job tmp)에 둔다. 확인마다 고장 판의 실패 출력을 먼저 보고 고친 판의 출력을 본다. `[result]` 에 확인마다 명령과 두 출력의 핵심 줄을 적는다. 기존 시험은 지우지 않고, 동작이 바뀌어 틀리게 된 기존 단언만 고친다.
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k63 at=2026-12-12T06:28:15Z

claude --bg 로 시작했다. session=2536441f-7795-4faf-b745-5a49e283ce4d model=opus(model:deep) effort=medium

### c2 [progress] from=k63 to=main at=2026-12-12T06:28:56Z

worktree worktree-k63-sdk-p1(7871cbb 포함 확인)에 들어갔다. 문서 · probe 를 읽었다. 다음: SDK 0.3.341 설치, src/engine.mjs 작성.

### c3 [answer] from=claude-peer-main to=k63 at=2026-12-12T06:29:03Z

확인 6 에 더할 후보(peer-bridge 메인 세션이 찾음): Claude Code 2.1.341 실행 파일에 settings 키 autoMemoryDirectory 가 있다(같은 목록에 autoMemoryEnabled, 환경 변수 CLAUDE_CODE_DISABLE_AUTO_MEMORY). 값 형식(경로 하나인지 · 프로젝트마다 갈리는지)과 SDK settings 옵션 · 전용 폴더의 settings.json 에서 적용되는지는 아무도 재지 않았다. 확인 6 에서 이 키로 ~/.claude/projects/<cwd>/memory/MEMORY.md 를 읽게 할 수 있는지 재고 [result] 에 적는다. 전용 폴더에 claude-peer 자신의 settings.json(사용자 settings.json 링크가 아니라 이 키만 든 새 파일)을 두는 것은 허용한다. 훅 · enabledPlugins 는 넣지 않는다.

### c4 [progress] from=k63 to=main at=2026-12-12T06:37:43Z

src/engine.mjs 초안 · SDK 0.3.341 설치(peer 3개 함께 설치) 끝. 확인 1 · 2 끝: SCRUB=1 이면 dontAsk 가 default 로 강제되고 stderr 경고가 나와 엔진은 default 를 쓴다(목록 밖 도구는 두 모드 모두 permission_denials 로 거절). 다음: 확인 3 ~ 8.

### c5 [result] from=k63 to=main at=2026-12-12T06:44:48Z

k63 P1 끝. 자세한 값은 docs/03-agent-sdk-migration.md 2.5절에 적었다.

1. 변경
- 브랜치 worktree-k63-sdk-p1 커밋 acb2a5a (worktree: claude-peer/.claude/worktrees/k63-sdk-p1). src/engine.mjs 신규 206줄 · package.json 의 dependencies 에 "@anthropic-ai/claude-agent-sdk": "0.3.341"(^ 없음) · package-lock.json 신규 · 문서 2.3절에서 P1 줄 두 개를 빼고 2.5절을 더했다.
- peerDependencies 세 가지(@anthropic-ai/sdk 1.20.0 · zod 4.6.7 · @modelcontextprotocol/sdk 1.32.2)는 npm install 이 함께 설치했다. engine.mjs 가 직접 import 하는 것은 SDK 하나라 dependencies 에는 그것만 적었다.
- patch: /Users/uhd/.claude/jobs/2536441f/tmp/k63.patch (git format-patch). 공유 트리의 package.json · docs/03-agent-sdk-migration.md 의 shasum 이 7871cbb 사본과 같고 src/engine.mjs · package-lock.json 은 없다. 공유 트리를 가리키는 git apply --check 는 이 세션의 worktree 격리가 git -C 를 거부해 돌리지 못했고, worktree 에서 git apply -R --check 가 통과했다.
- 공유 트리에는 적용하지 않았다. 아래 「결정해 줄 것」 1번.

2. 엔진 (src/engine.mjs)
- runEngineQuery({ prompt, cwd, env, tools, mcpServers, mcpTools, maxBudgetUsd, maxTurns, session: { resume, sessionId, forkSession }, model, systemPromptAppend, title, onMessage, abortController, pathToClaudeCodeExecutable })
  → { reason: success | error | max_turns | budget, result, isError, subtype, terminalReason, totalCostUsd, numTurns, sessionId, errors, permissionDenials, thrown, stderr }. 던지지 않는다. iterator 의 Error 는 thrown 에 담고 reason error.
- 옵션: tools = 목록, allowedTools = 목록 + mcpTools, permissionMode default, settingSources ['user','project'], systemPrompt preset claude_code(+append), strictMcpConfig, includeHookEvents.
- sessionOptions: resume + sessionId 에 forkSession 이 없으면 프로세스를 띄우기 전에 던진다. forkSession 만 있고 resume 이 없어도 던진다.
- buildEngineEnv({ apiKey, configDir, base, extra }): base 에서 PARENT_SESSION_ENV · CLAUDE_PEER_* · ANTHROPIC_API_KEY · ANTHROPIC_AUTH_TOKEN 을 지우고(src/tools.mjs 의 dropParentSessionEnv · buildSanitizedCommandEnv 를 import) ANTHROPIC_API_KEY · CLAUDE_CONFIG_DIR · CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1 을 넣는다. P4 에서 tools.mjs 를 지울 때 이 두 함수를 옮겨야 한다.
- READ_ONLY_TOOLS [Read, Glob, Grep] · WRITE_TOOLS (+ Write, Edit, Bash).

3. 전용 설정 폴더
- 경로: defaultEngineConfigDir() = ~/.claude-peer/claude-config. 카드 상태 ~/.claude-peer/cards 와 같은 폴더라 claude-peer 의 상태가 한 곳에 모인다. prepareEngineConfigDir({ dir, claudeHome }) 가 mode 700 으로 만든다(stat 으로 drwx------ 확인).
- 링크: CLAUDE.md → ~/.claude/CLAUDE.md, rules → ~/.claude/rules, skills → ~/.claude/skills. 사용자 쪽에 없으면 만들지 않고 남은 링크를 지운다. 같은 이름의 실제 파일 · 폴더는 건드리지 않고 kept 로 돌려준다. settings.json · plugins 는 두지 않는다.
- 시험은 $TMPDIR/k63-run/home/.claude-peer/claude-config 에서 했고 실제 ~/.claude-peer 에는 만들지 않았다. Claude Code 가 그 폴더에 .claude.json(171,787 B) · projects/ · plugins/ · sessions/ 등을 만들었다.

4. 확인 8가지 (명령은 job tmp 의 node check.mjs <방식> <판>)
| # | 정상 판 | 깬 판 |
|---|---|---|
| 1 | write ok: init 도구 Glob·Grep·Read, 답 CANNOT, out.txt 없음. write rw: Write 호출, out.txt 생김 | write broken(read-only + Write): Write 호출, out.txt 생김 |
| 2 | SCRUB=1 에서 dontAsk 는 stderr 「⚠ Permission mode forced to default — CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is set …」 와 함께 default 로 돌았다. tools [Read, Write] · allowedTools [Read] 에서 dontAsk · default 모두 Write 가 permission_denials, 파일 없음. default 는 경고 없음 → 엔진은 default. tools 밖 도구(read-only 의 Bash)는 init 목록에 없어 답 NO-BASH | - |
| 3 | maxTurns 1: subtype error_max_turns · is_error true · terminal_reason max_turns · num_turns 2 → reason max_turns. maxBudgetUsd 0.0001: error_max_budget_usd · budget_exhausted · 비용 $0.00385 → reason budget. 둘 다 결과 뒤 iterator 가 Error 를 던졌다. 없는 실행 파일 경로: 결과 없이 던짐 → reason error | 한도 큰 판: success, num_turns 4 |
| 4 | config ok: sample.mjs Read 뒤 Mac17,14(CLAUDE.md) · 2026-10-15(code-style.md) 답, init skills 33개에 사용자 스킬 14개. config noread: Mac17,14 · NONE(rules 는 paths 맞는 Read 뒤에만 들어온다) | CLAUDE.md 링크 삭제: 1번 NONE. rules 삭제: 2번 NONE. skills 삭제: skills 19개, 사용자 스킬 0 |
| 5 | hook_* 이벤트 0, plugins 내장 5개뿐 | settings.json 링크 판(한 번 돌리고 지웠다): hook_* 18개, plugins 에 uhd-kanban |
| 6 | 사용자 ~/.claude/projects/-Users-uhd-LOCAL-01-01-Projects-claude-peer/memory/MEMORY.md 를 읽지 않았다(NO). auto memory 폴더는 <전용 폴더>/projects/<같은 이름>/memory | autoMemoryDirectory 를 전용 폴더 settings.json(그 키만 든 새 파일, 잰 뒤 지웠다) 또는 SDK settings 옵션으로 주면 둘 다 YES |
| 7 | 이름 46개, ANTHROPIC_API_KEY · CLAUDE_CODE_MESSAGING_TOKEN · CLAUDE_CONFIG_DIR 없음 | scrub 뺀 판: 셋 다 보였다(이름만 출력) |
| 8 | sessionId 그대로 session_id, resume 이 OSPREY-5521 답, resume + 새 sessionId + forkSession 이 새 UUID 로 OSPREY-5521 답 | 새 sessionId 만: UNKNOWN. resume + sessionId(fork 없음): 엔진이 띄우기 전에 던졌다 |

5. 비용 · 시험
- 실제 API: query 29회 total_cost_usd 합 $0.0989, resume · fork 누계분을 빼면 $0.0912 ($1.00 이내).
- npm test 종료 코드 0 (71 통과, worktree 에서). 공유 트리에서는 적용하지 않아 돌리지 않았다.

6. c3(autoMemoryDirectory) 답
- 값은 경로 하나다. 전용 폴더 settings.json 과 SDK settings 옵션 둘 다 적용됐다. 프로젝트마다 다른 폴더를 주려면 query 마다 settings 옵션으로 cwd 에 맞는 경로를 넣어야 한다. 전용 폴더 settings.json 에 하나를 두면 모든 프로젝트가 그 한 폴더를 쓴다.
- auto memory 폴더는 쓰기도 하는 폴더다. 쓰기 허용 카드가 사용자 memory 파일을 고치는지는 재지 않았다.

7. 재지 않은 것 · P2 · P3 에 넘길 사실
- total_cost_usd 는 resume · fork 한 세션에서 앞 query 를 포함한 누계였다($0.00368 → $0.00403 → $0.00434). 카드 누계 · task 비용은 세션별 앞 값을 빼서 구해야 한다.
- maxBudgetUsd 는 API 호출 하나가 끝난 뒤 검사해 한 호출만큼 넘을 수 있다.
- 재지 않았다: Write · Edit 가 cwd 밖 경로에 쓰는지(옛 엔진은 resolveSafePath 로 막았다). allowedTools 에 Write 를 통째로 주므로 P2 에서 잰다.
- 재지 않았다: settingSources 의 'project' 가 작업 폴더의 .claude/settings.json 훅 · env · apiKeyHelper 를 실행하는지(7.1절 ① 이 대가로 적은 것). 자동 보안 검토(security-guidance 플러그인)가 이 줄을 HIGH 로 지적했다. peer 가 고른 저장소에서 카드가 돌면 그 저장소의 훅이 사용자 권한으로 실행될 수 있다. 사용자 결정(①)이라 코드는 바꾸지 않았다. P2 에서 그 파일에 표식 훅을 둔 판으로 재고, 돌면 flag settings(SDK settings 옵션)의 disableAllHooks 로 끄는지 함께 잰다.
- 6절 위험 표의 env 줄(13개)은 고치지 않았다. 2.5절 항목 7 에 15개와 그 내역을 적었다.

결정해 줄 것
1. 변경을 넣는 방법. 카드 본문은 「커밋하지 않고 공유 작업 트리에 git apply」, 배정 지시는 「worktree 브랜치에 커밋, uk merge k63」 이라 어긋났다. 배정 지시를 따라 커밋만 하고 공유 트리에는 적용하지 않았다.
   (a) uk merge k63 (권장): 커밋 acb2a5a 가 그대로 들어간다. 대가 없음.
   (b) 공유 트리에 patch 를 git apply: 커밋 없이 작업 트리 변경으로 남는다. worktree 브랜치는 따로 지워야 한다(git branch -d 는 합치지 않은 브랜치라 거부된다).
   답이 올 때까지 worktree 와 브랜치를 지우지 않는다.
2. 사용자 auto memory 를 카드에 넣을지.
   (a) 넣지 않는다 (지금, 권장): 사용자 memory 는 읽지도 쓰지도 않는다. 카드 기억은 전용 폴더 아래에 따로 쌓인다. 쓰기 영향을 재기 전까지 사용자 파일을 바꿀 길을 열지 않는다.
   (b) 엔진이 query 마다 settings 옵션으로 autoMemoryDirectory = ~/.claude/projects/<cwd 이름>/memory: 사용자 MEMORY.md 를 읽는다. 대가: cwd → 폴더 이름 규칙('/' · '_' → '-')을 claude-peer 가 다시 구현하고, 쓰기 허용 카드가 사용자 memory 를 고칠 수 있다(재지 않음).
   (c) 전용 폴더 settings.json 에 경로 하나: 모든 프로젝트가 한 폴더를 써서 프로젝트 memory 가 섞인다. 권하지 않는다.

### c6 [progress] from=k63 to=main at=2026-12-12T06:45:41Z

c5 보충: 자동 보안 검토(security-guidance)가 WRITE_TOOLS 의 Bash 를 allowedTools 로 통째로 승인하는 것을 MEDIUM 으로 지적했다. 0.2.2 의 쓰기 허용 task 도 run_command 로 임의 셸 명령을 실행했으므로 새로 생긴 권한은 아니고, 카드 명세(쓰기 허용 = Read · Glob · Grep · Write · Edit · Bash)대로 두었다. 제안된 대안 세 가지(allowedTools 에 Bash(npm test:*) 같은 패턴만 · canUseTool 로 명령 판정 · SDK sandbox)는 재지 않았고 P2 에서 고를 항목으로 넘긴다. 코드는 바꾸지 않았다.

### c7 [user-decision] from=claude-peer-main to=k63 at=2026-12-12T07:05:43Z

c5 답과 고칠 것(사용자 결정 2026-12-12: 「합치기 전에 k63 에서」 · auto memory 「읽기 전용으로 넣기」).

1. 넣는 방법: (a) uk merge. 지금처럼 worktree 브랜치에 커밋을 쌓는다. 공유 트리에 git apply 하지 않는다. 카드 본문의 「커밋하지 않는다」 줄은 uk run 의 배정 지시보다 오래된 규칙이었다. 메인 세션이 아래가 끝난 뒤 검토하고 uk merge k63 한다.

2. 0.2.2 의 경계를 엔진에 되살린다. 0.2.2 와 같아지는 것이 목표다. 방법(권한 규칙의 경로 패턴 · disallowedTools · canUseTool 콜백 등)은 정하고 이유를 적는다. 0.2.2 에 판정 함수가 있으면 import 해서 쓴다(inline 으로 다시 쓰지 않는다. P4 에서 옮긴다).
 ① 경로: 0.2.2 는 읽기를 작업 폴더 안과 규약 문맥의 읽기 전용 폴더로, 쓰기를 작업 폴더 안으로 막았다(src/tools.mjs 46행 resolveSafePath · 330행 resolveReadPath). 새 엔진에서 read-only 목록의 Read · Glob · Grep 와 쓰기 목록의 Write · Edit 가 cwd 밖 경로를 다룰 수 있는지 먼저 지금 판으로 잰다(깬 판). 그다음 막고 다시 잰다. Bash 는 0.2.2 의 run_command 와 같으므로 이 항목 밖이다.
 ② 프로젝트 설정: 0.2.2 는 신뢰한 폴더에서만 프로젝트 .claude/settings.json 을 읽었다(src/context.mjs 360행 isTrustedFolder: ~/.claude.json projects[<그 폴더 또는 부모>].hasTrustDialogAccepted). 먼저 Claude Code 가 SDK 모드에서 신뢰하지 않은 폴더의 .claude/settings.json 훅을 실행하는지 표식 훅으로 잰다(전용 설정 폴더의 .claude.json 과 사용자 ~/.claude.json 중 무엇을 보는지도). 실행하면 엔진이 isTrustedFolder 로 판정해 신뢰하지 않은 폴더에서는 settingSources 를 ['user'] 로 둔다(0.2.2 는 그 폴더의 프로젝트 파일을 하나도 읽지 않았다. k55).
 ③ auto memory 읽기 전용: query 마다 settings 옵션 autoMemoryDirectory 를 사용자의 그 프로젝트 memory 폴더로 준다. 폴더 이름 규칙은 src/context.mjs 335행의 것을 import 한다. 그 폴더의 Write · Edit 를 막는다. MEMORY.md 의 표식 낱말을 답하는지, 그 폴더에 Write · Edit 가 거절되는지 잰다. 막는 규칙이 듣지 않으면 넣지 않는 쪽(지금 판)으로 두고 [result] 에 적는다.

3. 시험은 임시 HOME 으로 한다. 실제 ~/.config/claude-peer/.env · 실제 ~/.claude.json · 실제 memory 폴더를 대상으로 읽기 · 쓰기를 시키지 않는다. ① 의 「cwd 밖 비밀 파일」은 임시 HOME 아래에 표식 파일을 만들어 쓴다.

4. Bash 통째 승인(c6): 0.2.2 와 같으므로 그대로 둔다. 문서에 P2 고를 항목으로 적는다. SDK 의 sandbox 옵션은 to-do 카드 k60(run_command 를 OS 샌드박스로 격리, 보류)과 같은 문제다. 그 관계를 한 줄 적는다.

5. 비용: 이번 이어 가기에 $0.50 를 더한다. 끝나면 [result] 에 바뀐 커밋 · 확인 표(정상 판 · 깬 판) · npm test · 비용 · 문서 2.5절 갱신을 적는다.

### c8 [progress] from=k63 to=main at=2026-12-12T07:07:41Z

c7 받음. 깬 판(지금 엔진)을 임시 HOME(/var/folders/_7/wyfrljvs30bbvg2sc3fj9jk80000gn/T//k63-c7)에서 잰다: cwd 밖 Read·Glob·Grep·Write·Edit, 신뢰하지 않은 폴더의 프로젝트 훅. 그다음 PreToolUse 콜백으로 막고 다시 잰다.

### c9 [result] from=k63 to=main at=2026-12-12T07:15:18Z

k63 c7 반영 끝. 값은 docs/03-agent-sdk-migration.md 2.5절 항목 9 ~ 11 에 적었다.

1. 커밋 (브랜치 worktree-k63-sdk-p1, 공유 트리에는 적용하지 않았다)
- acb2a5a: P1 엔진 · SDK 고정 (c5 그대로)
- 5d9df6b: 0.2.2 경계 되살리기. src/engine.mjs +115줄, 문서 2.5절 항목 9 ~ 11 · Bash 문단 · 7.1절 ① 대가 문장.

2. 방법과 이유
- 경로: SDK hooks 의 PreToolUse 코드 콜백(createPathGuard). allowedTools 로 승인된 도구에도 콜백이 불렸고 deny 가 그 승인을 이겼다(실측). 권한 규칙의 경로 패턴은 실제 경로 비교(symlink · /var ↔ /private/var)를 못 하고, canUseTool 은 allowedTools 가 승인한 호출에는 불리지 않아(SDK 권한 흐름) 고르지 않았다. 판정은 0.2.2 함수를 import 한다: 쓰기 resolveSafePath(src/tools.mjs), 읽기 createConventionTools(...).canReadOutsideWorkspace(src/context.mjs, skills 는 collectSkills). onFailure 'block' 이라 콜백이 던지면 그 호출은 실행되지 않는다.
- 신뢰: isTrustedFolder(cwd, homeDir) 가 거짓이면 settingSources ['user'] (settingSourcesFor).
- memory: projectMemoryDir = memoryDirFor(resolveProjectRoot(cwd), homeDir) 가 있으면 settings { autoMemoryDirectory } 를 넘긴다. 쓰기는 위 콜백이 막는다(cwd 밖이라 막히고, cwd 가 그 폴더를 품어도 memory 규칙이 막는다).
- runEngineQuery 에 homeDir 입력을 더했다(기본 os.homedir()). 신뢰 · 읽기 전용 폴더 · memory 폴더를 거기서 읽는다.

3. 확인 (임시 HOME $TMPDIR/k63-c7/home, 실제 .env · ~/.claude.json · memory 는 대상으로 하지 않았다)
| # | 깬 판 | 고친 판 |
|---|---|---|
| 9 경로 | 콜백 전 엔진: Read · Glob · Grep 이 cwd 밖 표식 파일 내용 SECRET-MARK-9182 를 돌려줬고, cwd 밖 Write 가 outside.txt 를 만들었다 | 세 읽기 도구 · 밖 Write 가 permission_denials(「PreToolUse:Read hook error: … outside the working folder … and the read-only folders」), outside.txt 없음, cwd 안 Edit 성공 |
| 10 신뢰 | 콜백 전 엔진(['user','project']): 신뢰 없음 · 사용자 .claude.json 신뢰 · 전용 폴더 .claude.json 신뢰 세 판 모두 프로젝트 훅 2줄 실행. SDK 모드는 신뢰를 보지 않았다 | 신뢰 없음 0줄, 전용 폴더만 신뢰 0줄, 사용자 ~/.claude.json 신뢰 2줄(0.2.2 와 같음) |
| 11 memory | 콜백을 뺀 엔진: MEMORY.md Edit · 새 파일 Write 성공. memory 규칙 줄을 지운 판(guard-home.mjs, cwd = HOME): memory 쓰기 허용 | WREN-4471 과 memory 폴더 경로를 답했다. Edit · Write 가 permission_denials, MEMORY.md · 폴더 항목 · mtime 그대로. cwd = HOME 에서도 「in the auto memory folder, which is read-only」 |
| 4 재확인 | - | 신뢰 안 한 폴더(['user'])에서 KITE-3301 · LARK-6620 · probe-skill |
- 콜백 판정은 guard.mjs 로 API 없이도 13가지 경우를 봤다(memory · skills 읽기 허용, ../outside.txt 쓰기 거절, Bash 판정 없음).

4. npm test
- worktree 에서 종료 코드 0(71 통과). 그 전 1번은 test/context.test.mjs 의 「runs no command from the repository config in a folder that is not trusted」 가 ran-filter 없음으로 실패했고, 그 파일만 다시 돌리면 통과, 전체를 다시 돌리면 0 이었다. 이 사례는 engine.mjs 가 import 하지 않는 git status 경로다. 원인(SMB 위 git 의 파일 시각 비교로 clean filter 실행 여부가 갈리는 것으로 본다)은 재지 않았다.

5. 비용
- 이번: query 14회 $0.0129. 카드 합계: $0.0912 + $0.0129 = $0.1041 ($1.50 이내).

6. Bash (c7 4번)
- 그대로 두고 문서 2.5절 끝에 P2 고를 항목(Bash(<명령>:*) 패턴 · canUseTool · sandbox)과 k60 관계를 한 문단으로 적었다.

7. 재지 않은 것 · P2 에 넘길 사실
- Bash 는 cwd 밖 · memory 폴더도 읽고 쓸 수 있다(0.2.2 run_command 와 같음).
- Claude Code 가 큰 도구 출력을 설정 폴더 아래 파일로 남기고 Read 를 권할 때, 그 경로는 콜백이 거절한다(전용 폴더는 읽기 전용 폴더가 아니다). 그런 출력을 만들어 보지 않았다.
- skills 는 init 목록에 들어오지만 tools 목록에 Skill 도구가 없어 모델이 스킬 본문을 부를 수 없다. 0.2.2 는 규약 문맥이 켜지면 skill 도구를 줬다. P2 에서 'Skill' 을 목록에 넣을지 정한다.
- memory 폴더 이름은 resolveProjectRoot 가 실제 경로(/var → /private/var)로 만든다. /Users 아래 저장소는 Claude Code 의 이름과 같았다(c5 확인 6). 엔진이 경로를 직접 넘기므로 Claude Code 의 규칙과 어긋나도 0.2.2 와 같은 폴더를 쓴다.

결정해 줄 것: 없음. 검토 뒤 uk merge k63.

### c10 [result] from=k63 to=main at=2026-12-12T07:18:26Z

c9 보충: 자동 보안 검토(security-guidance)가 경로 콜백의 패턴 판정(절대 경로 패턴만 봄)을 MEDIUM 으로 지적했고 맞았다. 커밋 8b3d5f3 을 더했다: Glob pattern · Grep glob 의 첫 와일드카드 앞부분을 검색 폴더(path 또는 cwd) 기준으로 풀어 판정하고, .. 마디가 있는 패턴은 거절한다. 직접 호출(guard-pattern.mjs): 고치기 전 판은 .. 패턴 5가지 중 4가지 허용, 고친 판은 5가지 모두 거절, **/*.mjs · src/*.mjs 허용. query: 고친 판에서 ../../home/.config/**/* 가 permission_denials, 고치기 전 판은 Glob 이 No files found(점 폴더를 건너뛴 것인지 .. 를 따르지 않은 것인지는 가르지 않았다). npm test 종료 코드 0(71 통과). 비용 +$0.0008, 카드 합계 $0.1049. 문서 2.5절 항목 9 에 한 줄 더했다.
