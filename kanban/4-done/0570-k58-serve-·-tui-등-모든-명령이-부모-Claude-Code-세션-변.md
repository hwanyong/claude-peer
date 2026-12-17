---
id: 58
type: bug
title: serve · tui 등 모든 명령이 부모 Claude Code 세션 변수(CLAUDE_CODE_SESSION_ID · MESSAGING_TOKEN 등)를 물려받는 결함
priority: high
tags: [model:standard, effort:high]
depends_on: []
created_at: 2026-12-11T17:02:46Z
updated_at: 2026-12-11T17:12:04Z
completed_at: 2026-12-11T17:12:04Z
status_history: [2026-12-11T17:02:46Z to-do, 2026-12-11T17:02:48Z in-progress, 2026-12-11T17:10:30Z in-review, 2026-12-11T17:12:04Z done]
session: 2f86e1f5-b899-413b-9bc6-96a570947c22
session_started_at: 2026-12-11T17:02:48Z
---

## 목표

claude-peer 를 Claude Code 세션 안에서 띄우면(Bash 도구로 `claude-peer serve` · `tui` 등) 부모 Claude Code 세션의 환경 변수를 그대로 물려받아, claude-peer 의 `run_command` · 훅 · 그 자식 명령이 부모 세션으로 행세한다. claude-peer 는 자기 세션 id(`cp_…`)를 가진 별개 세션이므로, 부모 세션을 가리키거나 부모 세션의 권한을 주는 변수를 프로세스 시작 때 지운다.

## 드러난 결함 (「프로젝트 구조」 세션 보고, 2026-12-11)

- 게임 시험의 메인(claude-peer serve)을 모니터 세션(Claude Code)이 Bash 도구로 다시 띄웠다. 그 프로세스 환경에 `CLAUDE_CODE_SESSION_ID=<모니터 세션 id>` 가 있었다(`ps -E`).
- 메인이 `run_command` 로 `uk run k10` 을 실행하자 uk 의 `callerSessionId()`(skill-kanban `plugins/uhd-kanban/skills/uhd-kanban/lib/agents.mjs:22`)가 그 값으로 모니터 세션을 찾았다. 그래서 k10 c1 머리 줄이 `from=프로젝트 구조` 가 됐고 `uk check` 가 규칙 위반 3건을 냈다. 다시 띄우기 전 k1 ~ k9 는 `from=user` 였다.
- 지금은 카드 모드만 이 변수를 지운다: `src/card.mjs:478`(childEnv) · `src/card.mjs:657`(runCardWorker 의 `delete process.env.CLAUDE_CODE_SESSION_ID`). README 영 289행 · 한 583행 근처가 카드 쪽 동작을 적는다.

## 메인 세션이 더 찾은 것

Claude Code 2.1.341 의 Bash 도구 환경에는 `CLAUDE_CODE_SESSION_ID` 말고도 부모 세션을 가리키거나 권한을 주는 변수가 있다(메인 세션 셸에서 `env` 로 이름을 확인했다). 특히 `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CODE_MESSAGING_SOCKET` 은 그 세션 이름으로 세션 사이 메시지를 보낼 수 있게 하는 값으로 보인다. claude-peer 의 모델이 고른 명령이 이것을 받으면 안 된다.

이름 목록(값은 적지 않는다): `CLAUDE_CODE_SESSION_ID` · `CLAUDE_CODE_BRIDGE_SESSION_ID` · `CLAUDE_CODE_MESSAGING_SOCKET` · `CLAUDE_CODE_MESSAGING_TOKEN` · `CLAUDE_CODE_CHILD_SESSION` · `CLAUDE_CODE_CHILD_NOTES_DIR` · `CLAUDE_CODE_SESSION_ATTENDED` · `CLAUDE_CODE_ENTRYPOINT` · `CLAUDE_CODE_EXECPATH` · `CLAUDE_PID` · `CLAUDE_JOB_DIR` · `CLAUDE_EFFORT` · `CLAUDECODE` 와 설정 성격의 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` · `CLAUDE_CODE_HOST_SHORT_TEMP_DIRS` · `CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS`.

## 할 일

1. **지울 변수를 정한다.** 판정: 그 값이 부모 Claude Code 세션 하나를 가리키거나(id · pid · 소켓 · 작업 폴더) 그 세션의 권한을 주면(토큰) 지운다. 모든 Claude Code 세션에 같은 일반 설정이면 남긴다. 각 변수의 판정과 근거를 `[result]` 에 표로 적는다. 판정이 서지 않는 변수는 `[question]` 으로 묻는다.
2. **한 곳에서 지운다.** `bin/claude-peer.mjs` 가 명령을 고르기 전에(모든 명령: serve · tui · ask · card · card-worker · doctor …) 정해진 목록을 `process.env` 에서 지우는 함수를 부른다. 그래야 `run_command` · SessionStart · PreToolUse 훅 · `--between-turns` · pbridge 호출이 같은 환경을 받는다. 지우는 목록은 상수 하나로 둔다. `src/card.mjs` 의 두 곳은 그 함수로 대신하거나, 남겨야 하면 이유를 적는다(`card` 가 띄운 worker 는 `--env-json` 위에 적용한 환경을 받으므로 순서를 확인한다).
3. **README** 영 · 한의 카드 쪽 문장을 모든 명령에 맞게 고친다(지우는 변수와 이유).

## 확인 (실행으로. 새 시험 파일은 더하지 않는다)

- 이 카드 세션 자신이 Claude Code Bash 도구 안이므로 위 변수가 있다. 그 환경에서 claude-peer `serve`(격리 pbridged) · `tui`(가능하면) · `card` 를 띄우고, 모의 API 가 `run_command` 로 `env` 를 실행하게 해 출력에서 목록의 변수가 없는지 본다(변수 이름과 있음/없음만 적는다. 값, 특히 `CLAUDE_CODE_MESSAGING_TOKEN` 값은 출력 · 파일 · 코멘트에 적지 않는다).
- 고치기 전 판(공유 트리의 지금 코드)에서 같은 실행이 변수를 보이는 출력을 먼저 본다.
- 가능하면 그 serve 의 `run_command` 로 `uk` 의 `callerSessionId` 판정을 재현한다(`node <skill-kanban>/plugins/uhd-kanban/skills/uhd-kanban/bin/uhd-kanban.mjs main` 처럼 읽기만 하는 명령, 또는 임시 보드). 사용자 보드나 claude-peer 보드에 카드 · 코멘트를 만들지 않는다.
- `npm test` 종료 코드 0.

## 하지 않을 것

다른 저장소(skill-kanban · peer-bridge)를 고치지 않는다. 사용자 broker 를 쓰지 않는다. 실제 API 를 부르지 않는다. 다른 세션에 SendMessage 를 보내 시험하지 않는다(토큰이 있어도 쓰지 않는다).

## 끝난 판정

1. 변수마다 판정 표.
2. 고치기 전 · 고친 뒤 `env` 출력의 변수 이름 있음/없음 표(serve · card, 가능하면 tui).
3. 일부러 깨 본 확인 한 번(지우는 함수 호출을 빼면 다시 보임), 되돌린다.
4. `npm test` 종료 코드 0. `[result]` 끝에 「커밋해도 된다 / 안 된다」.

## 참고

k35(card 명령) · k50(between-turns) 카드(`kanban/4-done/`). 같은 작업 트리에서 지금 도는 카드는 없다.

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

### c1 [assign] from=main to=k58 at=2026-12-11T17:02:48Z

claude --bg 로 시작했다. session=2f86e1f5-b899-413b-9bc6-96a570947c22 model=sonnet(model:standard) effort=high

### c2 [question] from=k58 to=main at=2026-12-11T17:04:51Z

지울 변수 중 '표식' 4개를 정해야 한다: CLAUDECODE(값 1) · CLAUDE_CODE_CHILD_SESSION(값 1) · CLAUDE_CODE_ENTRYPOINT(값 cli) · AI_AGENT(값 claude-code_2-1-341_agent, 카드 목록에 없던 이름). 카드 판정 기준으로는 갈린다: 세션 하나를 가리키지도 권한을 주지도 않지만 사용자가 둔 설정도 아니고, Claude Code 가 자기 셸에 넣는 'Claude Code 세션 안이다' 표식이다. 2.1.341 실행 파일은 CLAUDE_CODE_CHILD_SESSION 이 있으면 built-in gh 설정과 self-hosted runner 의 일부 설정을 거부한다고 알린다. 선택지 (1) 4개도 지운다: claude-peer 의 명령(그 안에서 띄운 claude 포함)이 Claude Code 셸의 자식으로 읽히지 않는다. 대가: CLAUDECODE · AI_AGENT 로 에이전트 실행을 감지하는 도구는 감지하지 못한다. (2) 4개를 남긴다: 대가로 claude-peer 의 명령이 부모 Claude Code 세션의 자식으로 읽힌다. 권장 (1): claude-peer 의 명령은 Claude Code 가 실행한 것이 아니다. 답이 올 때까지 멈추는 일은 없다: (1)로 구현 · 확인을 진행하고, (2)면 상수에서 4줄을 빼고 확인을 다시 돌린다.

### c3 [progress] from=k58 to=main at=2026-12-11T17:04:51Z

조사 끝: env 를 쓰는 자리(tools.mjs buildSanitizedCommandEnv · context.mjs runCommandHook · card.mjs launchCard/runBetweenTurns/runCardWorker)와 2.1.341 환경의 변수를 확인. 다음: 고치기 전 판에서 serve · card · tui 실행 확인 → worktree 에서 수정 → git apply → 같은 확인과 npm test.

### c4 [progress] from=k58 to=main at=2026-12-11T17:06:36Z

고치기 전 판 확인 끝: 격리 pbridged · 모의 API 로 serve · card · tui · ask 의 run_command · SessionStart · PreToolUse · between-turns 열 13개를 읽었다(스크립트 job tmp/probe.mjs, 이름만 출력). 지울 변수 20개가 card 의 CLAUDE_CODE_SESSION_ID 한 개를 빼고 모두 보인다(leaked=256, serve · tui · ask 에서 uk callerSessionId 가 present). 다음: worktree 에서 한 곳(bin main)에서 지우는 함수를 넣고 같은 확인.

### c5 [answer] from=decide-repo-policy-issues to=k58 re=c2 at=2026-12-11T17:07:27Z

c2 답: (1) 네 개(CLAUDECODE · CLAUDE_CODE_CHILD_SESSION · CLAUDE_CODE_ENTRYPOINT · AI_AGENT)도 지운다. 근거: claude-peer 는 Claude Code 가 띄운 셸이 아니라 별개 세션이므로 「Claude Code 세션 안이다」 표식은 claude-peer 의 명령에서 거짓이다. 특히 CLAUDE_CODE_CHILD_SESSION 이 남으면 claude-peer 안에서 띄운 claude 가 부모 세션의 자식으로 동작이 바뀐다. 에이전트 실행 감지용 표식을 claude-peer 자신의 값으로 넣는 일은 이 카드 범위 밖이다. 필요하면 [result] 의 「범위 밖 발견」에 적는다. README 의 지우는 변수 목록에 이 네 개와 이유를 함께 적는다.

### c6 [result] from=k58 to=main at=2026-12-11T17:10:29Z

[result] k58 끝. 커밋해도 된다(바꾼 파일 5개: bin/claude-peer.mjs · src/tools.mjs · src/card.mjs · src/index.mjs · README.md. test/agent.test.mjs 의 변경은 이 카드 것이 아니다). 변경: src/tools.mjs 에 상수 PARENT_SESSION_ENV(20개)와 dropParentSessionEnv(env). bin/claude-peer.mjs main() 이 명령을 고르기 전에 부른다. src/card.mjs launchCard 는 --env-json 이 변수를 다시 넣을 수 있어 childEnv 에 같은 함수를 다시 적용하고, runCardWorker 의 delete 는 중복이라 지웠다. README 영 · 한: 「부모 Claude Code 세션의 변수」 절 추가, 카드 절 3곳 문장 고침. 1) 변수 판정: 지움 20개 = 세션을 가리킴(CLAUDE_CODE_SESSION_ID · BRIDGE_SESSION_ID · CLAUDE_PID · CLAUDE_JOB_DIR · CHILD_NOTES_DIR · MESSAGING_SOCKET), 권한(MESSAGING_TOKEN), 그 세션의 상태(SESSION_ATTENDED · CLAUDE_EFFORT), 표식(CLAUDECODE · CHILD_SESSION · ENTRYPOINT · AI_AGENT, c5 답으로 지움). 목록 밖 7개(REMOTE_SESSION_ID · HOST_SESSION_ID · SESSION_ACCESS_TOKEN · SESSION_IDENTITY_TOKEN · SESSION_IDENTITY_TOKEN_FILE · SESSION_INGRESS_TOKEN_FILE · SESSIONS_OAUTH_TOKEN)는 2.1.341 실행 파일에 이름이 있고 이름이 세션 id · 권한을 뜻해 넣었다. 이 셸에 없어 실제 값 모양은 못 봤고 더미 값으로만 확인했다. 남김 4개 = 모든 세션이 같게 받고 세션을 가리키지 않음(CLAUDE_CODE_EXECPATH) 또는 사용자 설정(EXPERIMENTAL_AGENT_TEAMS 는 ~/.claude/settings.json env 에 있음, HOST_SHORT_TEMP_DIRS · STARTER_READS_FOLDER_SETTINGS). 2) 확인: job tmp/probe.mjs(격리 pbridged · 모의 API · 이름만 출력, 이 셸 값 중 TOKEN · SOCKET 은 더미로 바꿔 실행)로 serve · card(--env-json 이 SESSION_ID · TOKEN 을 다시 넣음) · tui(pty) · ask 의 run_command · SessionStart · PreToolUse · between-turns 13열을 읽었다. 고치기 전: 지울 20개가 card 의 SESSION_ID 한 개 외 모두 Y(leaked=256), uk callerSessionId 가 serve · tui · ask 에서 present. 고친 뒤(공유 트리): leaked=0, 남김 4개는 13열 모두 Y, callerSessionId 는 4개 모두 none. 3) 깨 보기: main() 호출과 launchCard 적용을 뺀 판에서 leaked=260, SESSION_ID · MESSAGING_TOKEN 이 13열 모두 Y, serve · tui · ask 의 callerSessionId present 로 되돌아옴. 되돌렸다. 4) npm test 종료 코드 0(71 통과 0 실패). API 실제 호출 0, 비용 $0. 범위 밖 발견: 에이전트 실행 감지 표식(AI_AGENT 등)을 claude-peer 자신의 값으로 넣는 일은 하지 않았다. 남은 일: worktree .claude/worktrees/k58(브랜치 k58-drop-parent-env)을 지우지 못했다. git worktree remove 가 「contains modified or untracked files, use --force」 로 거절했고(변경이 커밋되지 않은 채라서) 카드 규칙대로 --force 를 쓰지 않았다. 패치는 이미 공유 트리에 적용됐으니 메인이 확인하고 지우면 된다.
