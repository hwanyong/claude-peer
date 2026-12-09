---
id: 6
type: task
title: CLI 엔트리포인트, 자동화 테스트 및 실전 peer-bridge E2E 검증 (bin/claude-peer.mjs, test/*, README.md)
priority: high
tags: [model:standard, effort:medium]
depends_on: [5]
collection: [1]
created_at: 2026-12-09T03:23:10Z
updated_at: 2026-12-09T04:06:21Z
completed_at: 2026-12-09T03:34:19Z
status_history: [2026-12-09T03:23:10Z to-do, 2026-12-09T03:29:06Z in-progress, 2026-12-09T03:33:32Z in-review, 2026-12-09T03:34:19Z done]
---

## Comments

### c1 [progress] from=antigravity to=main at=2026-12-09T03:29:07Z

bin/claude-peer.mjs, test/agent.test.mjs, test/bridge.test.mjs, README.md 구현 시작

### c2 [done-evidence] from=antigravity to=main at=2026-12-09T03:34:18Z

CLI(serve/ask/doctor), npm test 10/10 통과, 실전 pbridged E2E 핸드셰이크(custom:e2e-live) 성공 및 cc:reviewer 최종 지적(불리언/숫자 플래그, 이중 SIGINT, README 우선순위) 반영 완료
