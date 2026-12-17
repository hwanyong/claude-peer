---
id: 65
type: task
title: "SDK 교체 P2b: tui · ask · attach 입력을 엔진으로, serve 의 --no-context · 401 · compact 300000"
priority: high
tags: [model:deep, effort:medium]
depends_on: [64]
collection: [61]
created_at: 2026-12-12T08:03:33Z
updated_at: 2026-12-12T10:05:11Z
completed_at: 2026-12-12T10:05:11Z
status_history: [2026-12-12T08:03:33Z to-do, 2026-12-12T08:03:36Z in-progress, 2026-12-12T08:36:44Z in-review, 2026-12-12T10:05:11Z done]
session: e021f30a-d3b5-4f9a-9935-c953e0531d37
session_started_at: 2026-12-12T08:03:36Z
commits: [8ed68e1cadc22cb700aa8aa03c505e94c59f5d88, 261929a70e1acc6eb50ff7138dbbdcb90c7bf4a6]
---

## 목표

claude-peer 실행 엔진을 Claude Agent SDK 로 바꾸는 작업의 P2b 다. `serve` 의 peer task 는 P2(k64)에서 엔진으로 옮겼다. 남은 명령인 `tui` · `ask` 와 attach 에서 입력한 prompt 를 `src/engine-runner.mjs`(`EngineTaskRunner`) · `src/engine.mjs` 로 옮기고, P2 가 남긴 serve 의 빈자리 세 가지를 채운다. 이 카드가 끝나면 `card` 를 뺀 모든 명령이 엔진으로 돈다.

먼저 `docs/03-agent-sdk-migration.md` 전체(특히 2.5 · 2.6절, 4절 P2b 줄, 7 · 7.1절)와 `src/engine.mjs` · `src/engine-runner.mjs` 를 읽는다.

## 사용자 결정 (이미 정해짐)

- 엔진 교체(두 엔진을 두지 않는다). 전용 설정 폴더 + `settingSources: ['user','project']`(신뢰하지 않은 폴더는 `['user']`). auto memory 읽기 전용. 0.2.2 의 경로 · 신뢰 · memory 경계는 엔진이 지킨다.
- serve 의 `autoCompactWindow` 는 300000 이다(2026-12-12, k64 c9). tui · ask 에도 같은 값을 쓸지는 이 카드가 재고 정한 뒤 이유를 적는다(사용자 Claude Code 설정도 300000 이다).
- `Bash` 범위는 0.2.2 와 같게 둔다. OS 샌드박스는 보류 카드 k60 이다.

## 범위

1. 문서 4절 P2b 줄: `src/session.mjs` 의 `session.prompt`(attach 에서 입력한 prompt 포함) · `session.snapshot` · `session.configure`, `bin/claude-peer.mjs` 의 `ask`(402행)를 엔진으로 바꾼다. `PeerBridgeWorker` 의 `agent.runTurn` 분기와 serve 가 attach 를 위해 두는 `ClaudePeerAgent` 를 지운다. 그래서 쓰이지 않게 된 함수(`createAgent` 등)는 지운다(카드 `src/card.mjs` 가 쓰는 것은 남긴다).
2. tui 의 로컬 thread 도 thread 대응 파일(P2 의 `ThreadSessionStore`)로 이어 간다. k57 의 reply 연결(peer 의 `kind: reply` 답이 tui 의 물은 thread 에 붙는 것)이 엔진에서도 그대로 되는지 본다.
3. serve 의 `--context` · `--no-context`(`cfg.context`): 0.2.2 에서 `--no-context` 는 규약 문맥(CLAUDE.md · memory · skills · 훅 · git status)을 넣지 않았다. 엔진에서 같은 뜻이 되게 한다(예: `settingSources: []` · `autoMemoryDirectory` 없음 · Skill 도구 없음). tui · ask 도 같은 옵션을 같은 뜻으로.
4. 401(인증 실패): 0.2.2 는 peer 상태를 `error` 로 두었다. 엔진 경로도 같게 한다.
5. `autoCompactWindow` 300000 을 넣는다. 넣는 자리(전용 설정 폴더의 claude-peer 자신의 `settings.json` 또는 SDK `settings` 옵션)를 정하고 이유를 적는다.
6. read-only 목록의 `Skill` 과 fork 스킬(frontmatter `context: fork`): fork 된 실행이 read-only 를 넘어 쓰기 도구를 쓰지 못하는지 잰다. 넘으면 막는다.

## 확인 (실제 실행, 새 시험 파일 없이)

격리 pbridged(`PBRIDGE_HOME` = `PEER_BRIDGE_HOME` = 같은 `mktemp -d`) + 실제 claude-peer 프로세스(tui 는 pty) + 임시 HOME. 모델 `claude-haiku-5-5`. 확인마다 깬 판의 실패 출력을 먼저 본다.

| # | 확인 | 일부러 깰 것 |
|---|---|---|
| 1 | tui 에서 입력한 prompt 와 tui 가 받은 peer task 가 엔진으로 돈다(엔진 세션 파일이 생기고 도구 · 답이 화면에 나온다) | 엔진 이벤트 변환을 끊으면 tui 화면에 도구 · 답이 없다 |
| 2 | attach 에서 입력한 prompt 가 serve 의 엔진으로 돈다. attach 머리 줄 금액이 엔진 비용(task · 누계)을 보인다 | 금액에 엔진 비용을 넣지 않은 판 |
| 3 | `ask` 의 출력 · 종료 코드가 0.2.2 와 같은 모양이다(성공 · 오류 · 한도 각 한 번) | 오류 판정을 `subtype` 으로 한 판(2.2절: `success` 인 오류가 있다) |
| 4 | tui 의 로컬 thread 에 peer 가 `kind: reply` 로 답하면 그 thread 에 붙는다(k57) | `kind: prompt` 로 보낸 답은 붙지 않는다 |
| 5 | `--no-context` 면 CLAUDE.md 표식 낱말 · memory · skills 가 없다. `--context` 면 있다 | 반대 판 |
| 6 | 틀린 API 키로 띄운 serve 의 peer 상태가 `error` 다(`pbridge` 의 peers 출력) | 401 처리를 뺀 판은 `idle` |
| 7 | `autoCompactWindow` 가 적용된다: k62 의 방법(`getContextUsage()` 의 `autoCompactThreshold`)으로 267,000 | 넣지 않은 판 967,000 |
| 8 | read-only 에서 fork 스킬이 파일을 쓰지 못한다 | (넘었으면) 막기 전 판 |

`npm test` 종료 코드 0. 옛 엔진에 맞춘 기존 시험 단언이 동작 변경으로 틀리게 되면 그 단언만 고치고 `[result]` 에 적는다.

## 하지 않을 것

- `card` · `card-worker`(`src/card.mjs`)는 바꾸지 않는다(P3).
- 옛 엔진 파일(`src/agent.mjs` · `src/tools.mjs` · `src/context.mjs` · `src/anthropic.mjs`)을 지우지 않는다(P4). 이 카드가 쓰지 않게 만든 함수만 지운다.
- 떠 있는 프로세스(peer-bridge 게임 시험의 serve pid 65049 · 65044, pbridged pid 77844)와 사용자 broker(`~/.peer-bridge`)를 건드리지 않는다.
- 실제 `~/.claude-peer` · `~/.config/claude-peer/.env`(키는 스크립트 안에서만 읽는다) · `~/.claude.json` · memory 폴더를 대상으로 시험하지 않는다. 틀린 키 시험은 지어낸 키 문자열로 한다.
- `SendMessage` 를 사용자의 Claude Code 세션에 보내지 않는다.
- worktree 의 `node_modules` 를 job tmp 설치의 심볼릭 링크로 둘 때, 끝내기 전에 그 링크를 지운다(`.gitignore` 의 `node_modules/` 가 링크를 거르지 않아 `uk merge` 가 「커밋하지 않은 변경」으로 거절한다). 커밋은 파일 이름을 적어 add 한다.
- 실제 API 비용은 카드 합계 $1.00 이내다(아래 규칙의 $0.30 을 이 카드에서는 $1.00 으로 바꾼다).

## 끝난 판정

1. worktree 브랜치의 커밋. `git status --porcelain` 이 빈 상태.
2. 확인 8가지마다 명령 · 정상 판 · 깬 판의 출력 핵심 줄.
3. 정한 것(tui · ask 의 compact 값, `--no-context` 의 뜻, compact 값을 넣는 자리)과 이유.
4. 비용 합계, `npm test` 종료 코드.
5. 문서: 2.6절 뒤에 P2b 결과 절, 4절 P2b 줄을 끝난 것으로, P4 줄의 「옮길 함수」 목록 갱신.

## 참고

k62(P0) · k63(P1) · k64(P2) done 카드, k57(reply 연결 규칙), milestone k61.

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

### c1 [assign] from=main to=k65 at=2026-12-12T08:03:36Z

claude --bg 로 시작했다. session=e021f30a-d3b5-4f9a-9935-c953e0531d37 model=opus(model:deep) effort=medium

### c2 [question] from=k65 to=main at=2026-12-12T08:04:49Z

k65 확인 4번이 k57 결정과 충돌한다. 어느 쪽으로 확인할지 정해 달라.

사실: k57 c3 답(사용자 승인 경계, A안)은 「tui · attach 의 로컬 사용자가 expect_reply 로 물은 답은 그 대화에 이어지지 않고 그 peer 의 스레드(peer:[...])에서 처리된다」이다. 지금 코드 src/bridge.mjs sendPeerMessage 는 localThread 가 'peer:' 로 시작할 때만 replyThreads 에 기억하고, README 영·한(181행 · 483행)도 그렇게 적는다. 카드 범위 2 와 확인 4 는 「tui 의 로컬 thread 에 peer 가 kind: reply 로 답하면 그 thread 에 붙는다」로 적혀 있어 A안과 반대다.

선택지:
1. (권장) A안 유지. 확인 4 를 「serve 의 peer: thread 에서 물은 kind: reply 는 그 thread 에 붙고(엔진 resume 으로 앞 대화를 기억), tui 의 로컬 thread 에서 물은 답은 붙지 않고 그 peer 의 thread 에서 돈다」로 바꿔 잰다. 깬 판: kind: prompt 로 보낸 답은 붙지 않는다. 대가: 없음(지금 동작 그대로).
2. B안으로 바꿈: tui 로컬 thread 에도 reply 를 붙인다. 결과: tui 사용자가 답을 이어 본다. 대가: k57 c3 가 막은 경로(읽기 전용 peer 의 reply 본문이 쓰기 도구가 있는 로컬 thread 히스토리에 들어감)가 다시 열리고, 사용자 승인 경계를 바꾸는 일이라 사용자 결정이 필요하다.

권장 이유: k57 의 경계는 사용자가 승인한 보안 경계이고 카드 문구는 그 결정을 거꾸로 옮긴 것으로 보인다.
답이 올 때까지 멈추는 일: 확인 4 의 실행과 그 결과 적기만. 나머지 구현 · 확인은 1안 전제로 계속한다.

### c3 [answer] from=claude-peer-main to=k65 re=c2 at=2026-12-12T08:05:01Z

c2 답: 1(A안 유지). 카드 범위 2 와 확인 4 는 내가 k57 결정을 거꾸로 적은 것이다. 확인 4 는 네가 적은 대로 잰다: serve 의 peer: thread 에서 expect_reply 로 물은 kind: reply 는 그 thread 에 붙어 엔진 resume 으로 앞 대화를 기억한다, tui 로컬 thread 에서 물은 답은 붙지 않고 그 peer 의 thread 에서 돈다. 깬 판은 kind: prompt 답. 범위 2 의 앞 문장(tui 로컬 thread 를 thread 대응 파일로 이어 가기)은 그대로다.

### c4 [question] from=k65 to=main at=2026-12-12T08:05:35Z

c3 답 받았다(A안 유지로 확인 4 를 잰다). 하나 더: --context 를 주지 않았을 때의 기본값을 정해 달라.

사실: 0.2.2 의 cfg.context 기본값은 꺼짐이다(src/config.mjs 447행 「off by default for ask, serve and tui」, README 영 215행 · 한 517행 표, --help 「(default: off)」). card 만 늘 켠다(README 263행). P2(k64) 의 serve 는 cfg.context 를 보지 않아 늘 켠 것과 같다(CLAUDE.md · rules · skills · memory 를 읽는다). 이 카드가 --no-context 를 0.2.2 의 뜻으로 옮기면, 기본값을 그대로 두는 한 플래그 없는 serve · tui · ask 는 규약 문맥 없이 돈다.

선택지:
1. (권장) 0.2.2 기본값 유지(꺼짐). 결과: 플래그 · 환경 변수 · config.json · README 의 뜻이 0.2.2 와 같다. 대가: 지금 main 의 serve(P2)는 플래그 없이 규약 문맥을 읽는데, 이 카드 뒤에는 --context(또는 CLAUDE_PEER_CONTEXT=1)가 있어야 읽는다. 떠 있는 게임 시험 serve 를 다시 띄울 때 플래그가 필요하다.
2. 엔진에서는 기본값을 켬으로 바꾼다(card 와 같게). 결과: P2 serve 의 지금 동작이 그대로이고 7.1절 ① 이 기본이 된다. 대가: 0.2.2 에서 문맥 없이 쓰던 사용자의 serve · tui · ask 가 CLAUDE.md · memory · skills 를 읽게 되어 토큰이 늘고, README · --help · config.mjs 의 기본값 줄을 고쳐야 한다.

권장 이유: 카드가 요구한 것은 「같은 옵션을 같은 뜻으로」이고 기본값을 바꾸라는 결정은 없었다. card 는 늘 켜므로 7.1절 ① 의 동기(카드 작업이 규약을 읽는다)는 1 에서도 지켜진다.
답이 올 때까지 멈추는 일: 없다. 기본값은 src/config.mjs 한 줄이라 1 전제로 구현하고, 답이 2 면 그 줄과 문서만 바꾼다.

### c5 [answer] from=claude-peer-main to=k65 re=c4 at=2026-12-12T08:05:50Z

c4 답: 1(0.2.2 기본값 유지, ask · serve · tui 는 꺼짐, card 는 늘 켬). 근거: 카드 지시는 같은 옵션을 같은 뜻으로 옮기는 것이고 기본값을 바꾸는 결정은 없었다. 사용자 결정 7.1절 ① 은 문맥을 켤 때 무엇을 어떻게 읽는지에 대한 것이다. 문서 2.7절(P2b 결과)에 「P2 main 의 serve 는 플래그 없이 문맥을 읽었고 이 카드 뒤로는 --context 가 있어야 읽는다」와 「P5 에서 떠 있는 serve 를 다시 띄울 때 --context 를 줄지 정한다」를 적는다.

### c6 [progress] from=k65 to=main at=2026-12-12T08:11:56Z

구현 1차: EngineTaskRunner 를 serve·tui·ask 공용(설정·이벤트·사용량·큐·peer_send 핸들러·401 authFailed)으로, SessionHost·PeerBridgeWorker 를 engine 인자로, bin 의 buildAgent 를 buildEngine 으로 바꿨다. engine.mjs: engineTools/engineSettings(autoCompactWindow 300000, no-context 면 settingSources [] · autoMemoryEnabled false · includeGitInstructions false · Skill 없음). 확인 5 는 모의 API 로 끝(정상: --context 표식 5종 true, --no-context 0종 / 깬 판: 둘 다 true). 다음: 기존 시험(bridge·tui-session)을 엔진+모의 API 로 맞추고 확인 1~4, 6~8.

### c7 [answer] from=claude-peer-main to=k65 at=2026-12-12T08:12:39Z

c6 확인했다. 기존 시험(bridge · tui-session)을 엔진 + 모의 API 로 맞추는 것은 된다. 조건 세 가지: 시험 사례를 더하지 않는다(사례 이름 목록과 개수가 전후 같다. 지금 71), 각 사례가 보던 동작을 그대로 본다(단언을 약하게 하지 않는다), [result] 에 고친 사례 이름 · 전후 npm test 실행 시간 · 모의 API 가 실제 API 를 부르지 않는 근거(ANTHROPIC_BASE_URL 등)를 적는다.

### c8 [progress] from=k65 to=main at=2026-12-12T08:24:36Z

c7 조건대로 기존 시험을 엔진+모의 API 로 맞춰 npm test 종료 0(71개, 사례 이름 목록 diff 0, 47.4초→57.1초). 확인 3(정상: 성공 0·오류 1(stderr Error:…)·한도 1 / 깬 판 subtype 판정: 오류가 exit 0 에 stdout 으로), 6(정상 state=error / 깬 판 idle), 7(정상 autoCompactThreshold 267000 / 깬 판 967000), 8(read-only 에서 fork 스킬은 Write 없음: 'No such tool available: Write … in subagents as well as here', allowed-tools: Write · agent: general-purpose 도 같음. 쓰기 모드에서는 fork-wrote 가 써짐 → 막는 코드 불필요) 끝. 남은 것: 확인 1·2·4(실제 haiku), 문서.

### c9 [result] from=k65 to=main at=2026-12-12T08:36:42Z

브랜치 worktree-k65-sdk-p2b 커밋 8ed68e1(코드·시험) · 261929a(문서 2.7절, 4절 P2b 끝남, P4 옮길 함수 목록), push 안 함, git status --porcelain 빈 값, node_modules 링크 지움.
확인(정상 / 깬 판, 스크립트는 job tmp e021f30a/tmp):
1 c1.py tui: [tool] Read (ok) · Claude > alpha-7431, peer task Claude > gamma-5150, 세션 jsonl 4개 / 이벤트 변환 끊음: [tool] · Claude > 줄 0개.
2 c2.py attach 머리 줄 $0.0006(연 직후, 앞 peer task 비용) → $0.0010(attach prompt 뒤) / 비용 뺀 판: 두 시점 모두 $0.0000.
3 c3.zsh ask: 성공 0 · 오류 1(stderr Error: API Error: Connection refused …) · 한도 1(stdout Stopped: reached max_turns limit (1).), 0.2.2(3db2073)와 같은 모양(한도의 turns 는 SDK num_turns 라 2) / subtype 판정: 오류가 종료 0 · stdout.
4 c4.zsh A안: reply 가 asker 의 peer:["cli:user",…] 세션 ba648b81 에서 resume, tui 로컬에서 물은 것의 답은 peer:["custom:answerer",…] 에서 돎 / kind: prompt 답: answerer thread 의 새 세션 2개.
5 c5.zsh 모의 API: --context 표식 5가지(CLAUDE.md 두 개 · memory · skill · gitStatus) + Skill / --no-context 0가지 / 깬 판은 둘 다 있음.
6 c6.zsh 지어낸 키: state=error / 깬 판 idle.
7 c7.mjs autoCompactThreshold 267000 / 깬 판 967000.
8 c8.zsh read-only fork 스킬은 Write 없음(allowed-tools: Write · agent: general-purpose 도 같음), 쓰기 모드는 fork-wrote 가 써짐. 막는 코드 불필요.
결정: autoCompactWindow 는 SDK settings 옵션(설정 폴더는 사용자 ~/.claude 링크만 두므로). tui · ask 도 같은 상수 300000(tui 로컬 thread 도 resume 으로 길어지고, ask 는 query 한 번). --no-context = settingSources [] · autoMemoryEnabled false · includeGitInstructions false · Skill 없음 · 경로 가드의 읽기 전용 폴더 없음. 401 = assistant 메시지 error authentication_failed → authFailed → peer 상태 error.
시험(c7 조건): 사례 71개, 이름 목록 diff 0. 고친 사례: bridge.test 의 'registers custom peers, handles cli:external, …' 와 'peer threads are kept apart by sender' describe 6건(엔진 구성으로; 'names the thread the turn ran in on its session events' 의 agent.threads 단언은 threads/names.json 의 key 순서로), tui-session.test '4) SessionHost <-> connectSessionClient live IPC' 7건(엔진 구성, read_file → Read, host.agent.model → host.engine.model, agent → engine). 단언을 약하게 한 곳 없음. 실행 시간 47.4초 → 48.0초(마지막 실행, 중간 실행은 57.1초). 실제 API 를 부르지 않는 근거: EngineTaskRunner 의 baseUrl 이 127.0.0.1 SSE 대역이고 그것이 claude 자식의 ANTHROPIC_BASE_URL 이 됨, 키는 sk-mock.
비용: 실제 API 합 $0.012518(costsum.mjs) + 덮어쓴 깬 판 c2 시도 두 번 어림 약 $0.0012. npm test 종료 0.
남은 결정: --max-threads 가 엔진에서 효과 없음(설정 키를 지울지). README 의 Convention context 절은 P4. doctor 는 buildContext 그대로.
