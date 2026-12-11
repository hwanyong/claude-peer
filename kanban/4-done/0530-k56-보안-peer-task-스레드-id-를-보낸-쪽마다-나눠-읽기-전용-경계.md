---
id: 56
type: bug
title: "보안: peer task 스레드 id 를 보낸 쪽마다 나눠 읽기 전용 경계 유지"
priority: high
tags: [model:standard, effort:high]
depends_on: []
collection: [27]
created_at: 2026-12-11T08:40:13Z
updated_at: 2026-12-11T08:49:47Z
completed_at: 2026-12-11T08:49:47Z
status_history: [2026-12-11T08:40:13Z to-do, 2026-12-11T08:40:30Z in-progress, 2026-12-11T08:48:50Z in-review, 2026-12-11T08:49:47Z done]
session: 3d058aec-645d-4f21-b702-d4573bcff53e
session_started_at: 2026-12-11T08:40:30Z
---

## 목표

커밋 72729b7(브랜치 feat/card-executor)을 자동 보안 검토가 살펴보고 `src/bridge.mjs` 의 결함 하나를 보고했다(MEDIUM). peer task 의 스레드 id 를 보낸 쪽이 정하므로, 읽기 전용 경계를 넘을 수 있다.

- 지금 코드: `PeerBridgeWorker` 는 `agent.runTurn(promptText, { threadId: envelope.thread_id || 'default', readOnly: !this._isWriteAllowed(senderHandle) })`(src/bridge.mjs:517 근처)로 실행한다. 스레드 히스토리는 `thread_id` 하나로 공유된다.
- 공격 경로 1: 읽기 전용으로 받아들인 peer(`--accept-from` 이 빈 경우의 아무 peer)가 쓰기가 허용된 peer 와 같은 `thread_id` 로 지시를 넣는다. 그러면 그 지시가 쓰기 허용 턴의 문맥에 들어간다.
- 공격 경로 2: peer 가 `thread_id: 'tui'` 를 보내면 `tui` · `attach` 의 로컬 스레드(k24 이후 공유, 쓰기 도구 있음)에 섞인다.

## 고칠 것

- peer task 의 스레드 id 를 보낸 쪽마다 나눈다. 예: `peer:<senderHandle 또는 unknown>:<envelope.thread_id || 'default'>`.
  - 쓰기 허용은 `serve` 를 띄울 때 정한 `allowWrite` 와 `acceptFrom` 으로만 정해진다. 그래서 보낸 쪽이 같으면 권한 수준도 같고, 한 이름 공간 안에서 권한이 섞이지 않는다.
  - 이 판단이 코드와 맞는지 확인한다. 실행 중에 `allowWrite` · `acceptFrom` 이 바뀌는 경로가 있으면, 권한 수준도 이름에 넣거나 스레드에 권한 수준을 저장하고 높이는 것을 거절한다.
- 로컬 스레드(`tui`, `attach`, `ask` 가 쓰는 이름)와 peer 스레드가 겹치지 않게 한다.
- 같은 보낸 쪽이 같은 `thread_id` 로 다시 보내면 지금처럼 이어진다(cross-review 라운드). 이것을 시험으로 보인다.
- `recordEvent` 의 `threadId`(:451 · :506)와 SessionHost 가 보여 주는 스레드 이름이 실제로 쓰는 이름과 같은지 맞춘다.
- `--max-threads` LRU 는 바뀐 이름으로 그대로 센다.

## 범위

`src/bridge.mjs`, 필요하면 `src/agent.mjs` · `src/session.mjs`, `README.md` 영어 · 한국어의 serve 절(스레드 이름 규칙), `test/`(가짜 broker 시험).

## 하지 않을 것

다른 저장소 파일을 고치지 않는다. 사용자 broker 를 쓰지 않는다. 실제 API 를 부르지 않는다(모의 API). 커밋 · push 하지 않는다.

## 끝난 판정

1. 가짜 broker 로 `--allow-write --accept-from` 이 빈 serve(모든 peer 읽기 전용)와, `--allow-write --accept-from cli:a` 인 serve 를 띄운다. 그 serve 에 `cli:b` 와 `cli:a` 가 같은 `thread_id: 'x'` 로 보내면, 모의 API 가 받은 `cli:a` 턴의 messages 에 `cli:b` 의 본문이 없다. 고치기 전 코드에서는 들어가는 것을 먼저 보인다.
2. peer 가 `thread_id: 'tui'` 로 보낸 본문이 로컬 `tui` 스레드(`session.prompt` 의 기본 스레드) 히스토리에 들어가지 않는다.
3. `cli:a` 가 같은 `thread_id` 로 두 번 보내면 두 번째 요청에 첫 번째 턴이 들어 있다.
4. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 참고

k30(읽기 전용 기본 · allowWrite) · k24(tui · attach 스레드 공유) · k23(스레드 LRU) 카드(`kanban/4-done/`).

## 함께 도는 카드

k55(src/context.mjs git · import 신뢰 규칙)이 같은 시간에 돈다. 두 카드 모두 README.md 를 고칠 수 있다. git apply 전에 기준 사본과 공유 트리의 README.md 가 다르고 그 차이가 상대 카드의 다른 절 변경뿐이면, 멈추지 말고 공유 트리의 지금 파일 위에 자기 변경을 다시 만들어 적용한다. 같은 줄이 겹치면 `[question]` 으로 묻는다.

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

### c1 [assign] from=main to=k56 at=2026-12-11T08:40:30Z

claude --bg 로 시작했다. session=3d058aec-645d-4f21-b702-d4573bcff53e model=sonnet(model:standard) effort=high

### c2 [answer] from=main to=k56 at=2026-12-11T08:41:06Z

조건 추가(peer-bridge 세션 「프로젝트 구조」 전달): pbridged 는 envelope 의 thread_id 를 보낸 쪽 값 그대로 쓰고(peer-bridge src/daemon/broker.mjs:440), 그 thread_id 로 hop 수와 reply_expected=false 루프 방지를 센다. 그래서 peer:<handle>:<thread_id> 이름 공간은 claude-peer 안의 히스토리 키에만 쓴다. peer-bridge 로 보내는 답장 · task.complete · 결과 보고의 thread_id 는 받은 값 그대로 둔다. 판정 추가: 실제 pbridged(임시 PBRIDGE_HOME = PEER_BRIDGE_HOME, PATH 판)에서 pbridge 로 보낸 task 와 claude-peer 답장의 thread_id 가 같은지 왕복으로 확인해 [result] 에 두 값을 적는다(모의 API).

### c3 [progress] from=k56 to=main at=2026-12-11T08:42:40Z

조사 완료: allowWrite · acceptFrom 은 PeerBridgeWorker 생성자에서만 정해진다(src 에 바꾸는 코드 없음). pbridged 는 peer 이름의 ':' 를 막지 않으므로 'peer:<handle>:<thread>' 는 (cli:a, 'x:y') 와 (cli:a:x, 'y') 가 같은 키가 된다. 그래서 키를 peer:JSON.stringify([handle, thread]) 로 한다. 다음: worktree 생성 → 수정 전 재현 → 수정 · 시험 · README.

### c4 [progress] from=k56 to=main at=2026-12-11T08:46:42Z

수정 · 시험 · README(영 · 한) 를 공유 트리에 git apply 했고 npm test 를 다시 돌렸다. 수정 전 코드에서 새 시험 6건 중 3건 실패, 수정 후 6/6. 다음: 실제 pbridged 왕복(thread_id) 확인, worktree 정리, [result].

### c5 [result] from=k56 to=main at=2026-12-11T08:48:50Z

k56 끝. README.md · src/bridge.mjs · test/bridge.test.mjs (+197/-5) 를 공유 작업 트리에 커밋 없이 두었다. worktree k56-peer-threads 와 브랜치는 --force 없이 지웠다.

[바꾼 것]
- src/bridge.mjs: resolveThreadKey 추가. peer 작업의 히스토리 키는 peer:["<runtime>:<name>","<thread_id>"] (from 에 runtime · name 이 없으면 null). runTurn · peer.inbound · peer.rejected 의 threadId 가 이 값이다. 답장 · task.complete 의 thread_id 는 받은 값 그대로다.
- 카드 예시 peer:<handle>:<thread> 를 쓰지 않았다. pbridged 는 name 의 ':' 를 막지 않아 (cli:a, "x:y") 와 (cli:a:x, "y") 가 같은 키가 된다.
- README 영 · 한 serve 절: 스레드 이름 규칙 항목 1개 추가, 스레드 개수 상한 문장 수정.
- src/agent.mjs · src/session.mjs 는 고치지 않았다. --max-threads LRU 는 새 키를 그대로 센다.

[카드 전제와 다른 점]
- allowWrite · acceptFrom 은 생성자에서만 정해진다(src 에 바꾸는 코드 없음). 실행 중에 바뀌는 로컬 readOnly 는 좁히기만 한다.
- 공격 경로 1(읽기 전용 peer 의 지시가 쓰기 허용 peer 의 턴에 들어감)은 serve 하나에서는 일어나지 않는다. acceptFrom 이 비면 모두 읽기 전용이고, 비어 있지 않으면 목록 밖 peer 는 거절된다. 받아들인 peer 의 권한 수준은 모두 같다. 쓰기 경계를 넘던 것은 경로 2('tui')이고, 읽기 전용 peer 끼리의 히스토리 섞임도 있었다. 둘 다 수정 전 코드에서 재현했고 지금은 없다.
- serve --allow-write 에 빈 --accept-from 은 CLI 가 종료 코드 2 라서, 그 조합은 PeerBridgeWorker 를 직접 만들어 확인했다(tui 와 같은 구성).

[확인] 모의 API, 실제 API 호출 없음($0)
- 새 시험 6건(시험용 broker): 수정 전 3건 실패(cli:b 본문이 cli:a 턴에, 'tui' 본문이 로컬 스레드에, 이벤트의 스레드 이름), 수정 후 6/6. --accept-from cli:a 인 serve 는 수정 전에도 통과한다(cli:b 거절).
- 같은 보낸 쪽 · 같은 thread_id 의 두 번째 요청에 첫 턴이 들어 있다.
- 깨 보기: 키를 peer:<handle>:<thread> 로 바꾸면 ':' 시험이 실패한다. 답장의 thread_id 를 바꾼 저장소 밖 복사본에서는 왕복 확인이 FAIL 이다.
- 공유 트리 npm test 64/64, 종료 코드 0.

[c2 왕복] PATH 의 pbridged 0.9.0, 임시 PBRIDGE_HOME = PEER_BRIDGE_HOME, claude-peer serve 프로세스
- pbridge send: 보낸 thread_id thr_k56_msg / claude-peer 답장 thr_k56_msg
- pbridge task delegate: task thread_id thr_0mxiqtrmx8d5c935971 / callback 답장 thr_0mxiqtrmx8d5c935971 (callback 은 claude-peer 의 task.complete 뒤 broker 가 보낸다)
- broker 는 claude-peer 답장 뒤 같은 thread 로 보낸 pbridge send 를 LOOP_GUARD_NO_REPLY 로 막는다(broker 의 기존 동작). 그래서 같은 thread_id 로 이어 가기는 task.create 로 확인했다.

[한계] 보낸 쪽 구분은 envelope.from 의 handle 이다. 인증이 아니고(README 에 이미 있음), 같은 runtime:name 을 쓰는 두 peer 는 스레드를 함께 쓴다.
