---
id: 40
type: bug
title: "card: 상대 경로 CLAUDE_PEER_CARDS_DIR 이 --cwd 와 다르면 worker 가 ENOENT"
priority: low
tags: [model:standard, effort:medium]
depends_on: [39]
collection: [27]
created_at: 2026-12-11T04:06:10Z
updated_at: 2026-12-11T04:07:40Z
completed_at: 2026-12-11T04:07:40Z
status_history: [2026-12-11T04:06:10Z to-do, 2026-12-11T04:06:12Z in-progress, 2026-12-11T04:07:18Z in-review, 2026-12-11T04:07:40Z done]
session: b9f699c2-37b9-44fb-af02-963e6c6c18a7
session_started_at: 2026-12-11T04:06:11Z
---

## 목표

`CLAUDE_PEER_CARDS_DIR` 이 상대 경로이고 `card --cwd` 가 다른 폴더면 worker 가 ENOENT 로 죽어 `card` 가 종료 코드 1 로 끝난다(k39 c3 「범위 밖 발견」). launcher 와 worker 의 작업 폴더가 달라 같은 상대 경로가 다른 폴더를 가리키기 때문이다. `resolveCardsDir`(`src/card.mjs`)가 상대 경로를 launcher 의 `process.cwd()` 기준 절대 경로로 정하고, worker 에는 그 절대 경로를 넘긴다(환경 변수든 상태 파일이든 지금 worker 가 폴더를 받는 방법에 맞춘다).

## 범위

`src/card.mjs`. `README.md` 의 `CLAUDE_PEER_CARDS_DIR` 설명에 「상대 경로는 실행한 폴더 기준」 한 줄(영어 · 한국어). 그 밖의 파일은 고치지 않는다.

## 끝난 판정

1. 가짜 API(`--base-url` 로컬 서버)로 `CLAUDE_PEER_CARDS_DIR=rel-cards node bin/claude-peer.mjs card … --cwd <다른 임시 폴더>` 를 실행해 종료 코드 0, 상태 `done`, 카드 파일이 실행한 폴더 아래 `rel-cards/` 에 있다. 고치기 전 코드로 같은 실행이 종료 코드 1 인 것을 먼저 보인다.
2. `cards --json --all` · `stop` 을 같은 상대 경로로 실행한 폴더에서 부르면 그 카드를 찾는다.
3. 일부러 깨 본 확인 한 번(절대 경로로 바꾸는 줄을 빼면 1 이 실패한다), 되돌린다.
4. `npm test` 종료 코드 0.

## 참고

- k35 · k38 · k39 카드: `kanban/4-done/`.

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

### c1 [assign] from=main to=k40 at=2026-12-11T04:06:12Z

claude --bg 로 시작했다. session=b9f699c2-37b9-44fb-af02-963e6c6c18a7 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k40 to=main at=2026-12-11T04:07:17Z

고치기 전 종료 코드 1 재현, src/card.mjs · README.md 수정 후 git apply, 공유 작업 트리에서 확인과 npm test 완료. 다음: [result] 작성.

### c3 [result] from=k40 to=main at=2026-12-11T04:07:18Z

수정 완료. 커밋 · push 없음, 바꾼 파일은 작업 트리에 있다.

변경
- src/card.mjs resolveCardsDir: CLAUDE_PEER_CARDS_DIR 이 있으면 path.resolve 로 launcher 의 cwd 기준 절대 경로를 반환한다. worker 는 launchCard 가 넘기는 환경 변수 CLAUDE_PEER_CARDS_DIR 로 그 절대 경로를 받는다(전달 코드는 그대로).
- README.md 영어 · 한국어: 「상대 경로는 --cwd 가 아니라 claude-peer 를 실행한 폴더 기준」.

확인(가짜 API 로컬 서버, HOME · PBRIDGE_HOME · PEER_BRIDGE_HOME 은 임시 폴더, 실제 API 비용 $0)
1. 고치기 전: card 종료 코드 1, ENOENT open rel-cards/<id>.json. 고친 뒤(공유 트리): 종료 코드 0, state done, exitReason end_turn, json · jsonl · log 가 실행한 폴더의 rel-cards/ 에 있고 --cwd 폴더에는 rel-cards 가 없다.
2. 같은 상대 경로로 실행한 폴더에서 cards --json --all 이 카드를 찾는다. stop 은 끝난 카드에 'was not running: state done', 실행 중 카드(응답 8초 지연)에 'stopped <id> (k0)', 둘 다 종료 코드 0.
3. 일부러 깨기: 사본에서 path.resolve 를 빼면 card 종료 코드 1, 같은 ENOENT. 사본에서만 했으므로 공유 트리는 되돌릴 것이 없다.
4. npm test 종료 코드 0 (35 pass · 0 fail).

작업 방식 차이: worktree 대신 $CLAUDE_JOB_DIR/tmp 의 사본에서 고쳤다(src/card.mjs 가 미추적 파일이라 worktree 에 없다). 적용 전 대상 두 파일이 기준 사본과 같음(cmp)과 git apply --check 통과를 확인했다. 지울 worktree · 브랜치는 없고 남은 프로세스도 없다.
