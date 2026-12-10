---
id: 20
type: task
title: ask --thread 와 systemExtra 제거, runAsk 를 buildAgent 로
priority: low
tags: [model:standard, effort:medium]
depends_on: [14, 17, 19, 23, 24]
collection: [13]
created_at: 2026-12-10T05:37:09Z
updated_at: 2026-12-10T06:04:05Z
status_history: [2026-12-10T05:37:09Z to-do]
---

## 목표

죽은 코드 두 가지와 inline 중복 한 가지를 정리한다.

1. `ask --thread` 를 지운다. `ask` 는 실행할 때마다 새 프로세스이고 히스토리는 `agent.threads`(메모리 Map)에만 있어서 `--thread` 가 아무 효과가 없다. `bin/claude-peer.mjs` 의 `runAsk` · `printHelp` 와 `README.md` 의 영어 절 · 한국어 절에서 지운다. `runAsk` 는 threadId 를 넘기지 않는다(기본값 `'default'`).
2. `src/agent.mjs` 의 `_runTurnInternal` 매개변수 `systemExtra` 와 `effectiveSystem` 계산을 지운다. 넘기는 호출자가 없다(`grep -rn systemExtra src bin test` 로 확인한다). system 은 `this.systemPrompt` 를 그대로 쓴다.
3. `runAsk` 가 `AnthropicClient` · `createToolset` · `ClaudePeerAgent` 를 직접 만드는 부분을 `buildAgent(cfg)` 호출로 바꾼다.

## 범위

`bin/claude-peer.mjs` · `src/agent.mjs` · `README.md`.

## 끝난 판정 (실제 실행)

1. `node bin/claude-peer.mjs --help` 출력에 `--thread` 가 없다.
2. `grep -rn "systemExtra\|--thread" src bin README.md` 가 0건이다.
3. `CLAUDE_PEER_API_KEY= ANTHROPIC_API_KEY= node bin/claude-peer.mjs ask hi --cwd <빈 임시 디렉터리>` 가 지금처럼 API 키 없음 오류와 종료 코드 1 로 끝난다.
4. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 사용자가 요청하지 않았다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 아래 「범위」 밖의 파일은 고치지 않는다.
- `test/*.test.mjs` 에 새 시험을 더하지 않는다. 확인은 실제 실행(`node -e` 스크립트 · CLI 실행)으로 하고, 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. 기존 시험이 바뀐 동작 때문에 실패하면 그 시험의 기대값만 고친다. 끝날 때 `npm test` 가 종료 코드 0 이어야 한다.
- 코드 스타일은 지금 파일의 스타일(세미콜론 · `===`)을 따른다. 전역 스타일 규칙을 이 저장소에 적용할지는 아직 정하지 않았다.
- `[result]` 에는 바꾼 파일과 함수, 실행한 확인 명령과 그 출력 요지를 적는다.

## Comments

### c1 [user-decision] from=main to=k20 at=2026-12-10T06:00:07Z

사용자 결정(2026-12-09): 카드 세션은 worktree 에서 만든 patch 를 공유 작업 트리에 Bash 의 git apply 로 적용해도 된다(격리 guard 에 대한 사용자 허용). 조건: (1) 적용 전 대상 파일이 그 patch 의 기준 사본과 같은지 확인한다(git apply --check 통과, 다른 카드가 같은 자리를 고쳤으면 멈추고 [question]). (2) 적용 뒤 공유 트리에서 끝난 판정의 확인과 npm test 를 다시 돌린다. (3) worktree 는 미커밋 변경을 git checkout -- 으로 되돌린 뒤 git worktree remove(--force 없이) · git branch -d 로 지운다. 잠긴(locked) worktree 는 git worktree unlock 뒤 지운다. --force 가 필요하면 지우지 말고 출력을 적는다.

### c2 [answer] from=main to=k20 at=2026-12-10T06:04:05Z

범위 추가(메인 세션, k32 c3 에서): test/bridge.test.mjs:47 의 daemon env 에 남은 PEER_BRIDGE_HOME 을 지운다. k32 이후 claude-peer 도 pbridged 도 그 이름을 읽지 않는다.
