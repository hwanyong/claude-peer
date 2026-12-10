---
id: 29
type: task
title: uhd-kanban 의 Claude Code 의존 목록과 실행기 인터페이스 제안
priority: high
tags: [model:deep, effort:medium]
depends_on: []
collection: [27]
created_at: 2026-12-10T05:49:19Z
updated_at: 2026-12-10T05:53:42Z
completed_at: 2026-12-10T05:53:42Z
status_history: [2026-12-10T05:49:19Z to-do, 2026-12-10T05:49:26Z in-progress, 2026-12-10T05:53:11Z in-review, 2026-12-10T05:53:42Z done]
session: 33d4df7a-4612-411d-b80f-8de1499b814e
session_started_at: 2026-12-10T05:49:25Z
---

## 목표

uhd-kanban(`~/LOCAL/01-01_Projects/skill-kanban/plugins/uhd-kanban`)이 카드 세션을 다루는 방식에서 Claude Code 에 묶인 곳을 모두 찾고, 다른 실행기(claude-peer)를 끼울 인터페이스를 제안한다. 코드는 고치지 않는다.

사용자 결정(2026-12-09): claude-peer 를 카드 실행기로 쓰기 위해 claude-peer 와 skill-kanban 두 저장소를 고친다. 인증은 API 키다.

## 조사할 것

1. skill-kanban 저장소에서 Claude Code 에 기대는 곳을 모두 찾는다. 파일:줄과 무엇에 기대는지를 적는다. 메인 세션이 이미 본 곳: `skills/uhd-kanban/lib/sessions.mjs` 의 `spawnSync('claude', ['--bg', '--dangerously-skip-permissions', …])` · `claude stop` · `claude agents --json` · 대화 기록 `~/.claude/projects/<프로젝트>/<session>.jsonl`, `claude --bg --resume`. 그 밖에 찾을 것: `run` 프롬프트가 카드 세션에 시키는 일(SendMessage · `uk comment`), outbox(`uk outbox`)를 꺼내 보내는 보드 모니터 mod 훅(`hooks/register.tsx` 의 `tool.call` · `session.send`), `uk guard` 의 PreToolUse 훅, `CLAUDE_CODE_SESSION_ID` · `claude agents --json` 으로 세션 이름을 찾는 곳, `uk main` · `uk board` · `uk flow` · `uk recover` 의 세션 판정, settings · gateway 검사.
2. 실행기 인터페이스를 제안한다. 띄우기 · 멈추기 · 상태 목록 · 이어 가기 · 대화 기록 경로 · 코멘트 전달 · 세션 이름 확인을 어떤 함수 · 데이터로 나눌지, 실행기를 어디서 고를지(`profiles.json` 의 프로필마다 `executor` 같은 키), 지금의 Claude Code 동작이 바뀌지 않게 하는 방법.
3. 제안한 인터페이스를 claude-peer 가 채우려면 claude-peer 에 무엇이 있어야 하는지 적는다: 명령 형태(예: `claude-peer card --prompt-file`), 백그라운드 실행 방식, 상태 파일 위치와 필드, 대화 기록(JSONL) 형식, 이어 가기, `uk comment` 결과를 메인 세션에 전달하는 방법(Claude Code 의 세션 간 메시지를 쓸 수 없으면 대안).

## 범위 · 하지 않을 것

두 저장소 모두 읽기만 한다. **skill-kanban 작업 트리에는 다른 세션이 만든 커밋되지 않은 변경이 있다**(`git status`: `SKILL.md` · `bin/uhd-kanban.mjs` · `lib/messages/*.mjs` 수정, `lib/commands/skill.mjs` 추가). 건드리지 않는다. 커밋하지 않는다.

## 끝난 판정

`[result]` 에 다음을 적는다.
1. 의존 목록 표: 파일:줄 · 기대는 Claude Code 기능 · 실행기 인터페이스에서 대응할 함수
2. 인터페이스 제안(함수 이름 · 인자 · 반환값 · 실행기 선택 키)
3. claude-peer 에 필요한 것 목록
4. 남은 결정(사용자나 메인 세션이 정할 것)

## Comments

### c1 [assign] from=main to=k29 at=2026-12-10T05:49:26Z

claude --bg 로 시작했다. session=33d4df7a-4612-411d-b80f-8de1499b814e model=opus(model:deep) effort=medium

### c2 [progress] from=k29 to=main at=2026-12-10T05:50:17Z

skill-kanban 의 Claude Code 의존 자리(sessions.mjs · agents.mjs · assign.mjs · run/recover/guard/comment/outbox/main/board/flow/check · root.mjs · session-settings.mjs · profiles.mjs · hooks/register.tsx)를 읽었다. 다음: claude-peer 의 bin/src 를 읽고 인터페이스 제안을 쓴다.

### c3 [result] from=k29 to=main at=2026-12-10T05:53:10Z

k29 결과: uhd-kanban 의 Claude Code 의존 목록과 실행기 인터페이스 제안. 두 저장소 모두 읽기만 했고 고친 파일은 없다. 경로는 skill-kanban 의 plugins/uhd-kanban/skills/uhd-kanban/ 기준(hooks/ 는 plugins/uhd-kanban/hooks/), claude-peer 는 저장소 루트 기준이다.

## 1. 의존 목록

| 파일:줄 | 기대는 Claude Code 기능 | 대응할 실행기 함수 |
|---|---|---|
| lib/sessions.mjs:34,42-48 | `claude --bg --dangerously-skip-permissions -n k<id> … -- <prompt>`, stdout 의 `claude stop <짧은 id>` 줄에서 id 를 뽑는다 | `launch` |
| lib/sessions.mjs:37 | dry-run 출력의 명령 문자열 `claude …` | `commandLine` |
| lib/sessions.mjs:50-53 | `claude stop <짧은 id>` | `stop` |
| lib/agents.mjs:9 · lib/sessions.mjs:14-18 | `claude agents --json [--all]` 항목(pid · id · sessionId · name · cwd · state · status · startedAt) | `list` |
| lib/agents.mjs:12 · lib/sessions.mjs:137-146 | 대화 기록 `$CLAUDE_CONFIG_DIR/projects/<프로젝트>/<sessionId>.jsonl` | `transcriptPath` |
| lib/sessions.mjs:64-71 | 대화 기록 줄의 type(user/assistant) · cwd · message.stop_reason | `lastTurn` |
| lib/sessions.mjs:95-105 | state 값(stopped · done · failed · working · blocked), pid 유무, status idle, 데몬이 다시 띄우면 startedAt 이 바뀌는 성질 | `classify` |
| lib/assign.mjs:17-24,40 | 띄운 직후 pid 가 생길 때까지 `claude agents --json` 을 다시 읽고 startedAt 을 session_started_at 에 적는다 | `launch` 반환값 |
| lib/commands/recover.mjs:110,118 | `claude --bg --resume <sessionId>`(새 session id 로 뜬다), restart 판정이면 먼저 `claude stop` | `launch({ resume })` · `stop` |
| lib/commands/recover.mjs:74 | 이어 갈 cwd 를 대화 기록의 마지막 cwd 에서 읽는다(worktree) | `lastTurn` |
| lib/profiles.mjs:60-72 | `--model <cli>` · `--effort <값>`, `ultracode` 는 Claude Code 의 `ultracodeKeywordTrigger` 설정 | `runArgs` · `capabilities.ultracode` |
| lib/session-settings.mjs:23-35,79-98 | `--settings <파일>`, Claude Code 가 함께 읽는 settings 파일 4개, gateway 환경 변수(ANTHROPIC_*BASE_URL · CLAUDE_CODE_USE_*) 검사 | `prepareSettings` |
| lib/agents.mjs:15 | 부른 세션의 id 를 CLAUDE_CODE_SESSION_ID 로 안다 | `callerSessionId`(실행기 공통, 아래 2.3) |
| lib/sessions.mjs:21-25 | 부른 세션의 이름 = `claude agents --json` 에서 그 id 의 name | `list` |
| lib/sessions.mjs:27,30 | 카드 세션 이름 `k<id>` (`-n` 으로 준다) | `launch({ name })` |
| lib/main.mjs:60-74 · lib/commands/main.mjs:33-40 | 메인 세션 이름 판정과 등록, 같은 이름 세션 수 검사(SendMessage 가 이름으로 보내므로) | 메인 세션 쪽이라 Claude Code 그대로 |
| lib/root.mjs:99-103,163-168 | 부른 세션을 띄운 디렉터리 = 그 세션 항목의 cwd | `list` |
| lib/commands/comment.mjs:41-44,56-57 | 카드 세션 판정과 from 이름을 CLAUDE_CODE_SESSION_ID + `claude agents --json` 으로 정한다 | `callerSessionId` · `list` |
| lib/commands/comment.mjs:72-80 | 받는 세션마다 `SendMessage to=<이름>` 줄을 내고, 카드 세션이면 outbox 에 적는다 | `capabilities.delivery`(아래 2.4) |
| lib/outbox.mjs:11-13 · lib/message-log.mjs:35 · lib/commands/message-log.mjs:36 | session id 를 UUID 형식으로만 받는다 | session id 형식(남은 결정 4) |
| lib/commands/outbox.mjs:17 | 꺼낼 세션을 CLAUDE_CODE_SESSION_ID 로 안다 | `callerSessionId` |
| hooks/register.tsx:766-771,323-336 | outbox 를 꺼내 보내는 쪽은 ★카드 세션 자신의★ mod 다. Bash 결과에 `SendMessage to=` 줄이 있으면 `uk outbox` 를 실행하고 `$.session.send` 로 보낸 뒤 결과를 context 로 붙인다 | claude-peer 가 같은 일을 한다(3.6) |
| hooks/register.tsx:744-749 | 모델이 SendMessage 도구로 보낸 메시지를 `uk message-log` 로 적는다(`session.send` 훅) | claude-peer 쪽 선택 사항(3.6) |
| hooks/register.tsx:757-761 · lib/commands/guard.mjs:54-56 | `classic.PreToolUse` 에서 Edit · Write · NotebookEdit 경로를 `uk guard` 로 판정. 카드 세션 이름이면 0 | 메인 세션 쪽이라 그대로. claude-peer 카드에는 해당 없다 |
| hooks/register.tsx:318 | pane 이 uk 를 실행할 때 env 에 CLAUDE_CODE_SESSION_ID 를 넣는다 | 그대로(메인 세션 쪽) |
| hooks/register.tsx:389 | 보드 · flow pane 의 recover 버튼이 `uk recover k<id>` 실행 | 간접(recover 를 거친다) |
| lib/commands/board.mjs:29-30 | 카드 판정 표시에 `list` + `cardSession` | `list` · `classify` |
| lib/commands/flow.mjs:64-73,94 | session id → 이름, pid → 이름, 대화 기록 경로 표시 | `list` · `transcriptPath` |
| lib/commands/check.mjs:17-19,37-38 | outbox 파일의 세션이 `claude agents --json` 에 없으면 알린다 | `list` |
| lib/messages/ko.mjs:148-151 (prompt.start · prompt.resume) | 카드 프롬프트가 「알림이 없으면 SendMessage 도구로 보낸다」고 지시한다 | 실행기별 문구(남은 결정 6) |
| skills/delegate/SKILL.md:103,131,160 | 사람이 실행하는 `claude stop`, `Workspace not trusted` 대응 | 문서. 실행기별로 적는다 |

## 2. 인터페이스 제안

### 2.1 모듈

lib/executors/claude-code.mjs · lib/executors/claude-peer.mjs 두 파일에 같은 모양의 객체를 두고, lib/executors/index.mjs 의 `executorFor(name)` 이 고른다. 지금 lib/sessions.mjs · lib/agents.mjs · lib/session-settings.mjs 의 Claude Code 코드는 claude-code.mjs 로 옮기고, cardSession · runningCards · hasRoom 같은 판정 조합은 sessions.mjs 에 남겨 실행기 객체를 받게 한다.

| 함수 | 인자 | 반환값 |
|---|---|---|
| `launch` | `{ prompt, cwd, name, runArgs, settings, resume }` (resume 은 이어 갈 sessionId 또는 null) | `{ shortId, sessionId, startedAt }`. startedAt 은 pid 가 생긴 뒤의 값이고, 기다려도 없으면 null. 지금 launchBackground + spawnedSession 을 합친 것 |
| `stop` | `shortId` | 없음. 실패하면 ProjectError |
| `list` | `{ all }` | 정규화한 항목 배열 `{ sessionId, shortId, name, cwd, pid, state, status, startedAt(ms) }` |
| `transcriptPath` | `sessionId` | 경로 또는 null |
| `lastTurn` | `path` | `{ role, cwd, toolPending }` |
| `classify` | `(entry, recordedStart, turn)` | live · resume · restart · pending · done · unknown |
| `runArgs` | `spec`(profiles.mjs 의 runSpec) | 그 실행기의 모델 · effort 인자 |
| `prepareSettings` | `(project, spec, shellEnv)` | `{ source, args, json }`. claude-peer 는 env 와 base URL 을 만든다 |
| `commandLine` | `args` | dry-run 에 적을 문자열 |
| `capabilities` | - | `capabilities.ultracode`(bool) · `capabilities.receivesSendMessage`(bool) · `capabilities.delivery`(`mod` 또는 `executor`) |

### 2.2 실행기 선택 키

- profiles.json 의 `models.<프로필>.executor`: `"claude-code"`(키가 없을 때 기본값) 또는 `"claude-peer"`. validateProfiles(lib/profiles.mjs:21) 가 값을 검사한다. claude-peer 프로필은 `cli` 를 claude-peer 의 `--model` 값으로 읽고 `ultracode` 는 false 로 둔다(claude-peer 에 Workflow 도구가 없다).
- 카드 frontmatter 에 `executor` 키를 새로 둔다(lib/cards.mjs:21 의 키 목록). assignCard 가 session · session_started_at 과 함께 적는다. recover · board · flow 는 이 값으로 실행기를 고른다. 띄운 뒤 profiles.json 을 바꿔도 이미 띄운 세션의 판정은 띄운 실행기가 한다. 키가 없는 카드는 claude-code 다.
- Claude Code 동작이 바뀌지 않는 근거: 키가 없으면 지금과 같은 함수가 같은 인자로 불린다. 확인은 옮긴 뒤 `uk run --dry-run` 출력과 `uk board` 판정을 옮기기 전과 비교하는 것이다(§16 대로 실제 실행으로 본다).

### 2.3 부른 세션의 식별

`callerSessionId()` 를 `process.env.UK_SESSION_ID ?? process.env.CLAUDE_CODE_SESSION_ID` 로 바꾸고 `UK_EXECUTOR` 로 실행기를 안다. currentSessionName 은 UK_EXECUTOR 의 `list` 에서 이름을 찾는다. 카드 세션을 띄우는 실행기는 이 두 변수를 그 세션의 명령 환경에 넣는다.

★ 지금 그대로 claude-peer 를 띄우면 생기는 오류: `uk run` 은 메인 세션의 Bash 에서 spawnSync 로 실행하므로(lib/sessions.mjs:43, env 를 지정하지 않는다) CLAUDE_CODE_SESSION_ID=메인 세션 id 가 claude-peer 에 상속되고, claude-peer 의 run_command 도 API 키 두 개만 지우고 나머지 환경을 넘긴다(src/tools.mjs:81-85). 그러면 카드 세션의 `uk comment` 가 from 을 main 으로 적고 outbox 에 적지 않는다(lib/commands/comment.mjs:41-44,57). claude-peer 는 카드 모드에서 CLAUDE_CODE_SESSION_ID 를 지워야 한다. 파일을 읽어 확인한 것이고 실행해 보지는 않았다.

### 2.4 코멘트 전달

- 카드 → 메인: Claude Code 카드는 지금처럼 카드 세션의 mod 가 보낸다(`delivery: 'mod'`). claude-peer 카드는 claude-peer 가 run_command 뒤에 같은 일을 한다(`delivery: 'executor'`, 3.6). 메인 세션에 무엇으로 보내는지는 남은 결정 2.
- 메인 → 카드: 메인 세션의 `uk comment --to k29` 는 `SendMessage to=k29` 줄을 내는데 claude-peer 세션은 SendMessage 를 받지 않는다. comment.mjs 가 받는 카드의 executor 를 보고, receivesSendMessage 가 false 이면 SendMessage 줄 대신 「k29 는 inbox 로 읽는다」는 안내 줄을 낸다. claude-peer 는 API 호출 사이마다 `uk inbox k29` 의 새 코멘트를 user 메시지로 넣는다(남은 결정 3).

## 3. claude-peer 에 필요한 것

1. 카드 명령: `claude-peer card --name k29 --prompt-file <경로> --cwd <디렉터리> [--model <값>] [--effort <값>] [--resume <sessionId>] [--base-url <url>]`. 자식 프로세스를 detached 로 띄우고 unref 한 뒤 stdout 에 `<sessionId> <shortId>` 한 줄을 내고 종료 코드 0 으로 끝난다. 브로커 등록 · `--accept-from` 없이 쓰기 도구(write_file · edit_file · run_command)를 켠다. 지금 bin/claude-peer.mjs:528-534 에 이 명령이 없다. 프롬프트는 인자가 아니라 파일로 받는다(`-` 로 시작하는 본문 문제는 lib/sessions.mjs:41, `ps` 노출은 lib/session-settings.mjs:5-6 이 적은 것과 같다).
2. 멈추기 · 목록: `claude-peer stop <id>`(SIGTERM 뒤 state stopped 를 적는다), `claude-peer cards --json [--all]`(2.1 의 `list` 항목 필드 그대로).
3. 상태 파일: 끝난 뒤에도 남는 디렉터리(예: `~/.claude-peer/cards/<sessionId>.json`). 지금 세션 파일은 /tmp/claude-peer-<uid>/ 이고 프로세스가 죽으면 removeDeadSessions 가 지운다(src/session.mjs:8-10,276-295). 그러면 done · failed 판정과 recover 를 할 수 없다. 필드: sessionId · shortId · name · cwd · pid · state(working · idle · done · failed · stopped) · status · startedAt(ms) · endedAt · exitReason · model · effort · transcriptPath · resumedFrom. 임시 파일에 쓰고 rename 한다.
4. 대화 기록 JSONL: 같은 디렉터리에 남긴다. 줄마다 `{ type: "user"|"assistant", cwd, timestamp, sessionId, message: { role, content, stop_reason } }`. Claude Code 와 같은 필드 이름이면 lastTurn(lib/sessions.mjs:64-71)을 그대로 쓸 수 있다. 지금 src/session.mjs:137-146 은 agent 이벤트(turn.start · tool.start · tool.end · turn.end · text.delta)를 적으므로 모양이 다르다.
5. 이어 가기: `--resume <sessionId>` 가 대화 기록에서 messages 를 다시 만든다. 지금 대화는 메모리(src/agent.mjs 의 `threads` Map)에만 있고 24개 메시지로 잘린다(src/agent.mjs:46,82). 새 sessionId 로 띄워도 되고(recover 가 카드의 session 을 고쳐 적는다) 같은 id 로 이어도 된다.
6. 보고 전달: run_command 의 stdout 에 `^SendMessage to=` 줄이 있으면 `uk outbox --session <id>` 를 실행해 꺼낸 메시지를 보내고, register.tsx:92-95 의 outboxReport 와 같은 문구를 도구 결과 뒤에 붙인다. 보낼 경로는 남은 결정 2. 모델이 직접 보내는 도구가 있으면 `uk message-log --session <id>` 로 적는다(flow view 용, 선택 사항).
7. 명령 환경: run_command 에 UK_SESSION_ID · UK_EXECUTOR=claude-peer 를 넣고 CLAUDE_CODE_SESSION_ID 를 지운다(2.3).
8. 한도: 기본 maxTurns 12 · maxBudgetUsd 0.50(src/agent.mjs:78-80)은 카드 작업에 모자란다. 카드 모드의 기본값이나 프로필 값이 있어야 한다. 한도로 멈추면 state 를 failed 가 아닌 값(예: blocked)과 exitReason 으로 남겨 recover 가 가를 수 있게 한다.
9. 인증: API 키. detached 자식이 `uk run` 의 환경을 상속하므로 ANTHROPIC_API_KEY 또는 CLAUDE_PEER_API_KEY 가 그 셸에 있어야 한다. Claude Code 와 달리 데몬이 띄우지 않으므로 lib/session-settings.mjs:79-83 의 gateway 검사는 claude-peer 에 적용하지 않고, ANTHROPIC_BASE_URL 은 `--base-url` 로 넘긴다.
10. session id: UUID(crypto.randomUUID)로 만든다. 지금 `cp_<시각><hex>`(src/session.mjs:12-14)이고 outbox · message-log 가 UUID 만 받는다.

## 4. 남은 결정

1. 실행기 선택 키의 자리: profiles.json 의 프로필마다 `executor`(권장: 모델과 실행 환경을 한 표에서 정하는 지금 구조와 같다) / 카드 태그 `executor:<이름>`(카드마다 고를 수 있지만 태그 검사 규칙이 하나 는다).
2. claude-peer 카드의 보고를 메인 세션에 보내는 경로. (A) peer-bridge 의 message.send 로 메인 세션 handle(cc:<이름>) 에 보낸다: 메인 세션이 peer-bridge 에 등록돼 있어야 하고, main.json 에 handle 을 적어야 한다. (B) 보내지 않고 메인 세션이 `uk inbox` 로 읽는다: 의존이 없지만 즉시 알림이 없다. (C) 메인 세션의 보드 모니터 mod 가 갱신 타이머에서 claude-peer 카드의 outbox 를 꺼내 자기 세션에 알린다: mod 에 자기 세션에 메시지를 넣는 API 가 있는지 확인하지 않았다. 권장은 A 이고 실패하면 outbox 에 남겨 B 로 읽게 한다. 결정이 나기 전에는 3.6 을 만들 수 없다.
3. 메인 → claude-peer 카드: claude-peer 가 API 호출 사이마다 `uk inbox` 를 읽는다(권장: 브로커 없이 된다) / peer-bridge 로 custom:k<id> 에 보낸다.
4. session id 형식: claude-peer 가 카드 세션에 UUID 를 쓴다(권장: skill-kanban 의 isSessionId 를 고치지 않는다) / isSessionId 를 넓힌다.
5. 대화 기록 형식: claude-peer 가 Claude Code 와 같은 필드 이름으로 쓴다(권장: lastTurn 하나로 둘 다 읽는다) / 실행기마다 lastTurn 을 따로 둔다.
6. 카드 프롬프트 문구: prompt.start 의 「SendMessage 도구로 보낸다」는 claude-peer 에 SendMessage 도구가 없어 맞지 않는다. 실행기별 문구가 필요하다. lib/messages/ko.mjs · en.mjs 는 지금 다른 세션이 고치고 있어(커밋되지 않은 변경) 그 작업이 끝난 뒤에 고친다.
7. claude-peer 카드의 turn · 비용 한도 기본값(3.8).
