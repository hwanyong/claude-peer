---
id: 45
type: task
title: 카드 host 를 기계 고유 ID 로(IOPlatformUUID · machine-id · MachineGuid)
priority: high
tags: [model:standard, effort:medium]
depends_on: [43]
collection: [27]
created_at: 2026-12-11T04:23:20Z
updated_at: 2026-12-11T04:25:36Z
completed_at: 2026-12-11T04:25:36Z
status_history: [2026-12-11T04:23:20Z to-do, 2026-12-11T04:23:22Z in-progress, 2026-12-11T04:25:24Z in-review, 2026-12-11T04:25:36Z done]
session: 4ddcf9c0-e5ba-4efc-ac88-9f687e661029
session_started_at: 2026-12-11T04:23:22Z
---

## 목표

카드 상태 파일과 `cards --json` 의 `host` 값을 실행기 상태 계약 1 v1 의 확정 정의로 바꾼다. 지금(k43)은 `os.hostname()` 인데, 이 Mac 은 `scutil --get HostName` 이 설정되지 않아 그 값이 네트워크에 따라 바뀔 수 있다. 바뀌면 같은 Mac 의 실행 중 카드가 다른 기계 항목으로 판정되어 `process_gone` 판정이 빠지고 `stop` 이 거부된다.

연동 원칙(사용자 결정, 2026-12-10): 세 프로그램(peer-bridge · uhd-kanban · claude-peer)이 같은 규칙을 각자 구현한다. 서로의 모듈을 import 하지 않는다.

## host 정의 (2026-12-10 peer-bridge 세션 「프로젝트 구조」가 계약으로 확정해 전달)

| OS | 값 |
|---|---|
| macOS | `ioreg -rd1 -c IOPlatformExpertDevice` 출력의 `"IOPlatformUUID"` 값 |
| Linux | `/etc/machine-id` 의 내용 |
| Windows | `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid` 의 값 |

- 셋 다 앞뒤 공백을 지우고 소문자로 적는다.
- 읽지 못하면 `hostname:` + `os.hostname()` 소문자.
- 프로세스당 한 번 읽어 캐시한다.
- host 는 「같은 기계인가」 비교에만 쓴다.

## 범위

`src/card.mjs`, `README.md` 의 host 설명(영어 · 한국어).

- 옛 상태 파일 처리: `host` 가 `null` 인 항목은 지금처럼 이 기계 항목으로 본다. k43 이 만든 상태 파일의 `os.hostname()` 값(예: `UHDs-Mac-Studio-M5-Max.local`)도 이 기계의 `os.hostname()` 과 같으면 이 기계 항목으로 본다. 출력의 `host` 는 원래 적힌 값 그대로 둔다.
- `stop` 이 다른 기계 항목을 거부하는 메시지에는 host 앞 8자를 적는다.
- 외부 명령(`ioreg` · `reg`)은 `execFileSync` 로 셸 없이 부르고, 시간 제한을 둔다. 실패하면 위 대체 값으로 간다.

## 하지 않을 것

다른 저장소 파일을 고치지 않는다. 다른 카드 k44 가 `test/` · `bin/claude-peer.mjs` · `src/config.mjs` · `package.json` 을 고친다. 그 파일은 고치지 않는다.

## 끝난 판정

1. 가짜 API(`--base-url` 로컬 서버)로 `card` 를 돌린 뒤 상태 파일과 `cards --json --all` 의 `host` 가 `ioreg -rd1 -c IOPlatformExpertDevice` 의 `IOPlatformUUID` 를 소문자로 바꾼 값과 같다(두 값을 셸에서 따로 읽어 비교한다).
2. `ioreg` 를 찾지 못하게 한 환경(`PATH` 에서 빼거나 같은 효과의 방법, 방법을 적는다)에서는 `hostname:` + `os.hostname()` 소문자다.
3. `host` 가 다른 UUID 이고 pid 가 없는 번호인 working 상태 파일은 `working` 그대로 나오고 `stop` 은 종료 코드 1 과 host 앞 8자를 낸다. `host` 를 이 기계 값, `null`, 이 기계의 `os.hostname()` 으로 바꾸면 세 경우 모두 `failed` · `error` · `process_gone` 이다.
4. `ioreg` 가 한 프로세스에서 한 번만 실행되는지 확인한다(방법을 적는다).
5. 일부러 깨 본 확인 한 번, 되돌린다.
6. `npm test` 종료 코드 0. 단 k44 가 끝나기 전이면 `test/tui-session.test.mjs` 의 peer-bridge viewer 테스트 1건이 실패한다. 그때는 `node --test --test-skip-pattern="returns metadata.open_command" test/*.test.mjs` 결과를 적는다.

## 참고

k43 카드(`kanban/4-done/`). k43 c3 「계약 담당에게 알릴 위험」.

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

### c1 [assign] from=main to=k45 at=2026-12-11T04:23:22Z

claude --bg 로 시작했다. session=4ddcf9c0-e5ba-4efc-ac88-9f687e661029 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k45 to=main at=2026-12-11T04:23:56Z

card.mjs · README · k43 카드를 읽었다. 다음: worktree k45-host 에서 hostId()(darwin ioreg · linux machine-id · win reg, 실패 시 hostname:)를 만들고 git apply 로 적용한 뒤 판정 1~6 확인.

### c3 [result] from=k45 to=main at=2026-12-11T04:25:24Z

k45 결과: 상태 파일과 `cards --json` 의 `host` 를 계약의 정의(macOS IOPlatformUUID · Linux /etc/machine-id · Windows MachineGuid, trim + 소문자, 실패 시 hostname:)로 바꿨다. 바꾼 파일은 src/card.mjs 와 README.md(영어 · 한국어)이고 커밋하지 않았다. worktree 에서 고쳐 git apply 로 적용했고(적용 전 cmp 일치 · git apply --check 통과) worktree k45-host 와 브랜치는 --force 없이 지웠다.

카드 본문에 없던 결정 두 가지
- `ioreg` · `reg` 는 절대 경로로 부른다(/usr/sbin/ioreg, %SystemRoot%\System32\reg.exe). PATH 에 /usr/sbin 이 없는 프로세스가 hostname: 값을 적어 다른 프로세스와 어긋나는 것을 막는다.
- 이 기계의 `hostname:<소문자 이름>` 값(ID 를 못 읽은 프로세스가 적은 것)도 이 기계 항목으로 본다. 다른 두 프로그램(peer-bridge · uhd-kanban)과 비교 규칙을 맞출 때 알려 둘 것.

확인(가짜 API, 격리한 HOME · 카드 폴더, 실제 API 비용 $0)
- 판정 1: 상태 파일 · cards --json · ioreg 를 셸에서 따로 읽은 값이 모두 0b23363c-8480-56b0-9b65-5d34cbf02264.
- 판정 2: 절대 경로라 PATH 로는 못 막으므로 `sandbox-exec -p '(version 1)(allow default)(deny process-exec (literal "/usr/sbin/ioreg"))'` 로 ioreg 실행을 막았다(그 환경에서 ioreg 종료 코드 71). 상태 파일 · 출력 모두 hostname:uhds-mac-studio-m5-max.local.
- 판정 3: 다른 UUID · 없는 pid 는 working 그대로, stop 은 종료 코드 1 「runs on host 11111111, not on this one (0b23363c)」. 이 기계 UUID · null · os.hostname() · hostname: 값은 failed/error/process_gone.
- 판정 4: --import 로 execFileSync 를 감싸 ioreg 실행을 로그에 적었다. card 한 번(launcher + worker)에 1회, 항목 5개 목록 한 번에 1회.
- 판정 5: 임시 복사본에서 캐시와 host 비교를 깼더니 ioreg 2회, 이 기계 UUID 항목이 working 으로 남고 stop 이 거부됐다. 임시 복사본은 지웠다.
- 판정 6: npm test 는 35개 중 34개 통과, 1개 실패(returns metadata.open_command, 카드가 적은 것, 종료 코드 1). `node --test --test-skip-pattern="returns metadata.open_command" test/*.test.mjs` 는 34/34 통과, 종료 코드 0. k44 worktree 는 아직 있다.

확인하지 못한 것: Linux · Windows 분기는 실행하지 않았다. 
한계: host 가 hostname: 값인 다른 기계 항목의 stop 메시지는 앞 8자가 `hostname` 이라 기계를 구별하지 못한다(카드의 「앞 8자」 그대로).
