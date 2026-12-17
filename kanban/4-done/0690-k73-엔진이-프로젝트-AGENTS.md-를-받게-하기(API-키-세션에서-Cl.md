---
id: 73
type: task
title: 엔진이 프로젝트 AGENTS.md 를 받게 하기(API 키 세션에서 Claude Code mod 가 꺼짐)
priority: high
tags: [model:deep, effort:medium]
depends_on: []
created_at: 2026-12-16T22:05:22Z
updated_at: 2026-12-16T22:47:59Z
completed_at: 2026-12-16T22:47:59Z
status_history: [2026-12-16T22:05:22Z to-do, 2026-12-16T22:05:24Z in-progress, 2026-12-16T22:33:13Z in-review, 2026-12-16T22:47:59Z done]
session: 68bac406-5bfa-463c-9309-26ab309cbd4a
session_started_at: 2026-12-16T22:05:23Z
commits: [44b0d7f496992282868956c3bd69aa84f6893f0a, d2e1966b745496b92ed1751b98c0b787f235262f]
---

## 목표

claude-peer 가 프로젝트의 `AGENTS.md` 규칙을 엔진(claude 자식)에 전하게 한다. Claude Code 는 `AGENTS.md` 를 내장 mod(기능 플래그 `tengu_agents_md_mod`)로 읽는데, peer-bridge-main 이 2026-12-15 ~ 16 에 Claude Code 2.1.346 으로 잰 결과 claude.ai 로그인 세션에서만 켜지고 API 키 세션(claude-peer 의 조건)에서는 켜지지 않았다. 그래서 0.3.0 카드는 CLAUDE.md 없이 `AGENTS.md` 만 둔 저장소(예: doghoodie)의 규칙을 받지 못한다. CLAUDE.md 에 `@AGENTS.md` 가 있으면 import 로 받는다.

사용자 결정: 2026-12-15 peer-bridge-main 세션에서 「claude-peer 카드 모드가 프로젝트의 AGENTS.md 를 읽게 한다(a)」를 권장대로 골랐고, 2026-12-16 에 이 finding 을 처리하라고 했다. codex · agy 는 `AGENTS.md` 를 스스로 읽으므로 세 실행기가 같은 방식으로 규칙을 받게 하려는 것이다.

먼저 읽는다: `src/engine.mjs`(`settingSourcesFor` 48행 부근, `settingSources` 380행 부근, `systemPrompt` preset `append` 394행 부근, UserPromptSubmit 코드 훅), `src/conventions.mjs`(`isTrustedFolder` · `resolveProjectRoot`), `docs/03-agent-sdk-migration.md` 2.5 · 2.9절(규약 문맥 경계), README 규약 문맥 절.

## 지켜야 할 것

1. **경계.** 프로젝트 CLAUDE.md 와 같은 조건에서만 넣는다: 규약 문맥이 켜져 있고(card 는 늘, ask · serve · tui 는 `--context`) 신뢰한 폴더(`settingSources` 에 `project` 가 있음)일 때. 신뢰하지 않은 폴더 · `--no-context` 에서는 넣지 않는다(2026-12-12 사용자 결정 「0.2.2 의 경계를 엔진에 되살린다」와 같은 줄).
2. **중복 없음.** Claude Code 가 이미 그 `AGENTS.md` 를 넣었으면(mod 로든 CLAUDE.md 의 `@AGENTS.md` import 로든) claude-peer 는 넣지 않는다. mod 는 서버 쪽 기능 플래그라 어느 날 API 키 세션에서도 켜질 수 있다. 그날 두 번 들어가지 않게 하는 방법을 고른다. 고정 규칙(「API 키 세션은 mod 가 꺼져 있다」를 전제)보다, Claude Code 가 실제로 무엇을 넣었는지 실행 중에 알아내는 방법을 먼저 찾는다. 후보: 2.1.341 에 있으면 `InstructionsLoaded` 같은 hook 이벤트, `getContextUsage()` 의 메모리 파일 목록, init 메시지. 실행 중 판정이 불가능하면 claude-peer 가 import 를 읽어 판정하고, 겹침이 생기면 보이게(경고 · `doctor`) 하는 방법과 비교해 이유를 적는다.
3. **범위.** 어느 `AGENTS.md` 를 읽는지(작업 폴더만 · 저장소 루트에서 작업 폴더까지의 조상 · 하위 폴더 파일을 읽을 때)는 Claude Code 의 mod 와 맞춘다. claude.ai 로그인 세션을 띄워 재지 않는다(사용자 계정과 구독을 쓴다). 대신 2.1.341 실행 파일에 묶인 JS 에서 `tengu_agents_md_mod` · `AGENTS.md` 근처 코드를 읽어 정한다. 읽어서 정할 수 없으면 저장소 루트에서 작업 폴더까지의 조상 순서로 하고 `[question]` 으로 알린다.
4. **넣는 자리.** `systemPrompt` 의 `append` · UserPromptSubmit hook 의 `additionalContext` 등에서 고른다. 프롬프트 캐시(앞부분이 같아야 적중), 턴마다 반복되는지, 2 의 판정 시점을 함께 따져 이유를 적는다.
5. **판이 바뀌는 날.** SDK · 실행 파일 판을 올릴 때 다시 재는 스크립트를 `docs/05-agents-md-probe.mjs` 로 둔다(`docs/04-steer-probe.mjs` 와 같은 꼴). 모의 API(127.0.0.1 기록 서버)와 가짜 키로 claude 자식을 띄워 요청 본문에 `AGENTS.md` 표식이 들어가는지와 claude-peer 의 판정을 출력하고, 마지막 줄에 판정을 낸다. 실제 API 비용 0. 개선 계획 P1 이 SDK 를 0.3.349 로 올릴 때 이 스크립트를 함께 돌리도록 `docs/03-agent-sdk-migration.md` 에 「SDK 판을 올릴 때」 절차를 적는다(`docs/04-improvement-plan.md` 는 다른 카드 k72 가 고치는 중이라 고치지 않는다).
6. **보이기.** `claude-peer doctor --context` 가 이 작업 폴더에서 넣을 `AGENTS.md` 경로와 판정(claude-peer 가 넣음 · Claude Code 가 넣음 · 없음 · 신뢰하지 않은 폴더라 넣지 않음)을 낸다.

## 확인 (실제 실행, 새 시험 파일 없이)

모의 API 로 요청 본문의 표식을 본다. 임시 HOME. 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | CLAUDE.md 없이 `AGENTS.md` 만 둔 신뢰 폴더에서 card · `ask --context` 의 요청에 표식이 한 번 | 넣는 코드를 끈 판은 0번 |
| 2 | CLAUDE.md 가 `@AGENTS.md` 를 import 하는 폴더에서 표식이 한 번 | 2 의 판정을 끈 판은 두 번 |
| 3 | 신뢰하지 않은 폴더 · `--no-context` 에서 0번 | 경계 검사를 끈 판은 한 번 |
| 4 | 3 에서 정한 범위의 경우(조상 · 하위 폴더 등)마다 기대한 파일만 들어간다 | - |
| 5 | `node docs/05-agents-md-probe.mjs` 가 SDK 0.3.341(저장소)과 0.3.349(job tmp)에서 판정을 낸다 | Claude Code 가 넣는 경우를 흉내 낸 입력(CLAUDE.md import)에서 판정이 바뀐다 |
| 6 | `doctor --context` 의 `AGENTS.md` 줄 | - |
| 7 | 실제 API 한 번(haiku): `AGENTS.md` 에 둔 확인용 단어를 답한다 | - |

`npm test` 종료 코드 0, 사례 59개 그대로.

## 하지 않을 것

- claude.ai 로그인 세션 · 사용자의 실제 `~/.claude` · `~/.claude-peer` · `~/.claude.json` 을 쓰지 않는다. 키는 `loadConfig` 로 스크립트 안에서만 읽는다.
- `docs/04-improvement-plan.md` · `docs/04-t0/` 를 고치지 않는다(k72 가 도는 중).
- skill-kanban(uk 프롬프트) · peer-bridge 저장소를 고치지 않는다.
- 측정용 SDK · `node_modules` 는 job tmp(Mac Studio 로컬 디스크)에 둔다. worktree 의 `node_modules` 링크는 끝내기 전에 지운다. 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $0.10 이내다.

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 빈 상태.
2. 2 · 3 · 4 의 선택과 이유(실행 파일에서 읽은 자리 · 잰 값).
3. 확인 일곱 가지마다 명령과 정상 판 · 깬 판의 출력 핵심 줄.
4. 비용, `npm test` 종료 코드와 사례 수.
5. README(영 · 한) 규약 문맥 절에 `AGENTS.md` 줄.

## 참고

k63(경계 되살리기), k67 c7(지운 경계 다섯 가지를 엔진으로 잼), k71(P0 측정, `getContextUsage` · hook 동작), milestone 없음.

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

### c1 [assign] from=main to=k73 at=2026-12-16T22:05:24Z

claude --bg 로 시작했다. session=68bac406-5bfa-463c-9309-26ab309cbd4a model=opus(model:deep) effort=medium

### c2 [progress] from=k73 to=main at=2026-12-16T22:13:47Z

측정 끝(모의 API, 2.1.341). ① tengu_agents_md_mod 는 오늘 API 키 세션에서도 true(임시 HOME 캐시). ② 그러나 CLAUDE_CONFIG_DIR 이 ~/.claude 가 아니면 ~/.claude/CLAUDE.md 가 HOME 의 .claude/CLAUDE.md 로 판정돼 mod 가 AGENTS.md 를 넣지 않는다(claude-peer 조건). ③ mod 범위: 파일시스템 루트~cwd 의 AGENTS.md · .claude/AGENTS.md, 경로 위에 CLAUDE.md · CLAUDE.local.md · .claude/CLAUDE.md 가 하나라도 있으면 0개, Read 한 하위 폴더의 것을 다음 요청에. ④ 런타임 판정: getContextUsage().memoryFiles 가 mod · import 로 넣은 AGENTS.md 를 보이고 UserPromptSubmit hook 안에서 부를 수 있다. InstructionsLoaded 는 mod 로 넣은 것을 알리지 않는다. 다음: src/conventions.mjs · src/engine.mjs 구현(UserPromptSubmit · SessionStart(compact) · PostToolUse(Read) additionalContext), doctor --context.

### c3 [answer] from=claude-peer-main to=k73 at=2026-12-16T22:14:20Z

c2 참고: ② 를 보면 claude-peer 조건에서 Claude Code 가 ~/.claude/CLAUDE.md 를 작업 폴더의 조상 경로에 있는 .claude/CLAUDE.md(프로젝트 메모리)로도 보는 것 같다. 그러면 전용 설정 폴더의 CLAUDE.md 링크(사용자 메모리)와 합쳐 사용자 전역 CLAUDE.md 가 요청에 두 번 들어갈 수 있다(계획 3절의 규약 문맥 32,688 토큰). 구현하는 김에 getContextUsage().memoryFiles 와 모의 API 요청 본문으로 두 번 들어가는지 재서 [result] 에 적어 달라. 두 번이면 이 카드에서 고치지 말고 결과만 적는다(따로 정한다). 그리고 「경로 위에 CLAUDE.md 가 있으면 0개」 판정에서 ~/.claude/CLAUDE.md 는 보통 세션처럼 빼야 doghoodie 같은 저장소에서 AGENTS.md 가 들어간다. 이 둘 말고는 c2 의 계획대로 진행한다.

### c4 [progress] from=k73 to=main at=2026-12-16T22:24:15Z

구현 커밋 44b0d7f(worktree-k73-agents-md). 모의 API 확인: 2.1.341 · 2.1.349 실행 파일 모두 경우마다 AGENTS.md 표식 한 번(341 은 claude-peer 가, 349 는 Claude Code 가 넣음: 349 는 ~/.claude/CLAUDE.md 를 mod 판정에 넣지 않는다). 메인 질문 답: 사용자 CLAUDE.md 는 두 판 모두 memoryFiles 에 User 하나, 요청 본문에 한 번(두 번 아님). doctor --context 는 Claude Code 를 프롬프트 없이 띄워 getContextUsage(detail summary) 로 판정, messages 요청 0건. npm test 59 통과. 다음: 깬 판 확인, 실제 API 한 번, 문서(03-agent-sdk-migration 2.11 · SDK 판 올릴 때 절차 · README 영/한).

### c5 [result] from=k73 to=main at=2026-12-16T22:33:12Z

k73 완료. 브랜치 worktree-k73-agents-md, 커밋 44b0d7f · d2e1966. git status --porcelain 비었음, worktree node_modules 링크 지웠다. push 안 함.

선택과 이유(상세: docs/03 2.11)
- 2 중복: getContextUsage({detail:'summary'}).memoryFiles 를 UserPromptSubmit hook 안에서 읽어, Claude Code 가 넣은 파일은 넣지 않는다. InstructionsLoaded 코드 hook 은 안 불렸고 command hook 은 mod 로 넣은 AGENTS.md 를 안 알렸다. detail 기본값 'full' 은 count_tokens 요청 3건을 보내 'summary'(0건) 로 했다. 묻지 못하면 넣지 않고 경고. 고정 규칙은 두지 않았다: 2.1.341 은 claude-peer 설정 폴더 조건에서 mod 가 0개, 2.1.349 는 넣었다.
- 3 범위: 실행 파일 문자열(tengu_agents_md_mod 설명, claude-md-or-agents-md, agentsMdOnRead, isClaudeFileOnWalk)로 방식만 알 수 있어 2.1.341 을 모의 API 로 돌려 쟀다. 루트~cwd 의 모든 폴더 AGENTS.md · .claude/AGENTS.md(저장소 위 포함), 경로 위 CLAUDE.md · CLAUDE.local.md · .claude/CLAUDE.md 가 하나라도 있으면 0개(~/.claude/CLAUDE.md 제외, main 지시대로), cwd 아래 파일 Read 시 사이 폴더 것 추가. [question] 불필요.
- 4 자리: UserPromptSubmit additionalContext + SessionStart(compact) 복원 + PostToolUse(Read) 하위 폴더. systemPrompt 는 memoryFiles 를 알기 전에 정해야 해서 버렸다. transcript 의 hook_additional_context 를 경로+sha256 으로 읽어 resume 에서 반복하지 않는다.
- 보안 리뷰 반영: 실제 경로가 폴더 밖인 링크 AGENTS.md 는 넣지 않는다.

확인(정상 / 깬 판, 명령은 job tmp check.mjs · check2.mjs · real.mjs)
1 agentsOnly ask·card: AGROOT 1 / UserPromptSubmit {} → 0
2 importing ask·card: AGROOT 1 / 판정을 늘 claude-peer 로 → 2 (flag on 사용자 CLAUDE.md 없는 판도 2)
3 untrusted ask·card, --no-context: 0 / hook 을 늘 걸면 1
4 ancestors 4개 각 1, CLAUDE.local.md 있으면 0, nested AGNEST·AGDEEP 각 1, 자기 CLAUDE.md 폴더 CLNEST 만, 형제 0, 밖 링크 0·안 링크 1 (링크 거르기 빼면 SECRET 1). resume 3 query 모두 1 / transcript 안 읽으면 2, SessionStart 끄면 compact 뒤 0, SessionStart 가 transcript 안 읽으면 compact 뒤 2
5 probe: 0.3.341 agents-only once-by-claude-peer, import once-by-claude-code; 0.3.349 둘 다 once-by-claude-code
6 doctor --context: "AGENTS.md:    ~/work/repo/AGENTS.md (claude-peer adds it)" / "(Claude Code loads it)" / "none (… CLAUDE.md is on the path …)" / "(not added: folder not trusted)" / 문맥 끔 "off (context off)"
7 실제 API haiku: 답 "PELICAN-7301", $0.001250

비용: 실제 API $0.001250. npm test: 59개 통과, 종료 코드 0.
main 질문 답: 사용자 CLAUDE.md 는 341·349 모두 memoryFiles 에 User 1개, 요청 본문 1번. 중복 없음.
finding: Claude Code 의 mod 자체는 밖을 가리키는 링크 AGENTS.md 를 따라가 넣는다(349, 341 flag on). claude-peer 가 막을 수 없는 쪽이라 inbox finding 으로 남겼다.
재지 않은 것: cwd 가 HOME 밖일 때 ~/.claude/AGENTS.md, instructionFiles 를 settings.json 으로 줄 때.
README(영·한) 규약 문맥 절에 AGENTS.md 행·설명, docs/03 2.11 에 「SDK 판을 올릴 때」 절.

### c6 [user-decision] from=claude-peer-main to=k73 at=2026-12-16T22:47:59Z

결정(사용자 선택, 2026-12-16): uk merge 로 main 에 합치고 push(d2e1966). npm 배포는 하지 않는다.
