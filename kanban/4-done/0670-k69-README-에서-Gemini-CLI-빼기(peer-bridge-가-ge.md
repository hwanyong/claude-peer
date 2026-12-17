---
id: 69
type: task
title: README 에서 Gemini CLI 빼기(peer-bridge 가 gemini runtime 을 뺌)
priority: medium
tags: [model:standard, effort:medium]
depends_on: []
created_at: 2026-12-14T10:11:48Z
updated_at: 2026-12-15T17:49:57Z
completed_at: 2026-12-15T17:49:57Z
status_history: [2026-12-14T10:11:48Z to-do, 2026-12-14T10:11:50Z in-progress, 2026-12-14T10:12:15Z in-review, 2026-12-15T17:49:57Z done]
session: 257e59e9-d1b2-4df8-8922-5109a9cd528d
session_started_at: 2026-12-14T10:11:49Z
commits: [c66a5538d8059de68cae11ff23ed6d50b0b1b5ce]
---

## 목표

README 에서 Gemini CLI 를 뺀다. 2026-12-14 사용자 지시(peer-bridge-main 세션 원문 「gemini cli를 말하는거지? 그럼 빼라고 말했잖아. agy의 gemini 모델을 말한다면 빼면 안되는데 Gemini CLi 프로그램을 말하는거라면 빼라고.」, 이유 「gemini cli 는 이제 공식지원이 안되고 agy로 대체되어서」)에 따라 peer-bridge 가 runtime `gemini` 를 빼고 있다. 그래서 claude-peer README 의 peer-bridge 설명에서 Gemini CLI 를 빼고, 빠져 있던 Google Antigravity(agy)를 넣는다.

## 범위

1. `README.md` 367행(FAQ 의 peer-bridge 설명) 「Claude Code, Codex CLI, Gemini CLI, and claude-peer itself」 를 「Claude Code, Google Antigravity, Codex CLI, and claude-peer itself」 로. 이름은 peer-bridge README(`/Users/uhd/LOCAL/01-01_Projects/peer-bridge/README.md` 13행, 읽기만)의 표기를 따른다.
2. 작업 전에 `git grep -ni gemini` 로 다른 자리를 다시 찾는다(2026-12-14 메인 세션이 찾았을 때 README.md:367 과 `docs/01-plan.md` 6 · 25 · 110행뿐이었고 코드에는 없었다). 한국어 판본(396행 아래)에 같은 문장이 있으면 함께 고친다.

## 하지 않을 것

- `docs/01-plan.md` 는 고치지 않는다. 계획 당시의 기록이다.
- agy 의 Gemini 모델에 관한 문장이 있으면 지우지 않는다(사용자 지시는 Gemini CLI 프로그램만이다).
- 버전을 올리거나 npm publish · push 하지 않는다. skill-kanban · peer-bridge 저장소를 고치지 않는다.
- worktree 의 `node_modules` 를 심볼릭 링크로 두면 끝내기 전에 지운다. 커밋은 파일 이름을 적어 add 한다.

## 끝난 판정

1. worktree 브랜치의 커밋 하나. `git status --porcelain` 이 빈 상태.
2. 고친 뒤 `git grep -ni gemini` 의 출력(남은 줄은 `docs/01-plan.md` 뿐이어야 한다).
3. 실제 API 비용 $0(코드 변경이 없으므로 `npm test` 는 돌리지 않아도 된다).

## 참고

milestone 없음. peer-bridge 쪽 변경은 peer-bridge-main 이 한다.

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

### c1 [assign] from=main to=k69 at=2026-12-14T10:11:50Z

claude --bg 로 시작했다. session=257e59e9-d1b2-4df8-8922-5109a9cd528d model=sonnet(model:standard) effort=medium

### c2 [result] from=k69 to=main at=2026-12-14T10:12:15Z

README.md:367 의 peer-bridge 설명에서 Gemini CLI 를 빼고 Google Antigravity 를 넣었다. 커밋 c66a553 (브랜치 worktree-k69-readme-agy, 1 file 1+ 1-), git status --porcelain 빈 출력. 새 문장: (Claude Code, Google Antigravity, Codex CLI, and claude-peer itself). 한국어 판본에는 AI CLI 를 열거하는 같은 문장이 없어 고치지 않았다. 확인: git grep -ni gemini. 고치기 전 출력에는 README.md:367 이 있었고, 고친 뒤에는 README 줄이 없다. 남은 줄은 docs/01-plan.md 6·25·110행과, git 이 추적하는 kanban/1-to-do 의 k48 카드 19행(peer-bridge 가 gemini·codex·paseo 의 .cmd 를 띄운다는 서술)이다. 카드의 판정 2는 docs/01-plan.md 뿐이라고 적었지만 k48 카드는 범위 밖이라 고치지 않았다. 코드 변경이 없어 npm test 는 돌리지 않았고 API 비용은 $0 다. push 하지 않았다.

### c3 [user-decision] from=claude-peer-main to=k69 at=2026-12-15T17:49:55Z

결정(사용자 선택, 2026-12-15): uk merge 로 main 에 합치고 push(c66a553). npm 재배포는 하지 않는다. k48 카드 19행은 메인 세션이 보드에서 고쳤다.
