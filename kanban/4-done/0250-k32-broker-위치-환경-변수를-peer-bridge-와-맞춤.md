---
id: 32
type: bug
title: broker 위치 환경 변수를 peer-bridge 와 맞춤
priority: medium
tags: [model:standard, effort:medium]
depends_on: [16]
collection: [13]
created_at: 2026-12-10T05:51:27Z
updated_at: 2026-12-10T06:04:04Z
completed_at: 2026-12-10T06:04:04Z
status_history: [2026-12-10T05:51:27Z to-do, 2026-12-10T06:02:22Z in-progress, 2026-12-10T06:03:44Z in-review, 2026-12-10T06:04:04Z done]
session: 27fca9f4-1e98-4752-948a-f03219f7c64a
session_started_at: 2026-12-10T06:02:21Z
---

## 목표

claude-peer 가 peer-bridge 와 다른 환경 변수 이름으로 broker 위치를 정하는 결함을 고친다.

- peer-bridge(`~/LOCAL/01-01_Projects/peer-bridge/src/config.mjs:80`)는 `PBRIDGE_HOME` 만 읽는다. `PEER_BRIDGE_HOME` · `PEER_BRIDGE_SOCK` · `PBRIDGE_SOCK` 은 peer-bridge 의 `src` · `bin` 에서 `grep` 으로 0건이었다.
- claude-peer 의 `src/config.mjs` 는 `resolveBrokerSockPath` 와 `loadConfig` 에서 `PEER_BRIDGE_SOCK` · `PBRIDGE_SOCK` · `PEER_BRIDGE_HOME` 을 먼저 읽고 `PBRIDGE_HOME` 을 그 뒤에 읽는다. `PEER_BRIDGE_HOME` 만 설정한 환경에서 claude-peer 는 `pbridged` 가 듣지 않는 소켓에 연결한다.

고칠 것: broker 위치를 peer-bridge 와 같은 규칙으로 정한다. 먼저 peer-bridge 의 `src/config.mjs` 를 읽어 홈 디렉터리 · 소켓 경로 · Windows named pipe 이름을 정하는 규칙 전체를 확인하고, claude-peer 의 `resolveBrokerSockPath` 가 그것과 같은 결과를 내게 한다. peer-bridge 가 읽지 않는 이름(`PEER_BRIDGE_HOME` 등)은 지운다. 명시적 소켓 경로는 CLI `--sock` 과 config.json `sockPath` 로만 받는다. `.env.example` · `README.md` 에 그 이름이 있으면 함께 고친다.

## 범위

`src/config.mjs` · `.env.example` · `README.md`(환경 변수 표만).

## 끝난 판정 (실제 실행)

1. `PBRIDGE_HOME=$(mktemp -d)` 로 `pbridged` 를 띄우고 같은 환경 변수로 `node bin/claude-peer.mjs doctor --json` 의 `daemon_reachable` 이 `true` 다.
2. 같은 상태에서 `PEER_BRIDGE_HOME` 만 다른 경로로 더 줘도 결과가 같다.
3. `node -e` 로 claude-peer 의 `resolveBrokerSockPath()` 와 peer-bridge 의 같은 계산 결과가 같은 문자열이다(darwin, `platform: 'win32'` 두 경우).
4. `npm test` 종료 코드 0.

## 모든 코드 카드에 걸리는 규칙

- 커밋 · push 를 하지 않는다. 바꾼 파일은 작업 트리에 그대로 둔다.
- 다른 카드 세션이 같은 작업 트리에서 동시에 돈다. 「범위」 밖의 파일은 고치지 않는다.
- 편집 도구가 공유 작업 트리를 막으면 worktree 에서 고치고 diff 를 `git apply` 한다. 적용 전 대상 파일이 기준 사본과 같은지 확인한다. 끝난 뒤 `git worktree remove`(`--force` 없이)와 `git branch -d` 로 지운다. `--force` 가 필요하면 지우지 말고 출력을 `[result]` 에 적는다. 이 저장소는 `core.precomposeunicode=false` 라 untracked 중복 문제는 없어졌다.
- broker 가 필요한 확인은 `PBRIDGE_HOME` 과 `PEER_BRIDGE_HOME` 을 같은 `mktemp -d` 로 주고 `pbridged` 를 따로 띄워 한다(`pbridged` 는 `PBRIDGE_HOME` 만 읽는다). 사용자 broker(`~/.peer-bridge`)에 등록하지 않는다.
- 확인에 쓴 출력이 실패도 보이는지 한 번 일부러 깨 보고 되돌린다. `npm test` 종료 코드 0.
- 이 저장소는 전역 code-style 규칙과 단위 시험 금지의 예외다(2026-12-09 사용자 결정). 지금 파일의 스타일을 따른다.

## Comments

### c1 [user-decision] from=main to=k32 at=2026-12-10T06:00:07Z

사용자 결정(2026-12-09): 카드 세션은 worktree 에서 만든 patch 를 공유 작업 트리에 Bash 의 git apply 로 적용해도 된다(격리 guard 에 대한 사용자 허용). 조건: (1) 적용 전 대상 파일이 그 patch 의 기준 사본과 같은지 확인한다(git apply --check 통과, 다른 카드가 같은 자리를 고쳤으면 멈추고 [question]). (2) 적용 뒤 공유 트리에서 끝난 판정의 확인과 npm test 를 다시 돌린다. (3) worktree 는 미커밋 변경을 git checkout -- 으로 되돌린 뒤 git worktree remove(--force 없이) · git branch -d 로 지운다. 잠긴(locked) worktree 는 git worktree unlock 뒤 지운다. --force 가 필요하면 지우지 말고 출력을 적는다.

### c2 [assign] from=main to=k32 at=2026-12-10T06:02:22Z

claude --bg 로 시작했다. session=27fca9f4-1e98-4752-948a-f03219f7c64a model=sonnet(model:standard) effort=medium

### c3 [result] from=k32 to=main at=2026-12-10T06:03:44Z

완료(미커밋). src/config.mjs: resolveBrokerSockPath 가 peer-bridge getConfig() 와 같은 규칙(환경 변수는 PBRIDGE_HOME 만, 명시 homeDir 의 win32 는 path.resolve 안 함). PEER_BRIDGE_HOME·PEER_BRIDGE_SOCK·PBRIDGE_SOCK 읽기와 .env 의 PEER_BRIDGE_HOME 제거, 명시 소켓은 --sock·config.json sockPath 만. .env.example: PBRIDGE_HOME 대입 예시를 '셸 환경 변수로 설정, .env 는 읽지 않음' 주석으로 바꿈(.env 의 값은 pbridged 도 claude-peer 도 읽지 않았다). README.md 는 해당 이름 0건이라 안 고침. 확인(공유 트리): (1) doctor daemon_reachable=true (2) PEER_BRIDGE_HOME·PEER_BRIDGE_SOCK·PBRIDGE_SOCK 을 다른 값으로 줘도 true, 같은 소켓 (3) peer-bridge 와 비교 24가지(darwin·win32) 불일치 0 (4) npm test exit 0, 34 pass. 실패 확인: PBRIDGE_HOME 을 빈 디렉터리로 주면 false, 수정 전 코드는 판정 2 환경에서 false·비교 24/24 불일치. worktree·브랜치 삭제함. 참고(범위 밖, 안 고침): test/bridge.test.mjs:47 이 아직 PEER_BRIDGE_HOME 을 daemon env 에 넣는다(효과 없음).
