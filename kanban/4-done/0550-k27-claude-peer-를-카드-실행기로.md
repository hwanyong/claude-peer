---
id: 27
type: milestone
title: claude-peer 를 카드 실행기로
priority: medium
tags: []
depends_on: []
created_at: 2026-12-10T05:49:14Z
updated_at: 2026-12-11T11:29:17Z
completed_at: 2026-12-11T11:29:17Z
status_history: [2026-12-10T05:49:14Z planned, 2026-12-10T05:49:26Z active, 2026-12-11T11:29:17Z done]
---

claude-peer 를 uhd-kanban 카드 실행기로 쓴다. 사용자 결정(2026-12-09): 인증은 API 키(별도 과금) · claude-peer 와 skill-kanban 두 저장소를 고친다 · 규약 문맥은 Claude Code 와 같은 규칙으로 읽는다.

## Comments

### c1 [decision] from=main to=k27 at=2026-12-10T05:53:42Z

k29 c3 의 남은 결정 중 메인 세션이 정한 것(2026-12-09): (3) 메인 → claude-peer 카드 전달은 claude-peer 가 API 호출 사이마다 uk inbox k<id> 의 새 코멘트를 읽어 user 메시지로 넣는다. 브로커 의존이 없다. (4) claude-peer 카드 세션 id 는 crypto.randomUUID 로 만든다. skill-kanban 의 isSessionId(outbox · message-log)를 고치지 않아도 된다. (5) 대화 기록 JSONL 은 Claude Code 와 같은 필드 이름({type, cwd, timestamp, sessionId, message:{role, content, stop_reason}})으로 쓴다. lib/sessions.mjs 의 lastTurn 하나로 두 실행기를 읽는다. 나머지(1 실행기 선택 키 · 2 카드→메인 보고 경로 · 6 프롬프트 문구 · 7 한도 기본값)는 사용자 결정을 기다린다.

### c2 [decision] from=main to=k27 at=2026-12-10T05:56:21Z

k28 c3 의 구현 결정 중 메인 세션이 정한 것(2026-12-09, 사용자 결정 「Claude Code 와 같은 규칙」에서 나온 것): ① 규약 문맥은 첫 user 메시지의 블록으로 넣고 블록 끝에 cache_control 을 하나 더 둔다. gitStatus 처럼 바뀌는 값은 그 뒤에 둔다. ② SessionStart 훅은 settings.json · 켜진 플러그인 hooks.json 에 적힌 명령만 실행한다. ③ PreToolUse 훅도 설정에 적힌 Bash 훅만 run_command 앞에서 실행한다(find-depth-guard.py 등). ④ 스킬 도구 이름은 Skill, 인자 {skill, args?}, 반환 형식은 Claude Code 와 같다. commands/*.md 도 읽는다. ⑤ cwd 밖 읽기 전용 허용 폴더: ~/.claude/{skills,plugins/cache,memory,projects/*/memory} · ~/wiki · directory 마켓플레이스 원본. ~/.claude 전체는 열지 않는다. ⑦ paths 규칙은 read_file · write_file · edit_file 에서만 켠다(Claude Code 와 다른 점으로 README 에 적는다). ⑧ 자동 메모리는 읽기만. 남은 것: ⑥ 스킬 목록에 synced(anthropic-skills:) 18개를 넣을지는 사용자 결정.

### c3 [decision] from=decide-repo-policy-issues to=k27 at=2026-12-11T11:29:17Z

끝냄(2026-12-11). 남은 k48(Windows .cmd 해석)은 사용자 선택으로 보류하고 이 milestone 에서 뺐다. 결과: claude-peer card · cards · stop 이 실행기 계약 1 v1 · 계약 2 를 따르고, main 1f02c37(v0.2.0)에 들어갔다.
