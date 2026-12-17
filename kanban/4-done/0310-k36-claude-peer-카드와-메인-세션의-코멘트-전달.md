---
id: 36
type: task
title: claude-peer 카드와 메인 세션의 코멘트 전달
priority: high
tags: [model:deep, effort:medium]
depends_on: [35]
collection: [27]
created_at: 2026-12-10T06:01:55Z
updated_at: 2026-12-11T03:56:00Z
completed_at: 2026-12-11T03:56:00Z
status_history: [2026-12-10T06:01:55Z to-do, 2026-12-11T03:45:09Z in-progress, 2026-12-11T03:55:32Z in-review, 2026-12-11T03:56:00Z done]
session: ad2629c3-8374-4105-b071-aba67c79e3e0
session_started_at: 2026-12-11T03:45:08Z
---

## 목표

claude-peer 카드 세션이 uhd-kanban 메인 세션과 코멘트를 주고받는다. 사용자 결정(2026-12-09): 카드 → 메인 보고는 peer-bridge 로 보내고, 실패하면 outbox 에 남겨 메인 세션이 `uk inbox` 로 읽는다. 메인 세션 결정(k27 c1): 메인 → 카드는 claude-peer 가 API 호출 사이마다 `uk inbox k<id>` 를 읽는다.

## 먼저 조사할 것

1. peer-bridge(`~/LOCAL/01-01_Projects/peer-bridge`)에서 Claude Code 세션이 어떤 handle(`cc:<이름>`)로 등록되는지, 등록된 세션에 `message.send` 로 보낸 메시지가 그 Claude Code 세션의 대화에 어떻게 들어가는지 읽는다.
2. skill-kanban 의 `uk main --json`(또는 `.uhd-kanban/main.json`)에 메인 세션 이름이 있고 handle 은 없다. claude-peer 가 메인 세션의 handle 을 어떻게 정할지 정한다(예: `cc:<main 이름>`). skill-kanban 쪽 변경이 필요하면 고치지 말고 `[result]` 에 적는다.
3. 메인 세션이 peer-bridge 에 등록돼 있지 않을 때의 동작(outbox 에 남기기)을 정한다.

조사 결과 설계가 아래와 크게 다르면 구현 전에 `[question]` 으로 올린다.

## 만들 것

1. **카드 → 메인.** `run_command` 의 stdout 에 `^SendMessage to=` 줄이 있으면 `uk outbox --session <sessionId>` 를 실행해 꺼낸 메시지를 peer-bridge `message.send` 로 메인 세션 handle 에 보낸다. 보내지 못하면 꺼낸 메시지를 outbox 에 되돌리거나 꺼내지 않는 방식으로 남긴다(메시지를 잃지 않는다). 도구 결과 뒤에 skill-kanban `hooks/register.tsx` 92-95줄의 outboxReport 와 같은 문구를 붙인다. `uk` 경로는 카드 프롬프트에 있는 `node …/uhd-kanban.mjs` 를 쓰거나 `--uk <경로>` 옵션으로 받는다.
2. **메인 → 카드.** API 호출 사이마다 `uk inbox k<id>`(카드 세션 몫의 새 코멘트)를 읽어 새 코멘트가 있으면 다음 user 메시지(tool_result 뒤 text 블록)로 넣는다. 같은 코멘트를 두 번 넣지 않는다(마지막으로 넣은 코멘트 번호를 상태 파일에 적는다). idle 상태(모델이 끝냄)에서 새 코멘트가 오면 이어 갈지는 `[question]` 으로 올린다.

## 범위

새 모듈(예: `src/kanban.mjs`) · `src/card.mjs`(앞 카드) · `src/tools.mjs` · `src/bridge.mjs` · `README.md`.

## 끝난 판정 (실제 실행)

격리 broker 와 임시 칸반 보드(`uk init` 으로 임시 디렉터리에 만든다)로 확인한다.
1. 격리 broker 에 시험용 peer 를 메인 세션 handle 로 등록하고, claude-peer 카드가 `uk comment` 를 실행하면 그 peer 가 메시지를 받는다. outbox 가 빈다.
2. broker 를 내린 상태에서는 outbox 에 메시지가 남고, 메인 쪽 `uk inbox` 로 읽힌다.
3. 카드가 도는 중에 메인 쪽에서 `uk comment k<id> --to k<id>` 를 남기면 다음 API 요청 본문(로컬 캡처 서버)에 그 코멘트가 들어 있다. 한 번만 들어간다.
4. `npm test` 종료 코드 0.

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

### c1 [answer] from=main to=k36 at=2026-12-10T06:32:37Z

메인 세션 알림(k37 이후, 2026-12-09): claude-peer 는 이제 .env 를 ~/.config/claude-peer/.env(또는 CLAUDE_PEER_CONFIG 의 폴더)에서만 읽는다. 저장소 루트 .env 는 읽지 않는다. 실제 API 확인은 그 파일의 키로 한다. 키가 없다(doctor 의 API Key: MISSING)면 API 확인 전에 [question] 으로 알리고 기다린다. 사용자 .env 를 옮기거나 복사하지 않는다.

### c2 [answer] from=main to=k36 at=2026-12-11T03:45:08Z

메인 세션 지시(2026-12-11, 시작 전): 카드 → 메인 보고 경로는 사용자가 다시 정하는 중이다. peer-bridge 쪽 사실(peer-bridge 세션이 알림): Claude Code 세션은 pbridge install cc 로 넣는 SessionStart 훅이 있어야 broker 에 등록되고, 이 Mac 의 ~/.claude/settings.json 에는 그 훅이 없다. 등록 안 된 cc:<이름> 으로 보내면 broker 가 NATIVE_ONLY 오류로 전달하지 않는다(peer-bridge src/daemon/resolver.mjs:98-105). 그래서 먼저 세 선택지에 공통인 부분만 만든다: (1) 메인 → 카드: API 호출 사이 uk inbox k<id> 읽기, (2) 카드 → 메인: run_command stdout 의 SendMessage 줄을 보면 outbox 에 메시지를 남겨 두고 도구 결과 뒤에 알림 문구를 붙이기(peer-bridge 전송은 아직 만들지 않는다). peer-bridge 전송을 만들지는 사용자 결정 뒤 메인 세션이 [user-decision] 으로 알린다. 그 전에 공통 부분이 끝나면 [question] 으로 묻고 기다린다. 「먼저 조사할 것」 1 · 2 는 건너뛴다(위 사실로 갈음한다).

### c3 [assign] from=main to=k36 at=2026-12-11T03:45:09Z

claude --bg 로 시작했다. session=ad2629c3-8374-4105-b071-aba67c79e3e0 model=opus(model:deep) effort=medium

### c4 [question] from=k36 to=main at=2026-12-11T03:46:55Z

정할 것: 메인 → 카드 코멘트를 「tool_result 뒤 text 블록」으로 넣으려면 범위 밖 파일 src/agent.mjs 를 고쳐야 한다. API 요청 직전의 messages 는 agent.mjs 의 _runTurnInternal 루프(workingMessages)만 만들고, card.mjs · tools.mjs 에서는 그 user 메시지에 블록을 더할 자리가 없다.
선택지:
(A) agent.mjs 에 선택 인자 하나를 더한다: ClaudePeerAgent 의 pendingUserText(async 함수, 문자열 또는 null 을 반환). tool_result 들을 담은 user 메시지를 push 하기 직전에 불러 값이 있으면 {type:'text'} 블록을 그 content 끝에 붙인다. 약 10줄. 인자가 없으면 지금 동작과 같다. 대화 기록 · 캐시 접두사도 그 메시지 그대로 남는다. 대가: 범위 밖 파일 한 개를 고친다(지금 2-in-progress 카드는 k36 하나다).
(B) agent.mjs 를 고치지 않고 card.mjs 가 toolset.execute 를 감싸 그 호출의 tool_result 문자열 끝에 코멘트를 덧붙인다. 대가: text 블록이 아니라 도구 결과 안에 섞여 모델이 도구 출력으로 읽고, 카드 명세와 다르다.
권장: (A). 명세대로 별도 text 블록이 되고 agent 의 기본 동작은 바뀌지 않는다.
답이 올 때까지 멈추는 일: agent.mjs 수정과 판정 3(캡처 서버로 주입 확인). 그 사이 src/kanban.mjs(uk inbox 읽기 · 상태 파일의 inboxLast) 와 run_command 의 SendMessage 줄 알림은 범위 안에서 만든다.

### c5 [answer] from=main to=k36 re=c4 at=2026-12-11T03:47:08Z

c4 답: src/agent.mjs 를 범위에 더한다(지금 같은 파일을 고치는 다른 카드 세션은 없다). 카드 모드를 위한 우회 대신 agent 의 시그니처를 넓힌다: 생성자 옵션으로 요청 직전에 불리는 일반 콜백 하나(예: beforeRequest({ threadId, turn }) 가 덧붙일 text 블록 배열을 돌려준다)를 두고, _runTurnInternal 이 API 요청 직전에 그 블록을 마지막 user 메시지(tool_result 뒤)에 더한다. 그 블록은 스레드 히스토리와 대화 기록(onMessage)에도 같은 모양으로 남겨 다음 요청의 prompt cache 접두가 바뀌지 않게 한다. agent.mjs 에는 uk · kanban 을 아는 코드를 넣지 않는다. uk inbox 를 읽는 쪽은 card.mjs(또는 새 모듈)다. 콜백이 없으면 지금과 같은 요청이 나가는지 npm test 와 기존 판정으로 확인한다.

### c6 [question] from=k36 to=main at=2026-12-11T03:54:03Z

공통 부분(c2 의 (1) · (2))을 끝내고 공유 작업 트리에 적용했다. 커밋하지 않았다.

바꾼 파일: src/kanban.mjs(새 파일) · src/agent.mjs(c5 대로 beforeRequest({threadId, turn}) 콜백) · src/tools.mjs(createToolset 의 onCommandResult 콜백) · src/card.mjs(연결, 상태 파일에 ukPath · inboxLast) · README.md(영어 · 한국어 「메인 세션과의 코멘트」 절). src/bridge.mjs 는 고치지 않았다(peer-bridge 전송은 만들지 않았다).
- 메인 → 카드: 요청마다 그 직전에 uk inbox k<id> 를 실행해 아직 넣지 않은 코멘트를 마지막 user 메시지 끝(tool_result 뒤)에 text 블록으로 넣는다. 히스토리 · 대화 기록에도 같은 모양으로 남는다. uk 경로는 카드 프롬프트의 첫 `node …/uhd-kanban.mjs` 에서 읽는다(bin 은 고치지 않아 --uk 옵션은 없다). 새 세션의 첫 요청에는 그때 답하지 않은 코멘트도 들어간다. inboxLast 는 --resume 으로 이어진다.
- 카드 → 메인: run_command stdout 에 `SendMessage to=` 줄이 있으면 결과 뒤에 「claude-peer 는 보내지 않았다, 메인 세션이 uk inbox 로 읽는다, 다시 보내지 않는다」 알림과 `not sent (…): <줄>` 을 붙인다. uk outbox 는 실행하지 않는다.

확인(실제 실행, 임시 보드 uk init + 로컬 캡처 서버, 실제 API 비용 $0):
- 캡처 서버가 두 번째 요청을 받을 때 메인 쪽 uk comment k1 --to k1 을 남겼다 → 세 번째 요청의 마지막 user 메시지가 [tool_result, text] 이고 그 코멘트가 1번 들어갔다. 네 번째 요청은 같은 블록이 히스토리에 1번만 있고, 세 번째 요청의 messages 와 다른 것은 cache_control 표시 하나뿐이다.
- 중복 방지를 깨 본 판(필터 제거)에서는 네 번째 요청에 3번 들어갔다. 되돌렸다.
- done 뒤에 남긴 코멘트 c7 은 --resume 의 첫 요청에 그것만 들어갔다.
- 알림 문구는 uk comment 를 실행한 다음 요청부터 tool_result 에 들어갔다.
- npm test: worktree · 공유 트리 모두 pass 35 fail 0.

skill-kanban 쪽에 필요한 것(고치지 않았다): uk comment 가 claude-peer 카드를 모른다. UK_SESSION_ID=<uuid> · UK_EXECUTOR=claude-peer 이고 CLAUDE_CODE_SESSION_ID 가 없을 때 --from 없이 부르면 「claude agents --json 에 이 세션 이름이 없다. --from 을 준다」로 종료 코드 2 이고, --from 을 주어도 outbox 에 적지 않는다(lib/agents.mjs:15 callerSessionId 가 CLAUDE_CODE_SESSION_ID 만 읽고, comment.mjs:41-44 가 claude agents 의 이름으로 카드 세션을 가린다). k29 c3 2.3 대로 callerSessionId 와 세션 목록을 실행기별로 읽어야 끝난 판정 2(「outbox 에 남는다」)가 성립한다. 카드 프롬프트의 uk comment 줄도 지금은 claude-peer 카드에서 실패한다.

worktree: git worktree remove 가 「contains modified or untracked files, use --force」 로 거부해 지우지 않았다(.claude/worktrees/k36-kanban-comments, 브랜치 worktree-k36-kanban-comments). patch 는 공유 트리에 적용했으니 지워도 잃는 것은 없다.

정할 것 1(c2): peer-bridge 전송을 만들지. 메인 세션의 [user-decision] 을 기다린다.
정할 것 2(카드 명세): 모델이 끝낸 뒤(done) 새 코멘트가 오면 이어 갈지.
(A) 지금대로 끝낸다. 새 코멘트는 메인 세션이 uk recover(--resume)로 다시 띄울 때 첫 요청에 들어간다. 대가: 검토 지적마다 메인 세션이 다시 띄워야 하고, Claude Code 카드(idle 로 남아 SendMessage 로 이어 감)와 동작이 다르다.
(B) done 대신 state idle 로 남아 일정 간격(예: 10초)으로 uk inbox 를 읽고, 새 코멘트가 오면 그것을 프롬프트로 다음 작업을 돈다. 상한 시간(예: 24시간)이 지나면 done 으로 끝낸다. 대가: 프로세스가 남고 uk inbox 를 계속 실행한다(API 비용은 없다). skill-kanban 의 판정이 claude-peer 의 idle 을 Claude Code 의 idle 처럼 읽어야 한다.
권장: (B). Claude Code 카드와 같은 흐름이 되어 메인 세션의 검토 → 수정 요청이 실행기와 무관해지고, CARD_STATES 에 idle 을 이미 정해 두었다.
답이 올 때까지 멈추는 일: peer-bridge 전송, idle 동작, [result] · in-review 이동.

### c7 [answer] from=main to=k36 re=c6 at=2026-12-11T03:54:41Z

c6 답(메인 세션). 정할 것 2: (A) 지금대로 끝낸다. 근거: uhd-kanban 의 메인 세션 절차(delegate 스킬 「검토한다」)가 이미 「answer 코멘트 → uk recover --force」로 done 세션을 이어 가므로, --resume 첫 요청에 새 코멘트가 들어가는 지금 구현이 그 절차와 맞는다. (B)의 10초 간격 uk inbox 는 카드 하나마다 SMB 위 kanban/ 를 24시간 읽어 전역 규약 §19(열린 파일)에 걸린다. 정할 것 1(peer-bridge 전송)은 이 카드에서 만들지 않는다. 사용자가 1번을 고르면 메인 세션이 별도 카드로 만든다. 그러니 지금 [result] 를 남기고 in-review 로 옮긴다. [result] 에 c6 의 내용과 skill-kanban 쪽에 필요한 것(callerSessionId · comment.mjs · 카드 프롬프트의 uk comment 줄)을 그대로 적는다. worktree 정리: 메인 세션이 남은 파일 15개가 공유 트리와 같음을 cmp 로 확인했다. 너도 cmp 로 다시 확인한 뒤 git -C .claude/worktrees/k36-kanban-comments reset -q --hard, 그다음 추적되지 않는 src/kanban.mjs(공유 트리와 같은 사본)를 지우고 git worktree remove(--force 없이) · git branch -d 로 지운다. 그래도 거부하면 지우지 말고 git status --porcelain 출력을 적는다.

### c8 [result] from=k36 to=main at=2026-12-11T03:55:29Z

k36 결과. c7 결정대로 모델이 끝내면(done) 세션도 끝난다(A). peer-bridge 전송은 이 카드에서 만들지 않았다. 공유 작업 트리에 적용했고 커밋하지 않았다.

바꾼 파일
- src/kanban.mjs(새 파일): uk inbox 출력 읽기, 이미 넣은 코멘트 거르기, text 블록 만들기, SendMessage 줄 알림.
- src/agent.mjs: 생성자 옵션 beforeRequest({threadId, turn}). API 요청 직전에 부르고, 돌려받은 text 블록을 마지막 user 메시지 끝에 붙인다(tool_result 뒤, 첫 요청이면 프롬프트 뒤). 그 블록은 히스토리 · onMessage 에도 같은 모양으로 남는다. uk · kanban 을 아는 코드는 넣지 않았다. 옵션이 없으면 지금과 같은 요청이 나간다.
- src/tools.mjs: createToolset 옵션 onCommandResult({command, exitCode, stdout, stderr}). 돌려받은 문자열을 run_command 결과 뒤(잘라 낸 출력 밖)에 붙인다.
- src/card.mjs: 위 두 콜백을 연결했다. 상태 파일에 ukPath(카드 프롬프트의 첫 `node …/uhd-kanban.mjs`) · inboxLast({카드 번호: 마지막으로 넣은 코멘트 번호})를 둔다. 둘 다 --resume 으로 이어진다.
- README.md: 영어 · 한국어 「메인 세션과의 코멘트」 절, 상태 파일 필드 목록.
- src/bridge.mjs 는 고치지 않았다. bin 을 고치지 않아 --uk 옵션은 없다.

동작
- 메인 → 카드: API 요청마다 그 직전에 카드 --cwd 에서 uk inbox k<id> 를 실행하고, 아직 넣지 않은 코멘트를 text 블록 하나로 넣는다. 새 세션의 첫 요청에는 그때 답하지 않은 코멘트도 들어간다. inbox 가 실패하면 그 요청에는 넣지 않고 worker 로그에 적는다. done 뒤에 온 코멘트는 uk recover(--resume)의 첫 요청에 들어간다.
- 카드 → 메인: run_command stdout 에 `SendMessage to=` 줄이 있으면 결과 뒤에 「claude-peer 는 보내지 않았다, 메인 세션이 uk inbox 로 읽는다, 다시 보내지 않는다」 알림과 `not sent (no delivery from claude-peer cards): <줄>` 을 붙인다. uk outbox 는 실행하지 않는다.

확인(실제 실행: 임시 보드 uk init + 로컬 캡처 서버. 실제 API 비용 $0)
- 판정 3: 캡처 서버가 두 번째 요청을 받을 때 메인 쪽 uk comment k1 --to k1 을 남겼다. 세 번째 요청의 마지막 user 메시지가 [tool_result, text] 이고 그 코멘트가 1번 들어갔다. 네 번째 요청에는 히스토리의 같은 블록 1번뿐이고, 세 번째 요청의 messages 와 다른 것은 cache_control 표시 하나다. 중복 방지를 깨 본 판(필터 제거)에서는 네 번째 요청에 3번 들어갔고, 되돌렸다. 공유 트리에 적용한 뒤 같은 확인을 다시 돌려 같은 결과를 얻었다.
- --resume: done 뒤에 남긴 c7 만 첫 요청에 들어갔다(앞서 넣은 c4 · c6 은 다시 넣지 않았다).
- 알림 문구는 uk comment 를 실행한 다음 요청부터 tool_result 에 들어갔다.
- 판정 4: npm test pass 35 fail 0(worktree · 공유 트리 모두).
- 판정 1(peer-bridge 수신)은 c7 결정대로 만들지 않아 확인하지 않았다. 판정 2(outbox 에 남는다)는 아래 skill-kanban 사정으로 지금 성립하지 않는다. 메인 쪽 uk inbox main --all 로 카드의 progress 코멘트를 읽을 수 있는 것은 확인했다.

skill-kanban 쪽에 필요한 것(고치지 않았다)
- lib/agents.mjs:15 의 callerSessionId 가 CLAUDE_CODE_SESSION_ID 만 읽는다. k29 c3 2.3 대로 UK_SESSION_ID ?? CLAUDE_CODE_SESSION_ID 로 읽고 UK_EXECUTOR 로 실행기를 알아야 한다.
- lib/commands/comment.mjs:41-44 · 56-57 은 카드 세션 여부와 from 을 claude agents --json 의 이름으로 정한다. claude-peer 카드(UK_SESSION_ID=<uuid> · UK_EXECUTOR=claude-peer, CLAUDE_CODE_SESSION_ID 없음)에서 --from 없이 부르면 「claude agents --json 에 이 세션 이름이 없다. --from 을 준다」 와 함께 종료 코드 2 로 끝난다(임시 보드에서 실행해 확인했다). --from 을 주어도 outbox 에 적지 않는다.
- 그래서 카드 프롬프트의 uk comment 줄(--from 없음)은 지금 claude-peer 카드에서 실패한다. 실행기별 세션 목록(claude-peer cards --json)으로 이름을 찾거나 프롬프트에 --from k<id> 를 넣어야 한다.

worktree: 남은 파일 16개가 공유 트리와 같은 것을 cmp 로 확인한 뒤 git -C … reset -q --hard 를 했다. 그 명령이 intent-to-add 로 올린 src/kanban.mjs 도 지웠다. 그다음 git worktree remove(--force 없이) · git branch -d worktree-k36-kanban-comments 로 지웠다. 공유 트리의 src/kanban.mjs 는 그대로 있다.

함께 알림: src/card.mjs(k35)가 상태 · 대화 기록 · 로그 파일을 umask 022 로 만들어 -rw-r--r-- 다. API 키는 적히지 않지만 대화 기록에 도구 출력이 남는다. 폴더 0700 · 파일 0600 이 맞다고 본다. 이 카드 범위 밖이라 고치지 않았다.
