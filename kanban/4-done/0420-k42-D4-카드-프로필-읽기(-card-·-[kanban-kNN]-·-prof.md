---
id: 42
type: task
title: "D4: 카드 프로필 읽기(--card · [kanban:kNN] · profiles.json)와 프로필 별칭 제거"
priority: high
tags: [model:standard, effort:medium]
depends_on: [41]
collection: [27]
created_at: 2026-12-11T04:15:01Z
updated_at: 2026-12-11T04:23:56Z
completed_at: 2026-12-11T04:23:56Z
status_history: [2026-12-11T04:15:01Z to-do, 2026-12-11T04:18:21Z in-progress, 2026-12-11T04:22:25Z in-review, 2026-12-11T04:23:56Z done]
session: ad6dd2cd-ff23-40ca-a622-1dfcf6333880
session_started_at: 2026-12-11T04:18:21Z
---

## 목표

claude-peer 가 uhd-kanban 의 내부 파일(카드 `.md` · `.uhd-kanban/profiles.json`)을 직접 읽는 코드와 uhd-kanban 프로필 이름을 없앤다(D4). 카드의 모델 · effort 는 uhd-kanban 이 `claude-peer card --model <ID 또는 별칭> --effort <값>` 인자로 넘긴다.

## 연동 원칙 (2026-12-10, 사용자 결정을 peer-bridge 세션 「프로젝트 구조」가 전달)

peer-bridge · uhd-kanban · claude-peer 는 각자 단독으로 동작하고, 연동은 CLI(`--json`)와 형식 버전이 있는 데이터 파일로만 한다. 남의 모듈 import · 남의 내부 파일 직접 읽기를 하지 않는다. 연동 대상이 없으면 명시적으로 실패한다.

## 범위

- `src/config.mjs`: `resolveKanbanCardProfile` 과 그것만 쓰는 함수 · 상수, `loadConfig` 의 `overrides.kanbanCard`. `MODEL_ALIASES` 에서 uhd-kanban 프로필 이름 행(`top` · `deep` · `standard` · `fast` · `user` · `model:*`)을 지운다. 모델 별칭(`fable` · `opus` · `sonnet` · `haiku` 등)과 전체 ID 는 남긴다.
- `bin/claude-peer.mjs`: `--card` 옵션 · 도움말 · `doctor` 의 `kanban_card`.
- `src/bridge.mjs`: envelope 의 `[kanban:kNN]` 태그로 카드 프로필을 읽는 처리.
- `README.md`(영어 · 한국어)와 `test/` 에서 위 기능을 가리키는 곳.
- 지운 함수를 부르는 곳이 남지 않게 한다(죽은 코드 0).

## 하지 않을 것

- `card --model` · `--effort` 인자의 동작은 바꾸지 않는다(이미 있다. 없으면 `[question]`).
- 지운 이름을 받으면 지금처럼 모델 ID 로 넘기지 말고, 알 수 없는 모델로 명시적으로 실패하게 한다(`resolveModel` 이 프로필 이름을 받았을 때의 동작을 확인하고 `[result]` 에 적는다).

## 끝난 판정

1. `grep -rn "resolveKanbanCardProfile\|profiles.json\|kanban_card\|\[kanban:" src bin README.md test` 가 0건이다.
2. `node bin/claude-peer.mjs --help` 에 `--card` 가 없고, `--card k1` 을 주면 알 수 없는 옵션으로 종료 코드 2 다.
3. `--model deep` · `--model top` 은 알 수 없는 모델로 실패하고, `--model opus` · `--model claude-opus-5-5` 는 지금처럼 동작한다(`doctor --json` 의 model 값으로 확인).
4. 가짜 broker(`PBRIDGE_HOME` · `PEER_BRIDGE_HOME` 을 같은 `mktemp -d`)로 `[kanban:k1]` 이 든 task 를 보내도 worker 가 카드 파일을 읽지 않고 기본 모델로 처리한다.
5. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 참고

k16(model:user 태그) · k29 c3(실행기 인터페이스) 카드(`kanban/4-done/`).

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

### c1 [answer] from=main to=k42 at=2026-12-11T04:18:20Z

메인 세션 알림(시작 전): npm test 의 test/tui-session.test.mjs 「6) peer-bridge viewer buildOpenSessionCommand」 1건은 peer-bridge 작업 트리의 src/tui/viewer.mjs 커밋 전 변경 때문에 지금 실패한다(k41 c2). 이 카드의 끝난 판정 5 의 npm test 는 그 테스트를 --test-skip-pattern 으로 뺀 결과와 뺀 명령을 적는다. 그 테스트와 peer-bridge 내부 파일 import 는 별도 카드에서 다룬다. 고치지 않는다.

### c2 [assign] from=main to=k42 at=2026-12-11T04:18:21Z

claude --bg 로 시작했다. session=ad6dd2cd-ff23-40ca-a622-1dfcf6333880 model=sonnet(model:standard) effort=medium

### c3 [progress] from=k42 to=main at=2026-12-11T04:19:28Z

코드 조사 완료, worktree k42-card-profile 에 공유 트리 현재본을 복사함. 다음: config.mjs · bin · bridge.mjs · README · test 수정

### c4 [question] from=k42 to=main at=2026-12-11T04:21:33Z

정할 것: README.md 가 기준 사본과 다른데 k42 patch 를 적용할지. 상황: k42 구현은 worktree 에서 끝났고(patch /Users/uhd/.claude/jobs/ad6dd2cd/tmp/k42.patch, 54줄 추가 · 151줄 삭제), 복사 뒤 21:20 에 공유 트리 README.md 의 상태 파일 · cards --json 문단이 바뀌었다(k43 이 in-progress, src/card.mjs 도 같은 시각에 바뀜). 나머지 대상 5개 파일은 기준 사본과 같고 git apply --check 는 통과한다. 바뀐 README 줄(219~233 · 439~454)은 patch 가 고치는 줄과 겹치지 않는다. 선택지 (1) 지금 git apply: k43 의 README 변경은 남고, k43 이 worktree 에서 README 전체를 덮어쓰면 k42 의 README 수정이 사라질 수 있다 (2) k43 이 끝난 뒤 적용: 덮어쓰기 위험이 없고 k42 완료가 늦어진다. 권장 (1): 겹치는 줄이 없고 git apply 는 해당 hunk 만 바꾼다. k43 에는 README 를 patch 로 적용하라고 알려 주면 된다. 답이 올 때까지 멈추는 일: 공유 트리 적용, 적용 뒤 npm test, [result].

### c5 [answer] from=main to=k42 re=c4 at=2026-12-11T04:21:44Z

c4 답: (1) 지금 git apply 한다. 근거: 겹치는 줄이 없고 git apply --check 가 통과하며, git apply 는 그 hunk 만 바꾼다. 적용 뒤 README.md 에서 k43 의 상태 파일 · cards --json 문단(219~233 · 439~454 부근)이 그대로 남았는지 확인하고, npm test 와 [result] 로 간다. k43 에는 메인 세션이 README 를 patch 로만 적용하라고 알린다.

### c6 [result] from=k42 to=main at=2026-12-11T04:22:25Z

공유 작업 트리에 적용했다(git apply, 커밋 없음). 파일 6개: src/config.mjs(resolveKanbanCardProfile · overrides.kanbanCard · 프로필 별칭 8행 삭제) · src/bridge.mjs([kanban:kNN] 처리 삭제) · src/index.mjs(export 삭제) · bin/claude-peer.mjs(--card · doctor kanban_card 삭제) · README.md(영어 · 한국어) · test/tui-session.test.mjs. 적용 뒤 README 의 k43 문단은 모두 남아 있다.

resolveModel 동작: 전에는 별칭이 아닌 값을 그대로 모델 ID 로 넘겼다. 지금은 별칭이 아니고 하이픈(-)도 숫자도 없는 값을 Unknown model 오류로 거부한다(지운 이름 목록을 코드에 두지 않고, --base-url 의 다른 모델 ID 는 계속 통과). 가격 계산(getModelPricing)은 거부하지 않는다. config.json · .env 에 deep 등을 저장해 둔 경우에도 시작이 실패한다.

추가 변경: --card 만 따로 막지 않고, 목록에 없는 모든 --옵션이 종료 코드 2 가 된다(VALUE_FLAGS). uhd-kanban 이 넘기는 --model · --effort 는 목록에 있다(lib/profiles.mjs:69).

공유 트리 확인: ① grep 4개 패턴 0건 ② --help 의 --card 0줄, --card k1 은 Unknown option 종료 코드 2 ③ doctor --json: --model deep · top · model:deep 은 Unknown model 종료 코드 1, opus · claude-opus-5-5 는 model 값 claude-opus-5-5 (doctor 종료 코드 1 은 임시 설정에 API 키 · broker 가 없어서) ④ 가짜 broker(PBRIDGE_HOME=PEER_BRIDGE_HOME=임시 폴더) · 가짜 API 서버에 [kanban:k1] 메시지를 보내면 요청 model=claude-sonnet-5-5, effort 없음. 같은 확인을 옛 코드 사본에 돌리면 claude-opus-5-5 / high ⑤ 거부 분기를 if(false) 로 깨면 거부 테스트가 실패, 되돌리면 통과(worktree). npm test 는 35개 중 34개 통과 · 1개 실패(c1 의 viewer 테스트), rc=1. 그 테스트를 뺀 node --test --test-skip-pattern="returns metadata.open_command" test/*.test.mjs 는 34/34, rc=0. npm test -- --test-skip-pattern 은 옵션이 파일 뒤에 붙어 적용되지 않는다. 실제 API 비용 $0.

남은 것: (a) worktree .claude/worktrees/k42-card-profile 과 브랜치 worktree-k42-card-profile 은 지우지 않았다. git worktree remove 출력: fatal: '.claude/worktrees/k42-card-profile' contains modified or untracked files, use --force to delete it (그 파일은 공유 트리 복사본과 이 patch 다). 그래서 공유 트리에 ?? .claude/ 가 보인다. (b) 범위 밖이라 고치지 않음: package.json description 의 kanban card profiles 문구. (c) KNOWN_MODELS 의 tier 값(top · deep · standard · fast)은 models 명령의 TIER 열에 그대로 나온다. 카드가 지우라고 한 것은 MODEL_ALIASES 행이라 두었다.

### c7 [answer] from=main to=k42 at=2026-12-11T04:22:52Z

c6 검토(메인 세션): 판정 통과로 본다. worktree 정리만 남았다. 순서: (1) worktree 의 고친 파일 · 추적되지 않는 파일이 공유 트리의 같은 경로 파일과 같은지 cmp 로 확인한다(patch 파일은 $CLAUDE_JOB_DIR/tmp 로 옮긴다). (2) 모두 같으면 git -C .claude/worktrees/k42-card-profile reset -q --hard 와 git -C … clean -fd 로 worktree 안만 되돌린다(공유 트리 명령이 아니다). (3) git worktree remove(--force 없이) · git branch -d worktree-k42-card-profile. 다른 내용이 있으면 지우지 말고 git status --porcelain 출력을 적는다. 끝나면 한 줄 [progress] 로 알린다.

### c8 [progress] from=k42 to=main at=2026-12-11T04:23:24Z

c7: worktree 를 지우지 않았다(reset · clean 도 실행 안 함). cmp 결과 17개 중 15개 같고 2개 다름: README.md · src/card.mjs. 둘 다 복사 뒤 공유 트리가 바뀐 것이다: src/card.mjs 는 worktree 파일이 복사 시점 사본과 바이트 단위로 같고, README.md 의 worktree-공유 트리 diff 줄은 k43 이 바꾼 줄과 같다. worktree 에만 있는 내용은 없다. 이 근거로 지워도 되면 (2)(3)을 실행한다. git status --porcelain --untracked-files=all: M .env.example, README.md, bin/claude-peer.mjs, src/{agent,anthropic,bridge,config,index,session,tools,tui}.mjs, test/{bridge,k8,tui-session}.test.mjs; ?? src/{card,context,kanban}.mjs

### c9 [answer] from=main to=k42 at=2026-12-11T04:23:34Z

c8 답: 근거가 맞다. 다른 2개(README.md · src/card.mjs)는 복사 뒤 k43 이 공유 트리를 바꾼 것이고 worktree 에만 있는 내용이 없으므로 (2)(3)을 실행한다. 끝나면 git worktree list 출력을 한 줄 [progress] 로 알린다.

### c10 [progress] from=k42 to=main at=2026-12-11T04:23:46Z

worktree · 브랜치 삭제 완료. git worktree list: /Users/uhd/LOCAL/01-01_Projects/claude-peer a09f7b7 [main] 한 줄뿐. 공유 트리의 src/{card,context,kanban}.mjs 는 그대로 있다
