# 02. `claude-peer` 실전 도그푸딩 평가 및 개선 보고서

`claude-peer` v0.2(실시간 스트리밍, 직접 세팅 입력 TUI, `attach` 세션 IPC, `pbridge tui` 열기 연동, 전체 14종 모델 & `uhd-kanban` 연동)를 **`peer-bridge` + `uhd-kanban` 환경에서 `claude-peer` 스스로에게 위임해 직접 개발·리뷰**하며 검증한 효용성, 실측 데이터, 발견 및 수정 사항을 기록한다.

---

## 1. 전체 Claude API 모델(14종) 전수 선택·호출 검증

`GET /v1/models` 및 `POST /v1/messages` (`effort: "medium"` 포함)를 실제 조직 API 키로 전수 프로브한 결과, 현재 계정에서 조회되는 **14종 전 모델(14/14)이 모두 `claude-peer`에서 정상 선택·호출 가능**함을 확인했다 (전수 프로브 총 비용 **`$0.003218`**).

*(참고: 가격표에 자물쇠 아이콘이 표시된 `Claude Mythos` 계열은 별도 프리뷰 권한이 필요한 모델로 `/v1/models`에 미포함되며, 별칭 및 단가표에는 사전 등록해 권한 활성화 시 즉시 사용 가능하다.)*

| 모델 ID (`/v1/models`) | 별칭 / 칸반 프로필 | 공식 단가 (입력 / 출력 / 캐시읽기 $/MTok) | 라이브 호출 (`effort: medium`) |
| :--- | :--- | :---: | :---: |
| `claude-fable-5-2` | `fable`, `top`, `model:top` | `$8 / $40 / $0.20` | **OK** (`$0.000264`) |
| `claude-opus-5-5` | `opus`, `deep`, `model:deep` | `$4 / $20 / $0.20` | **OK** (`$0.000132`) |
| `claude-sonnet-5-5` | `sonnet`, `standard`, `model:standard` | `$2 / $10 / $0.10` | **OK** (`$0.000066`) |
| `claude-haiku-5-5` | `haiku`, `fast`, `model:fast` | `$0.10 / $0.50 / $0.01` (`>100k`: `$0.50/$2.50/$0.05`) | **OK** (`$0.000003`) |
| `claude-fable-5-1` | `fable-5-1` | `$10 / $50 / $0.25` | **OK** (`$0.000330`) |
| `claude-fable-5` | `fable-5` | `$10 / $50 / $1.00` | **OK** (`$0.000910`) |
| `claude-opus-5` | `opus-5` | `$5 / $25 / $0.50` | **OK** (`$0.000155`) |
| `claude-opus-4-8` | `opus-4-8` | `$5 / $25 / $0.50` | **OK** (`$0.000155`) |
| `claude-opus-4-7` | `opus-4-7` | `$5 / $25 / $0.50` | **OK** (`$0.000230`) |
| `claude-opus-4-6` | `opus-4-6` | `$5 / $25 / $0.50` | **OK** (`$0.000145`) |
| `claude-opus-4-5-20251101` | `opus-4-5` | `$5 / $25 / $0.50` | **OK** (`$0.000650`, 400 자동 폴백) |
| `claude-sonnet-5` | `sonnet-5` | `$2 / $10 / $0.20` | **OK** (`$0.000062`) |
| `claude-sonnet-4-6` | `sonnet-4-6` | `$3 / $15 / $0.30` | **OK** (`$0.000087`) |
| `claude-haiku-4-5-20251001` | `haiku-4-5` | `$1 / $5 / $0.10` | **OK** (`$0.000029`, 400 자동 폴백) |

---

## 2. 실전 도그푸딩 작업별 성과 및 티어 비교

| 카드 | 담당 `claude-peer` 워커 | 모델 / Effort | 소요 시간 | 실측 비용 (USD) | 결과 요약 |
| :---: | :--- | :--- | :---: | :---: | :--- |
| `k8` 구현 | `custom:cp-coder` | `claude-sonnet-5-5` | 1m 36s | `$0.4924` *(구 단가)* | 5개 파일 구현 + 테스트 15/15 통과 |
| `k8` 리뷰 | `custom:cp-reviewer` | `claude-haiku-5-5` (`read-only`) | 23s | `$0.0584` *(구 단가)* | `.env` 개행 주입, SSE `usage` 0 덮어쓰기, 절단 `tool_use` 등 실제 버그 3건 적발 |
| `k9` 구현 | `custom:cp-coder` | `claude-sonnet-5-5` | 51s | `$0.2004` *(구 단가)* | `src/session.mjs` + `src/bridge.mjs` 구현 및 자체 스모크 테스트 통과 |
| `k9` 리뷰 | `custom:cp-reviewer` | `claude-haiku-5-5` (`list_files`) | 34s | `$0.0617` *(구 단가)* | `session.configure` 화이트리스트 미적용·`sessionDir` 소유자 검증 누락 적발 |
| `k10` 시도 1 | `custom:cp-coder` | `claude-sonnet-5-5` (`maxTokens=8192`) | 1m 57s | — | 단일 대형 프롬프트로 `max_tokens=8192` 절단 실패 → 분할 및 상향 필요성 발견 |
| `k10` 시도 2 | `custom:cp-top` (`--card k10`) | `claude-fable-5-2` (`effort: medium`) | ~6m | `$1.4238` | `timeoutMs=120s` 블라인드 재시도 + 대형 2파일 동시 생성으로 `max_tokens=16384` 절단 → 핵심 타임아웃 버그 적발 |
| `k10A` 구현 | `custom:cp-deep` (`--card k11`) | `claude-opus-5-5` (`effort: medium`) | **1m 23s** | **`$0.3532`** | `src/tui.mjs`(279줄) + `src/index.mjs` 단번에 완성 및 스모크 검증 |
| `k10B` 구현 | `custom:cp-deep` | `claude-opus-5-5` (`effort: medium`) | **1m 31s** | **`$0.3298`** | `bin/claude-peer.mjs`(`serve`/`tui`/`attach`/`sessions`/`models`) 완성, `npm test` 15/15 통과 |
| `k10` 리뷰 | `custom:cp-reviewer` | `claude-sonnet-5-5` (`effort: high`) | **26s** | **`$0.0799`** | 터미널 `exit`/`SIGTERM` 복구 누락, 키 저장 후 모델 목록 미갱신, 붙여넣기 개행 버그 적발 |
| `k11` 테스트 | `custom:cp-deep` (`--card k11`) | `claude-opus-5-5` (`effort: medium`) | **1m 40s** | **`$0.5630`** | `test/tui-session.test.mjs` 작성, 전체 `npm test` **34/34 통과** |
| `k11` 최종 검증 | `custom:cp-top` (`--card k10`) | `claude-fable-5-2` (`effort: medium`) | **13s** | **`$0.1948`** | 실패 후 `idle` 복구 실증 + 커버리지·보고서 일관성 아키텍처 검증 완료 |

---

## 3. 도그푸딩으로 발견·수정한 핵심 문제 7가지

1. **은퇴 모델 별칭 및 구 단가표 (`k8` 직전 발견 → `k12` 해결)**
   - `claude-sonnet-4-5`가 2026-11-30 은퇴되어 404 발생, `fable`(`claude-fable-5-2`)·칸반 티어 별칭(`top`/`deep`/`standard`/`fast`) 누락 및 단가표 불일치.
   - **해결**: 전체 14종 모델 별칭, 2026 공식 단가표(Haiku 5.5 100k 구간 포함), `claude-peer models [--probe]` 및 TUI 내 실시간 `/models` 조회 기능 추가.
2. **`uhd-kanban` 모델·Effort 태그 및 프로필 연동 부재 (`k12` 해결)**
   - 칸반 카드에 `model:<profile>`, `effort:<level>` 태그가 누락되고 `claude-peer`가 이를 자동 해석하지 못해 하위 모델만 사용됨.
   - **해결**: 전체 카드에 `delegate/SKILL.md` 기준 태그 부여 + `resolveKanbanCardProfile` 구현으로 `--card k10` 또는 메시지 내 `[kanban:k10]` 지정 시 `.uhd-kanban/profiles.json`에 따라 모델·`effort` 자동 선택.
3. **`--read-only` 리뷰어의 디렉터리 탐색 불가 (`k8` 해결)**
   - 읽기 전용 리뷰어가 `read_file`만 갖고 있어 프로젝트 구조를 스스로 탐색할 수 없었음.
   - **해결**: `readOnly: true`에서도 안전한 `list_files` 도구 추가 → `k9` 리뷰부터 자율 탐색 정상 동작.
4. **대형 생성 시 `timeoutMs=120s` 블라인드 재시도로 인한 비용 증폭 (`k10` 발견 → 해결)**
   - `claude-fable-5-2`의 장시간 추론·생성이 120초에 중단된 뒤 자동 재시도되어 중복 과금(`$1.4238`) 발생.
   - **해결**: `AnthropicClient` 기본 `timeoutMs`를 `300_000ms`로 상향하고, `AbortError` 타임아웃은 자동 재시도하지 않도록 수정.
5. **단일 태스크 실패 시 상주 워커가 `error` 상태로 고착되어 라우팅 불가 (`k10` 발견 → `k12` 해결)**
   - `max_tokens` 등 일회성 실패 후 `bridge.mjs`가 피어 상태를 `error`로 고정해 `pbridge peers`에서 사라짐.
   - **해결**: 치명적 인증 실패(HTTP 401) 외에는 태스크 완료 후 `idle`로 복귀시키고 요약에만 `[failed]` 표시.
6. **보안·정합성 리뷰 적발 사항 즉시 수정 (`k8`, `k9`, `k10`)**
   - `.env` 줄바꿈 주입 방어, SSE `usage` 0 덮어쓰기 방지, 절단 `tool_use` 예외 처리, `session.configure` 키 화이트리스트 및 `sessionDir` UID 소유자 검증, TUI `exit`/`SIGTERM`/`SIGHUP` 터미널 복구 훅 보강.
7. **작업 단위 분할 및 모델 티어 적합성 실증**
   - 에이전틱 멀티파일 코딩은 **`claude-opus-5-5` (`model:deep`, `$4/$20`, 1분 20~30초대)**가 속도와 안정성·비용 균형이 가장 뛰어났으며, 정밀 코드 리뷰는 **`claude-sonnet-5-5` (`effort: high`, 26초)**가 `haiku`보다 훨씬 높은 결함 탐지율을 보임. `claude-fable-5-2` (`model:top`)는 대형 파일 일괄 생성보다 아키텍처 설계·고난도 디버깅에 적합하며 파일 단위 분할 위임이 효과적임.

---

## 4. 향후 개선 과제 (v0.3 후보)
- `write_file`에 `append: true` 옵션을 추가해 대형 파일도 `max_tokens` 한도 없이 분할 작성 가능하도록 개선.
- `AnthropicClient` SSE 스트리밍 시 전체 요청 타임아웃 대신 **무응답(idle chunk) 타임아웃** 적용.
- `peer-bridge`의 `pbridge task delegate --timeout` 기본값 안내 및 장시간 `model:top` 작업을 위한 진행률(턴 수/비용) 중간 하트비트 송출.
