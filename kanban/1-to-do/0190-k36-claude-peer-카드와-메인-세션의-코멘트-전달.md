---
id: 36
type: task
title: claude-peer 카드와 메인 세션의 코멘트 전달
priority: high
tags: [model:deep, effort:medium]
depends_on: [35]
collection: [27]
created_at: 2026-12-10T06:01:55Z
updated_at: 2026-12-10T06:01:55Z
status_history: [2026-12-10T06:01:55Z to-do]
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
