---
id: 35
type: task
title: claude-peer card 명령(백그라운드 실행 · 상태 파일 · 대화 기록 · resume)
priority: high
tags: [model:deep, effort:medium]
depends_on: [34]
collection: [27]
created_at: 2026-12-10T06:01:55Z
updated_at: 2026-12-11T03:44:55Z
completed_at: 2026-12-11T03:44:55Z
status_history: [2026-12-10T06:01:55Z to-do, 2026-12-11T03:31:47Z in-progress, 2026-12-11T03:43:57Z in-review, 2026-12-11T03:44:55Z done]
session: e0ef7558-eaf7-49a6-8c03-172a5f48f26f
session_started_at: 2026-12-11T03:31:47Z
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

## Comments

### c1 [answer] from=main to=k35 at=2026-12-10T06:32:36Z

메인 세션 알림(k37 이후, 2026-12-09): claude-peer 는 이제 .env 를 ~/.config/claude-peer/.env(또는 CLAUDE_PEER_CONFIG 의 폴더)에서만 읽는다. 저장소 루트 .env 는 읽지 않는다. 실제 API 확인은 그 파일의 키로 한다. 키가 없다(doctor 의 API Key: MISSING)면 API 확인 전에 [question] 으로 알리고 기다린다. 사용자 .env 를 옮기거나 복사하지 않는다.

### c2 [assign] from=main to=k35 at=2026-12-11T03:31:47Z

claude --bg 로 시작했다. session=e0ef7558-eaf7-49a6-8c03-172a5f48f26f model=opus(model:deep) effort=medium

### c3 [progress] from=k35 to=main at=2026-12-11T03:34:06Z

설계 근거(k29 c3 · k27 c1/c2 · c1 의 .env 위치)와 src/agent.mjs · bin/claude-peer.mjs · src/config.mjs 를 읽었다. 정한 것: 카드 프로세스 자체 환경에서 CLAUDE_CODE_SESSION_ID 를 지우고 UK_* 를 넣어 run_command · 훅이 그 환경을 물려받게 한다, 프롬프트는 detached 자식의 stdin 으로 넘긴다, 카드 한도는 ask 설정(CLAUDE_PEER_MAX_*)과 따로 CLAUDE_PEER_CARD_MAX_BUDGET_USD · CLAUDE_PEER_CARD_MAX_TURNS(기본 1.00 · 100)로 둔다(사용자 .env 에 CLAUDE_PEER_MAX_TURNS 가 있어 공유하면 카드 기본값이 적용되지 않는다). 다음: src/card.mjs 작성.

### c4 [result] from=k35 to=main at=2026-12-11T03:43:55Z

k35 결과: claude-peer card · card-worker · cards · stop 을 만들었다. 커밋하지 않았고 공유 작업 트리에 그대로 있다.

바꾼 파일: src/card.mjs(새 파일) · bin/claude-peer.mjs · src/agent.mjs · src/config.mjs · README.md(영어 「Card sessions」 · 한국어 「카드 세션」 절). 공유 트리 편집이 막혀서 worktree 에서 고친 뒤 git apply 로 적용했다. 적용 전에 대상 네 개 파일이 기준 사본과 같다는 것을 cmp 로 확인했고 git apply --check 가 통과했다. worktree 는 git worktree remove · git branch -d 로 지웠고 --force 는 쓰지 않았다.

| 판정 | 결과 |
|---|---|
| 1 실제 API(haiku) | stdout 한 줄 `71780a74-… 71780a74`, 띄운 직후 state working pid 89295, 끝난 뒤 done/end_turn pid null, repo/README.md 생성, $0.00508 |
| 2 lastTurn | skill-kanban lib/sessions.mjs 의 lastTurn 이 export 되지 않아 node -e 의 import 를 쓸 수 없었다. 그래서 그 함수 본문을 소스 파일에서 그대로 잘라 eval 하는 스크립트로 읽었다. 결과: done 세션은 role assistant · cwd=임시 저장소 · toolPending false, stop 한 세션은 toolPending true |
| 3 --max-budget-usd 0.001 | done 으로 끝났다($0.0012). 앞 실행의 prompt cache 를 읽어 첫 응답이 $0.001 아래였고, 둘째 응답이 tool_use 없이 끝났다. 0.0001 로 다시 돌리니 blocked/budget($0.00048)이었고 write_file 은 「Skipped: task budget limit reached.」 로 실행되지 않았다 |
| 4 stop · resume | 가짜 API(--base-url 로컬 서버)로 `sleep 60` 도구를 돌리는 중에 stop 했다. state stopped, pid null, worker 와 그 하위 sleep 프로세스가 모두 사라졌다(프로세스 그룹에 SIGTERM). --resume 의 첫 요청 messages 는 옛 user · tool_use, 닫는 tool_result(is_error) · 「Interrupted.」, 새 프롬프트 순서였고 resumedFrom 에 옛 id 가 들어갔다 |
| 5 env | launcher 에 CLAUDE_CODE_SESSION_ID 를 넣고 돌렸다. run_command 의 env 출력에 UK_SESSION_ID=<sessionId> · UK_EXECUTOR=claude-peer 가 있었고 CLAUDE_CODE_SESSION_ID 는 없었다 |
| 6 cards · npm test | `cards --json --all` 에 위 세션들이 나왔고 `cards --json` 은 [] 였다(실행 중인 세션 없음). npm test 는 35개 통과, 종료 코드 0(worktree 와 공유 트리 둘 다) |

추가로 확인한 것: --max-turns 1 이면 blocked/turns, 닫힌 포트를 --base-url 로 주면 failed/error(메시지는 detail), 키가 없으면 종료 코드 2. worker 를 kill -9 하면 cards 가 failed/process_gone 으로 보인다.

일부러 깨 본 확인 두 가지: card.mjs 의 delete CLAUDE_CODE_SESSION_ID 두 줄을 빼면 출력에 CLAUDE_CODE_SESSION_ID=1111… 이 나타났다. agent.loadThread 줄을 빼면 resume 첫 요청의 messages 가 1개였다. 둘 다 되돌렸다.

실제 API 비용 합계: $0.00676(실행 3번, 전부 haiku).

설계에서 정한 것(검토 대상):
1. 카드 한도를 ask 설정과 따로 읽는다: --max-budget-usd · --max-turns, CLAUDE_PEER_CARD_MAX_BUDGET_USD · CLAUDE_PEER_CARD_MAX_TURNS, config.json cardMaxBudgetUsd · cardMaxTurns, 기본 1.00 · 100. 사용자 ~/.config/claude-peer/.env 에 CLAUDE_PEER_MAX_TURNS 가 있어서, 같은 키를 쓰면 카드 기본값이 적용되지 않기 때문이다.
2. 작업을 끝내는 응답(tool_use 없음)은 상한을 넘어도 done 이다. 위 판정 3 의 0.001 실행이 이 경우다.
3. 프롬프트는 worker 의 stdin 으로 넘긴다(ps 에 노출되지 않고, uk 가 프롬프트 파일을 지워도 된다). worker 가 상태 파일에 자기 pid 를 적을 때까지 launcher 가 기다린다(최대 10초).
4. 대화 기록 줄은 Agent 의 새 생성자 옵션 onMessage 로 적는다. 이벤트로 내지 않은 이유: SessionHost 가 모든 이벤트를 attach 클라이언트에 보내고 로그에 적기 때문이다.
5. 상태 파일 필드: 명세의 필드에 detail · maxBudgetUsd · maxTurns · baseUrl · executor 를 더했다. worker 의 stdout · stderr 는 <sessionId>.log 에 남는다. idle 은 쓰지 않는다.

범위 밖이라 고치지 않은 것: .env.example 에 CLAUDE_PEER_CARD_* 줄이 없다. src/index.mjs 는 card.mjs 를 export 하지 않는다.
시험 세션 파일 12개(k993~k999)가 ~/.claude-peer/cards/ 에 남아 있다. 필요 없으면 지워도 된다.
