---
id: 70
type: milestone
title: "claude-peer 개선: 헤드리스 · Agent SDK · 새 TUI (0.4.0, P0 ~ P5)"
priority: high
tags: []
depends_on: []
created_at: 2026-12-16T20:55:14Z
updated_at: 2026-12-17T19:47:49Z
completed_at: 2026-12-17T19:47:49Z
status_history: [2026-12-16T20:55:14Z planned, 2026-12-16T20:55:20Z active, 2026-12-17T19:47:49Z done]
---

## 목표

claude-peer 개선: 헤드리스 · Agent SDK · 새 TUI(0.4.0). 계획은 `docs/04-improvement-plan.md`(peer-bridge-main 세션 작성, 2026-12-16 사용자가 10절의 결정 4가지를 권장안대로 승인)다. 단계는 계획 8절의 P0 ~ P5 다.

| 단계 | 내용 | 카드 |
|---|---|---|
| P0 | 측정(SDK 0.3.349, Bash env · 시간 제한, sandbox, 오래 사는 query, canUseTool) | k71 |
| P0 | T0 pi-tui 대화 화면 시제품 | k72 |
| P1 | E1 · E2 · E3 · H2 | P0 결과로 나눈다 |
| P2 | H1 · H3 · H4 | 〃 |
| P3 | 새 TUI 대화 화면 | 〃 |
| P4 | 세션 목록 · attach · peek · /resume | 〃 |
| P5 | 옛 TUI 삭제, README, 0.4.0 | 〃 |

제약: 단위 시험 없음(§16), 단계마다 실제 실행과 일부러 깨 보기. 한국어 IME 조합 표시와 마지막 음절은 사용자가 실제 키보드로 확인한다. uk 계약(`card` 인자 · `cards --json` 은 필드 더하기만, 종료 코드를 바꾸면 uhd-kanban 변경 · 사용자 승인)과 peer-bridge 브로커 프로토콜은 바꾸지 않는다. 0.4.0 배포는 사용자 승인 뒤.

## Comments

### c1 [user-decision] from=claude-peer-main to=k70 at=2026-12-17T01:36:28Z

사용자 결정(2026-12-16 「블록 괜찮아, 그대로 P3에 넣어」): T0 시제품의 사용자 메시지 배경색 블록(pi-tui Box, 256색 238 배경 · 255 글자, docs/04-t0/prototype.mjs 6c8d135)을 사용자가 실제 터미널에서 보고 승인했다. P3 화면 요구로 그대로 넣는다. 계획 7.2절 등의 「사용자 확인 전」 표기는 P3 카드(또는 그 전에 계획 문서를 고치는 카드)가 「2026-12-16 사용자 확인」으로 고친다.

### c2 [user-decision] from=claude-peer-main to=k70 at=2026-12-17T04:01:19Z

사용자 결정(2026-12-16, k76 합치기 질문): 예산 상한(serve · tui 기본 --max-budget-usd 0.50)이 있으면 Claude Code 가 maxBudgetUsd 를 query 전체로 세므로 k76 은 턴마다 query 를 resume 으로 새로 연다. 그래서 기본값에서는 턴 사이 query 유지 이득(다음 턴 655 ms vs resume 868 ~ 971 ms)이 없다. 턴 도중 steer · queue · replace 는 된다. 이 관계는 P3(새 TUI)에서 다시 본다. 또 k76 이 남긴 것: 쓰기 도구가 있던 SDK 세션을 read-only 로 resume 하면 요청의 tools 에 Write · Edit · Bash 가 남고 실행만 Claude Code 가 거부한다(k76 전부터, docs/03 2.14 「남은 것」).

### c3 [user-decision] from=claude-peer-main to=k70 at=2026-12-17T04:25:31Z

사용자 결정(2026-12-16): ① k77 합치고 push(59c4904), P1 끝. ② P2 ~ P5 를 peer-bridge 로 agy 와 Claude Code 에 나눠 동시에 돌린다: Claude Code k78(H1) → k79(H3), Claude Code k81(P3a 새 TUI 대화 화면) → k82(P3b, 아직 안 만듦), agy k80(H4, gemini-4-neon-xhigh). 끝난 카드는 다른 런타임의 검토 카드가 diff 를 본다(Claude Code 결과는 agy 가, agy 결과는 Claude Code 가). ③ agy 모델 gemini-4-neon-xhigh(보드를 uk migrate 로 형식 2 로 옮기고 profiles.v2.json services.agy.models.deep 에 적음). ④ k70 의 P2 ~ P5 카드는 메인 세션이 [result] · diff · 검토 카드 결과로 끝난 판정을 보면 묻지 않고 uk merge · push 한다. npm 배포는 따로 묻는다. 계획 문서에 반영할 것: 7.1 RPC 이름은 k76 · k77 이 만든 이름(session.steer/queue/replace/permission), 7.6 「같은 요청 허용」은 k77 의 (도구, 대상) 정확 일치 목록, P3 는 P3a(k81) · P3b(k82)로 나눔, 새 TUI 는 claude-peer tui · 옛 TUI 는 P5 까지 tui --classic.
