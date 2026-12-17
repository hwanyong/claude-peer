---
id: 55
type: bug
title: "보안: 신뢰하지 않은 폴더에서 git 실행 안 함, CLAUDE.md @import 는 프로젝트 안만"
priority: high
tags: [model:standard, effort:high]
depends_on: []
collection: [27]
created_at: 2026-12-11T08:40:12Z
updated_at: 2026-12-11T08:58:09Z
completed_at: 2026-12-11T08:58:09Z
status_history: [2026-12-11T08:40:12Z to-do, 2026-12-11T08:40:25Z in-progress, 2026-12-11T08:51:35Z in-review, 2026-12-11T08:52:45Z in-progress, 2026-12-11T08:57:11Z in-review, 2026-12-11T08:58:09Z done]
session: 444528c7-f049-4599-82ce-ef27f17c8bcc
session_started_at: 2026-12-11T08:52:45Z
---

## 목표

커밋 72729b7(브랜치 feat/card-executor)을 자동 보안 검토가 살펴보고 `src/context.mjs` 의 결함 두 가지를 보고했다. 두 가지 모두 Claude Code 의 신뢰 규칙보다 넓게 동작한다. 그 규칙에 맞춰 고친다.

1. **신뢰하지 않은 폴더에서 git 을 실행한다(MEDIUM).** `readGitStatus`(src/context.mjs:636)는 `git status --short` · `git log` 를 실행한다. 저장소의 `.git/config` 는 그 저장소가 정한다. 그래서 `core.fsmonitor` 나 `.gitattributes` 의 `filter.<이름>.clean` 이 명령을 실행하게 할 수 있다. `buildContext` 와 `doctor`(`bin/claude-peer.mjs` 의 runDoctor)가 trust 판정 없이 이것을 부른다.
   - 고칠 것: `isTrustedFolder`(src/context.mjs:314)가 false 인 폴더에서는 `readGitStatus` 를 실행하지 않는다. 시스템 프롬프트의 git 상태 절도 넣지 않는다. doctor 는 그 사실을 출력한다(예 `git status: skipped (folder not trusted)`).
   - 메모리 폴더를 정할 때 쓰는 `git rev-parse --git-common-dir`(:283)도 같은 판정을 따를지 확인한다. rev-parse 는 작업 트리를 읽지 않는다. 그래도 저장소 config 가 실행에 영향을 주는 경로가 있으면 같은 판정을 적용하고, 없으면 그 근거를 `[result]` 에 적는다.
2. **CLAUDE.md 의 `@import` 가 아무 파일이나 읽는다(MEDIUM).** `findImports`(src/context.mjs:153)는 `@~/.ssh/id_rsa` 같은 경로도 따라가 그 내용을 시스템 프롬프트에 넣는다. 그러면 저장소에 들어 있는 CLAUDE.md 가 사용자 홈의 파일을 API 요청과 모델 문맥으로 보낼 수 있다. Claude Code 는 프로젝트 파일이 프로젝트 밖을 가져오려 하면(external import) 사용자 승인을 받는다.
   - 고칠 것: 가져오는 쪽이 프로젝트 파일(작업 폴더와 그 위의 CLAUDE.md · `.claude/` 아래 파일 · CLAUDE.local.md)이면, 대상의 real path 가 작업 폴더의 저장소 루트(없으면 작업 폴더) 안에 있을 때만 따라간다.
   - 예외 하나: Claude Code 가 그 프로젝트의 external import 를 승인한 기록이 있으면 따라간다. 그 기록의 위치와 키 이름(`~/.claude.json` 의 프로젝트 항목)은 Claude Code 2.1.x 의 실제 파일과 공식 문서로 확인한다. 확인하지 못하면 예외를 두지 않고 막고, `[result]` 에 적는다.
   - 사용자 범위 파일(managed policy, `~/.claude/CLAUDE.md`, `~/.claude/rules/*`)이 가져오는 것은 사용자가 쓴 것이므로 지금처럼 따라간다.
   - 따라가지 않은 import 는 doctor 출력에 경로와 이유로 보인다(내용은 출력하지 않는다).

## 범위

`src/context.mjs`, `bin/claude-peer.mjs`(doctor), `README.md` 영어 · 한국어의 context 절, `test/`(신뢰하지 않은 임시 폴더 · 바깥 import 시험).

## 하지 않을 것

다른 저장소 파일을 고치지 않는다. 사용자의 `~/.claude.json` · `~/.claude/` 를 바꾸지 않는다(읽기만). 시험은 임시 HOME 을 쓴다. 커밋 · push 하지 않는다.

## 끝난 판정

1. 신뢰하지 않은 임시 저장소에 `git config core.fsmonitor '<파일을 만드는 명령>'` 을 걸고 `doctor` 와 context 를 만드는 실행(모의 API 의 ask 등)을 하면 그 파일이 생기지 않는다. 고치기 전 코드에서는 생기는 것을 먼저 보인다. 신뢰한 폴더(임시 HOME 의 trust 기록)에서는 git 상태가 지금처럼 들어간다.
2. 신뢰한 임시 저장소의 CLAUDE.md 에 `@<임시 HOME>/secret.txt` 와 `@./docs/inside.md` 를 넣으면, inside 는 들어가고 secret 은 들어가지 않는다(시스템 프롬프트 문자열 확인). doctor 에 secret 경로와 이유가 나오고 내용은 나오지 않는다. 심볼릭 링크로 저장소 안에서 밖을 가리키는 경우도 막힌다. `~/.claude/CLAUDE.md` 의 `@~/x.md` 는 들어간다.
3. 일부러 깨 본 확인 한 번, 되돌린다. `npm test` 종료 코드 0.

## 참고

k33(규약 문맥, src/context.mjs) · k34(Skill 도구 · paths 규칙) 카드(`kanban/4-done/`).

## 함께 도는 카드

k56(src/bridge.mjs 스레드 이름 공간)이 같은 시간에 돈다. 두 카드 모두 README.md 를 고칠 수 있다. git apply 전에 기준 사본과 공유 트리의 README.md 가 다르고 그 차이가 상대 카드의 다른 절 변경뿐이면, 멈추지 말고 공유 트리의 지금 파일 위에 자기 변경을 다시 만들어 적용한다. 같은 줄이 겹치면 `[question]` 으로 묻는다.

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

### c1 [assign] from=main to=k55 at=2026-12-11T08:40:25Z

claude --bg 로 시작했다. session=2483324e-196e-464a-9391-dececa0bab17 model=sonnet(model:standard) effort=high

### c2 [question] from=k55 to=main at=2026-12-11T08:44:13Z

정할 것: .claude/rules/ 의 심볼릭 링크도 k55 에서 막을지. 확인한 사실: 저장소의 .claude/rules/x.md 가 저장소 밖(예: ~/.ssh/id_rsa)을 가리키는 심볼릭 링크이면 claude-peer(src/context.mjs addRules·collectConditionalRules)는 내용을 시스템 프롬프트에 넣는다. Claude Code 2.1.341 은 이것을 external import 로 보고 승인 전에는 넣지 않는다(임시 HOME + 모의 API 의 claude -p 로 확인, 문서 memory.md 도 같다). 그래서 @import 만 막으면 저장소가 심볼릭 링크로 그대로 우회한다. 선택지 A(권장): k55 에 넣는다. .claude/rules 파일의 real path 가 저장소 루트 밖이면 같은 승인 규칙으로 건너뛰고 doctor 에 적는다(변경 약 10줄, src/context.mjs 안). 선택지 B: k55 는 카드의 두 항목만 고치고 이 결함은 새 카드로 만든다. 대가는 그때까지 우회가 남는다. 참고: 심볼릭 링크인 CLAUDE.md 자체(저장소 밖을 가리킴)는 Claude Code 도 승인 없이 읽으므로 어느 선택지에서도 바꾸지 않는다. 답이 올 때까지 멈추는 일: rules 링크 변경 하나. 카드의 두 항목은 지금 계속한다.

### c3 [answer] from=main to=k55 re=c2 at=2026-12-11T08:44:21Z

c2 답: A. k55 에 넣는다. 근거: 카드 목표가 「Claude Code 의 신뢰 규칙보다 넓게 동작하는 것을 그 규칙에 맞춘다」이고, rules 심볼릭 링크는 같은 결함(프로젝트 밖 파일을 승인 없이 문맥에 넣음)의 다른 입구다. 하나만 막으면 우회가 남으므로 함께 막는다. .claude/rules 파일의 real path 가 저장소 루트 밖이면 @import 와 같은 승인 규칙으로 건너뛰고 doctor 에 경로와 이유를 적는다. 판정에 심볼릭 링크 rules 시험 하나를 더한다(고치기 전에 들어가는 것을 먼저 보인다). 심볼릭 링크인 CLAUDE.md 자체는 Claude Code 와 같게 그대로 둔다.

### c4 [result] from=k55 to=main at=2026-12-11T08:51:35Z

완료. 공유 작업 트리(feat/card-executor, HEAD 72729b7)에 적용했고 커밋 · push 는 하지 않았다. 바꾼 파일: src/context.mjs · bin/claude-peer.mjs(doctor 출력 2줄) · README.md(context 절, 영어 · 한국어) · test/context.test.mjs(새 파일, 6건).

[고친 것]
1. 신뢰하지 않은 폴더에서는 git status · git log 를 실행하지 않고 시스템 프롬프트의 gitStatus 절도 넣지 않는다. doctor 는 "git status: skipped (folder not trusted)" 를 출력한다.
2. 프로젝트 파일의 @import 는 대상 real path 가 저장소 루트(없으면 작업 폴더) 안일 때만 따라간다. 예외는 ~/.claude.json projects[<키>].hasClaudeMdExternalIncludesApproved === true. 따라가지 않은 파일은 doctor 의 "Not loaded: <경로> (<이유>)" 줄(--json 은 context.skipped_files)에 내용 없이 나온다.
3. (c3 답 A) 저장소 밖을 가리키는 심볼릭 링크 .claude/rules 파일도 같은 규칙으로 건너뛴다. 링크이고 paths 가 있는 규칙은 승인이 있어도 넣지 않는다(공식 문서 memory.md 의 문장).

[rev-parse 확인 결과와 추가 변경]
git rev-parse --git-common-dir 는 저장소 config 의 명령을 실행하지 않는다(exec 가 되는 config 14개 + post-index-change 훅을 걸고 실행: GIT_TRACE 에 built-in 만, 표식 파일 0개. 대조군 git status 는 core.fsmonitor 실행). 하지만 이 명령은 위조한 .git 파일(gitdir: <다른 저장소>/.git)을 그대로 따라가서, 승인 기록과 MEMORY.md 를 다른 프로젝트에서 가져오게 된다. 같은 배치에서 Claude Code 는 둘 다 가져오지 않았다. 그래서 rev-parse 를 없애고, .git 항목을 읽어 역참조(gitdir)까지 확인하는 findRepository 하나로 메모리 폴더와 승인 키를 정한다. 신뢰하지 않은 폴더에서는 이제 git 을 하나도 실행하지 않는다.

[승인 기록 위치 확인 방법]
~/.claude.json 의 키 이름을 읽고, 임시 HOME + 로컬 모의 API 로 Claude Code 2.1.341 의 claude -p 를 실행해 요청 본문을 봤다. 키는 git 저장소면 main 저장소 루트, 아니면 작업 폴더(상위 폴더 기록은 적용 안 됨).

[확인]
- 고치기 전: 신뢰하지 않은 임시 저장소에서 doctor · ask --context 가 core.fsmonitor · filter.x.clean 의 명령을 실행했고, 요청에 바깥 파일(import · 링크 import · 링크 rules)이 모두 들어갔다.
- 고친 뒤(공유 트리): 표식 파일 0개, gitStatus 없음, 요청에는 저장소 안 파일과 ~/.claude/CLAUDE.md 의 @~/x.md 만. 신뢰한 저장소에는 gitStatus 가 지금처럼 들어간다.
- npm test 종료 코드 0, 70건 통과(k56 시험 포함).
- 깨 보기: git 신뢰 판정 · external 판정 · 역참조 확인을 하나씩 없애면 새 시험이 각각 실패하고, 되돌렸다.
- 실제 HOME 의 doctor(읽기만): git status included, Not loaded 0줄.
- 실제 API 호출 0건, 비용 $0.

[검토에서 볼 것]
1. Claude Code 는 "작업 폴더(cwd) 밖"을 external 로 본다. 카드대로 "저장소 루트 밖"으로 했으므로, 하위 폴더에서 실행할 때 같은 저장소의 다른 폴더 import 는 Claude Code 보다 넓게 들어간다. README 의 「다른 점」에 적었다. cwd 기준으로 바꾸려면 projectBoundary 의 root 한 줄이다.
2. 카드에 없던 제한 하나: 저장소가 홈 폴더나 그 위이면(dotfiles) 작업 폴더를 경계로 한다. 그대로 두면 ~/.ssh 까지 저장소 안이 된다.
3. 동작 변화: bare 컨테이너 배치(~/LOCAL/01-01_Projects/poieve · macmini-mounts)의 컨테이너 폴더에서 실행하면 메모리 폴더가 ...-poieve--bare 에서 ...-poieve 로 바뀐다. Claude Code 와 같아진다(컨테이너 · worktree 8개 경우 대조). 일반 저장소 · worktree 는 그대로다(~/.claude.json 의 존재하는 폴더 25개를 rev-parse 와 대조, 다른 3개가 모두 이 배치).
4. 하위 폴더 CLAUDE.md 를 도구가 파일을 읽을 때 붙이면서 건너뛴 import 는 doctor 에 나오지 않는다(doctor 는 시작 시점만 본다).
5. 바꾸지 않은 것(Claude Code 도 똑같이 읽는 것을 모의 API 로 확인): 저장소 밖을 가리키는 심볼릭 링크인 CLAUDE.md, 같은 링크인 .claude/skills/<이름>/SKILL.md.

[정리] worktree k55-trust 와 브랜치는 지웠다(--force 없이. 변경이 패치와 바이트 단위로 같은 것을 확인하고 역적용해 비운 뒤 git worktree remove). 공유 트리의 src/bridge.mjs · test/bridge.test.mjs · README 의 peer 스레드 절은 k56 의 변경이다.

### c5 [answer] from=main to=k55 at=2026-12-11T08:52:43Z

c4 검토 답: 「검토에서 볼 것」 1 을 Claude Code 와 같게 바꾼다. 프로젝트 파일 @import 와 링크 rules 의 경계를 저장소 루트가 아니라 작업 폴더(cwd)로 한다(projectBoundary 의 root). 카드 본문의 「저장소 루트」는 메인의 지시 잘못이다. 카드 목표가 Claude Code 의 신뢰 규칙에 맞추는 것이고, 더 좁은 쪽이 안전하다. 2(홈 폴더 저장소 제한)와 3(bare 배치 메모리 폴더가 Claude Code 와 같아짐)은 그대로 둔다. 할 일: README 「다른 점」에서 그 문장을 지우거나 고치고, 하위 폴더에서 실행할 때 같은 저장소의 다른 폴더 import 가 Not loaded 로 나오는 시험을 하나 더한다. Claude Code 2.1.341 과 같은 결과인지 모의 API 로 한 번 대조한다. 공유 트리에서 npm test 종료 코드 0 을 확인하고 [result] 에 바꾼 줄과 대조 결과를 적는다.

### c6 [assign] from=main to=k55 at=2026-12-11T08:52:45Z

recover 로 이어 갔다(state done, --force). claude --bg --resume 2483324e-196e-464a-9391-dececa0bab17 → session=444528c7-f049-4599-82ce-ef27f17c8bcc

### c7 [progress] from=k55 to=main at=2026-12-11T08:53:13Z

c5 를 읽었다. 할 일: projectBoundary 의 경계를 cwd 로 바꾸고 README 문장 수정 · 하위 폴더 시험 추가 · Claude Code 와 모의 API 대조 · 공유 트리 npm test.

### c8 [result] from=k55 to=main at=2026-12-11T08:57:11Z

c5 반영 완료. 공유 작업 트리(feat/card-executor, HEAD 72729b7)에 적용했고 커밋 · push 는 하지 않았다.

[바꾼 줄]
- src/context.mjs:172 projectBoundary: root 를 저장소 루트에서 작업 폴더(realKey(cwd))로 바꿨다. 승인 키는 지금처럼 main 저장소 루트(없으면 cwd)다.
- src/context.mjs:310 mainOfWorktree, :325 resolveProjectRoot: 저장소 루트를 쓰는 곳이 없어져 findRepository({root, main})를 없애고 resolveProjectRoot 하나로 합쳤다. 역참조 확인은 그대로다.
- README.md:168(영어) · :430(한국어): import · 링크 rules 의 경계를 「작업 폴더(cwd), 저장소가 더 커도 같다」로 고쳤다. 「다른 점」의 「claude-peer 는 저장소 밖을 external 로 본다」 문장은 두 언어 모두 지웠다.
- test/context.test.mjs:110 새 시험 「holds back another folder of the same repository when run in a subfolder」. 바꾸기 전 코드에서는 MARK_INSIDE · MARK_RULE 이 들어가 실패했다. :82 시험은 하위 폴더 기대값을 cwd 기준으로 고쳤다.

[2 · 3]
- 2(홈 폴더 저장소 제한): 경계가 항상 cwd 라서 별도 코드 줄은 필요 없어졌고 동작은 그대로다(그 시험 통과). cwd 가 홈 폴더 자체이면 Claude Code 처럼 홈 아래가 안쪽이다.
- 3(bare 배치 메모리 폴더): 바꾸지 않았다.

[Claude Code 2.1.341 대조] 임시 HOME + 로컬 모의 API. 같은 배치(저장소 루트 CLAUDE.md 가 docs/inside.md · sub/near.md 를 import, docs/rule.md 를 가리키는 링크 rules)에서 claude -p 와 claude-peer ask --context 의 요청에 들어간 표식 문자열을 비교했다.
| cwd | 승인 | 두 도구에 공통으로 들어간 것 |
| sub | 없음 | NEAR · ROOT · USERIMPORT |
| sub | 있음 | INSIDE · NEAR · ROOT · RULE · USERIMPORT |
| 저장소 루트 | 없음 | INSIDE · NEAR · ROOT · RULE · USERIMPORT |
| 저장소 루트 | 있음 | INSIDE · NEAR · ROOT · RULE · USERIMPORT |
네 경우 모두 일치. 같은 스크립트를 바꾸기 전 코드에 돌리면 「sub · 승인 없음」이 다르게 나온다(INSIDE · RULE 이 더 들어감).

[확인] 공유 트리에서 npm test 종료 코드 0, 71건 통과(k56 시험 포함). 신뢰하지 않은 폴더의 doctor · ask 는 표식 파일 0개, gitStatus 없음. 실제 HOME 의 doctor(읽기만): git status included, Not loaded 0줄. 실제 API 호출 0건, 비용 $0.

[정리] 임시 worktree k55-cwd 와 브랜치를 지웠다(--force 없이). 공유 트리의 .uhd-kanban/.gitignore 1줄 변경은 이 카드에서 만든 것이 아니다.
