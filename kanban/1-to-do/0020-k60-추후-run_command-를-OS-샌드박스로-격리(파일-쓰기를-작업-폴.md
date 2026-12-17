---
id: 60
type: task
title: "추후: run_command 를 OS 샌드박스로 격리(파일 쓰기를 작업 폴더 · 임시 폴더로 제한)"
priority: low
tags: [model:deep, effort:high]
depends_on: []
created_at: 2026-12-11T17:15:54Z
updated_at: 2026-12-11T17:15:54Z
status_history: [2026-12-11T17:15:54Z to-do]
---

## 상태: 추후 개발 항목

2026-12-11 사용자 지시(「샌드박스 기능은 추후 개발 항목으로 카드를 만들어 놓자」)로 만든 카드다. 사용자가 시작하라고 하기 전에는 `uk run` 하지 않는다. 시작할 때 아래 「정하지 않은 것」을 먼저 사용자에게 묻는다.

## 목표

claude-peer 의 `run_command` 는 승인 없이 `/bin/sh -c`(Windows 는 `cmd.exe`)를 실행한다(`src/tools.mjs` 의 `runShellNonInteractive`). 카드 · `serve`(--allow-write 피어 작업) · `tui` 가 모두 이 함수를 쓴다. OS 의 샌드박스로 이 셸과 그 자식 프로세스의 파일 쓰기를 작업 폴더 밖에서 막는다. Claude Code 의 sandbox 기능이 쓰는 수단과 같다(Claude Code 2.1.341 실행 파일에 `sandbox-exec` 문자열 8곳, `bubblewrap` · `bwrap` 35곳).

이미 된 것: `run_command` 환경에서 `CLAUDE_PEER_*` · `ANTHROPIC_API_KEY` · `ANTHROPIC_AUTH_TOKEN`(`buildSanitizedCommandEnv`)과 부모 Claude Code 세션 변수 20개(k58 의 `PARENT_SESSION_ENV`)를 지운다.

## 정한 것 (2026-12-11 사용자 선택)

| 항목 | 정한 것 |
|---|---|
| 적용 범위 | 모든 `run_command`(카드 · serve · tui). 사용자가 설정한 명령(SessionStart · PreToolUse 훅)은 대상이 아니다 |
| 끄는 방법 | `--no-sandbox` 플래그와 설정 `sandbox: false`. 끄면 지금처럼 실행한다 |
| 샌드박스 수단이 없는 환경 | 거절한다. `run_command` 가 오류 결과를 돌려주고, `--no-sandbox` 를 명시해야 실행한다 |
| 막을 것 | 파일 쓰기만. 쓰기는 작업 폴더(cwd 의 실제 경로) · 임시 폴더 · 꼭 필요한 캐시에만 허용한다. 읽기와 네트워크는 열어 둔다 |

## 정하지 않은 것 (시작할 때 묻는다)

- **구현할 OS.** macOS(`sandbox-exec` 프로필)만 먼저 하는지, Linux(bubblewrap)도 함께 하는지. 메인 세션 권장은 macOS 먼저였다. 이 Mac 에서 실행해 확인할 수 있는 것이 macOS 뿐이고, Linux 는 Mac mini 의 Docker(vmq 차례)로 확인해야 한다. macOS 만 하면 Linux 사용자는 `--no-sandbox` 를 붙여야 `run_command` 를 쓴다.
- **허용할 캐시 경로.** `npm install` · `git` 등이 쓰는 경로(`~/.npm` · `~/Library/Caches` · worktree 의 공통 git 폴더 등)를 실행으로 재서 정한다.
- **doctor · 시작 줄 표시.** `sandbox=on|off|unavailable` 을 어디에 낼지.

## 확인 (실행으로, 새 시험 파일 없이)

샌드박스 안의 `run_command` 가 cwd · 임시 폴더에는 쓰고, cwd 밖(예: `$HOME` 의 임시 파일 경로)에는 쓰지 못하는 출력을 본다. `--no-sandbox` 에서는 cwd 밖에도 쓰는 출력을 본다. `npm install` · `git commit` 같은 흔한 명령이 cwd 안에서 도는지 본다. 고치기 전 판(cwd 밖에 써진다)을 먼저 본다. `npm test` 종료 코드 0.

## 참고

finding 「claude-peer card runs run_command unattended without a sandbox」(2026-12-11 메인 세션 기록). k58(부모 세션 변수 제거) 카드.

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
