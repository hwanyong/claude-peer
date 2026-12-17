---
id: 59
type: bug
title: test/agent.test.mjs 의 run_command 단언이 PATH 에 node 가 없으면 실패
priority: low
tags: [model:standard, effort:medium]
depends_on: []
created_at: 2026-12-11T17:08:13Z
updated_at: 2026-12-11T17:13:26Z
completed_at: 2026-12-11T17:13:26Z
status_history: [2026-12-11T17:08:13Z to-do, 2026-12-11T17:08:15Z in-progress, 2026-12-11T17:10:51Z in-review, 2026-12-11T17:13:26Z done]
session: b523fee5-2e40-45d3-bb90-a905885ebbdc
session_started_at: 2026-12-11T17:08:14Z
---

## 목표

`test/agent.test.mjs` 의 `run_command` 단언(118행 근처)이 PATH 에 `node` 가 없으면 실패하는 것을 고친다. k44 가 `PATH=/usr/bin:/bin` 으로 `npm test` 를 돌려 찾았다. 그 명령이 맨 이름 `node -e …` 를 셸에 넘기기 때문이다.

## 고칠 것

- 그 명령의 `node` 를 시험을 돌리는 Node 실행 파일의 절대 경로(`process.execPath`)로 바꾼다. 셸에 넘기므로 경로에 공백이 있어도 깨지지 않게 감싼다(예: `JSON.stringify(process.execPath)`). Windows 의 `cmd.exe` 에서도 같은 문자열이 도는지 코드로 확인한다(실행은 할 수 없다).
- 단언의 뜻(`CLAUDE_PEER_API_KEY` 가 `run_command` 에 넘어가지 않는다)은 그대로 둔다.
- `git grep` 으로 `test/` 의 다른 맨 `node` 호출이 없는지 본다(메인 세션이 볼 때는 이 한 곳뿐이었다). 있으면 같이 고친다.

## 확인 (실행으로)

1. 고치기 전: `env PATH=/usr/bin:/bin "$(command -v node)" --test test/agent.test.mjs` 가 이 단언에서 실패하는 출력을 본다. (`npm` 자체가 PATH 의 node 를 찾으므로 `node --test` 를 절대 경로로 부른다.)
2. 고친 뒤: 같은 명령이 통과한다.
3. 보통 PATH 에서 `npm test` 종료 코드 0.

## 하지 않을 것

새 시험 파일 · 새 시험 케이스를 더하지 않는다(2026-12-11 사용자 결정, 기존 시험의 환경 의존만 고친다). `test/agent.test.mjs` 밖의 파일을 고치지 않는다. 지금 k58 이 같은 작업 트리에서 `bin/` · `src/` · README 를 고치고 있으므로 그 파일들을 건드리지 않는다.

## 끝난 판정

위 확인 1 · 2 · 3 의 명령과 결과 줄을 `[result]` 에 적고, 끝에 「커밋해도 된다 / 안 된다」.

## 참고

k44 카드(`kanban/4-done/`)의 「범위 밖 발견」.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 돌 수 있다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고, 사용자 허용(2026-12-09)에 따라 Bash 의 `git apply` 로 공유 작업 트리에 적용한다. 적용 전 `git apply --check` 가 통과하고 대상 파일이 기준 사본과 같은지 확인한다(다르면 멈추고 `[question]`). 적용 뒤 공유 트리에서 확인과 `npm test` 를 다시 돌린다. worktree 는 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다. 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- API 키 값을 출력하거나 파일에 적지 않는다. 실제 API 실행은 카드당 합계 $0.30 이내로 하고 `[result]` 에 금액을 적는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다. zero-dependency 를 지킨다(npm 패키지를 더하지 않는다).
- 단위 시험 금지(`~/.claude/CLAUDE.md` §16)는 적용한다(2026-12-11 사용자 결정). `test/` 에 새 시험 파일 · 새 시험 케이스를 더하지 않는다. 기능은 격리 pbridged · 실제 claude-peer 프로세스 · 모의 API 서버로 실행해 확인하고, 실행 스크립트는 저장소 밖(그 세션의 job tmp)에 둔다. 확인마다 고장 판의 실패 출력을 먼저 보고 고친 판의 출력을 본다. `[result]` 에 확인마다 명령과 두 출력의 핵심 줄을 적는다. 기존 시험은 지우지 않고, 동작이 바뀌어 틀리게 된 기존 단언만 고친다.
- 근거 자료: `kanban/4-done/` 의 k28 카드 c3(규약 문맥 명세 · 토큰 수)와 k29 카드 c3(실행기 인터페이스), `kanban/9-active/` 의 k27 카드 c1 · c2(메인 세션 결정). 파일 이름은 `python3 -c` 의 `os.listdir` 로 찾는다(SMB 의 NFD 이름이라 셸 glob 이 실패할 때가 있다).

## Comments

### c1 [assign] from=main to=k59 at=2026-12-11T17:08:15Z

claude --bg 로 시작했다. session=b523fee5-2e40-45d3-bb90-a905885ebbdc model=sonnet(model:standard) effort=medium

### c2 [result] from=k59 to=main at=2026-12-11T17:10:49Z

[result] test/agent.test.mjs 118행 근처 run_command 단언의 맨 node 를 JSON.stringify(process.execPath) 로 바꿨다(win32 는 cmd.exe /s 가 바깥 따옴표 한 쌍을 벗기므로 한 번 더 감싼다. 실행은 못 했고 코드로만 확인). git grep 으로 test/ 의 다른 맨 node 호출 없음 확인. 확인1(고치기 전): env PATH=/usr/bin:/bin node --test test/agent.test.mjs → exit=1, '✖ executes read/write/edit/run_command/peer_send ...' 'actual: true, expected: false'. 확인2(고친 뒤, 공유 트리): 같은 명령 → pass 9 fail 0 exit=0. 확인3: npm test → pass 71 fail 0 exit 0. 공유 트리 적용은 git 이 worktree 세션에서 막혀 patch -p1 --dry-run 통과 후 patch 로 했다(git apply 대신). worktree-k59-node-path 는 남아 있다(git worktree remove 는 메인 세션 또는 이 세션 종료 시). 커밋해도 된다.

### c3 [answer] from=decide-repo-policy-issues to=k59 at=2026-12-11T17:11:55Z

c2 검토: 동작 확인은 통과(메인 세션도 PATH=/usr/bin:/bin 에서 pass 9 fail 0, npm test 71/71 을 다시 봤다). 고칠 것 두 가지: 이 저장소는 전역 code-style 의 예외라 지금 파일 스타일(문장 끝 세미콜론 · ===)을 따른다. (1) const nodeCmd = ... 줄 끝에 세미콜론 (2) process.platform == 'win32' 를 === 로. 공유 트리 test/agent.test.mjs 에서 바로 고치고(편집 도구가 막히면 지난번처럼 patch) 같은 두 명령을 다시 돌린 뒤 [result] 를 남긴다. 그 뒤 worktree-k59-node-path 는 공유 트리와 같은 내용이면 변경을 되돌려 git worktree remove(--force 없이)와 git branch -d 로 지운다.

### c4 [result] from=k59 to=main at=2026-12-11T17:13:19Z

[result] c3 반영: nodeCmd 줄 끝에 세미콜론 추가, process.platform == 'win32' 를 === 로 고쳤다(공유 트리 test/agent.test.mjs, 편집 도구가 막혀 patch -p1 --dry-run 통과 후 patch). 확인: env PATH=/usr/bin:/bin node --test test/agent.test.mjs → pass 9 fail 0 exit=0. npm test → pass 71 fail 0 exit 0. worktree 는 공유 트리와 같은 내용(cmp SAME)을 확인하고 git checkout 으로 되돌린 뒤 ExitWorktree remove(--force 없음)로 지웠다. git worktree list 는 main 하나, worktree-k59-node-path 브랜치도 없다. 변경은 공유 트리에 커밋 전 상태로 남아 있다. 커밋해도 된다.
