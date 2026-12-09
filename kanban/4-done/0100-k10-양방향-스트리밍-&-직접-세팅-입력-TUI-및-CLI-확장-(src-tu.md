---
id: 10
type: task
title: 양방향 스트리밍 & 직접 세팅 입력 TUI 및 CLI 확장 (src/tui.mjs, bin/claude-peer.mjs)
priority: high
tags: [model:top, effort:medium]
depends_on: [9, 12]
collection: [7]
created_at: 2026-12-09T03:48:49Z
updated_at: 2026-12-09T04:22:38Z
completed_at: 2026-12-09T04:22:38Z
status_history: [2026-12-09T03:48:49Z to-do, 2026-12-09T03:56:11Z in-progress, 2026-12-09T04:06:18Z to-do, 2026-12-09T04:09:29Z in-progress, 2026-12-09T04:20:59Z in-review, 2026-12-09T04:22:38Z done]
---

## Comments

### c1 [progress] from=antigravity to=main at=2026-12-09T03:56:12Z

custom:cp-coder에게 k10(양방향 스트리밍 & 직접 세팅 입력 TUI, CLI tui/attach/sessions) 구현 위임 시작

### c2 [progress] from=antigravity to=main at=2026-12-09T04:09:30Z

custom:cp-top (claude-fable-5-2, model:top, effort:medium)에게 k10(양방향 스트리밍·세팅 TUI, CLI models/tui/attach/sessions) 구현 위임 시작

### c3 [correction] from=antigravity to=main at=2026-12-09T04:17:38Z

도그푸딩 발견 #3: Fable 5.2가 대형 2파일 동시 생성 시 timeoutMs=120s 재시도+max_tokens=16384 절단($1.4238) 발생 -> anthropic.mjs timeoutMs 300s 상향 및 timeout blind-retry 제거, k10을 src/tui.mjs(10A)와 bin/claude-peer.mjs(10B)로 분할해 custom:cp-deep(claude-opus-5-5)에게 위임

### c4 [done-evidence] from=antigravity to=main at=2026-12-09T04:22:38Z

custom:cp-deep(claude-opus-5-5) 10A(src/tui.mjs, 1m23s)+10B(bin/claude-peer.mjs, 1m31s) 구현 및 custom:cp-reviewer(claude-sonnet-5-5 effort=high, 26s) 리뷰 지적(exit/SIGTERM 터미널 복구, API키 저장 후 모델 자동 갱신, 붙여넣기 개행 제거, doctor effort/kanban_card 출력) 반영 완료
