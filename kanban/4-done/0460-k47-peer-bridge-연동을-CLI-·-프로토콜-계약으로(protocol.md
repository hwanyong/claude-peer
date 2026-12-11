---
id: 47
type: task
title: peer-bridge 연동을 CLI · 프로토콜 계약으로(protocol_version 확인, 소켓 경로는 pbridge daemon status --json)
priority: high
tags: [model:standard, effort:medium]
depends_on: [46]
collection: [27]
created_at: 2026-12-11T04:28:45Z
updated_at: 2026-12-11T04:31:55Z
completed_at: 2026-12-11T04:31:55Z
status_history: [2026-12-11T04:28:45Z to-do, 2026-12-11T04:28:47Z in-progress, 2026-12-11T04:31:43Z in-review, 2026-12-11T04:31:55Z done]
session: 9ddbfaf5-fb1e-4a4d-88b3-e1bbf39bd0f5
session_started_at: 2026-12-11T04:28:47Z
---

## 목표

claude-peer 와 peer-bridge 의 연동을 peer-bridge 의 CLI · 프로토콜 버전 계약으로 바꾼다(D6). 두 가지다.

1. broker 에 연결할 때 `daemon.ping` 응답의 `protocol_version` 을 확인한다. 아는 값(1)이 아니면 연결하지 않고 종료 코드로 실패한다.
2. broker 소켓 경로를 peer-bridge 규칙의 복제(`src/config.mjs` 의 `resolveBrokerSockPath`) 대신 `pbridge daemon status --json` 출력의 `sock_path` 로 정한다.

연동 원칙(사용자 결정, 2026-12-10): peer-bridge · uhd-kanban · claude-peer 는 각자 단독으로 동작하고, 연동은 CLI(`--json`)와 형식 버전이 있는 데이터 파일로만 한다. 남의 모듈 import · 남의 내부 파일 직접 읽기를 하지 않는다. 연동 대상이 없으면 명시적으로 실패한다.

## peer-bridge 쪽 계약 (2026-12-10 peer-bridge 세션 「프로젝트 구조」가 전달, peer-bridge 작업 트리에 반영됨 · 커밋 전)

- `daemon.ping` 응답: `{ pong: true, pid, protocol_version: 1 }`. `daemon.status` 응답과 `pbridge daemon status --json` 에도 `protocol_version` 이 있다.
- 필드가 없으면 0 으로 읽는다(지금 커밋된 판의 데몬). peer-bridge 의 자기 클라이언트는 이때 「pbridged (pid …) speaks protocol 0, this client speaks 1. Restart it: pbridge daemon stop && pbridge daemon start」 와 종료 코드 1 로 끝난다. claude-peer 도 같은 규칙(모르는 값이면 종료 코드로 실패, 메시지에 재시작 명령)을 쓴다.
- `pbridge daemon status --json` 은 데몬이 멈춰 있어도 `{ running: false, home_dir, sock_path }` 를 내고, 돌고 있으면 `home_dir` · `sock_path` 를 함께 낸다. `PBRIDGE_HOME` 환경 변수를 따른다.
- 이 Mac 의 PATH 의 `pbridge` · `pbridged` 는 `~/.nvm/versions/node/v26.10.0/lib/node_modules/peer-bridge/bin/` 을 거쳐 peer-bridge 작업 트리(`/Users/uhd/LOCAL/01-01_Projects/peer-bridge/bin/`)를 가리킨다. 그래서 작업 트리의 변경이 이미 적용된 판이다.

## 범위

- `src/bridge.mjs`: 연결(지금 `daemon.ping` 을 부르는 곳)에서 `protocol_version` 확인. 아는 버전 목록은 상수 하나로 둔다.
- `src/config.mjs` `resolveBrokerSockPath`: `--sock` · config.json `sockPath` 가 있으면 지금처럼 그것을 쓴다. 없으면 `pbridge daemon status --json` 을 셸 없이(`execFile`) 실행해 `sock_path` 를 쓴다. `pbridge` 를 찾지 못하거나 출력이 JSON 이 아니거나 `sock_path` 가 없으면, `--sock` 을 주라는 안내와 함께 명시적으로 실패한다. peer-bridge 규칙을 복제한 코드(홈 경로 해시 · win32 분기 등)는 지운다(죽은 코드 0).
- `bin/claude-peer.mjs` `doctor`: broker 의 `protocol_version` 과 소켓 경로를 얻은 방법(`--sock` · config · `pbridge daemon status --json`)을 출력에 넣는다.
- `README.md`(영어 · 한국어): 위 동작과 재시작 안내.
- `test/bridge.test.mjs`: 지금 구조에 맞춰 protocol 확인이 실제 `pbridged`(PATH)와 통과하는지. 가짜 broker 로 `protocol_version` 이 없을 때 · 2 일 때 실패하는지 확인하는 테스트를 더한다.

## 하지 않을 것

- peer-bridge 저장소 파일을 고치지 않는다. 사용자 broker(`~/.peer-bridge`)를 쓰지 않는다. 사용자 데몬을 멈추거나 다시 띄우지 않는다.

## 끝난 판정

1. 임시 `PBRIDGE_HOME`(= `PEER_BRIDGE_HOME`, 같은 `mktemp -d`)에서 PATH 의 `pbridged` 를 띄우고 `serve` 가 붙는다(등록 · task 처리 한 번).
2. 가짜 broker(`daemon.ping` 이 `protocol_version` 없음 · `2`)에 `serve` 가 붙으면 종료 코드 1 과 재시작 명령이 든 메시지로 끝나고 `peer.register` 를 보내지 않는다.
3. `--sock` 없이 `PBRIDGE_HOME=<임시>` 로 `doctor --json` 을 실행하면 소켓 경로가 `pbridge daemon status --json` 의 `sock_path` 와 같다. `PATH` 에서 `pbridge` 를 빼면 명시적 실패(안내 문구 포함)이고, `--sock` 을 주면 `pbridge` 없이 동작한다.
4. `grep -n "createHash\|\.peer-bridge" src/config.mjs` 로 복제 코드가 남지 않았음을 보인다(남는 것이 있으면 이유를 적는다).
5. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 알릴 것

사용자가 지금 띄워 둔 `~/.peer-bridge` 데몬이 protocol 0 판이면, 이 변경 뒤 `claude-peer serve` 가 그 데몬에 붙지 않는다(재시작 안내). 확인한 데몬 판정 결과(사용자 데몬에 `pbridge daemon status --json` 만 실행해 `protocol_version` 을 읽는 것은 해도 된다)를 `[result]` 에 적는다.

## 참고

k32(소켓 경로 규칙) · k44(테스트의 `pbridged` 경로) 카드(`kanban/4-done/`).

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

### c1 [assign] from=main to=k47 at=2026-12-11T04:28:47Z

claude --bg 로 시작했다. session=9ddbfaf5-fb1e-4a4d-88b3-e1bbf39bd0f5 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k47 to=main at=2026-12-11T04:30:02Z

계약 조사 끝: HEAD 판 peer-bridge 도 status --json 에 sock_path 를 낸다. 멈춘 데몬이면 pbridge 종료 코드 1 + JSON. 다음: 작업 사본($CLAUDE_JOB_DIR/tmp/work)에서 구현 후 git apply

### c3 [result] from=k47 to=main at=2026-12-11T04:31:43Z

D6 연동 변경 완료. 공유 작업 트리에 git apply 했고 커밋·push 없음. npm test 종료 코드 0(37/37).
바꾼 파일: src/config.mjs · src/bridge.mjs · src/index.mjs · bin/claude-peer.mjs · test/bridge.test.mjs · test/tui-session.test.mjs · README.md
동작: 소켓 경로는 --sock > config.json sockPath > `pbridge daemon status --json` 의 sock_path (serve·tui·doctor 가 연결할 때만 pbridge 를 실행, loadConfig 는 실행 안 함: ask·card 는 pbridge 없이 동작). protocol_version 이 1 이 아니면 serve 는 peer.register 없이 종료 코드 1 + 재시작 명령.
판정 1: 임시 PBRIDGE_HOME + PATH 의 pbridged 에 serve 등록, `pbridge task delegate` status=completed(모의 API).
판정 2: 가짜 broker(필드 없음 · 2) 테스트 2건: 종료 코드 1, 메시지 확인, 수신 메서드는 daemon.ping 하나.
판정 3: doctor --json 의 sock_path = status 의 sock_path. PATH 에서 pbridge 제외 시 doctor·serve(rc=1) 명시 실패, --sock 이면 ok.
판정 4: `grep -n "createHash\|\.peer-bridge" src/config.mjs` 결과 0줄.
판정 5: worker.start 의 확인 호출을 빼면 가짜 broker 테스트 2건 실패, 되돌려 3/3 통과.
사용자 데몬(~/.peer-bridge): `pbridge daemon status --json` 이 running:false 라 protocol_version 을 읽을 대상이 없음. 다음에 이 PATH 의 pbridged 로 띄우면 protocol 1.
알아둘 것: (1) 범위 밖 test/tui-session.test.mjs 의 가짜 broker 에 daemon.ping 응답 protocol_version:1 을 더했다(없으면 npm test 실패). (2) Windows 는 pbridge 가 .cmd shim 이라 셸 없이 실행되지 않아 --sock/sockPath 가 필요하다(win32 경로 복제는 카드 지시대로 삭제, README 에 적음. Windows 실행 확인은 안 함). (3) tui 는 불일치 시 기존대로 로컬 전용으로 계속 돈다. TUI 화면 실행 확인은 안 함. (4) loadConfig 의 peerBridgeHome·platform override 와 resolveBrokerSockPath 의 homeDir·platform 인자를 없앴다(index.mjs export 의 인자 변경).
API 비용 $0.
