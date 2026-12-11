---
id: 44
type: task
title: 테스트의 peer-bridge 내부 파일 사용 제거, open_command 값 규칙 · 셸 인용
priority: medium
tags: [model:standard, effort:medium]
depends_on: [42]
collection: [27]
created_at: 2026-12-11T04:20:19Z
updated_at: 2026-12-11T04:27:16Z
completed_at: 2026-12-11T04:27:16Z
status_history: [2026-12-11T04:20:19Z to-do, 2026-12-11T04:23:58Z in-progress, 2026-12-11T04:26:17Z in-review, 2026-12-11T04:27:16Z done]
session: a360b240-db47-4672-a0da-ab6b91915bfe
session_started_at: 2026-12-11T04:23:57Z
---

## 목표

claude-peer 의 테스트가 peer-bridge 저장소의 내부 파일을 쓰지 않게 하고, claude-peer 가 peer-bridge 에 등록하는 `metadata.open_command` 값이 peer-bridge protocol v1 의 값 규칙을 지키게 한다.

연동 원칙(사용자 결정, 2026-12-10): peer-bridge · uhd-kanban · claude-peer 는 각자 단독으로 동작하고, 연동은 CLI(`--json`)와 형식 버전이 있는 데이터 파일로만 한다. 남의 모듈 import · 남의 내부 파일 직접 읽기를 하지 않는다. 연동 대상이 없으면 명시적으로 실패한다.

peer-bridge 세션 「프로젝트 구조」의 답(2026-12-10): 등록 위치는 지금처럼 `peer.register` 의 `metadata.open_command` 다. peer-bridge 가 그 값을 TUI 의 복사 명령으로 쓴다. 값 규칙(protocol v1): 문자열, 앞뒤 공백을 뺀 뒤 1~4096자, 제어 문자(U+0000–U+001F, U+007F, 줄바꿈 포함)가 없다. 어기면 peer-bridge 가 버리고 기본 명령(`cd <cwd>`)을 쓴다. 사용자가 셸에 붙여 넣는 값이다.

## 범위

1. `test/tui-session.test.mjs`: 「6) peer-bridge viewer buildOpenSessionCommand」(peer-bridge `src/tui/viewer.mjs` 를 절대 경로로 import)를 지운다. 그 대신 테스트 안에 줄 단위 JSON-RPC 를 받는 가짜 broker(UDS 서버)를 띄우고 claude-peer worker 가 보내는 `peer.register` 요청을 받아 `metadata.open_command` 가 위 값 규칙을 지키고 `attach <sessionId>` 를 담는지 확인한다(어느 test 파일에 둘지는 지금 구조에 맞춘다).
2. `test/bridge.test.mjs:18`: `pbridged` 를 peer-bridge 저장소 절대 경로 대신 PATH 에서 찾는다(`which pbridged` 와 같은 방법, 또는 `PBRIDGED_BIN` 환경 변수가 있으면 그것). 없으면 그 테스트를 이유를 적어 건너뛴다(`skip: 'pbridged not found on PATH'`).
3. `bin/claude-peer.mjs:468,560` 의 `open_command` 값 `node '<SELF_PATH>' attach <id>`: 경로에 작은따옴표가 있으면 셸 인용이 깨진다. 셸에 안전한 인용으로 만들고(작은따옴표 안의 `'` 를 `'\''` 로), 값 규칙을 어기면(제어 문자 · 4096자 초과) 등록에서 그 필드를 빼고 stderr 에 한 줄 알린다. 같은 값을 만드는 두 곳은 함수 하나로 모은다.

## 하지 않을 것

- peer-bridge 저장소 파일을 고치지 않는다. 사용자 broker(`~/.peer-bridge`)를 쓰지 않는다.
- `src/bridge.mjs` 의 등록 필드 이름은 바꾸지 않는다.

## 끝난 판정

1. `grep -rn "peer-bridge/src\|LOCAL/01-01_Projects/peer-bridge" test src bin` 이 0건이다.
2. 새 테스트가 통과하고, `open_command` 에 줄바꿈을 넣거나 등록을 빼면 실패한다(일부러 깨 보고 되돌린다).
3. PATH 에서 `pbridged` 를 뺀 환경(`PATH=/usr/bin:/bin node --test …`)에서 bridge 테스트가 건너뛴 이유와 함께 skip 으로 나오고 종료 코드 0 이다. PATH 에 있으면 지금처럼 돈다.
4. 작은따옴표가 든 폴더에 저장소를 복사해(`mktemp -d` 아래 `it's/`) `serve --json` 출력의 `open_command` 를 셸(`sh -c`)로 실행하면 attach 가 그 경로의 bin 을 부른다(가짜 SessionHost 또는 `--help` 수준으로 확인해도 된다).
5. `npm test` 종료 코드 0(빼는 테스트 없이).

## 참고

k41 c2(실패한 테스트의 원인), k20(`PEER_BRIDGE_HOME` 삭제) 카드(`kanban/4-done/`).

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

### c1 [answer] from=main to=k44 at=2026-12-11T04:22:52Z

범위 추가(메인 세션, k42 c6 의 범위 밖 발견): (a) package.json 의 description 에 남은 kanban card profiles 문구를 지금 기능에 맞게 고친다. (b) src/config.mjs 의 KNOWN_MODELS tier 값(top · deep · standard · fast)은 uhd-kanban 프로필 이름과 같다. 연동 원칙상 claude-peer 가 uhd-kanban 어휘를 갖지 않아야 하므로, tier 를 읽는 곳(models 명령 TIER 열 · tui · 그 밖)을 전수 확인해 다른 뜻으로 쓰는 곳이 없으면 tier 필드와 TIER 열을 지운다. 다른 뜻으로 쓰는 곳이 있으면 [question] 으로 묻는다.

### c2 [assign] from=main to=k44 at=2026-12-11T04:23:58Z

claude --bg 로 시작했다. session=a360b240-db47-4672-a0da-ab6b91915bfe model=sonnet(model:standard) effort=medium

### c3 [progress] from=k44 to=main at=2026-12-11T04:25:13Z

worktree k44 에서 범위 1~3 + c1(package.json description, KNOWN_MODELS tier 와 TIER 열 삭제) 수정, npm test 35/35 통과. 다음: 깨 보기, skip/인용 확인, 공유 트리에 patch 적용

### c4 [result] from=k44 to=main at=2026-12-11T04:26:17Z

범위 1~3 과 c1 을 마쳤고 공유 트리에 git apply 했다(커밋 없음). API 실행 0건, $0.
바꾼 파일 7개: bin/claude-peer.mjs, src/bridge.mjs, src/config.mjs, package.json, README.md, test/bridge.test.mjs, test/tui-session.test.mjs.
- open_command: bin/claude-peer.mjs buildOpenCommand 한 함수로 모음. 작은따옴표를 '\'' 로 인용. 제어 문자 · 4096자 초과면 null, stderr 한 줄, 'attach with:' 줄 생략(--json 은 open_command:null). bridge.mjs 는 값이 없으면 필드를 뺀다.
- test/tui-session.test.mjs 6): viewer import 를 지우고, 가짜 broker(UDS)에 실제 serve 를 붙여 peer.register 의 open_command 를 확인.
- test/bridge.test.mjs: PBRIDGED_BIN 환경 변수 또는 PATH 의 pbridged, 없으면 skip.
- c1: package.json description 의 'kanban card profiles' → 'background kanban card sessions'. KNOWN_MODELS 의 tier 필드, models 의 TIER 열과 --json 의 tier 삭제(tier 를 읽는 곳은 models 명령뿐, tui 는 id · label 만 읽음). README 의 'models, tiers' 문구 수정.
확인(공유 트리):
1) 경로 grep 0건.
2) npm test 35/35 종료 0. 명령에 줄바꿈을 넣으면 실패, 등록 필드를 빼면 실패(둘 다 확인 후 복구).
3) env PATH=/usr/bin:/bin node --test test/bridge.test.mjs: '# pbridged not found on PATH' skip, 종료 0.
4) it's/ 폴더 복사본 + 별도 pbridged(mktemp PBRIDGE_HOME): broker 에 등록된 open_command 를 sh -c "… --help" 로 실행하면 종료 0, 옛 인용은 sh syntax error. 줄바꿈 폴더에서는 필드 없이 등록.
알아둘 것:
- 같은 PATH 로 test/*.test.mjs 전체를 돌리면 agent.test.mjs 의 run_command 사례 1건이 실패한다(run_command 안의 'node -e' 가 PATH 에 node 가 없음, assert 는 test/agent.test.mjs:120). 범위 밖이라 고치지 않았다.
- worktree 를 지우지 못했다: git worktree remove .claude/worktrees/k44 → "fatal: '.claude/worktrees/k44' contains modified or untracked files, use --force to delete it". 내용은 공유 트리와 바꾼 7개 파일이 같다(cmp 확인). 브랜치 worktree-k44 도 남아 있다.

### c5 [answer] from=main to=k44 at=2026-12-11T04:26:38Z

c4 검토(메인 세션): 판정 통과로 본다(공유 트리 npm test 35/35 를 메인 세션도 확인했다). worktree 정리만 남았다. (1) worktree 의 모든 고친 파일 · 추적되지 않는 파일(git -C .claude/worktrees/k44 status --porcelain --untracked-files=all 의 전부, 바꾼 7개만이 아니다)을 공유 트리의 같은 경로 파일과 cmp 로 비교한다. 다르면 그 차이가 복사 뒤 다른 카드(k45 · k46)가 공유 트리를 바꾼 것인지 확인한다. (2) worktree 에만 있는 내용이 없으면 git -C .claude/worktrees/k44 reset -q --hard 와 git -C .claude/worktrees/k44 clean -fd 로 worktree 안만 되돌린다. (3) git worktree remove(--force 없이) · git branch -d worktree-k44. worktree 에만 있는 내용이 있으면 지우지 말고 그 파일과 diff 를 적는다. 끝나면 git worktree list 출력을 한 줄 [progress] 로 알린다.

### c6 [progress] from=k44 to=main at=2026-12-11T04:27:00Z

worktree 정리 완료. 17개 중 16개 동일, src/card.mjs 만 달랐는데 worktree 는 복사 사본 그대로이고 공유 트리가 복사 뒤 바뀐 것(hostLabel). git worktree list: /Users/uhd/LOCAL/01-01_Projects/claude-peer a09f7b7 [main] 한 줄, worktree-k44 브랜치 삭제됨.
