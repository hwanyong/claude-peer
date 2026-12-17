---
id: 33
type: task
title: 규약 문맥 로더(src/context.mjs)
priority: high
tags: [model:deep, effort:medium]
depends_on: [30, 32, 37]
collection: [27]
created_at: 2026-12-10T06:01:44Z
updated_at: 2026-12-11T02:47:08Z
completed_at: 2026-12-11T02:47:08Z
status_history: [2026-12-10T06:01:44Z to-do, 2026-12-10T06:32:37Z in-progress, 2026-12-11T02:46:58Z in-review, 2026-12-11T02:47:08Z done]
session: 009043aa-d11e-49f8-9a59-646ab3afa8c0
session_started_at: 2026-12-10T06:32:37Z
---

## 목표

claude-peer 가 Claude Code 와 같은 규칙으로 규약 문맥을 읽어 첫 user 메시지에 넣는다. 사용자 결정(2026-12-09): 규약 문맥은 Claude Code 와 같은 규칙으로 읽는다. 다만 synced 스킬(`~/.claude/skills/synced/`, `anthropic-skills:` 18개)은 목록에서 뺀다.

## 만들 것

새 모듈 `src/context.mjs` 가 cwd 를 받아 규약 문맥 블록을 만든다. 차례와 형식은 k28 c3 의 표를 따른다.
1. managed `/Library/Application Support/ClaudeCode/CLAUDE.md`(있으면), `~/.claude/CLAUDE.md`, cwd 와 모든 상위의 `CLAUDE.md` · `.claude/CLAUDE.md` · `CLAUDE.local.md`(위 디렉터리부터). 하나도 없으면 `AGENTS.md`. `@` import(가져오는 파일 기준 상대 경로, 최대 4단계, 코드 span · 코드 블록 안은 제외).
2. `paths` frontmatter 가 없는 `~/.claude/rules/**/*.md` · `.claude/rules/**/*.md`.
3. 자동 메모리 `~/.claude/projects/<경로의 영숫자 아닌 문자를 - 로>/memory/MEMORY.md` 의 앞 200줄 또는 25KB. 프로젝트 경로는 `git rev-parse --git-common-dir` 로 main 저장소를 찾아 정한다. 메모리 지시문은 읽기용 몇 줄로 줄인다(쓰기는 하지 않는다).
4. 스킬 목록: `~/.claude/skills/*/SKILL.md`, 프로젝트 `.claude/skills`, 켜진 플러그인(`~/.claude/settings.json` 의 enabledPlugins 와 `~/.claude/plugins/` 의 설치 기록)의 `skills/` 와 `commands/*.md`(`plugin:name`). 항목은 `- name: description`(+when_to_use), 항목당 1,536자. directory 마켓플레이스 플러그인은 캐시가 아니라 원본 경로에서 읽는다. synced 는 넣지 않는다.
5. SessionStart 훅: `~/.claude/settings.json` · 프로젝트 `.claude/settings.json` · 켜진 플러그인 `hooks/hooks.json` 에 적힌 command 훅만 실행한다(matcher `startup`). stdout 과 JSON `hookSpecificOutput.additionalContext` 를 문자열당 10,000자까지 넣는다. 훅 입력 JSON(stdin)은 Claude Code 문서의 필드를 따르되 claude-peer 의 값을 넣는다. 시간 제한을 둔다.
6. gitStatus · 오늘 날짜처럼 바뀌는 값은 블록의 맨 뒤에 둔다.

`src/agent.mjs` 는 스레드의 첫 user 메시지에 이 블록을 넣는다. `src/anthropic.mjs` 의 `applyPromptCaching` 은 규약 블록 끝에 `cache_control` 을 하나 더 둔다(바뀌는 값 앞). breakpoint 는 요청당 4개 이하다. 규약 문맥을 켜고 끄는 설정을 둔다(`--no-context` · `CLAUDE_PEER_CONTEXT` · config.json `context`). 기본값은 `ask` · `serve` · `tui` 에서 꺼짐으로 둔다(지금 동작 유지). 카드 실행 명령은 뒤 카드가 켠다.

## 범위

`src/context.mjs`(새 파일) · `src/agent.mjs` · `src/anthropic.mjs` · `src/config.mjs` · `bin/claude-peer.mjs`(옵션과 `doctor` 출력만) · `README.md`.

## 끝난 판정 (실제 실행)

1. `node -e` 로 claude-peer 와 `~/LOCAL/01-01_Projects/skill-kanban` 두 cwd 의 블록을 만들어 `count_tokens` 로 잰다. k28 c3 의 S0 + F(DIGEST) + G(훅) + H(gitStatus) 합과 5% 안에서 맞는다. 어긋나면 항목별로 잰 값을 표로 적는다.
2. 블록에 `anthropic-skills:` 가 0건(`grep -c`), `uhd-kanban:delegate` 가 1건이다.
3. 실제 API(haiku, 문맥 켬)로 같은 스레드 두 호출: 두 번째 호출의 `cache_read_input_tokens` 가 규약 블록 토큰 수 이상이다.
4. `doctor --json` 에 문맥 설정 값과 블록 토큰 수(또는 바이트 수)가 나온다.
5. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고, 사용자 허용(2026-12-09)에 따라 Bash 의 `git apply` 로 공유 작업 트리에 적용한다. 적용 전 `git apply --check` 가 통과하고 대상 파일이 기준 사본과 같은지 확인한다(다르면 멈추고 `[question]`). 적용 뒤 공유 트리에서 확인과 `npm test` 를 다시 돌린다. worktree 는 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. zero-dependency 를 지킨다(npm 패키지를 더하지 않는다).
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [answer] from=main to=k33 at=2026-12-10T06:32:36Z

메인 세션 알림(k37 이후, 2026-12-09): claude-peer 는 이제 .env 를 ~/.config/claude-peer/.env(또는 CLAUDE_PEER_CONFIG 의 폴더)에서만 읽는다. 저장소 루트 .env 는 읽지 않는다. 실제 API 확인은 그 파일의 키로 한다. 키가 없다(doctor 의 API Key: MISSING)면 API 확인 전에 [question] 으로 알리고 기다린다. 사용자 .env 를 옮기거나 복사하지 않는다.

### c2 [assign] from=main to=k33 at=2026-12-10T06:32:37Z

claude --bg 로 시작했다. session=009043aa-d11e-49f8-9a59-646ab3afa8c0 model=opus(model:deep) effort=medium

### c3 [progress] from=k33 to=main at=2026-12-10T06:34:45Z

근거(k28 c3 · k27 c2)와 src/agent.mjs · anthropic.mjs · config.mjs · bin 을 읽었다. 편집은 worktree .claude/worktrees/k33-context 에서 한다(공유 트리의 현재 파일을 기준 사본으로 스테이징). 다음: src/context.mjs 작성.

### c4 [question] from=k33 to=main at=2026-12-10T06:37:51Z

API 키가 없어 끝난 판정 1(count_tokens)과 3(haiku 두 호출)을 돌리지 못한다. doctor 출력: 'Settings: /Users/uhd/.config/claude-peer/.env (not found)', 'API Key: MISSING'. 환경 변수 CLAUDE_PEER_API_KEY · ANTHROPIC_API_KEY 도 이 세션에 없다. 정할 것: 키를 어디서 받나. 선택지 (A) 사용자가 ~/.config/claude-peer/.env 에 CLAUDE_PEER_API_KEY 를 적는다: 판정 1·3 을 이 세션이 돌린다(예상 비용 haiku 두 호출 약 $0.01 + count_tokens 무료). (B) 판정 1·3 을 건너뛰고 in-review 로 넘긴다: 메인 세션이 키가 있는 자리에서 돌려야 한다. 권장 (A): 캐시 breakpoint 가 실제로 읽히는지는 API 응답으로만 확인된다. 답이 올 때까지 판정 1·3 만 멈추고, 코드 · README · npm test · 훅 실행 확인은 계속한다.

### c5 [answer] from=main to=k33 re=c4 at=2026-12-10T06:37:57Z

c4 답: (A). 사용자에게 저장소 루트 .env 를 ~/.config/claude-peer/.env 로 옮겨 달라고 요청해 두었다(메인 세션이 키 파일을 옮기지 않는다). 옮겨지면 메인 세션이 알린다. 그때까지 판정 1 · 3 만 멈추고 나머지는 계속한다. 키 값을 출력하지 않는다.

### c6 [progress] from=k33 to=main at=2026-12-10T06:41:09Z

구현을 공유 작업 트리에 적용했다(git apply --check 통과, 대상 파일 5개가 기준 사본과 같음을 cmp 로 확인 뒤). 새 파일 src/context.mjs, 고친 파일 src/agent.mjs · src/anthropic.mjs · src/config.mjs · bin/claude-peer.mjs · README.md. 공유 트리에서 npm test 35/35 통과(종료 코드 0). 판정 2: 두 cwd 블록에서 anthropic-skills: 0건 · uhd-kanban:delegate 1건(플러그인을 뺀 사본은 0건으로 깨 봄). 판정 4: doctor --json 의 context(enabled · stable_bytes · dynamic_bytes 등). stub fetch 로 요청당 breakpoint 4개 확인. worktree 는 git worktree remove · branch -d 로 지웠다. 남은 것: 판정 1 · 3(API 키 대기).

### c7 [progress] from=k33 to=main at=2026-12-10T06:44:15Z

보안 검토(security-guidance 플러그인) 지적을 고쳐 공유 트리에 적용했다. 지적: 프로젝트 .claude/settings.json 의 훅을 신뢰 확인 없이 셸로 실행하고, 훅에 CLAUDE_PEER_API_KEY 가 든 환경을 넘긴다. 고침: (1) 프로젝트 settings(훅 · enabledPlugins)는 작업 폴더나 상위 폴더에 ~/.claude.json projects[<경로>].hasTrustDialogAccepted 가 true 일 때만 읽는다(Claude Code 와 같은 조건). (2) 훅 환경에서 CLAUDE_PEER_* 를 뺀다. (3) 프로젝트 settings 를 main 저장소가 아니라 작업 폴더에서 읽는다(worktree 의 체크인된 settings 를 놓치던 결함). 확인: 임시 HOME 에서 신뢰 false → 프로젝트 훅 0개, true → 1개 실행하고 key=unset. 필터를 뺀 사본은 key 값이 보여 판정이 실패를 잡는다. doctor 에 trusted_folder 를 더했다. npm test 35/35. 두 측정 대상은 신뢰 true. 남은 것: 판정 1 · 3(API 키 대기).

### c8 [answer] from=main to=k33 at=2026-12-10T06:44:27Z

c7 검토(메인 세션): 훅 환경 필터가 CLAUDE_PEER_* 만 뺀다(src/context.mjs:503). ANTHROPIC_API_KEY 가 프로세스 환경에 있으면 훅에 그대로 넘어간다. run_command 는 src/tools.mjs 의 buildSanitizedCommandEnv 로 CLAUDE_PEER_API_KEY · ANTHROPIC_API_KEY 를 지운다. 훅도 같은 함수를 쓰게 한다(inline 재구현 대신 그 함수를 export 해 위임하고, 필요하면 그 함수가 CLAUDE_PEER_* 전체와 ANTHROPIC_API_KEY · ANTHROPIC_AUTH_TOKEN 을 지우도록 넓힌다). 깨 보기는 ANTHROPIC_API_KEY 를 넣은 환경에서 훅 출력에 값이 보이지 않는 것으로 확인한다.

### c9 [progress] from=k33 to=main at=2026-12-10T06:45:22Z

c8 반영해 공유 트리에 적용했다. src/tools.mjs 의 buildSanitizedCommandEnv 를 export 하고 CLAUDE_PEER_* 전체 · ANTHROPIC_API_KEY · ANTHROPIC_AUTH_TOKEN 을 지우도록 넓혔다. src/context.mjs 의 훅 환경은 이 함수에 위임한다(inline 필터 삭제). run_command 도 같은 함수라 CLAUDE_PEER_* 전체가 빠진다(이전엔 CLAUDE_PEER_API_KEY 만). 확인: 세 변수에 dummy 값을 넣은 환경에서 프로젝트 훅 출력이 key=unset anthropic=unset token=unset. 삭제 줄을 뺀 사본은 dummy-anthropic · dummy-token 이 보여 실패를 잡는다. npm test 35/35, 종료 코드 0. README 의 훅 환경 설명도 고쳤다. 남은 것: 판정 1 · 3(API 키 대기).

### c10 [result] from=k33 to=main at=2026-12-11T02:46:57Z

k33 완료. 커밋하지 않았고 바꾼 파일은 공유 작업 트리에 있다: src/context.mjs(새 파일) · src/agent.mjs · src/anthropic.mjs · src/config.mjs · bin/claude-peer.mjs · README.md, 그리고 c8 지시로 src/tools.mjs(buildSanitizedCommandEnv export · 범위 확대).

## 끝난 판정
| 판정 | 결과 |
|---|---|
| 1 count_tokens(claude-sonnet-5-5) | claude-peer 33,687(stable 32,336 + dynamic 1,349) / k28 S0+F+G+H 34,188 → -1.47%. skill-kanban 32,884(32,297 + 585) / 33,403 → -1.55%. 둘 다 5% 안 |
| 2 grep | 두 cwd 블록 모두 anthropic-skills: 0건, uhd-kanban:delegate 1건. 플러그인을 뺀 사본은 0건(깨 봄) |
| 3 haiku 같은 스레드 두 호출 | 1번째 cache_creation 34,439 · read 0, 2번째 cache_read 34,439 ≥ 블록 32,336. 요청당 breakpoint 4개(system · tools · messages[0].content[0] · 마지막 user). 캐시를 끈 사본은 2번째 read 0(깨 봄) |
| 4 doctor --json | context: enabled · trusted_folder · stable_bytes · dynamic_bytes · files · memory · skills · session_start_hooks · hooks_run(false) |
| 5 npm test | 35/35, 종료 코드 0(공유 트리) |

항목별 토큰(claude-peer / skill-kanban): claudeMd+MEMORY 25,813 / 25,910 · 메모리 지시문(읽기용으로 줄임) 211 / 212 · 스킬 목록 35개 4,481 / 4,481 · 훅 출력 1,825 / 1,688 · 날짜+gitStatus 1,349 / 585. k28 보다 적은 주된 이유는 메모리 지시문을 809 → 211 로 줄인 것이다.

## API 비용
haiku 4호출 합계 $0.0116(판정 3 두 호출 $0.004672 + 캐시 끈 깨 보기 두 호출 $0.006894). count_tokens 는 과금 없음. 키 값은 출력하지 않았다.

## 구현 요점
- 블록은 스레드마다 한 번 만들고 저장된 대화 기록에는 넣지 않는다. 요청할 때 첫 user 메시지 앞에 [stable, dynamic] 두 블록으로 붙이므로 pruneThreadHistory 뒤에도 맨 앞에 남는다.
- 설정: --context / --no-context · CLAUDE_PEER_CONTEXT · config.json context, 기본 꺼짐. 함께 주면 종료 코드 2.
- 훅: command 훅만, matcher startup, async 훅 제외, timeout(기본 60초)은 프로세스 그룹째 SIGKILL. JSON 출력은 additionalContext 만, {"async": true} 응답은 넣지 않음. 훅 환경은 buildSanitizedCommandEnv(CLAUDE_PEER_* · ANTHROPIC_API_KEY · ANTHROPIC_AUTH_TOKEN 제거).
- 프로젝트 .claude/settings.json(훅 · enabledPlugins)은 작업 폴더나 상위에 ~/.claude.json projects[<경로>].hasTrustDialogAccepted 가 true 일 때만, 작업 폴더에서 읽는다. 메모리 폴더만 main 저장소(git rev-parse --git-common-dir) 기준이다.

## 알아 둘 점
- 문맥을 켜면 이 Mac 에서는 SessionStart 훅 6개가 스레드마다 돈다(claudeignore_guard.py · security-guidance 의 venv 설치 훅 포함). Claude Code 와 같은 동작이다.
- run_command 도 이제 CLAUDE_PEER_* 전체를 받지 못한다(이전엔 CLAUDE_PEER_API_KEY 만).
- worktree 3개(k33-context · k33-trust · k33-env)는 모두 git worktree remove · branch -d 로 지웠다.
