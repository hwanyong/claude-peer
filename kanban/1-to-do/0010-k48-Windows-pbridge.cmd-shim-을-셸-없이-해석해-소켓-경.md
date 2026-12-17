---
id: 48
type: task
title: "Windows: pbridge.cmd shim 을 셸 없이 해석해 소켓 경로 정하기"
priority: low
tags: [model:standard, effort:medium]
depends_on: [47]
created_at: 2026-12-11T04:32:34Z
updated_at: 2026-12-11T11:29:17Z
status_history: [2026-12-11T04:32:34Z to-do]
---

## 목표

Windows 에서 `--sock` · config.json `sockPath` 없이도 소켓 경로를 정할 수 있게, npm 이 만든 `pbridge.cmd` shim 을 셸 없이 해석해 `node <대상> daemon status --json` 으로 실행한다. 지금(k47)은 Windows 에서 `pbridge` 를 셸 없이 실행할 수 없어 `--sock` 이 없으면 명시적으로 실패한다.

## 방법 (2026-12-10 peer-bridge 세션 「프로젝트 구조」가 권한 것)

`.cmd` 형식은 peer-bridge 가 아니라 npm(cmd-shim 9.0.2)의 규칙이다. peer-bridge 도 codex · paseo 의 `.cmd` 를 같은 방법으로 띄운다(gemini 는 2026-12-14 사용자 지시로 peer-bridge 에서 빠졌다).

- PATH 에서 `pbridge.cmd` 를 찾는다(`PATHEXT` 순서).
- 마지막 줄이 `… & "%_prog%" <node 인자> "%dp0%\<대상>" %*` 이고 앞에 `SET "_prog=node"` 줄이 있으면 node 로 대상을 실행한다. `%dp0%` 은 `.cmd` 가 있는 폴더다. `.cmd` 옆에 `node.exe` 가 있으면 그것을, 없으면 `process.execPath` 를 쓴다.
- 마지막 줄이 `"%dp0%\<대상>" %*` 면 대상을 직접 실행한다.
- 둘 다 아니면 `--sock` 안내와 함께 명시적으로 실패한다.
- `--sock` · config `sockPath` 가 있으면 지금처럼 그것을 먼저 쓴다.

## 범위

`src/config.mjs`(소켓 경로를 정하는 곳), `README.md`(영어 · 한국어 Windows 문장), `test/` 에 해석 함수 시험(macOS 에서 cmd-shim 형식의 `.cmd` 파일을 만들어 해석 결과만 확인).

## 끝난 판정

1. cmd-shim 9.0.2 형식의 `.cmd` 세 종류(node 대상 · node.exe 동봉 · 직접 실행)와 형식이 다른 파일 하나를 만들어 해석 결과(실행 파일 · 인자)가 위 규칙대로다.
2. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.
3. Windows 실제 실행은 이 저장소에서 할 수 없으므로 `[result]` 에 「Windows 실행 확인 안 함」을 적는다.

## 참고

k47 카드(`kanban/4-done/`).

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

### c1 [user-decision] from=decide-repo-policy-issues to=k48 at=2026-12-11T11:29:16Z

보류(2026-12-11 사용자 선택: Windows 가 필요할 때까지). Windows 에서 실행해 확인할 수 없어 지금은 돌리지 않는다. milestone k27 에서 뺀다.
