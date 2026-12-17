---
id: 83
type: task
title: "검토: k80 H4 usage 보고 diff (Claude Code)"
priority: medium
tags: [model:standard, effort:medium]
depends_on: []
collection: [70]
created_at: 2026-12-17T04:39:15Z
updated_at: 2026-12-17T04:44:02Z
completed_at: 2026-12-17T04:44:02Z
status_history: [2026-12-17T04:39:15Z to-do, 2026-12-17T04:39:17Z in-progress, 2026-12-17T04:43:24Z in-review, 2026-12-17T04:44:02Z done]
session: e2b5a69a-a006-4460-9981-5c4588b634fc
session_started_at: 2026-12-17T04:39:17Z
---

## 목표

k80(agy 가 만든 H4 usage 보고)의 diff 를 Claude Code 가 검토한다. 사용자 결정(2026-12-16): agy 와 Claude Code 가 서로의 결과를 검토 카드로 본다. 이 카드는 코드를 고치지 않고 결함을 찾아 실행으로 확인해 보고한다. 고치는 것은 메인 세션이 k80 에 맡긴다.

검토 대상: 브랜치 `worktree-k80-usage-report` 의 커밋 `07c5365`(기반 main `59c4904`). worktree `/Users/uhd/LOCAL/01-01_Projects/claude-peer/.claude/worktrees/k80-usage-report` 는 읽기만 한다. 바꾼 파일: `src/engine-runner.mjs` · `src/index.mjs` · `src/card.mjs` · `bin/claude-peer.mjs` · `docs/executor-contract.md` · `README.md`. k80 카드의 c4 `[result]` 에 설계와 확인 결과가 있다.

## 볼 것

1. **누계의 범위.** `EngineTaskRunner` 하나가 여러 작업 · 여러 thread 를 돌리는 serve · tui 에서 `getUsageSummary()` 가 무엇을 더하는가. card · ask 한 실행의 누계가 다른 실행 · 다른 thread 의 값을 섞지 않는가. k76 의 「예산이 있으면 작업마다 query 를 resume 으로 새로 연다」 분기와 백그라운드 알림 턴에서 같은 result 를 두 번 더하지 않는가.
2. **`cache_hit_ratio` 식.** `cache_read / (input + cache_read + cache_creation)`, 분모 0 이면 `null`. Anthropic 문서의 usage 필드 뜻과 맞는가.
3. **계약.** card 상태 파일 · `cards --json` 의 기존 키 · 값 · 차례와 종료 코드가 그대로인가. uk 의 검사(`/Users/uhd/LOCAL/01-01_Projects/skill-kanban/plugins/uhd-kanban/skills/uhd-kanban/lib/executors/contract.mjs` 의 `entryProblems`)가 더한 `usage` 키로 실패하지 않는가. 옛 상태 파일(`usage` 없음)을 읽을 때의 값.
4. **출력.** `ask` 의 사람이 읽는 출력 · `--json` · stderr 요약 줄. 바꾸면 안 되는 출력이 바뀌지 않았는가.
5. **문서.** `docs/executor-contract.md` · README 가 코드와 같은가.
6. 그 밖에 diff 에서 보이는 결함(오류 처리 · 경계값 · 죽은 코드).

## 확인 방법

결함이라고 볼 때마다 실제 실행으로 재현한다(임시 HOME 은 `/Users` 밖, 모의 API, 스크립트는 job tmp). `test/card-between-turns.test.mjs` 의 SSE 모의 API 를 참고한다. 재현하지 못한 것은 「재현 못 함」으로 따로 적는다. 실제 API 는 쓰지 않는다.

## 하지 않을 것

- 코드 · 문서를 고치거나 커밋하지 않는다. k80 의 worktree 에 파일을 만들지 않는다(`node_modules` 링크가 필요하면 job tmp 에 worktree 를 따로 `git worktree add --detach` 로 만들고 끝나면 `git worktree remove` 로 지운다).
- uk(skill-kanban) · peer-bridge 저장소를 고치지 않는다.
- 사용자 broker 와 실제 `~/.claude-peer` · `.env` · `~/.claude.json` · memory 폴더를 대상으로 하지 않는다.

## 끝난 판정

`[result]` 에 결함마다: 심각도(합치면 안 됨 · 합친 뒤 고쳐도 됨 · 사소함) · `file:line` · 재현 명령과 출력 핵심 줄 · 고칠 방향. 결함이 없으면 「없음」과 본 범위. 「볼 것」 여섯 가지마다 판정 한 줄.

## 참고

k80, k76(오래 사는 query · 백그라운드 알림 턴), k77(`docs/executor-contract.md`), milestone k70.

## Comments

### c1 [assign] from=main to=k83 at=2026-12-17T04:39:17Z

claude --bg 로 시작했다. session=e2b5a69a-a006-4460-9981-5c4588b634fc model=sonnet(model:standard) effort=medium

### c2 [result] from=k83 to=main at=2026-12-17T04:43:23Z

k83 검토(k80 07c5365, 기반 59c4904). 결함 1건(합치기 전 고칠 것), 사소 2건. 모의 API(임시 HOME /tmp/k83h-*, 포트 18931)로 base 와 07c5365 를 각각 실행해 대조했다.

[결함 1] 합치면 안 됨: `ask --json` 의 기존 `usage` 키를 바꿨다. bin/claude-peer.mjs:509 가 `...res` 의 usage 를 `engine.getUsageSummary()` 로 덮는다.
- 재현: `claude-peer ask --base-url <mock> --json hi`. base 의 usage = {turns:1,input_tokens:10,output_tokens:7,cache_creation_input_tokens:5,cache_read_input_tokens:100}. 07c5365 의 usage = {input_tokens,output_tokens,cache_read_input_tokens,cache_creation_input_tokens,cache_hit_ratio}. `turns` 가 없어지고 키 차례가 바뀌고, 값의 범위가 그 턴에서 실행 전체 누계로 바뀐다.
- docs/executor-contract.md 5절 「다른 키 · 값은 그대로다」 와 어긋난다.
- 고칠 방향: `usage` 는 기존 모양(turns 포함, 그 턴)을 두고 누계는 새 키(예: `usage_total`)로 내거나, 계약을 `usage` 교체로 고쳐 쓰고 `turns` 를 누계에 포함(summarizeUsage 가 turns 를 더해 내도록)한다. 앞쪽을 권한다. background[] 안의 usage 는 기존 모양 그대로라 어느 쪽이든 일관된다.

[사소 2] src/engine-runner.mjs 의 ask stderr 요약 줄 `cache=` 는 res.usage(그 턴 하나)로 계산하고 `--json` 은 누계다. 백그라운드 턴이 있으면 두 값이 달라진다. 문서 5절은 둘 다 「cache_hit_ratio」로만 적는다. 문서에 범위를 적거나 stderr 도 누계로 맞춘다.
[사소 3] 옛 상태 파일(usage 없음)은 0 · null 로 나와 「0 토큰 사용」과 구별되지 않는다(재현: 상태 파일에서 usage 키 삭제 후 `cards --json`). 계약상 키가 있어야 해서 null 허용은 skill-kanban 검사 변경이 필요하므로 합친 뒤 판단해도 된다.

판정(볼 것 여섯 가지):
1 누계 범위: 통과. 누계는 runner 한 개의 필드(this.usage)라 serve · tui 에서는 모든 thread 를 더하지만 getUsageSummary 호출처는 ask · card 뿐이고 둘 다 실행마다 runner 하나, thread 하나다. 섞임 없음. result 마다 _turnResult 한 번(engine-runner.mjs:895 onResult, :1048 은 out.task 가 없을 때만). between-turns 3턴 재현: usage 30/21/300/15, costUsd 3배와 일치, 이중 가산 없음. 백그라운드 알림 턴은 모의 API 로 만들지 못해 코드 읽기로만 확인(재현 못 함).
2 cache_hit_ratio 식: 통과. Anthropic usage 정의(input_tokens 는 마지막 캐시 breakpoint 뒤 입력만)에 맞다. 10/100/5 → 0.8696 확인.
3 계약: card 상태 파일 · cards --json 은 기존 21개 키 · 값 · 차례 유지, 끝에 usage 추가(재현 확인). uk 의 entryProblems 는 fieldChecks 에 적힌 키만 검사하므로 추가 키로 실패하지 않는다(contract.mjs:32-56 읽음). 옛 상태 파일 → 0 · null(사소 3). 종료 코드 변화 없음. 단 ask --json 은 [결함 1].
4 출력: ask 사람이 읽는 출력 stdout 은 그대로, stderr 줄 끝에 cache= 추가(문서화됨). --json 은 [결함 1].
5 문서: 결함 1 의 문장 한 곳 외에는 코드와 같다(cards 21개 필드 수 확인).
6 그 밖: 죽은 코드 없음. 비용이 든 뒤 result 없이 끝난 query(중단 · 오류)의 토큰은 누계에 안 들어가며 costUsd 와 같은 한계다(재현 안 함).
정리: job tmp 의 detach worktree 2개와 모의 서버를 지웠다. 코드 · 문서 · 다른 저장소는 건드리지 않았다.
