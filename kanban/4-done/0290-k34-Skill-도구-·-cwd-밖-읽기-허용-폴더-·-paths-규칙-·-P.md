---
id: 34
type: task
title: Skill 도구 · cwd 밖 읽기 허용 폴더 · paths 규칙 · PreToolUse 훅
priority: high
tags: [model:deep, effort:high]
depends_on: [33]
collection: [27]
created_at: 2026-12-10T06:01:55Z
updated_at: 2026-12-11T03:31:40Z
completed_at: 2026-12-11T03:31:40Z
status_history: [2026-12-10T06:01:55Z to-do, 2026-12-11T02:47:10Z in-progress, 2026-12-11T03:31:32Z in-review, 2026-12-11T03:31:40Z done]
session: d165c769-46ba-402b-88f6-10016a78b843
session_started_at: 2026-12-11T03:23:53Z
---

## 목표

claude-peer 의 도구가 Claude Code 와 같은 규칙으로 스킬 본문 · 조건부 규칙 · 훅을 다룬다. 메인 세션 결정은 k27 c2 의 ③ ④ ⑤ ⑦ 이다.

## 만들 것

1. **`Skill` 도구.** 인자 `{skill, args?}`. 이름은 `name` 또는 `plugin:name`. 반환은 Claude Code 와 같은 모양: `Base directory for this skill: <dir>` + frontmatter 를 뺀 본문. `$ARGUMENTS` · `${CLAUDE_SKILL_DIR}` · `${CLAUDE_PLUGIN_ROOT}` 를 치환한다. 본문의 `!\`cmd\`` 는 실행하지 않는다. 찾는 범위는 앞 카드의 `src/context.mjs` 스킬 목록과 같은 함수를 쓴다(목록과 도구가 다른 스킬을 보지 않게).
2. **cwd 밖 읽기 전용 허용 폴더.** `read_file` · `list_files` 만 아래 폴더를 읽을 수 있다: `~/.claude/skills`, `~/.claude/plugins/cache`, `~/.claude/memory`, `~/.claude/projects/*/memory`, `~/wiki`, 켜진 directory 마켓플레이스의 원본 경로. `~/.claude` 전체는 열지 않는다. 쓰기 도구는 지금처럼 cwd 안만. symlink 는 realpath 로 판정한다.
3. **`paths` 규칙.** `paths` frontmatter 가 있는 `~/.claude/rules/**/*.md` · `.claude/rules/**/*.md` 를, `read_file` · `write_file` · `edit_file` 이 맞는 파일을 다룰 때 그 도구 결과 뒤에 한 번 붙인다(세션에서 처음 한 번). glob 기준은 전역 규칙이 cwd, 프로젝트 규칙이 `.claude` 가 있는 디렉터리다. `run_command` 의 `cat` 은 켜지 않는다(Claude Code 와 다른 점으로 README 에 적는다). cwd 아래 하위 디렉터리의 `CLAUDE.md` 도 그 디렉터리 파일을 처음 다룰 때 붙인다.
4. **PreToolUse 훅.** 설정 파일(앞 카드와 같은 목록)에 적힌 `PreToolUse` command 훅 중 matcher 가 `Bash` 에 맞는 것을 `run_command` 앞에서 실행한다. 입력 JSON 은 `tool_name: "Bash"`, `tool_input: {command}` 로 Claude Code 와 같은 모양으로 준다. 종료 코드 2 또는 `permissionDecision: "deny"` 면 실행하지 않고 그 이유를 오류 도구 결과로 돌려준다. 예: `~/.claude/hooks/find-depth-guard.py`.

이 기능들은 앞 카드의 규약 문맥 설정이 켜졌을 때만 동작한다.

## 범위

`src/tools.mjs` · `src/context.mjs` · `src/agent.mjs` · `README.md`.

## 끝난 판정 (실제 실행)

API 없이 가짜 client 로 도구를 부른다.
1. `Skill {skill: "uhd-kanban:delegate"}` 가 Base directory 줄과 본문을 돌려준다. 없는 이름은 오류다.
2. `read_file ~/.claude/memory/<아무 파일>` 은 성공, `read_file ~/.claude/settings.json` 과 `write_file ~/wiki/x` 는 거부된다.
3. `read_file` 로 `*.mjs` 를 처음 읽을 때 `~/.claude/rules/code-style.md` 본문이 붙고, 두 번째에는 붙지 않는다.
4. `run_command` 로 `find ~/LOCAL`(깊이 없음)을 부르면 find-depth-guard 훅이 막는다. `find ~/LOCAL -maxdepth 1` 은 실행된다. 훅 파일 이름을 바꾼 사본 설정으로 깨 보면 막지 않는 것을 확인하고 되돌린다.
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

### c1 [answer] from=main to=k34 at=2026-12-10T06:32:36Z

메인 세션 알림(k37 이후, 2026-12-09): claude-peer 는 이제 .env 를 ~/.config/claude-peer/.env(또는 CLAUDE_PEER_CONFIG 의 폴더)에서만 읽는다. 저장소 루트 .env 는 읽지 않는다. 실제 API 확인은 그 파일의 키로 한다. 키가 없다(doctor 의 API Key: MISSING)면 API 확인 전에 [question] 으로 알리고 기다린다. 사용자 .env 를 옮기거나 복사하지 않는다.

### c2 [assign] from=main to=k34 at=2026-12-11T02:47:10Z

claude --bg 로 시작했다. session=bc847bd9-8452-439f-bfbb-1c1615d15a80 model=opus(model:deep) effort=high

### c3 [answer] from=main to=k34 at=2026-12-11T03:23:52Z

메인 세션 알림: 이 세션은 2026-12-11T02:49:30Z 에 작업 중 종료됐다(job state.json 의 reapedMidWorkAt, state failed). 마지막 호출은 ~/.claude/projects/*/*.jsonl 전체(du -sh 로 8.1G)를 grep -l · grep -h -o 로 훑는 Bash 였고 결과가 기록되지 않았다. 그 명령을 다시 돌리지 않는다. Skill 반환 형식(Base directory for this skill: <dir> + frontmatter 를 뺀 본문, 별도 user 메시지)은 kanban/4-done 의 k28 카드 c3 표에 있다. 실제 형식을 더 봐야 하면 대화 기록 파일 하나를 정해(예: 이 세션의 대화 기록 /Users/uhd/.claude/projects/-Users-uhd-LOCAL-01-01-Projects-claude-peer/bc847bd9-8452-439f-bfbb-1c1615d15a80.jsonl) 그 파일만 읽는다.

### c4 [assign] from=main to=k34 at=2026-12-11T03:23:53Z

recover 로 이어 갔다(state failed). claude --bg --resume bc847bd9-8452-439f-bfbb-1c1615d15a80 → session=d165c769-46ba-402b-88f6-10016a78b843

### c5 [progress] from=k34 to=main at=2026-12-11T03:24:11Z

recover 뒤 이어 감. 코드 변경은 아직 0. 읽은 것: k28 c3 · k27 c2 · k33 c10, src/context.mjs · tools.mjs · agent.mjs, ~/.claude/settings.json 의 PreToolUse(Bash 에 맞는 훅 3개: find-depth-guard · Orca(*) · doghoodie, 뒤 두 개는 종료 코드 0 · 출력 없음 또는 {}). 설계: context.mjs 가 스레드마다 규약 도구 객체(스킬 목록 · 읽기 허용 폴더 · paths 규칙 · 하위 CLAUDE.md · PreToolUse 훅)를 만들고, agent 가 getDefinitions · execute 에 넘긴다(bin 은 고치지 않음). Skill 반환 형식은 k28 c3 표대로. 다음: worktree 에서 구현.

### c6 [result] from=k34 to=main at=2026-12-11T03:31:30Z

k34 완료. 커밋하지 않았고 바꾼 파일은 공유 작업 트리에 있다: src/context.mjs · src/tools.mjs · src/agent.mjs · README.md(범위 안 4개). worktree k34-conventions 에서 고쳐 git apply 로 적용했다(적용 전 git apply --check 통과, 대상 4개가 기준 사본과 같음을 cmp 로 확인). worktree 는 사본 변경을 reset --hard 로 비운 뒤 git worktree remove(--force 없이) · git branch -d 로 지웠다. bin/claude-peer.mjs 는 고치지 않았다.

## 끝난 판정 (공유 트리에서 다시 실행)
| 판정 | 결과 |
|---|---|
| 1 Skill | uhd-kanban:delegate: is_error=false, 첫 줄 `Base directory for this skill: /Users/uhd/LOCAL/01-01_Projects/skill-kanban/plugins/uhd-kanban/skills/delegate`, frontmatter 없음, 10,877자. no-such-skill: is_error=true `Unknown skill` |
| 2 읽기 허용 폴더 | read_file ~/.claude/memory/MEMORY.md 성공. read_file ~/.claude/settings.json 거부. write_file ~/wiki/x 거부(파일 생기지 않음). ~/.claude/skills/cua-driver(symlink → ~/.cua-driver/...) list_files 성공. 문맥을 끈 toolset 은 memory 도 거부 |
| 3 paths 규칙 | read_file src/index.mjs 첫 번째: code-style.md 본문 붙음(10,303자), src/tools.mjs 두 번째: 안 붙음(82자). README.md 는 안 붙음. 깨 봄: loaded.add 를 뺀 사본은 두 번째에도 붙음 → 되돌림 |
| 4 PreToolUse | find ~/LOCAL: find-depth-guard 의 stderr 로 막힘. find ~/LOCAL -maxdepth 1: exit_code 0. 깨 봄(임시 HOME 의 settings 사본, 명령은 깊이 없는 find <저장소>/src): 원본 막힘, guard 항목을 뺀 사본은 실행됨 |
| 5 npm test | 35/35, 종료 코드 0 |

agent 경유(가짜 client): 도구 정의에 Skill 이 들어가고 Skill · run_command 호출이 conventions 를 받아 위와 같은 결과. 추가 확인(임시 작업 폴더): 하위 폴더 CLAUDE.md 와 프로젝트 .claude/rules 의 paths 규칙이 처음 한 번만 붙음, JSON permissionDecision deny · ask 는 막고 updatedInput.command 는 명령을 바꾸고 종료 코드 1 은 막지 않음, matcher Read 훅은 실행 안 함.

## 판정 4 의 깨 보기에서 본 것
카드대로 훅 파일 이름만 바꾼 사본(find-depth-guard-renamed.py, 없는 파일)은 막지 않는 것이 아니라 막았다. python3 가 없는 스크립트에 종료 코드 2 를 내고, 종료 코드 2 는 Claude Code 규칙에서도 「막음」이다. stderr 는 `can't open file '/Users/uhd/.claude/hooks/find-depth-guard-renamed.py'`. 그래서 「막지 않음」은 guard 항목을 뺀 사본으로 확인했다. README 의 「Claude Code 와 다른 점」 옆에 이 동작을 적었다.

## API 비용
$0. 실제 API 를 부르지 않았다(가짜 client).

## 구현 요점
- buildContext 가 같은 skills · settings · plugins 로 규약 도구 객체(tools)를 만들어 돌려준다. agent 는 스레드마다 {prompt, tools} 를 두고 getDefinitions · execute 에 conventions 로 넘긴다. 목록과 Skill 도구는 같은 collectSkills 결과를 쓴다.
- 읽기 허용 폴더: ~/.claude/{skills,plugins/cache,memory} · ~/wiki · 켜진 플러그인의 directory 마켓플레이스 원본 · 목록에 있는 스킬 폴더(symlink 스킬 때문) · ~/.claude/projects/*/memory. realpath 비교, 다른 폴더 안에 든 폴더는 뺌(이 Mac 7개).
- resolveSafePath 가 `~/` 를 홈으로 푼다. 이전에는 `write_file ~/x` 가 작업 폴더 안의 `~/x` 를 만들었다.
- 훅: collectSessionStartHooks 를 collectHooks(event, matchValue) 로 일반화, runCommandHook 은 stdout · stderr · 종료 코드만 돌려주고 해석은 SessionStart · PreToolUse 따로. 같은 명령은 한 번만 실행.
- tools.mjs 의 normalizeInsideCheck 를 isPathInside 로 export 해 context.mjs 가 쓴다.

## 남은 결정 · 불확실
- glob 은 node:path 의 matchesGlob 을 쓴다. 이 Mac 의 Node 26.10 에서 돌렸고, package.json engines(>=22.13)의 Node 22 에서 실험 기능 경고가 나는지는 확인하지 않았다.
- Skill 은 위치 인자($ARGUMENTS[N] · $N)를 치환하지 않는다(README 에 적음).
- PreToolUse 의 "ask" 는 막는 쪽으로 정했다(확인할 사용자가 없음, README 에 적음).
