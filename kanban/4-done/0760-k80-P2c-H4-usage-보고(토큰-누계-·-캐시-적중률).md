---
id: 80
type: task
title: P2c H4 usage 보고(토큰 누계 · 캐시 적중률)
priority: medium
tags: [service:agy, model:deep]
depends_on: []
collection: [70]
created_at: 2026-12-17T04:24:23Z
updated_at: 2026-12-17T04:48:28Z
completed_at: 2026-12-17T04:48:28Z
status_history: [2026-12-17T04:24:23Z to-do, 2026-12-17T04:24:34Z in-progress, 2026-12-17T04:37:49Z in-review, 2026-12-17T04:43:57Z in-progress, 2026-12-17T04:48:00Z in-review, 2026-12-17T04:48:28Z done]
session: d0f6cc5a-4145-41b2-a03a-3a1fbffe95f9
session_started_at: 2026-12-17T04:43:56Z
session_executor: peer-bridge
session_service: agy
commits: [07c5365f240819698598aac4a6745b887645da7d, d776a3b1a9e78e0394dfe3a88d2a5b9fb63cc08b]
---

## 목표

개선 계획 P2 의 H4(usage 보고)를 넣는다. card 상태 파일 · `cards --json` · `ask --json` 에 토큰 누계와 캐시 적중률을 더해, 카드마다 캐시 적중률을 수로 보게 한다. 사용자 결정(2026-12-16): P2 ~ P5 를 Claude Code 카드와 agy 카드로 나눠 동시에 돌린다. 이 카드는 agy 가 맡는다. 함께 도는 카드: k78(Claude Code, H1 이벤트 스키마 · `ask --output-format stream-json`), k81(Claude Code, 새 TUI). 끝나면 Claude Code 검토 카드가 이 카드의 diff 를 본다.

먼저 읽는다: `docs/04-improvement-plan.md` 6절 H4, 9절 위험 「uk 계약」. `src/engine.mjs` · `src/engine-runner.mjs`(SDK `result` 메시지의 `usage` · `total_cost_usd` 를 받는 곳), `src/card.mjs`(상태 파일 · `costUsd`), `bin/claude-peer.mjs` 의 `cards` · `ask`, `docs/executor-contract.md`. `test/card-between-turns.test.mjs` 의 SSE 모의 API.

## 범위

1. **누계.** SDK `result` 메시지의 `usage` 에서 `input_tokens` · `output_tokens` · `cache_read_input_tokens` · `cache_creation_input_tokens` 를 턴마다 더한다. 한 card · 한 ask 실행 안의 모든 턴(백그라운드 알림 턴 포함, k76)을 더한다. 계산은 한 곳(함수 하나)에 두고 card · ask 가 함께 쓴다.
2. **`cache_hit_ratio`.** `cache_read_input_tokens / (input_tokens + cache_read_input_tokens + cache_creation_input_tokens)` 로 정하고, 분모가 0 이면 `null` 이다. 식과 근거(Anthropic 문서의 usage 필드 뜻)를 `docs/executor-contract.md` 에 적는다.
3. **내는 곳.** card 상태 파일과 `cards --json` 에 `usage` 객체(네 누계 + `cache_hit_ratio`)를 더한다. `ask --json` 에도 같은 객체를 더한다. 있는 키 · 값 · 종료 코드는 바꾸지 않는다(uk 가 읽는 계약이다). 기본 출력(사람이 읽는 요약 줄)에는 `cache=<비율>` 하나만 더한다.
4. **문서.** `docs/executor-contract.md` 와 README 의 `cards --json` · `ask --json` 설명.

## 확인 (실제 실행, 새 시험 파일 없이)

모의 API 만 쓴다(아래 「agy 카드에만 걸리는 것」). 모의 API 가 턴마다 정한 `usage`(예: 첫 턴 input 100 · cache_creation 900, 둘째 턴 input 10 · cache_read 900)를 돌려주게 하고, 낸 값을 손 계산이 아니라 스크립트의 기대값과 비교해 출력한다. 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | 두 턴 card 의 상태 파일 `usage` 가 기대 누계와 같다 | 둘째 턴을 더하지 않는 판 |
| 2 | `cache_hit_ratio` 가 식대로, 분모 0 이면 `null` | - |
| 3 | `cards --json` 의 기존 키 · 값이 바뀌기 전 판(main 59c4904)과 같고 `usage` 만 더해졌다 | - |
| 4 | `ask --json` 의 `usage` 가 card 와 같은 함수 값 | - |
| 5 | 백그라운드 알림 턴(`BASH_DEFAULT_TIMEOUT_MS=3000`)이 있는 ask 에서 그 턴의 usage 도 더해졌다 | - |
| 6 | card 의 종료 코드가 바뀌기 전 판과 같다 | - |

`npm test` 종료 코드 0. 사례 수가 바뀌면 이유를 적는다.

## agy 카드에만 걸리는 것

- **실제 API 를 쓰지 않는다.** `~/.config/claude-peer/.env` 와 그 밖의 API 키 파일을 열거나 읽지 않는다(`cat` · `grep` · `source` 포함). 모든 확인은 모의 API 로 한다. 모의 API 를 쓰는 claude 자식에는 지어낸 키를 준다.
- **임시 폴더는 `$TMPDIR/k80/` 하나다.** 아래 규칙의 「job tmp」는 이 폴더를 뜻한다. 임시 HOME 도 `/Users` 밖이어야 하므로 `$TMPDIR`(`/var/folders/...`) 아래에 만든다. 스크립트 · 설치 · 로그를 저장소 안에 두지 않는다.
- **`node_modules`.** `package.json` · `package-lock.json` 을 `$TMPDIR/k80/install/` 에 복사해 `npm ci` 하고, worktree 에 `node_modules` 심볼릭 링크를 만들어 쓴 뒤 커밋 전에 지운다. SMB(`~/LOCAL`) 위에 `npm install` 하지 않는다.
- **SMB 위에서 깊이 제한 없는 `find` · `grep -r` 를 쓰지 않는다.** 추적 파일은 `git grep` · `git ls-files` 로 찾는다.
- 코멘트는 uk 가 이 프롬프트 끝에 적은 방법(`uk comment`)으로 남긴다. 결정할 것이 생기면 `[question]` 으로 선택지 · 대가 · 권장안을 올리고 기다린다.

## 하지 않을 것

- 이벤트 모듈 · `ask --output-format stream-json`(k78), card 세션 소켓(k79), 새 TUI · 상태 줄의 컨텍스트 사용률(k81)은 하지 않는다. `usage.updated` 이벤트를 새로 만들지 않는다.
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다. `docs/04-improvement-plan.md` · `docs/04-t0/` 를 고치지 않는다.
- npm publish · 버전 올리기 · push 를 하지 않는다.
- 사용자 broker 와 실제 `~/.claude-peer` · `~/.claude.json` · `~/.claude` · memory 폴더를 대상으로 하지 않는다.

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 빈 상태.
2. 누계 함수의 위치, `cache_hit_ratio` 식과 근거.
3. 확인 여섯 가지마다 명령과 정상 판 · 깬 판의 출력 핵심 줄.
4. `npm test` 종료 코드와 사례 수.

## 참고

k76(백그라운드 알림 턴), k77(`finish_reason` · `docs/executor-contract.md`), milestone k70.
## 모든 코드 카드에 걸리는 규칙

- 바꾼 것은 그 카드 세션의 worktree 브랜치에 커밋한다. push 하지 않는다. 공유 작업 트리에 `git apply` 하지 않는다. 합치는 것은 메인 세션이 검토한 뒤 하는 `uk merge` 다(uhd-kanban `uk run` 의 배정 지시와 같다).
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. npm 패키지를 새로 더하지 않는다. 예외 두 가지: SDK 교체 milestone k61 이 고정한 `@anthropic-ai/claude-agent-sdk`, 2026-12-16 사용자 결정(`docs/04-improvement-plan.md` 10절)의 `@earendil-works/pi-tui` 1.10.0(정확한 판 고정, 그 일을 맡은 카드만 더한다).
- 단위 시험 금지(`~/.claude/CLAUDE.md` §16)는 적용한다(2026-12-11 사용자 결정). `test/` 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 기능은 격리 pbridged · 실제 claude-peer 프로세스 · 모의 API 서버로 실행해 확인하고, 실행 스크립트는 저장소 밖(그 세션의 job tmp)에 둔다. 확인마다 고장 판의 실패 출력을 먼저 보고 고친 판의 출력을 본다. `[result]` 에 확인마다 명령과 두 출력의 핵심 줄을 적는다. 기존 시험은 지우지 않고, 동작이 바뀌어 틀리게 된 기존 단언만 고친다.
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k80 at=2026-12-17T04:24:34Z

pbridge card launch 로 시작했다. session=7c3c3988-29df-42cf-81f6-e4d394cfd97a service=agy model=gemini-4-neon-xhigh(model:deep) effort=기본값

### c2 [progress] from=k80 to=main at=2026-12-17T04:25:08Z

worktree 생성 완료: /Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k80-usage-report (브랜치: worktree-k80-usage-report). 다음: 설계 문서와 관련 소스(engine/engine-runner/card/cli) 분석 및 TMPDIR 격리 환경 구성.

### c3 [progress] from=k80 to=main at=2026-12-17T04:32:14Z

설계 분석 · TMPDIR npm ci(baseline npm test 59/59 pass) · SDK 0.3.349 모의 API 실측 완료(result.usage 가 턴별 값이며 백그라운드 알림 턴도 별도 result.usage 로 옴을 확인). 다음: 59c4904 기준선 확보 후 공통 누계 함수(summarizeUsage) 구현 및 card/ask/문서 반영.

### c4 [result] from=k80 to=main at=2026-12-17T04:37:49Z

## 결과 요약 (k80 · P2c H4 usage 보고)

- **worktree / 브랜치 / 커밋**: `/Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k80-usage-report` · `worktree-k80-usage-report` · `07c5365f240819698598aac4a6745b887645da7d` (기반 `59c4904`)
- **`git status --porcelain`**: 빈 상태 (`node_modules` 심볼릭 링크 제거 및 `$TMPDIR/k80/` 정리 완료)
- **변경 파일 (6개)**: `src/engine-runner.mjs`, `src/index.mjs`, `src/card.mjs`, `bin/claude-peer.mjs`, `docs/executor-contract.md`, `README.md`
- **실제 API 비용**: `$0` (모의 API 만 사용, `.env` 및 키 파일 미접근)

## 누계 함수 · `cache_hit_ratio` 식과 근거

- **공통 함수 위치**: `src/engine-runner.mjs` 의 `summarizeUsage(entries)`(및 요약 줄 포맷터 `formatCacheHitRatio(ratio)`), `src/index.mjs` 재export. `EngineTaskRunner._turnResult` 가 모든 SDK `result` 메시지(`--between-turns` 턴 · 백그라운드 알림 턴 포함)를 `summarizeUsage` 로 누적하고, `EngineTaskRunner.getUsageSummary()` 가 같은 함수 값을 반환해 `src/card.mjs`(상태 파일 · `cards --json`)와 `bin/claude-peer.mjs`(`ask --json`)가 함께 사용.
- **`cache_hit_ratio` 식**: `total_input = input_tokens + cache_read_input_tokens + cache_creation_input_tokens`, `total_input > 0 ? cache_read_input_tokens / total_input : null`.
- **근거**: Anthropic Messages API 프롬프트 캐싱 문서 기준 `input_tokens` 는 마지막 캐시 breakpoint 뒤의 캐시되지 않은 입력 토큰만 세고, `cache_creation_input_tokens` 와 `cache_read_input_tokens` 는 각각 캐시 생성/읽기 입력 토큰을 따로 보고하므로 전체 입력 토큰 합은 세 필드의 합이며, 분모가 0 이면 `null` (`docs/executor-contract.md` 5절 기재).
- **요약 줄**: `ask` / 백그라운드 알림 턴 / `card` worker stderr 요약 줄 끝에 `cache=<백분율>%` (분모 0 이면 `cache=-`) 하나만 추가.

## 확인 6가지 (모의 API, 깬 판 FAIL → 수정 판 PASS)

실행 명령: `K80_TMP="$TMPDIR/k80" K80_WT="<worktree>" node "$TMPDIR/k80/verify.mjs"` (사전 기준선: `--capture-baseline`, 개별/깬 판: `--only <번호>`)

1. **두 턴 card 상태 파일 `usage` 누계**
   - 깬 판(둘째 턴 미합산: `this.usage.turns === 0 ? summarizeUsage([usage]) : summarizeUsage([this.usage])`): `CHECK #1 FAIL: state.usage mismatch: got {"input_tokens":100,"output_tokens":20,"cache_read_input_tokens":0,"cache_creation_input_tokens":900,"cache_hit_ratio":0} expected {"input_tokens":110,"output_tokens":50,"cache_read_input_tokens":900,"cache_creation_input_tokens":900,"cache_hit_ratio":0.4712041884816754}`
   - 정상 판: `CHECK #1 PASS: state.usage={"input_tokens":110,"output_tokens":50,"cache_read_input_tokens":900,"cache_creation_input_tokens":900,"cache_hit_ratio":0.4712041884816754} expected={...동일} log=[claude-peer card] 1e4b1ded state=done exitReason=finished cost=$0.003084 cache=47.1%`
2. **`cache_hit_ratio` 식 및 분모 0 → `null`**
   - 수정 전(`59c4904`): `CHECK #2 FAIL: zero denom got={"turns":1,"input_tokens":0,"output_tokens":5,"cache_creation_input_tokens":0,"cache_read_input_tokens":0} exp={"input_tokens":0,"output_tokens":5,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"cache_hit_ratio":null}`
   - 정상 판: `CHECK #2 PASS: zero=null hit=0.7 (exp=0.7) stderr_zero="[claude-peer] turns=1 stop=end_turn cost=$0.000050 finish=finished denials=0 cache=-" stderr_hit="[claude-peer] turns=1 stop=end_turn cost=$0.000920 finish=finished denials=0 cache=70.0%"`
3. **`cards --json` 기존 21키·값(`59c4904`) 동일 + `usage` 만 추가**
   - 수정 전(`59c4904`): `CHECK #3 FAIL: keys changed: got schemaVersion,...,costUsd` (`usage` 누락)
   - 정상 판: `CHECK #3 PASS: keys=22 (baseline=21 + usage); all 21 baseline values identical; old-file usage={"input_tokens":0,"output_tokens":0,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"cache_hit_ratio":null}`
4. **`ask --json` 의 `usage` 가 card 및 공통 함수 값과 동일**
   - 수정 전(`59c4904`): `CHECK #4 FAIL: summarizeUsage must be exported from src/engine-runner.mjs`
   - 정상 판: `CHECK #4 PASS: ask.usage==card.usage==summarizeUsage={"input_tokens":120,"output_tokens":45,"cache_read_input_tokens":600,"cache_creation_input_tokens":280,"cache_hit_ratio":0.6}`
5. **백그라운드 알림 턴(`BASH_DEFAULT_TIMEOUT_MS=3000`) 포함 누계 (`ask --json`)**
   - 수정 전(`59c4904`): `CHECK #5 FAIL: ask bg usage mismatch: got {"turns":2,"input_tokens":110,"output_tokens":50,"cache_creation_input_tokens":900,"cache_read_input_tokens":900} exp {"input_tokens":160,"output_tokens":90,"cache_read_input_tokens":1750,"cache_creation_input_tokens":1000,"cache_hit_ratio":0.6013745704467354}`
   - 정상 판: `CHECK #5 PASS: bg_turns=1 usage={"input_tokens":160,"output_tokens":90,"cache_read_input_tokens":1750,"cache_creation_input_tokens":1000,"cache_hit_ratio":0.6013745704467354} exp={...동일}`
   - (추가 확인 `extra-check.mjs`: 백그라운드 알림 턴 포함 card 상태 파일 `usage` 동일 일치 및 비-json `ask` stderr 요약 줄 `cache=47.1%` · `background ... cache=85.0%` 통과)
6. **card 종료 코드 `59c4904` 대비 동일**
   - 깬 판(`runCardWorker` 정상 종료 반환값을 `2` 로 변경): `CHECK #6 FAIL: exit code worker_done changed: before=0 after=2`
   - 정상 판: `CHECK #6 PASS: launch_ok=0 launch_usage_err=2 worker_done=0 worker_bt_fail=1 worker_max_turns=1`

## `npm test`

- 명령: `npm test` (격리 `$TMPDIR/k80/install/node_modules` 링크로 실행, 새 시험 파일·사례 추가 없음)
- 종료 코드: `0`
- 사례 수: `59 tests / 12 suites / 59 pass / 0 fail` (기준선 `59c4904` 의 `59 pass` 와 동일)

### c5 [answer] from=claude-peer-main to=k80 at=2026-12-17T04:43:56Z

검토 카드 k83(Claude Code)의 c2 결과로 고칠 것 세 가지. 같은 worktree(.claude/worktrees/k80-usage-report)에서 커밋을 하나 더한다.
① [합치면 안 됨] bin/claude-peer.mjs:509 가 ask --json 의 기존 usage 키(그 턴의 값, turns 포함, 키 차례)를 누계로 덮어쓴다. 기존 usage 는 59c4904 와 같은 모양 · 값으로 두고, 실행 전체 누계는 새 키 usage_total(네 누계 + cache_hit_ratio)로 낸다. background[] 안의 usage 도 그대로다. docs/executor-contract.md · README 의 ask --json 설명을 usage_total 로 고친다.
② [사소] stderr 요약 줄의 cache= 는 그 줄의 턴 값이다(본 턴 줄 · 백그라운드 줄 각각). 지금 동작을 두고 문서에 「그 턴」이라고 적는다. 실행 전체의 비율은 --json 의 usage_total.cache_hit_ratio 라고 적는다.
③ [사소] 옛 상태 파일(usage 키 없음)을 읽을 때 cards --json 의 usage 는 0 · null 객체가 아니라 null 로 낸다. README 의 「값이 없으면 null」 규칙과 같고, uk 의 검사(lib/executors/contract.mjs 의 fieldChecks)는 usage 를 보지 않으므로 계약 위반이 아니다.
확인: (a) ask --json 의 usage 가 59c4904 와 키 · 차례 · 값이 같다(base 와 대조 출력), usage_total 은 기대 누계. 깬 판(①을 되돌린 판)에서 usage 가 다른 것을 먼저 보인다. (b) 백그라운드 알림 턴이 있는 ask 의 usage_total 에 그 턴이 들어간다. (c) usage 키를 지운 상태 파일의 cards --json usage 가 null. (d) npm test 종료 코드 0. 끝나면 새 커밋 hash 와 확인 출력 핵심 줄을 [result] 로. 실제 API 와 키 파일은 이번에도 쓰지 않는다.

### c6 [assign] from=main to=k80 at=2026-12-17T04:43:57Z

recover 로 이어 갔다(state done, --force). pbridge card launch --resume 7c3c3988-29df-42cf-81f6-e4d394cfd97a → session=d0f6cc5a-4145-41b2-a03a-3a1fbffe95f9

### c7 [progress] from=k80 to=main at=2026-12-17T04:44:44Z

c5 검토 피드백(① ask --json 기존 usage 유지 + usage_total 분리, ② stderr cache= 그 턴 기준 문서화, ③ 구 상태 파일 cards --json usage: null) 확인. 같은 worktree(/Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k80-usage-report, 브랜치 worktree-k80-usage-report)에서 07c5365 깬 판 실패 출력 확인 후 수정 및 재검증 진행.

### c8 [result] from=k80 to=main at=2026-12-17T04:47:59Z

## 수정 결과 (k80 · 검토 k83 / c5 반영)

- **worktree / 브랜치**: `/Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k80-usage-report` · `worktree-k80-usage-report`
- **커밋**: `d776a3b1a9e78e0394dfe3a88d2a5b9fb63cc08b` (앞 커밋 `07c5365` 위 추가 커밋, 기반 `59c4904`)
- **`git status --porcelain`**: 빈 상태 (`node_modules` 심볼릭 링크 및 `$TMPDIR/k80/` 정리 완료, push 미수행)
- **실제 API 비용**: `$0` (모의 API 만 사용, `.env` 및 키 파일 미접근)

### 반영 내용 (① ~ ③)
1. **`ask --json` 기존 `usage` 유지 + `usage_total` 분리 (`bin/claude-peer.mjs`)**: `res.usage`(그 턴 값, `turns` 포함, 키 차례)와 `background[].usage` 를 `59c4904` 그대로 두고, 실행 전체 누계(네 누계 + `cache_hit_ratio`)를 새 키 `usage_total` 로 출력. `docs/executor-contract.md` · `README.md` · `src/engine-runner.mjs` 주석을 `usage_total` 로 갱신.
2. **stderr 요약 줄 `cache=` 범위 문서화 (`docs/executor-contract.md` · `README.md`)**: `ask` 본 턴 요약 줄과 백그라운드 알림 턴 요약 줄의 `cache=` 는 각각 **그 턴**의 값이며, 실행 전체 비율은 `--json` 의 `usage_total.cache_hit_ratio` 임을 명시(카드 worker 종료 요약 줄은 카드 전체 누계).
3. **옛 상태 파일 `cards --json` `usage: null` (`src/card.mjs`)**: `contractEntry` 에서 `usage` 키가 없는 옛 상태 파일을 읽을 때 `0` · `null` 객체 대신 `null` 반환(`docs/executor-contract.md` · `README.md` 동기화).

### 확인 (모의 API · 깬 판 `07c5365` FAIL → 수정 판 `d776a3b` PASS)

명령: `K80_TMP="$TMPDIR/k80" K80_WT="<worktree>" K80_BASE="$TMPDIR/k80/base-59c4904" node "$TMPDIR/k80/verify-review.mjs"`

- **(a) `ask --json` `usage` 를 `59c4904` 와 키 · 차례 · 값 대조 + `usage_total` 기대 누계**
  - 깬 판(`07c5365`): `CHECK (a) FAIL: usage keys/order mismatch: base=["turns","input_tokens","output_tokens","cache_creation_input_tokens","cache_read_input_tokens"] cur=["input_tokens","output_tokens","cache_read_input_tokens","cache_creation_input_tokens","cache_hit_ratio"]`
  - 수정 판(`d776a3b`): `CHECK (a) PASS: base.usage={"turns":1,"input_tokens":120,"output_tokens":45,"cache_creation_input_tokens":280,"cache_read_input_tokens":600} cur.usage={"turns":1,"input_tokens":120,"output_tokens":45,"cache_creation_input_tokens":280,"cache_read_input_tokens":600} cur.usage_total={"input_tokens":120,"output_tokens":45,"cache_read_input_tokens":600,"cache_creation_input_tokens":280,"cache_hit_ratio":0.6}` (키 · 차례 · 값 완전 일치, `ask.usage_total == card.usage`)
- **(b) 백그라운드 알림 턴(`BASH_DEFAULT_TIMEOUT_MS=3000`) 포함 `usage_total` + 기존 `usage` · `background[0].usage` 유지**
  - 깬 판(`07c5365`): `CHECK (b) FAIL: main usage mismatch: got={"input_tokens":160,...,"cache_hit_ratio":0.6013745704467354} exp={"turns":2,"input_tokens":110,"output_tokens":50,"cache_creation_input_tokens":900,"cache_read_input_tokens":900}`
  - 수정 판(`d776a3b`): `CHECK (b) PASS: main.usage={"turns":2,"input_tokens":110,"output_tokens":50,"cache_creation_input_tokens":900,"cache_read_input_tokens":900} bg0.usage={"turns":1,"input_tokens":50,"output_tokens":40,"cache_creation_input_tokens":100,"cache_read_input_tokens":850} usage_total={"input_tokens":160,"output_tokens":90,"cache_read_input_tokens":1750,"cache_creation_input_tokens":1000,"cache_hit_ratio":0.6013745704467354}`
- **(c) `usage` 키를 지운 상태 파일의 `cards --json` `usage === null`**
  - 깬 판(`07c5365`): `CHECK (c) FAIL: deleted-usage entry.usage must be null, got {"input_tokens":0,"output_tokens":0,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"cache_hit_ratio":null}`
  - 수정 판(`d776a3b`): `CHECK (c) PASS: deleted-usage cards --json usage=null (keys=22)`
- **(d) `npm test`**: 종료 코드 `0`, `59 tests / 12 suites / 59 pass / 0 fail` (기준선 `59c4904` 와 사례 수 동일, 새 시험 파일·사례 없음)

### c9 [decision] from=claude-peer-main to=k80 at=2026-12-17T04:48:27Z

검토 통과(k83 결과 + d776a3b 코드 diff). 07c5365 · d776a3b 를 uk merge 로 합치고 push 했다(2026-12-16 사용자가 준 k70 P2 ~ P5 합치기 권한).
