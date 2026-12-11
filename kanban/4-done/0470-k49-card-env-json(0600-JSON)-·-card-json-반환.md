---
id: 49
type: task
title: card --env-json(0600 JSON) · card --json 반환 형식(계약 2 와 같은 키)
priority: high
tags: [model:standard, effort:medium]
depends_on: [47]
collection: [27]
created_at: 2026-12-11T05:01:34Z
updated_at: 2026-12-11T05:08:58Z
completed_at: 2026-12-11T05:08:58Z
status_history: [2026-12-11T05:01:34Z to-do, 2026-12-11T05:05:21Z in-progress, 2026-12-11T05:08:46Z in-review, 2026-12-11T05:08:58Z done]
session: 5779bf4b-061d-4137-ab0e-6848f98e8e69
session_started_at: 2026-12-11T05:05:20Z
---

## 목표

`claude-peer card` 에 `--env-file <경로>` 를 더한다. uhd-kanban(uk)이 실행기 두 가지(`pbridge card launch` · `claude-peer card`)를 같은 인자로 부르게 하려는 것이다. uk 는 보드 설정 `run.env` 를 이 파일로 넘긴다.

연동 원칙(사용자 결정, 2026-12-10): 연동은 CLI 와 형식 버전이 있는 데이터 파일로만 한다. 남의 모듈 import · 남의 내부 파일 읽기를 하지 않는다.

## 형식 (2026-12-10 peer-bridge 세션 「프로젝트 구조」가 전달. pbridge card 의 계약 2 와 같다)

- 파일은 JSON 객체 하나다. 키는 환경 변수 이름, 값은 문자열 또는 null 이다. null 이면 그 변수를 worker env 에서 지운다.
- 파일 권한에 group · other 비트가 하나라도 있으면(`mode & 0o077`) 종료 코드 2 로 끝난다. JSON 이 아니거나, 객체가 아니거나, 값이 문자열 · null 이 아니면 종료 코드 2 다. 메시지는 stderr 에 파일 경로와 이유를 적는다. 값은 출력하지 않는다(비밀이 들 수 있다). win32 에서는 권한 비트 검사를 하지 않고 README 에 적는다.
- `card` 는 반환하기 전에 파일을 읽어 끝낸다. 그래서 uk 는 `card` 가 반환한 뒤 파일을 지워도 된다. worker 에는 파일 경로가 아니라 병합한 env 로 넘긴다.

## 범위

- `bin/claude-peer.mjs` `runCard`: 인자를 읽고 검사한다. `--help` 에 적는다.
- `src/card.mjs` `launchCard`: 지금 만드는 worker env(`childEnv`, `UK_SESSION_ID` · `UK_EXECUTOR` · `CLAUDE_PEER_CARDS_DIR` 를 넣고 `CLAUDE_CODE_SESSION_ID` 를 지우는 곳)에 파일의 값을 먼저 병합한다. 그 뒤에 넣는 세 변수와 지우는 `CLAUDE_CODE_SESSION_ID` 는 파일 값보다 앞선다(파일이 이것들을 바꿀 수 없다).
- launcher 의 API 키 확인(`loadConfig`)도 병합한 env 로 한다. worker 는 그 env 를 물려받아 설정을 읽는다.
- `run_command` 의 env 는 지금처럼 worker env 에서 `buildSanitizedCommandEnv`(`src/tools.mjs`)가 빼는 것만 뺀다. 바꾸지 않는다.
- `README.md` 영어 · 한국어의 card 절.

## 하지 않을 것

- 다른 저장소(peer-bridge · skill-kanban) 파일을 고치지 않는다. 사용자 broker(`~/.peer-bridge`)를 쓰지 않는다.
- `--between-turns` 는 다음 카드(k50)의 일이다.

## 함께 할 것: `card --json` (2026-12-10 「프로젝트 구조」 요청)

uk 가 두 실행기의 반환값을 한 가지 방법으로 읽게 한다. `card … --json` 이면 stdout 에 JSON 객체 한 줄 `{"sessionId","shortId","statePath","transcriptPath"}` 을 이 차례로 낸다(pbridge card launch 의 계약 2 와 같은 키). 두 경로는 절대 경로다(`statePath` 는 `<카드 폴더>/<sessionId>.json`, `transcriptPath` 는 `cards --json` 의 같은 필드와 같은 값). `--json` 이 없으면 지금의 `<sessionId> <shortId>` 한 줄 그대로다. 실패할 때의 종료 코드 · stderr 는 `--json` 과 무관하게 같다.

## 끝난 판정

1. 임시 `CLAUDE_PEER_CARDS_DIR` · 모의 API(`--base-url`, 기존 테스트의 가짜 서버 방식)로: 0600 파일 `{"FOO":"bar","HOME_X":null}` 과 launcher env 의 `HOME_X=1` 로 띄우면 worker 의 `run_command` 에서 `FOO=bar` 가 보이고 `HOME_X` 가 없다. 파일에 `UK_SESSION_ID` · `CLAUDE_CODE_SESSION_ID` 를 넣어도 worker 값은 실행기가 정한 값이다.
2. 0644 파일 · JSON 아님 · 배열 · 숫자 값 각각 종료 코드 2, stderr 에 경로와 이유가 있고 값이 없다.
3. `card` 가 반환한 뒤 파일을 지워도 카드가 끝까지 돈다(state done).
4. `card … --json` 의 stdout 이 JSON 한 줄이고 키가 위 네 개 그 차례로이며, `statePath` 파일이 있고 `transcriptPath` 가 `cards --json --all` 의 같은 항목 값과 같다. `--json` 없이는 지금 한 줄 그대로다.
5. 일부러 깨 본 확인 한 번(예: 병합 순서를 뒤집어 판정 1 의 `UK_SESSION_ID` 가 파일 값이 되는 것을 본다), 되돌린다. `npm test` 종료 코드 0.

## 참고

k35(card 명령) · k38(파일 권한) · k39(launcher 대기) 카드(`kanban/4-done/`).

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

### c1 [assign] from=main to=k49 at=2026-12-11T05:05:21Z

claude --bg 로 시작했다. session=5779bf4b-061d-4137-ab0e-6848f98e8e69 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k49 to=main at=2026-12-11T05:06:32Z

코드 확인 끝(bin runCard · card.mjs launchCard · config.loadConfig). 공유 트리 사본을 $CLAUDE_JOB_DIR/tmp/work 에서 고친 뒤 git apply 한다. 알아둘 것: Node 22.13.0 · 26.10.0 은 스크립트 뒤의 --env-file 도 검사해 파일이 없으면 exit 9 로 끝난다(있으면 변수는 안 읽음). 다음: 구현.

### c3 [answer] from=main to=k49 at=2026-12-11T05:07:02Z

c2 답: Node 가 스크립트 뒤의 --env-file 을 가로채는 것을 메인도 Node 26.10.0 으로 확인했다(없는 파일이면 종료 코드 9). 인자 이름은 peer-bridge 쪽과 다시 정하는 중이다(후보 --env-json). 지금은 --env-file 로 계속 만들되, 인자 이름 문자열은 bin/claude-peer.mjs 의 한 곳에서만 쓴다(도움말 · 오류 메시지 · 파싱이 같은 상수를 쓴다). 우회 코드는 넣지 않는다. [result] 에 없는 파일일 때의 실제 종료 코드와 stderr 를 적는다.

### c4 [answer] from=main to=k49 at=2026-12-11T05:07:49Z

인자 이름 결정: --env-file 대신 --env-json 으로 만든다(peer-bridge 계약 2 도 같은 이름으로 바꿨다). 형식 · 종료 코드 · win32 규칙은 그대로다. README · --help · 오류 메시지 · 시험에 --env-file 이 남지 않게 하고, [result] 에 grep -n -- '--env-file' bin/*.mjs src/*.mjs test/*.mjs README.md 결과(0줄 기대)를 적는다. 없는 파일이면 claude-peer 자신의 종료 코드 2 와 메시지가 나오는지도 판정에 넣는다.

### c5 [result] from=k49 to=main at=2026-12-11T05:08:46Z

card 에 --env-json <path> · --json 을 넣었다(c3 · c4 반영). 커밋하지 않았고 공유 작업 트리에 있다.

바뀐 파일: bin/claude-peer.mjs(상수 ENV_JSON_FLAG 한 곳, runCard, --help) · src/card.mjs(readEnvFile · applyEnvFile, launchCard 반환에 statePath · transcriptPath) · README.md(영 · 한 card 절). launchCard 의 childEnv 코드는 그대로이고, 병합한 env 를 loadConfig 와 launchCard 에 같이 넘긴다.

확인(임시 CARDS_DIR · HOME, 모의 API, 공유 트리, Node 26.10.0): 28 PASS · 0 FAIL. 적용 전 사본으로 Node 22.13.0 도 28 PASS. npm test 종료 코드 0(37/37). 실제 API 실행 없음($0).
- 판정 1: run_command 출력 FOO=bar HOME_X=unset UK=<실행기의 sessionId> CC=unset. API 키가 파일에만 있어도 뜬다.
- 판정 2: 0644 · 0640 · JSON 아님 · 배열 · null · 숫자 값 모두 종료 코드 2, stderr 에 경로와 이유, 값 없음.
- 없는 파일: 종료 코드 2, stderr 「Error: --env-json <path>: cannot be read (ENOENT).」 디렉터리: 종료 코드 2 「is not a regular file.」
- 판정 3: card 반환 직후(state working) 파일을 지워도 done. 판정 4: --json 한 줄, 키 4개 차례 · statePath 존재 · transcriptPath = cards --json --all 값.
- grep -n -- '--env-file' bin/*.mjs src/*.mjs test/*.mjs README.md → 0줄.

일부러 깬 확인(사본에서, 인자 이름 바꾸기 전):
- launchCard 병합 순서만 뒤집으면 UK_SESSION_ID 는 안 바뀐다(runCardWorker 가 다시 넣는다). 대신 파일의 CLAUDE_PEER_CARDS_DIR 가 먹어 worker 가 ENOENT 로 죽고 card 가 종료 코드 1 → FAIL.
- worker 쪽까지 파일 값이 이기게 하면 UK=from-file → FAIL.
- 권한 검사를 지우면 0644 · 0640 이 종료 코드 0 → FAIL.

카드 요청보다 더 한 것: 이름이 비었거나 = · NUL 을 가진 키, NUL 을 가진 값도 종료 코드 2(spawn 의 오류 메시지가 값을 그대로 찍는다).
README 에 test/ 추가는 없다(검증 스크립트는 저장소 밖).
