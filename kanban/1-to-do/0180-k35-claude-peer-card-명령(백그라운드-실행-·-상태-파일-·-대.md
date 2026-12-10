---
id: 35
type: task
title: claude-peer card 명령(백그라운드 실행 · 상태 파일 · 대화 기록 · resume)
priority: high
tags: [model:deep, effort:medium]
depends_on: [34]
collection: [27]
created_at: 2026-12-10T06:01:55Z
updated_at: 2026-12-10T06:01:55Z
status_history: [2026-12-10T06:01:55Z to-do]
---

## 목표

claude-peer 에 uhd-kanban 카드 실행 명령을 만든다. 설계는 k29 c3 의 「3. claude-peer 에 필요한 것」 1~5 · 7~10 이고, k27 c1 의 결정(세션 id 는 UUID, 대화 기록은 Claude Code 와 같은 필드 이름)을 따른다. 사용자 결정(2026-12-09): 인증은 API 키, 카드당 비용 상한 기본 $1.

## 만들 것

1. `claude-peer card --name k<id> --prompt-file <경로> --cwd <디렉터리> [--model <값>] [--effort <값>] [--resume <sessionId>] [--max-budget-usd <값>] [--base-url <url>]`. 자식 프로세스를 detached 로 띄우고 unref 한 뒤 stdout 에 `<sessionId> <shortId>` 한 줄을 내고 종료 코드 0. 프롬프트는 파일로 받는다. 브로커에 등록하지 않는다. 쓰기 도구를 켜고 앞 카드들의 규약 문맥 · `Skill` · 훅을 켠다.
2. 상태 파일 `~/.claude-peer/cards/<sessionId>.json`: sessionId · shortId · name · cwd · pid · state(working · idle · done · failed · stopped · blocked) · status · startedAt(ms) · endedAt · exitReason · model · effort · transcriptPath · resumedFrom · costUsd. 임시 파일에 쓰고 rename 한다. 프로세스가 끝나도 지우지 않는다.
3. 대화 기록 `~/.claude-peer/cards/<sessionId>.jsonl`: 줄마다 `{type: "user"|"assistant", cwd, timestamp, sessionId, message: {role, content, stop_reason}}`. skill-kanban 의 `lib/sessions.mjs` 의 `lastTurn`(64-71줄)이 그대로 읽을 수 있어야 한다.
4. `--resume <sessionId>` 는 대화 기록에서 messages 를 다시 만들고 새 sessionId 로 이어 간다(resumedFrom 에 옛 id). 카드 모드는 스레드 잘라내기(`pruneThreadHistory`)를 하지 않는다.
5. `claude-peer stop <id>`(SIGTERM 뒤 state stopped), `claude-peer cards --json [--all]`(k29 c3 2.1 의 `list` 항목 필드). id 는 sessionId 또는 shortId.
6. 한도: 카드 모드 기본 `maxBudgetUsd` 1.00, `maxTurns` 100. 한도로 멈추면 state blocked + exitReason(`budget` · `turns`). API 오류로 끝나면 failed. 모델이 tool_use 없이 끝나면 done.
7. `run_command` 환경: `UK_SESSION_ID=<sessionId>` · `UK_EXECUTOR=claude-peer` 를 넣고 `CLAUDE_CODE_SESSION_ID` 를 지운다. 카드 프로세스 자신의 환경에서도 `CLAUDE_CODE_SESSION_ID` 를 지운다.
8. 인증은 지금의 `loadConfig` 순서 그대로다. 키가 없으면 detached 로 띄우기 전에 종료 코드 2 로 실패한다.

메시지 주고받기(`uk inbox` 읽기 · outbox 전달)는 다음 카드가 한다.

## 범위

`bin/claude-peer.mjs` · 새 모듈(예: `src/card.mjs`) · `src/agent.mjs` · `src/tools.mjs` · `src/config.mjs` · `README.md`.

## 끝난 판정 (실제 실행)

1. 임시 git 저장소를 cwd 로 `card --name k999 --model haiku --prompt-file <「README.md 를 만들고 한 줄 쓴 뒤 끝내라」>` 를 돌린다. stdout 한 줄 뒤 프로세스가 백그라운드로 돌고, 상태 파일이 working → done 으로 바뀌고, README.md 가 생긴다.
2. 대화 기록 JSONL 을 skill-kanban 의 `lastTurn` 함수로 읽어(`node -e` 로 import) role · cwd · toolPending 이 맞게 나온다.
3. `--max-budget-usd 0.001` 로 돌리면 state blocked, exitReason budget.
4. 긴 작업 중 `stop` 하면 state stopped, pid 가 사라진다. `--resume` 으로 이어 가면 앞 대화가 messages 에 들어 있다(첫 요청 본문을 로컬 캡처 서버 `--base-url` 로 확인).
5. `run_command` 로 `env` 를 부른 결과에 `UK_SESSION_ID` 가 있고 `CLAUDE_CODE_SESSION_ID` 가 없다.
6. `cards --json` 이 위 세션들을 보여준다. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고, 사용자 허용(2026-12-09)에 따라 Bash 의 `git apply` 로 공유 작업 트리에 적용한다. 적용 전 `git apply --check` 가 통과하고 대상 파일이 기준 사본과 같은지 확인한다(다르면 멈추고 `[question]`). 적용 뒤 공유 트리에서 확인과 `npm test` 를 다시 돌린다. worktree 는 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. zero-dependency 를 지킨다(npm 패키지를 더하지 않는다).
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).
