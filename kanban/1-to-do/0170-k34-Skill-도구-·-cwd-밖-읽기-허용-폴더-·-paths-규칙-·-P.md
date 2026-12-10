---
id: 34
type: task
title: Skill 도구 · cwd 밖 읽기 허용 폴더 · paths 규칙 · PreToolUse 훅
priority: high
tags: [model:deep, effort:high]
depends_on: [33]
collection: [27]
created_at: 2026-12-10T06:01:55Z
updated_at: 2026-12-10T06:01:55Z
status_history: [2026-12-10T06:01:55Z to-do]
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
