---
id: 39
type: bug
title: "card: 빨리 끝난 worker 를 실패로 보고, 사용자 지정 카드 폴더 권한을 바꿈"
priority: medium
tags: [model:standard, effort:medium]
depends_on: [38]
collection: [27]
created_at: 2026-12-11T04:01:15Z
updated_at: 2026-12-11T04:06:08Z
completed_at: 2026-12-11T04:06:08Z
status_history: [2026-12-11T04:01:15Z to-do, 2026-12-11T04:01:20Z in-progress, 2026-12-11T04:05:43Z in-review, 2026-12-11T04:06:08Z done]
session: a8cb93c7-81b7-4fe8-bad6-b43e76c7b50f
session_started_at: 2026-12-11T04:01:19Z
---

## 목표

`claude-peer card` 의 두 결함을 고친다(k38 c4 「범위 밖 발견」 · 「알아둘 것」).

1. `launchCard` 는 worker 가 짧은 시간(`POLL_MS` 100ms 안팎) 안에 끝나면, 상태 파일이 `done` 이어도 `Card worker exited` 로 종료 코드 1 을 낸다. worker 가 끝난 것을 보면 상태 파일을 다시 읽어, worker 가 적은 최종 상태(`done` · `blocked` · `failed` · `stopped`)가 있으면 그것을 결과로 삼는다. 상태 파일이 없거나 pid 를 적기 전에 끝났을 때만 실패로 본다.
2. `ensureCardsDir`(`src/card.mjs`)가 이미 있는 폴더를 무조건 0700 으로 바꾼다. 그래서 `CLAUDE_PEER_CARDS_DIR` 에 사용자가 다른 용도로 쓰는 폴더(예: 홈 · 공유 폴더)를 주면 그 폴더의 권한이 바뀐다. 기본 폴더(`~/.claude-peer/cards`)와 claude-peer 가 이번에 새로 만든 폴더만 0700 으로 맞춘다. `CLAUDE_PEER_CARDS_DIR` 로 받은 이미 있는 폴더는 권한을 바꾸지 않고, group · other 권한 비트가 있으면 stderr 에 경고 한 줄을 내고 `doctor` 의 `warnings` 에도 같은 내용을 넣는다. 폴더 안의 카드 파일(UUID 이름) 0600 처리는 지금처럼 한다.

## 범위

`src/card.mjs`, `bin/claude-peer.mjs`(doctor 경고), `README.md`(카드 세션 절의 권한 문장, 영어 · 한국어). 그 밖의 파일은 고치지 않는다.

## 하지 않을 것

- `run_command` 의 격리(sandbox)는 이 카드에서 다루지 않는다(사용자 결정 대기).
- 사용자의 실제 `~/.claude-peer/cards` 를 시험에 쓰지 않는다. 확인은 `CLAUDE_PEER_CARDS_DIR` 을 `mktemp -d` 아래로 준다.

## 끝난 판정

1. 가짜 API(`--base-url` 로컬 서버, 첫 응답이 바로 `end_turn`)로 `card` 를 10번 돌려 10번 모두 종료 코드 0, 상태 `done` 이다. 고치기 전 코드로 같은 실행에서 종료 코드 1 이 나오는 것을 먼저 보인다(재현이 안 되면 worker 가 끝나는 시점을 늦추거나 앞당기는 방법을 적고 재현한다).
2. 닫힌 포트를 `--base-url` 로 주면 지금처럼 `failed` 다.
3. 0755 로 미리 만든 폴더를 `CLAUDE_PEER_CARDS_DIR` 로 주면 실행 뒤에도 0755 이고 stderr 에 경고가 있으며, `doctor --json` 의 `warnings` 에 같은 내용이 있다. 새 경로(없는 폴더)를 주면 0700 으로 만들어진다. 기본 폴더 경로는 `HOME` 을 `mktemp -d` 로 바꿔 확인한다.
4. 일부러 깨 본 확인을 1 · 3 에서 한 번씩 하고 되돌린다.
5. `npm test` 종료 코드 0.

## 참고

- k35(카드 명령), k38(카드 파일 권한) 카드: `kanban/4-done/`.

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

### c1 [assign] from=main to=k39 at=2026-12-11T04:01:20Z

claude --bg 로 시작했다. session=a8cb93c7-81b7-4fe8-bad6-b43e76c7b50f model=sonnet(model:standard) effort=medium

### c2 [answer] from=main to=k39 at=2026-12-11T04:03:15Z

메인 세션 알림: k20 이 공유 작업 트리의 bin/claude-peer.mjs(runAsk 를 buildAgent 로, printHelp 의 --thread 줄 삭제)와 src/agent.mjs(systemExtra 삭제), test/bridge.test.mjs 를 바꿨다. 네 worktree 기준 사본의 bin/claude-peer.mjs 와 다르므로, 적용 전에 bin/claude-peer.mjs 변경을 지금 공유 트리의 파일 위에서 다시 만들고 cmp 와 git apply --check 를 다시 본다. README.md 는 k20 이 바꾸지 않았다.

### c3 [result] from=k39 to=main at=2026-12-11T04:05:43Z

k39 완료. 공유 작업 트리에 git apply 로 적용, 커밋 안 함. 변경: src/card.mjs, bin/claude-peer.mjs, README.md(영어·한국어).
1) launchCard: pid 가 일치하거나 상태가 working·idle 이 아니면(worker 가 적은 최종 상태) 결과로 삼는다. 원인: 끝난 worker 가 pid 를 null 로 되돌림.
2) 권한: 기본 폴더와 이번에 만든 폴더만 0700. 이미 있는 CLAUDE_PEER_CARDS_DIR 폴더는 그대로 두고, group·other 비트가 있으면 card 의 stderr 경고 + doctor warnings(cardsDirWarning). 카드 파일 0600 은 그대로. win32 는 경고 안 함.
확인(가짜 API 로컬 서버, 임시 HOME·카드 폴더, 실제 API 비용 $0): 고치기 전 10회 중 3회가 state=done 인데 exit 1 → 고친 뒤 공유 트리에서 10/10 exit 0 done. POLL_MS=1000 으로 깨면 옛 조건 4/4 exit 1, 새 조건 4/4 exit 0. 닫힌 포트=failed(fetch failed). 0755 폴더는 실행·stop 뒤에도 0755, stderr·doctor --json 에 경고; 새 폴더 0700; 기본 폴더(0755 선생성) 0700. chmod 조건과 경고를 깨면 폴더 700·경고 없음으로 보이는 것 확인 후 원복. npm test 35/35 exit 0.
worktree·브랜치는 지움(--force 없이; 복사해 둔 사본이 공유 트리와 같은 것을 cmp 로 확인하고 checkout·clean 한 뒤).
범위 밖 발견(안 고침): CLAUDE_PEER_CARDS_DIR 이 상대 경로이고 --cwd 가 다르면 worker 가 ENOENT 로 죽어 card 가 exit 1. resolveCardsDir 에서 path.resolve 하면 해결.
