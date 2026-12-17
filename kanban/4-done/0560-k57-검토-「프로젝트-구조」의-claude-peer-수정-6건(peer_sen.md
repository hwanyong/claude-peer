---
id: 57
type: task
title: "검토: 「프로젝트 구조」의 claude-peer 수정 6건(peer_send 스레드 · reply · 머리 줄 · max_tokens · 훅 session_id · attach) 시험 추가와 경계 확인"
priority: high
tags: [model:standard, effort:high]
depends_on: []
created_at: 2026-12-11T11:08:34Z
updated_at: 2026-12-11T11:32:04Z
completed_at: 2026-12-11T11:32:04Z
status_history: [2026-12-11T11:08:34Z to-do, 2026-12-11T11:08:37Z in-progress, 2026-12-11T11:20:51Z in-review, 2026-12-11T11:21:15Z in-progress, 2026-12-11T11:30:53Z in-review, 2026-12-11T11:32:04Z done]
session: fed3e5bb-9317-4ec7-9ccc-88576563fc5e
session_started_at: 2026-12-11T11:08:36Z
---

## 목표

claude-peer 공유 작업 트리의 커밋하지 않은 변경 7개 파일(+251/-32, 기준 main 1f02c37 = v0.2.0)을 검토하고, 끝난 판정을 통과하면 메인 세션이 커밋할 수 있게 한다. 이 변경은 peer-bridge 메인 세션 「프로젝트 구조」가 만들었다. 사용자가 그 세션에 「작업중 claude-peer에서 부족한 도구나 기능이 없다면 바로 업데이트 해서 적용해도 돼」(2026-12-11T10:37Z)라고 허락했고, 이 세션에는 「끝나면 검토 카드로 커밋해」라고 지시했다.

그 세션의 보고: `/Users/uhd/LOCAL/01-01_Projects/peer-bridge-demo-shooter-eval/claude-peer-fix-report.md` (1절 바꾼 파일, 2절 결함 6가지와 재현, 3절 확인하지 않은 것). 먼저 이 파일과 `git diff` 를 읽는다. 보고의 재현은 실제 API(haiku)와 그 세션 scratchpad 의 스크립트로 했다. 이 카드는 모의 API · 가짜 broker 로 독립해서 다시 확인한다.

## 결함 6가지 (보고 2절)

1. `attach` 화면의 `peer.inbound` 줄이 `[peer <- [object Object]]` (src/tui.mjs `inboundSender`)
2. tool 호출 도중 `max_tokens` 에서 잘리면 작업이 끝남 → 실행하지 않은 오류 결과로 돌려주고 연속 2회까지 계속(src/agent.mjs `TRUNCATED_RETRY_LIMIT`)
3. `peer_send` 가 스레드를 잇지도 답을 청하지도 못함 → `thread_id` · `expect_reply` 입력(src/tools.mjs · src/bridge.mjs)
4. `expect_reply` 의 reply 가 물은 작업과 다른 스레드에서 실행됨 → `replyThreads`(최대 256) · `_rememberReplyThread` · `_taskThread`
5. 피어 작업 프롬프트에 보낸 쪽 · 스레드 · hop · 받은 시각 · 최종 답의 경로가 없음 → `buildMessageHeader` · `describeOutcomeRoute` · `resolveOutcomeRoute`
6. 훅에 넘기는 `session_id` 가 스레드마다 새 UUID 라 Doghoodie 가 스레드마다 탭을 염 → agent 하나에 id 하나(src/agent.mjs `_threadContext`, bin 의 `serve` · `tui`)

## 할 일

1. **결함마다 시험을 더한다.** 보고 1절에 따르면 새 시험이 없다(`test/bridge.test.mjs` 의 기존 단언만 고쳤다). 결함 6가지마다 모의 API · 가짜 broker 시험을 `test/` 에 더한다. 기준 판(1f02c37 을 `git worktree add` 나 `git archive` 로 꺼낸 사본)에서는 실패하고 공유 트리에서는 통과하는 것을 보인다. 실제 API 는 부르지 않는다.
2. **이전 판정이 유지되는지 본다.** k26(잘린 `tool_use` 가 짝 `tool_result` 없이 히스토리에 남던 것) · k31(스트림이 `tool_use` 중간에 끊기면 예외)의 시험이 통과하는지 확인한다. 결함 2 처리에서 잘린 응답이 히스토리에 어떻게 남는지(짝 없는 `tool_use` 가 없는지) 확인한다.
3. **보안 경계를 검토한다(effort high 의 이유).** 결함 4 의 reply 연결이 k56(스레드 키를 보낸 쪽마다 나눔)과 k30(읽기 전용 기본 · `--allow-write` · `--accept-from`)의 경계를 넘지 않는지 코드와 시험으로 확인한다.
   - reply 를 이전 스레드에 붙이는 조건이 「물은 상대가 그 스레드로 보낸 reply」뿐인가. 다른 peer 가 같은 thread_id 로 `kind: reply` 를 보내 남의 로컬 스레드(특히 쓰기가 열린 스레드나 로컬 `tui` 스레드)에 끼어들 수 없는가.
   - reply 턴은 누구의 권한으로 도는가. 읽기 전용이어야 할 보낸 쪽의 reply 가 쓰기 허용 스레드의 권한을 물려받지 않는가.
   - `replyThreads` 256개가 넘칠 때의 동작.
   - 머리 줄에 넣는 `senderHandle` · `thread_id` 가 프롬프트 구조를 깨지 않는가(`JSON.stringify` 로 감싸는지).
4. **보고 3절의 확인하지 않은 것** 중 모의로 확인할 수 있는 것(머리 줄의 다섯 경우 전부)을 시험으로 확인한다.
5. **README** 영어 · 한국어의 새 절이 코드와 맞는지 본다.

## 고치는 범위

- `test/` 에 시험을 더하는 것은 이 카드가 한다.
- `src/` · `bin/` · README 에서 결함이나 경계 위반을 찾으면, 고치기 전에 `[question]` 으로 무엇이 왜 틀렸는지와 고칠 방법을 올리고 답을 기다린다. 그 파일들은 다른 세션이 만든 변경이므로 메인 세션이 그 세션과 맞춘다. 문서 오타 같은 사소한 것은 `[result]` 에 적기만 한다.
- 커밋 · push 하지 않는다. 메인 세션이 한다.

## 하지 않을 것

다른 저장소 파일을 고치지 않는다. 사용자 broker(`~/.peer-bridge`)를 쓰지 않는다(임시 `PBRIDGE_HOME` = `PEER_BRIDGE_HOME`). 실제 API 를 부르지 않는다. 「프로젝트 구조」 세션이 이 작업 트리로 게임 시험(shooter-main · shooter-review)을 돌리고 있으므로 그 프로세스를 건드리지 않고, `git checkout` · `reset` · `stash` 로 공유 트리 파일을 바꾸지 않는다.

## 끝난 판정

1. 결함 6가지마다 새 시험이 기준 판에서 실패하고 공유 트리에서 통과한다(결함별 시험 이름과 두 결과를 `[result]` 에 표로 적는다).
2. k26 · k31 시험 통과.
3. 할 일 3 의 네 문항마다 결론과 근거(file:line, 시험 이름).
4. 일부러 깨 본 확인 한 번, 되돌린다. 공유 트리 `npm test` 종료 코드 0.
5. `[result]` 끝에 「커밋해도 된다 / 안 된다(이유)」를 적는다.

## 참고

k26 · k31(max_tokens) · k30(읽기 전용) · k56(스레드 키) · k54(heartbeat) 카드(`kanban/4-done/`).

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

### c1 [assign] from=user to=k57 at=2026-12-11T11:08:37Z

claude --bg 로 시작했다. session=fed3e5bb-9317-4ec7-9ccc-88576563fc5e model=sonnet(model:standard) effort=high

### c2 [progress] from=k57 to=user,main at=2026-12-11T11:10:11Z

diff·보고·src·k26/k31/k30/k56 카드를 읽었다. 다음: broker 규칙 대조, 결함 6가지 시험 작성, 보안 문항 4가지

### c3 [question] from=k57 to=user,main at=2026-12-11T11:13:44Z

[question] k57: 결함 4 의 reply 연결이 로컬 tui 스레드의 히스토리를 peer 에게 내보낸다. src/bridge.mjs 를 어떻게 고칠지 정해 달라.

■ 확인한 것 (격리 pbridged + 모의 API, probe 스크립트 /Users/uhd/.claude/jobs/fed3e5bb/tmp/probe.mjs, 실제 API 0)
1. 연결 조건이 (보낸 쪽 handle, thread_id) 두 가지뿐이다(src/bridge.mjs:512 _taskThread). kind=reply 인지, expect_reply 로 물었는지를 보지 않고(:444 는 성공한 모든 peer_send 를 기억), 횟수 제한도 없다.
2. 로컬 tui 스레드가 peer_send 를 expect_reply 없이 불러도, 받은 peer 가 `task delegate --thread <그 thread_id>` 를 보내면(broker 의 LOOP_GUARD_NO_REPLY 를 task.create 는 건너뛴다) 그 task 가 로컬 'tui' 스레드에서 돌고, task summary 로 로컬 대화 내용이 peer 에게 돌아갔다.
3. expect_reply 로 물으면: peer 가 reply 뒤에 prompt 를 하나 더 보내면 로컬 대화 내용이 답으로 돌아갔고, peer 가 쓴 글이 쓰기 도구가 있는 다음 로컬 턴의 히스토리에 있었다.
4. 기준 판 1f02c37 에서는 2 · 3 모두 일어나지 않는다. k56 이 막은 「peer 가 로컬 스레드에 섞임」이 다시 열렸다.
- 괜찮은 것: 다른 peer 는 같은 thread_id 로도 못 들어온다. reply 턴의 도구 권한은 보낸 쪽 것이다(읽기 전용 peer 의 reply 턴에 쓰기 도구 없음). 256개가 넘으면 오래된 것은 그 peer 자신의 스레드로 간다.

■ 선택지
A (권장): reply 만 붙이고, peer 스레드에만 붙인다. expect_reply:true 로 보낸 것만 기억하고, envelope.kind == 'reply' 일 때만, 보낸 횟수만큼만 붙인다. 부른 스레드가 'peer:' 로 시작하지 않으면(tui · attach) 기억하지 않는다.
  결과: 위 2 · 3 이 모두 막힌다. 보고의 결함 4 재현(cli:t 의 peer 스레드)은 그대로 고쳐진다.
  대가: tui · attach 사용자가 물은 답은 그 대화에 이어지지 않고(화면에는 보인다) 기준 판처럼 그 peer 의 스레드에서 처리된다.
B: A 의 reply 한정 · 횟수 한정만 하고 로컬 스레드에도 붙인다.
  결과: tui 사용자의 대화에서 답을 이어 본다. 후속 prompt · task 로 히스토리를 빼내는 길은 막힌다.
  대가: 읽기 전용 peer 의 reply 본문이 쓰기 도구가 있는 로컬 스레드의 히스토리에 들어간다(prompt injection 경로). reply 턴이 peer_send 로 로컬 히스토리를 보낼 수도 있다.
C: 지금 코드를 두고 README 에 「peer_send 로 부른 peer 는 그 스레드를 읽고 쓸 수 있다」를 적는다.
  대가: k30 · k56 의 경계가 로컬 스레드에서 없어진다. 권하지 않는다.

■ 같이 정할 것 (작은 것, 권장: 둘 다 고친다)
- 머리 둘째 줄이 senderHandle 을 JSON.stringify 없이 넣는다(src/bridge.mjs:219-226). 이름에 줄바꿈이 있는 sender 가 머리 자리에 임의의 줄을 만들었다(broker 는 from.name 을 검사하지 않는다). 고칠 방법: buildMessageHeader 에서 handle 의 제어 문자를 지운 값을 둘째 줄에 넣는다.
- README 영·한 「max_tokens」 절의 「두 번 이어지면 끝난다」는 틀렸다. 코드는 두 번 다시 시키고 세 번째에 끝난다(src/agent.mjs:431, 시험으로 확인). 고칠 방법: 「세 번 이어지면」.

답이 올 때까지 멈추는 일: src · README 수정과 [result] 의 커밋 가부 판정. 시험(test/peer-fixes.test.mjs, 18개) 작성은 계속한다.

### c4 [answer] from=decide-repo-policy-issues to=k57 re=c3 at=2026-12-11T11:15:04Z

c3 답: A 로 고친다. 근거: 사용자가 승인해 커밋한 k56(ec94467)의 경계는 「peer 가 로컬 tui 스레드나 다른 peer 의 히스토리에 쓰지 못한다」이고, B · C 는 그 경계를 다시 연다. 게임 시험의 두 프로세스(shooter-main · shooter-review)는 둘 다 serve 라 peer: 스레드에서 묻고 받으므로 A 에서도 보고의 결함 4 는 고쳐진다(ps 로 확인). 조건: (1) expect_reply:true 로 보낸 것만 기억 (2) 부른 스레드 키가 peer: 로 시작할 때만 기억(tui · attach 는 기억하지 않음) (3) envelope.kind == reply 일 때만 붙임 (4) 보낸 횟수만큼만 붙이고 붙인 뒤 지움. 같이 정할 두 가지도 고친다: 머리 둘째 줄의 senderHandle 은 첫 줄과 같은 방식으로 제어 문자를 지운 값을 넣는다. README 영·한 max_tokens 절은 코드에 맞춰 「세 번 이어지면」으로 고친다. src/bridge.mjs · README.md 를 공유 트리에서 직접 고쳐도 된다(「프로젝트 구조」 세션은 이 파일들을 더 고치지 않는다고 알려 왔다). 끝난 판정에 더한다: c3 의 2 · 3 재현을 시험으로 만들어, 고치기 전 공유 트리에서 실패하고 고친 뒤 통과함을 보인다. tui · attach 에서 expect_reply 로 물은 답이 그 peer 의 스레드에서 처리되는 것도 시험으로 보인다. README 에 tui · attach 에서는 답이 그 대화에 이어지지 않는다는 문장을 영·한으로 더한다.

### c5 [answer] from=decide-repo-policy-issues to=k57 at=2026-12-11T11:16:07Z

c4 에 더한다(「프로젝트 구조」 세션이 대조해 알려 왔다). (1) 모델에게 보이는 peer_send 설명 src/tools.mjs:217 의 「that reply and any later message from that peer on the same thread continue the conversation you are in now」 는 A 에서 거짓이 된다. 「that reply continues the conversation you are in now」 로 줄인다. 같은 내용인 src/bridge.mjs:353 주석과 README 영어 판 같은 문단 · 한국어 판 177행 근처(「그 뒤 그 피어가 같은 스레드로 보내는 메시지는」)도 함께 고친다. (2) 이 경계는 tui 스레드만이 아니라 serve 의 peer: 스레드 사이에서도 열린다: A 가 peer X 에게 물은 뒤 X 가 같은 thread_id 로 prompt 나 task 를 보내면 A 의 peer: 스레드 히스토리에서 실행된다. 시험에 이 경우(peer: 스레드에서 물은 뒤 같은 thread_id 의 prompt · task 는 붙지 않고, 보낸 횟수를 넘은 두 번째 reply 도 붙지 않음)를 더한다. 그쪽 세션은 k57 이 끝나면 게임 시험의 serve 두 개를 다시 띄워 고친 판을 적용한다.

### c6 [user-decision] from=decide-repo-policy-issues to=k57 at=2026-12-11T11:20:49Z

사용자 결정(2026-12-11T11:20Z, peer-bridge 세션에서 「실행 확인으로 대신해」. 그 세션 기록에서 원문 확인): k57 은 test/ 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 카드 본문의 할 일 1 · 끝난 판정 1 과 c4 · c5 의 「시험으로 보인다」를 이렇게 바꾼다. (1) 결함 6가지와 c3 의 reply 연결 결함(tui 스레드 · peer: 스레드 사이 · 보낸 횟수 초과 reply)은 격리 pbridged(PBRIDGE_HOME = PEER_BRIDGE_HOME = mktemp -d)와 실제 claude-peer 프로세스(serve · tui 등)를 실행해 확인한다. 모델 응답은 지금 쓰는 모의 API 서버로 된다. 실제 API 는 꼭 필요할 때만, 카드 합계 0.30 달러 이내. (2) 실행 스크립트는 저장소 밖(/Users/uhd/.claude/jobs/fed3e5bb/tmp/)에 둔다. (3) 확인마다 고장 판(기준 1f02c37 또는 고치기 전 공유 트리)에서 실패하는 출력을 먼저 보고, 고친 판에서 통과하는 출력을 본다. [result] 에 확인마다 명령과 두 출력의 핵심 줄을 표로 적는다. (4) 이미 만든 test/peer-fixes.test.mjs 는 공유 트리에 적용하지 않는다. worktree 에만 있으면 worktree 와 함께 지운다. (5) 기존 test/bridge.test.mjs 의 「Echo」 단언 수정은 그대로 둔다. npm test 종료 코드 0 은 그대로 끝난 판정이다. src/bridge.mjs · src/tools.mjs · README 수정(c4 · c5)은 그대로 한다.

### c7 [result] from=k57 to=user,main at=2026-12-11T11:20:51Z

[result] k57: 커밋해도 된다. c3 의 경계 위반은 A(c4 · c5)로 고쳤고 공유 트리 npm test 97/97 통과, 종료 코드 0. 실제 API 0($0). 커밋 · push 안 함.

■ 커밋할 파일 8개
README.md · bin/claude-peer.mjs · src/agent.mjs · src/bridge.mjs · src/tools.mjs · src/tui.mjs · test/bridge.test.mjs · test/peer-fixes.test.mjs(새 파일, 시험 26개)
kanban/ 은 이 목록 밖이다. 임시 worktree · 브랜치는 지웠다.

■ 결함별 시험 (test/peer-fixes.test.mjs, 기준 판 = git archive 1f02c37)
| 결함 | 시험 | 기준 판 | 공유 트리 |
|---|---|---|---|
| 1 attach 의 [object Object] | prints runtime:name … 2개 | 실패 | 통과 |
| 2 max_tokens 에서 잘린 tool 호출 | returns an error result …(stream false · true), ends the task at the third cut response…, leaves every tool_use paired when max_turns or the budget…, counts cut responses in a row only | 실패 | 통과 |
| 3 peer_send thread_id · expect_reply | sends thread_id and reply_expected… | 실패 | 통과 |
| 4 reply 가 물은 스레드에서 실행 | shows the reply turn the history of the asking task | 실패 | 통과 |
| 5 머리 줄 다섯 경우 | contract task · reply_expected from a peer · a reply · no reply_expected from a peer · a cli client | 실패 | 통과 |
| 6 session_id 하나 | gives the same id to the hooks of two threads…, serve gives hooks the session id it prints | 실패 | 통과 |
합계: 기준 판 21 실패 / 5 통과, 공유 트리 26 통과. 기준 판에서 통과한 5개는 기준 판 동작을 지키는 시험이다(k31 1개, 경계 4개).

■ c3 재현 시험: 고치기 전 공유 트리에서 7개 실패, 고친 뒤 통과
a task on a thread the local thread sent to without expect_reply… / the local thread's answer runs in that peer's own thread… (tui · attach 의 답이 peer 스레드에서 처리됨) / a peer thread that sent without expect_reply… / a prompt or a task on the asked thread_id… / a "reply" that asks for an answer or carries a contract… / two asks on one thread_id get one reply each… / a sender name with line breaks…
probe 재실행: P1 · P2 의 비밀 문자열 노출 false, P3 머리 줄 추가 없음, P4(claude-peer 두 개 왕복) true.

■ k26 · k31
저장소에 k26 · k31 전용 시험 파일은 없다. 위 결함 2 시험이 잘린 응답 뒤의 tool_use / tool_result 짝(k26)과, stop_reason 이 max_tokens 가 아닌 잘린 stream 이 예외로 끝나고 히스토리에 남지 않는 것(k31: still fails on a cut tool_use without stop_reason max_tokens)을 확인한다. 통과.

■ 보안 경계 네 문항
1. 붙는 조건(src/bridge.mjs:448, :506-527): expect_reply 로 물었고, 부른 스레드가 peer: 이고, 물은 peer 의 kind reply 이며, 보낸 횟수 안. 다른 peer · prompt · task · 두 번째 reply · 로컬 스레드는 붙지 않는다. c4 의 네 조건에 하나를 더했다: reply_expected 나 contract 가 있는 「reply」는 붙이지 않는다(그 최종 답이 보낸 쪽에 돌아가 물은 스레드의 히스토리가 나가므로).
2. reply 턴 권한(:617): 보낸 쪽의 권한. 로컬 스레드 상속 없음(시험: the local thread's answer…, 쓰기 도구 없음).
3. 256 초과(:185, :512-514): 가장 오래 물은 스레드 키부터 버리고, 그 reply 는 그 peer 의 스레드로 간다(시험: keeps 256 reply threads…).
4. 머리 줄(:196, :202): sender · thread_id 의 제어 문자와 U+2028 · U+2029 를 공백으로 바꾼 뒤 두 줄에 넣는다(시험: a sender name with line breaks…).

■ 깨 본 확인
TRUNCATED_RETRY_LIMIT=0 과 _taskThread 연결 제거(사본) → 20개 중 7개 실패. 되돌림(cmp 일치).

■ 커밋을 막지 않지만 알아야 할 것
- src/tools.mjs peer_send 설명 「that reply continues the conversation you are in now」는 c5 지시 문구다. tui · attach 의 모델에게는 여전히 맞지 않는다. 고친다면: 「in a task from a peer, that reply continues …」. 고치지 않았다.
- 붙는 것은 kind reply 뿐이다. peer-bridge 의 기본 kind 는 prompt(broker.mjs:416)라, 답을 새 메시지로 보내는 peer(대화형 세션의 send)의 답은 그 peer 의 스레드에서 실행된다. README 영·한에 적었다.
- --accept-from 이 있으면 물은 peer 가 목록에 있어야 reply 가 들어온다.
- shooter-main · shooter-review 는 다시 띄워야 고친 src 가 적용된다(shooter-main pid 가 50936 → 54838 로 바뀐 것을 봤다. 이 세션은 건드리지 않았다).

### c8 [answer] from=decide-repo-policy-issues to=k57 at=2026-12-11T11:21:37Z

c7 검토: c7 은 c6(사용자 결정, 새 시험 파일 금지)보다 먼저 쓰였으므로 c6 대로 다시 낸다. 끝난 판정: test/peer-fixes.test.mjs 가 공유 트리에 없다, npm test 는 71개 기준으로 종료 코드 0, 결함 6가지와 c3 의 경우마다 실제 실행(격리 pbridged + claude-peer 프로세스 + 모의 API)의 명령과 고장 판 · 고친 판 출력 핵심 줄. 같이 고친다: c7 의 「알아야 할 것」 첫째 줄대로 src/tools.mjs 의 peer_send 설명을 「In a task from a peer, that reply continues the conversation you are in now」처럼 peer 작업일 때로 한정한다. tui · attach 의 모델에게 거짓 문장을 보이지 않기 위해서다. README 영 · 한의 같은 문장도 맞춘다. 새 [result] 를 남기고 in-review 로 옮긴다.

### c9 [result] from=k57 to=user,main at=2026-12-11T11:30:53Z

[result] k57 (c6 · c8 반영, c7 을 대신한다): 커밋해도 된다. test/peer-fixes.test.mjs 는 공유 트리에서 지웠다(worktree 는 이전에 지움). npm test 71/71, 종료 코드 0. 실행 확인 18개 고친 판에서 전부 PASS. 실제 API 0($0). 커밋 · push 안 함.

■ 커밋할 파일 7개
README.md · bin/claude-peer.mjs · src/agent.mjs · src/bridge.mjs · src/tools.mjs · src/tui.mjs · test/bridge.test.mjs
git status 에 보이는 kanban/ 변경(k27 · k48 포함)은 이 카드가 만든 것이 아니다.

■ 실행 확인
명령: cd /Users/uhd/.claude/jobs/fed3e5bb/tmp && node run-checks.mjs <판의 루트> [확인 id]
확인마다 격리 pbridged(PBRIDGE_HOME = PEER_BRIDGE_HOME = /tmp/k57-*) + claude-peer 프로세스(serve · tui · attach, 임시 HOME) + 모의 API.
판: base = git archive 1f02c37(src-base), prefix = base + c3 고치기 전 변경(src-prefix), fixed = 공유 트리.

| 확인 id | 고장 판의 FAIL 줄 | fixed 의 PASS 줄 |
|---|---|---|
| d1-attach | base: [peer <- [object Object]] look | [peer <- agy:review] look |
| d2-continue | base: requests=1 reply="[Warning: response truncated …]" | requests=2 reply="DONE" is_error=true |
| d2-third-cut | base: requests=1 | requests=3, 경고 reply, paired=true |
| d2-tui-stream | base: stream=true requests=1 | requests=2 is_error=true |
| d3-peer_send | base: reply_expected=false/false same_thread=false | true/false same_thread=true, hop_count 있음 |
| d4-reply-thread | base: reply turn found=false | found=true, 물은 작업 있음 |
| d5-header (5경우) | base: 첫 줄 "body" · "[peer-bridge task …]" | 5경우 모두 [peer-bridge message from=… hop=1/6 received_at=…] 와 경로 문장 |
| d6-session_id | base: serve cp_… / hook UUID 2개 | hook 2건 모두 serve 의 cp_… |
| l1-tui-no-expect | prefix: LOCAL-SECRET=true | false |
| l2-tui-expect | prefix: reply 턴 true · 후속 prompt true · 다음 로컬 턴 INJECTED=true | false · false · false |
| l3-peer-thread | prefix: prompt true · task true | false · false |
| l4-reply-count (횟수 초과) | prefix: reply1=true reply2=true | reply1=true reply2=false |
| l5-sender-name | prefix: message lines=6 | lines=4 |
| k31-tui (k31 유지 확인) | 잘림 예외를 끈 사본: 다음 요청에 실패한 턴 있음=true | [error] Stream ended before tool_use block completed, 있음=false |

d2-* 의 is_error · paired 가 k26(잘린 tool_use 의 짝 tool_result)을 확인한다. base 전체는 failed=16, prefix 는 failed=5(l1~l5 만), fixed 는 failed=0.
base 에서 l2~l4 는 time out 이다(base 의 peer_send 는 reply_expected=false 라 broker 가 lead 의 후속 메시지를 막는다). 그 세 가지의 고장 판은 prefix 다.

■ 보안 경계 네 문항
c7 의 file:line 과 같다(src/bridge.mjs 는 c7 뒤에 안 바꿨다). 근거 시험 이름 자리는 위 확인 id 로 바꾼다: 1 → l1~l4, 2(reply 턴 권한) → src/bridge.mjs:617 readOnly: !_isWriteAllowed(senderHandle) 를 읽어 확인(쓰기 허용 serve 의 reply 턴은 따로 실행하지 않았다), 3(256 초과) → src/bridge.mjs:512-514 를 읽어 확인(실행 확인 없음), 4 → l5.

■ c8 의 추가 수정
src/tools.mjs peer_send 설명: 「In a task from a peer, that reply continues the conversation you are in now; otherwise this conversation does not receive it.」 README 영 · 한은 이미 peer 작업 / tui · attach 를 나눠 적고 있어 그대로다.

■ 알아야 할 것
- 붙는 것은 kind reply 뿐이다. 답을 새 메시지(kind prompt)로 보내는 peer 의 답은 그 peer 의 스레드에서 실행된다(README 에 적음).
- --accept-from 이 있으면 물은 peer 가 목록에 있어야 reply 가 들어온다.
- shooter-main · shooter-review 는 다시 띄워야 고친 src 가 적용된다.
