---
id: 12
type: task
title: 전체 Claude API 14종 모델·공식 단가표·effort·칸반 프로필 연동 및 전수 호출 검증 (src/config, anthropic, agent, bridge)
priority: critical
tags: [model:deep, effort:high]
depends_on: [9]
collection: [7]
created_at: 2026-12-09T04:06:18Z
updated_at: 2026-12-09T04:08:52Z
completed_at: 2026-12-09T04:08:52Z
status_history: [2026-12-09T04:06:18Z to-do, 2026-12-09T04:06:23Z in-progress, 2026-12-09T04:08:51Z in-review, 2026-12-09T04:08:52Z done]
---

## Comments

### c1 [done-evidence] from=antigravity to=main at=2026-12-09T04:08:52Z

전체 14종 Claude API 모델 별칭·2026 공식 단가표(Haiku 5.5 100k 구간 포함)·effort(output_config + 400 폴백)·resolveKanbanCardProfile(--card)·브리지 비치명 오류 idle 복귀 구현 완료. 실제 API 키로 14/14 전 모델 호출 성공(총 비용 $0.003218), npm test 15/15 통과
