---
id: 33
type: task
title: 규약 문맥 로더(src/context.mjs)
priority: high
tags: [model:deep, effort:medium]
depends_on: [30, 32]
collection: [27]
created_at: 2026-12-10T06:01:44Z
updated_at: 2026-12-10T06:01:44Z
status_history: [2026-12-10T06:01:44Z to-do]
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
