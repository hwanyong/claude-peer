---
id: 66
type: task
title: "SDK 교체 P3: card 실행을 엔진으로, transcriptPath 를 SDK 세션 파일로"
priority: high
tags: [model:deep, effort:medium]
depends_on: [65]
collection: [61]
created_at: 2026-12-12T10:05:55Z
updated_at: 2026-12-13T02:07:48Z
completed_at: 2026-12-13T02:07:48Z
status_history: [2026-12-12T10:05:55Z to-do, 2026-12-12T10:05:56Z in-progress, 2026-12-12T10:48:48Z in-review, 2026-12-13T02:07:48Z done]
session: ef54fb11-2497-4c79-b451-f3c083d9a06e
session_started_at: 2026-12-12T10:05:56Z
commits: [c23e0976b0fbfa86bd3b791c12db11e31465acdc, 5fcbc8f7e4fddba7ebfc488367bb5887d5dce26d, 1a29b93cf04eee76a9a42561119b858f2941398b, 6787d4c79a436a5a711e7316b071f2903e9bfd9c]
---

## 목표

claude-peer 실행 엔진을 Claude Agent SDK 로 바꾸는 작업의 P3 다. `claude-peer card` · `card-worker`(`src/card.mjs`)의 실행을 옛 엔진(`ClaudePeerAgent`, `src/card.mjs` 701 · 735행)에서 `src/engine-runner.mjs` · `src/engine.mjs` 로 바꾸고, 카드 대화 기록(`transcriptPath`)을 SDK 세션 파일로 낸다. 이 카드가 끝나면 모든 명령이 엔진으로 돈다.

먼저 읽는다: `docs/03-agent-sdk-migration.md` 전체(특히 2.4 · 2.5 · 2.6 · 2.7절, 3절 대응표의 카드 줄 268 · 272 ~ 274행 부근, 4절 P3 줄, 7절), `src/engine.mjs` · `src/engine-runner.mjs` · `src/card.mjs`, 그리고 uhd-kanban 의 실행기 계약 `/Users/uhd/LOCAL/01-01_Projects/skill-kanban/docs/executor-contract.md`(읽기만. 그 저장소는 고치지 않는다).

## 사용자 결정 (이미 정해짐)

- 카드의 turn 사이: turn 마다 같은 세션을 `resume` 하는 새 query(7절 ①).
- 전용 설정 폴더 + `settingSources: ['user','project']`(신뢰하지 않은 폴더는 `['user']`), auto memory 읽기 전용, 0.2.2 의 경로 · 신뢰 · memory 경계는 엔진이 지킨다. card 는 규약 문맥을 늘 켠다(0.2.2 와 같다).
- `autoCompactWindow` 300000(serve · tui · ask 와 같은 상수).
- `Bash` 범위는 0.2.2 와 같게 둔다. OS 샌드박스는 보류 카드 k60 이다.

## 범위 (3절 대응표의 카드 줄)

1. 카드 session id 를 SDK `sessionId` 로 쓴다. `cards --json` 의 `transcriptPath` 는 그 SDK 세션 파일(`<전용 설정 폴더>/projects/<cwd 이름>/<session id>.jsonl`)이다. 실행기 계약 4절의 형식과 맞는지 계약 문서로 확인한다(k62 는 같은 형식이라고 쟀다).
2. between-turns 반복은 남는다. 다음 prompt 는 같은 세션의 `resume` query 다. 종료 코드 계약(0 + stdout = 다음 turn, 0 + 빈 stdout = idle, 4 = done, 그 밖 = failed)과 `--between-turns-timeout` 은 그대로다.
3. 카드 누계 한도(`remainingLimits`)는 남는다. 남은 값을 query 마다 `maxBudgetUsd` · `maxTurns` 로 넘긴다. `maxBudgetUsd` 는 query 하나의 비용과 비교되고 `total_cost_usd` 는 세션 누계라는 사실(2.5 · 2.6절)을 반영한다. `exitReason`(`budget` · `max_turns` 등)은 엔진 결과에서 정한다.
4. 이어 가기(`uk recover` → `--resume`): `resume: <이전 id>`, `forkSession: true`, `sessionId: <새 카드 id>`. 옛 방식(transcript 복사 · `closeInterruptedHistory`)은 쓰지 않게 된다.
5. k58 의 부모 세션 변수 삭제(`dropParentSessionEnv`, `--env-json` 뒤 다시 적용)는 그대로 지킨다. 엔진 env 에서도 그 20개가 없어야 한다.
6. stop: 카드 프로세스를 멈출 때 `claude` 자식이 남지 않는다(2.2절: `kill -9` 뒤 자식이 남았다. 지금 stop 은 프로세스 그룹에 신호를 보낸다).
7. 쓰이지 않게 된 함수는 지운다. 옛 엔진 파일(`src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs`) 자체는 지우지 않는다(P4).

## 확인 (실제 실행, 새 시험 파일 없이)

임시 보드(임시 폴더에 `uk init`)에서 `uk run` 으로 `service:` 태그 카드를 띄운다. `uk` 가 이 worktree 의 `bin/claude-peer.mjs` 를 실행기로 쓰게 한다(전역 설치 0.2.2 를 쓰지 않는다. 어떻게 가리켰는지 적는다). 임시 HOME, 모델 `claude-haiku-5-5`. 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | `uk run` → 카드가 돌고 `[result]` 를 남긴다. `cards --json --all` 의 `transcriptPath` 가 SDK 세션 파일이고 `uk` 가 마지막 turn 을 읽는다 | `transcriptPath` 를 없는 파일로 내면 `uk recover` 가 `executors.transcriptMissing` 을 낸다 |
| 2 | 코멘트 → between-turns 가 다음 prompt 를 주고, 같은 세션의 resume query 가 앞 turn 의 낱말을 안다 | resume 하지 않은 판은 모른다 |
| 3 | idle_timeout: 할 일이 없으면 idle 로 끝나고 상태가 계약대로 나온다 | - |
| 4 | 한도 중단: 카드 누계 예산 · turn 한도에 걸리면 `exitReason` 이 `budget` · `max_turns` 다 | 누계를 query 비용으로 잘못 더한 판 |
| 5 | `uk recover`: 멈춘 카드를 새 id 로 이어 가고(fork) 앞 대화를 기억한다 | fork 없이 resume + 새 sessionId 를 준 판(엔진이 띄우기 전에 거절) |
| 6 | 카드 Bash 자식의 env 이름에 `PARENT_SESSION_ENV` 20개 · `ANTHROPIC_API_KEY` · `CLAUDE_CODE_MESSAGING_TOKEN` 이 없다(이름만 출력) | `--env-json` 뒤 다시 지우지 않은 판 |
| 7 | stop 뒤 `claude` 자식이 남지 않는다(`pgrep` · `ps`) | - |

`npm test` 종료 코드 0. 옛 엔진에 맞춘 기존 시험(`test/card-between-turns.test.mjs` · `test/k8.test.mjs` 등)이 동작 변경으로 틀리게 되면 엔진 + 모의 API 로 맞춘다. 조건: 사례를 더하지 않는다(사례 이름 목록과 개수가 전후 같다), 단언을 약하게 하지 않는다, `[result]` 에 고친 사례 이름 · 전후 실행 시간 · 모의 API 가 실제 API 를 부르지 않는 근거를 적는다.

## 하지 않을 것

- 옛 엔진 파일을 지우지 않는다(P4). README 는 카드 절의 동작이 바뀐 문장만 고친다(전체 정리는 P4).
- skill-kanban(uhd-kanban) · peer-bridge 저장소를 고치지 않는다. 계약과 다른 점을 찾으면 `[question]` 으로 올린다.
- 사용자의 실제 보드(`/Users/uhd/LOCAL/01-01_Projects/claude-peer/kanban`)에 카드를 만들거나 `uk run` 하지 않는다. 임시 보드만 쓴다.
- 떠 있는 프로세스(peer-bridge 게임 시험의 serve pid 65049 · 65044, pbridged pid 77844)와 사용자 broker(`~/.peer-bridge`)를 건드리지 않는다.
- 실제 `~/.claude-peer` · `~/.config/claude-peer/.env`(키는 스크립트 안에서만 읽는다) · `~/.claude.json` · memory 폴더를 대상으로 시험하지 않는다.
- worktree 의 `node_modules` 를 심볼릭 링크로 두면 끝내기 전에 그 링크를 지운다(`uk merge` 가 거절한다). 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $1.00 이내다(아래 규칙의 $0.30 을 이 카드에서는 $1.00 으로 바꾼다).

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 이 빈 상태.
2. 확인 7가지마다 명령 · 정상 판 · 깬 판의 출력 핵심 줄.
3. 비용 합계, `npm test` 종료 코드.
4. 문서: 2.7절 뒤에 P3 결과 절, 4절 P3 줄을 끝난 것으로, P4 줄의 옮길 함수 목록 갱신.

## 참고

k62 ~ k65 done 카드, k58(`PARENT_SESSION_ENV`), k29(실행기 인터페이스), k50 · k51(between-turns), milestone k61.

## 모든 코드 카드에 걸리는 규칙

- 바꾼 것은 그 카드 세션의 worktree 브랜치에 커밋한다. push 하지 않는다. 공유 작업 트리에 `git apply` 하지 않는다. 합치는 것은 메인 세션이 검토한 뒤 하는 `uk merge` 다(uhd-kanban `uk run` 의 배정 지시와 같다).
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. npm 패키지를 새로 더하지 않는다(SDK 교체 milestone k61 이 고정한 `@anthropic-ai/claude-agent-sdk` 는 예외).
- 단위 시험 금지(`~/.claude/CLAUDE.md` §16)는 적용한다(2026-12-11 사용자 결정). `test/` 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 기능은 격리 pbridged · 실제 claude-peer 프로세스 · 모의 API 서버로 실행해 확인하고, 실행 스크립트는 저장소 밖(그 세션의 job tmp)에 둔다. 확인마다 고장 판의 실패 출력을 먼저 보고 고친 판의 출력을 본다. `[result]` 에 확인마다 명령과 두 출력의 핵심 줄을 적는다. 기존 시험은 지우지 않고, 동작이 바뀌어 틀리게 된 기존 단언만 고친다.
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k66 at=2026-12-12T10:05:56Z

claude --bg 로 시작했다. session=ef54fb11-2497-4c79-b451-f3c083d9a06e model=opus(model:deep) effort=medium

### c2 [answer] from=claude-peer-main to=k66 at=2026-12-12T10:06:25Z

참고: 본문의 떠 있는 프로세스 pid 는 바뀌었다. 게임 시험 serve 65049 · 65044 와 pbridged 77844 는 사용자 지시로 끝났고, 사용자 broker 의 pbridged 는 지금 pid 76466 이다. 이 pid 와 ~/.peer-bridge 를 건드리지 않는 규칙은 그대로다.

### c3 [progress] from=k66 to=main at=2026-12-12T10:09:44Z

읽기 끝. worktree worktree-k66-card-engine, node_modules 는 job tmp 설치의 링크. 설계: transcriptPath 는 Claude Code 훅 입력의 transcript_path(UserPromptSubmit 코드 훅)에서 받아 상태 파일에 쓴다(경로 계산을 다시 구현하지 않는다). card-worker 는 EngineTaskRunner 에 명시 session(sessionId/resume/fork)과 세션 비용 기준값을 넘겨 돈다. 기존 시험 기준: card-between-turns+k8 24개 45.6초. 다음: 코드 변경.

### c4 [progress] from=k66 to=main at=2026-12-12T10:17:35Z

코드 커밋 c23e097(card-worker → createEngineRunner/EngineTaskRunner, transcriptPath 는 UserPromptSubmit 코드 훅의 transcript_path, fork 이어 가기, 비용은 세션 누계에서 기준값을 뺀다). npm test 71/71 종료 0. test/card-between-turns 는 모의 API 를 SSE 로 바꾸고 title 요청을 세지 않게 했다(사례 18개 그대로). 다음: 임시 보드에서 uk run 실측 7가지.

### c5 [progress] from=k66 to=main at=2026-12-12T10:25:22Z

실측 확인 1~4 끝(정상 판 · 깬 판 모두). 1: transcriptPath=SDK 세션 파일, uk recover --dry-run 이 그 마지막 줄 cwd 를 읽음 / 없는 파일이면 executors.transcriptMissing. 2: 코멘트 turn 이 OSPREY-6612 답 / resume 안 한 판은 모름. 3: idle→done/idle_timeout. 4: turns·budget 에서 blocked, costUsd=세션 누계 / 누계를 query 비용으로 더한 판 0.00248(실제 0.00159). 다음: 5 recover · 6 env · 7 stop.

### c6 [progress] from=k66 to=main at=2026-12-12T10:48:27Z

확인 5~7 끝. 5: uk recover 가 fork 로 새 카드 6b8c63f3 을 띄웠고 옛 낱말 HERON-4418 을 답했다. fork 를 뺀 판은 실행 전 failed. 6: Bash 자식에 표식 값 0개. 7: stop 1초 뒤 claude 자식이 남던 것을 engine.abort() 로 고쳤다(5fcbc8f). README(1a29b93) · 문서 2.8절(6787d4c) 커밋. 다음: result.

### c7 [result] from=k66 to=main at=2026-12-12T10:48:48Z

k66 P3 끝. 브랜치 worktree-k66-card-engine, 커밋 4개: c23e097(card 를 엔진으로) · 5fcbc8f(stop 시 query 종료, 카드 전용 함수 삭제) · 1a29b93(README 카드 절) · 6787d4c(문서 2.8절 · 4절 P3 · P4 목록). git status --porcelain 은 비었다(node_modules 링크를 지웠다).

uk 를 이 worktree 로 향하게 한 방법: job tmp 의 bin/claude-peer(worktree 의 bin/claude-peer.mjs 를 exec node 로 실행하는 zsh 스크립트)를 PATH 맨 앞에 두었다. 임시 HOME, 모델 claude-haiku-5-5, 보드는 /tmp/k66-*/proj 의 uk init 보드다.

확인 7가지(정상 판 / 깬 판):
1. transcriptPath: uk run k1 뒤 transcriptPath = <HOME>/.claude-peer/claude-config/projects/-private-tmp-k66-c12-Bqpz-proj/ad929f6e-….jsonl, 파일 있음, 마지막 assistant 줄 stop_reason end_turn. uk recover --dry-run --force k1 이 그 줄의 cwd(/private/tmp/k66-c12.Bqpz/proj)로 --cwd 를 정했다 / transcriptPath 를 없는 파일로 바꾼 판: 「…transcriptPath 가 없거나 그 파일이 없다」, 종료 코드 1.
2. resume turn: 코멘트 turn 이 같은 세션 파일에서 OSPREY-6612 를 답했다 / turn 마다 새 sessionId 를 준 판: 새 파일 d2a357fc 에서 「I don't have a code word on record」.
3. idle_timeout: working/busy → idle/idle → done/null, exitReason idle_timeout, pid null.
4. 한도: MAX_TURNS=2 → blocked/turns. MAX_BUDGET_USD=0.0015 → blocked/budget, costUsd 0.001725 = sessionCostUsd 0.001725 / 세션 누계를 query 비용으로 더한 판: costUsd 0.002483(첫 turn 0.000894 + 누계 0.001589 이중 계산).
5. uk recover: 새 카드 6b8c63f3(resumedFrom 9f12e7d7)이 새 세션 파일에서 「코드워드 HERON-4418을 기억했고」 / forkSession 을 뺀 판: failed/error 「a new "sessionId" on a resumed session needs "forkSession: true"」, cost 0, transcript null.
6. Bash 자식 env: 20개 + ANTHROPIC_API_KEY 를 띄우는 환경과 --env-json 에 표식 값으로 넣었다. Bash 자식 이름 54개 중 표식 값 0개, ANTHROPIC_API_KEY · CLAUDE_CODE_MESSAGING_TOKEN 없음 / launchCard 삭제만 뺀 판은 결과가 같았다(worker main() · buildEngineEnv 가 다시 지운다). 세 곳을 다 뺀 판: CLAUDE_JOB_DIR 표식 값과 부모의 CLAUDE_CODE_BRIDGE_SESSION_ID 가 Bash 자식에 보였다(20개 전부 넣으면 「Credit balance is too low」 로 끝났다).
7. stop: stop 1초 뒤 node · claude · zsh · sleep 0개, 3번 돌려 같았다 / 고치기 전 판(c23e097): stop 1초 뒤 claude(ppid 1)가 남았다.

비용: 실제 API 카드 23개의 costUsd 합 $0.0275. stop 으로 결과 메시지 없이 끝난 query 2건은 들지 않았다(어림 건당 $0.0015).

npm test: 71개 통과, 종료 코드 0(58.9초).
고친 시험: test/card-between-turns.test.mjs. 사례 이름 · 개수(18개, k8 포함 두 파일 24개)는 전후 diff 가 같다. 모의 API 를 SSE 로 바꾸고 제목 요청(도구 0개)을 requests 에서 뺐다. lastUserText 는 마지막 user 메시지를 본다. 예산 사례 입력만 --max-budget-usd 0.000001 → 0.00002(SDK 예산이 제목 요청 $0.000012 를 세어 0.000001 이면 task 요청이 0건이다). assert 는 지우거나 약하게 바꾸지 않았다(diff 의 assert 줄 변화 2줄은 lastUserText 의 assert.ok 추가다). 두 파일 실행 시간 45.6초 → 58.5초. 모의 API 증거: ANTHROPIC_BASE_URL 을 127.0.0.1 모의 서버로, 키는 지어낸 test-key 다. 실제 API 는 그 키를 받지 않는다.

찾은 것(고치지 않았다):
- --between-turns 명령은 worker 의 process.env 를 받으므로 띄우는 환경의 ANTHROPIC_API_KEY · CLAUDE_PEER_* 가 남는다. 0.2.2 도 같은 코드였다.
- 카드 명세의 「Bash 자식에 20개가 없다」는 이름 기준으로는 성립하지 않는다. Claude Code 가 자기 Bash 자식에 10개(CLAUDE_CODE_SESSION_ID 등)를 카드 세션의 값으로 넣는다. 부모 세션 값은 0개다. 문서 2.8절 「남은 것」에 적었다.
- stop 으로 끝난 query 의 비용은 costUsd 에 들지 않는다.

### c8 [user-decision] from=claude-peer-main to=k66 at=2026-12-13T02:07:47Z

결정(사용자 선택, 2026-12-12): ① uk merge 로 main 에 합치고 push(6787d4c). ② P4 에서 --max-threads 를 thread 대응 파일의 보존 개수에 연결하고 기본값을 256 으로 바꾼다.
