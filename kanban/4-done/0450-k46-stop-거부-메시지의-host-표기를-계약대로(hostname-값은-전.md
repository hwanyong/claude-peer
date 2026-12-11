---
id: 46
type: task
title: "stop 거부 메시지의 host 표기를 계약대로(hostname: 값은 전체)"
priority: low
tags: [model:standard, effort:medium]
depends_on: [45]
collection: [27]
created_at: 2026-12-11T04:26:12Z
updated_at: 2026-12-11T04:27:17Z
completed_at: 2026-12-11T04:27:17Z
status_history: [2026-12-11T04:26:12Z to-do, 2026-12-11T04:26:14Z in-progress, 2026-12-11T04:26:59Z in-review, 2026-12-11T04:27:17Z done]
session: 6bb4cd6b-5952-4321-87d4-c61e4cd87158
session_started_at: 2026-12-11T04:26:14Z
---

## 목표

`claude-peer stop` 이 다른 기계의 카드 세션을 거부할 때 내는 메시지의 host 표기를 실행기 상태 계약 1 v1 확정본에 맞춘다(2026-12-10 peer-bridge 세션 「프로젝트 구조」가 확정해 전달). 지금 `src/card.mjs:543` 은 두 host 를 모두 앞 8자로 자른다. 그래서 host 가 `hostname:` 대체 값이면 둘 다 `hostname` 으로 보여 기계를 구별하지 못한다.

## 계약의 규칙

- host 가 `hostname:` 로 시작하면 값 전체를 적고, 아니면 앞 8자를 적는다. 메시지의 두 host(그 카드의 host · 이 기계의 host) 모두 이 규칙을 따른다. 두 자리가 같은 규칙을 쓰도록 함수 하나로 만든다.
- 같은 기계 판정은 계약에서 (a) 이 기계 ID, (b) `null`, (d) `hostname:` + 이 기계 `os.hostname()` 소문자다. claude-peer 의 옛 파일 처리(c: 맨 `os.hostname()` 값)는 claude-peer 안의 처리로 그대로 둔다. 지금 코드(k45)가 이미 그런지 확인만 하고, 다르면 맞춘다.

## 범위

`src/card.mjs`. README 에 그 메시지 예가 있으면 그 줄(영어 · 한국어). 다른 카드 k44 가 `test/` · `bin/claude-peer.mjs` · `src/config.mjs` · `package.json` 을 고치는 중이다. 그 파일은 고치지 않는다.

## 끝난 판정

1. 다른 UUID host 의 working 상태 파일에 `stop` 을 부르면 메시지에 앞 8자가 나온다(지금과 같다).
2. host 가 `hostname:other-mac.local` 인 working 상태 파일에 `stop` 을 부르면 메시지에 `hostname:other-mac.local` 전체가 나오고 종료 코드 1 이다. 이 기계의 host 가 대체 값인 환경(k45 c3 판정 2 의 `sandbox-exec` 방법)에서는 이 기계 쪽도 전체가 나온다.
3. 일부러 깨 본 확인 한 번, 되돌린다.
4. `npm test` 종료 코드 0. k44 가 끝나기 전이면 `node --test --test-skip-pattern="returns metadata.open_command" test/*.test.mjs` 결과를 적는다.

## 참고

k45 카드 c3(`kanban/4-done/`).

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

### c1 [assign] from=main to=k46 at=2026-12-11T04:26:14Z

claude --bg 로 시작했다. session=6bb4cd6b-5952-4321-87d4-c61e4cd87158 model=sonnet(model:standard) effort=medium

### c2 [progress] from=k46 to=main at=2026-12-11T04:26:42Z

card.mjs · README · k45 c3 를 읽었다. README 에 stop 거부 메시지 예 없음, 같은 기계 판정(a·b·c·d)은 이미 계약대로. 다음: worktree k46-host 에서 host 표기 함수를 만들고 git apply 로 적용한 뒤 판정 1~4 확인.

### c3 [result] from=k46 to=main at=2026-12-11T04:26:59Z

k46 결과: stop 거부 메시지의 두 host 를 함수 hostLabel(src/card.mjs) 하나로 적는다. hostname: 값은 전체, 그 밖은 앞 8자. 바꾼 파일은 src/card.mjs 뿐이고 커밋하지 않았다(worktree k46-host 에서 고쳐 git apply, 적용 전 cmp 일치 · apply --check 통과, worktree 와 브랜치는 --force 없이 지움). README 에는 그 메시지 예가 없어 고치지 않았다. 같은 기계 판정(계약 a·b·d, claude-peer 의 c)은 k45 코드(isForeignHost)가 이미 그대로라 고치지 않았다.
확인(격리 HOME · 카드 폴더, 없는 pid 의 working 상태 파일, API 비용 $0)
- 판정 1: 다른 UUID → 「runs on host 22222222, not on this one (0b23363c)」, 종료 코드 1.
- 판정 2: hostname:other-mac.local → 전체가 나오고 종료 코드 1. sandbox-exec 로 ioreg 를 막으면 이 기계 쪽도 hostname:uhds-mac-studio-m5-max.local 전체.
- 판정 3: hostLabel 을 slice(0, 8) 만 하게 깨니 hostname 값이 「hostname」 으로 나왔다. 되돌리고 cmp 일치.
- 판정 4: npm test 35/35 통과, 종료 코드 0(skip 없이 전체).
