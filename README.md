# claude-peer

Anthropic Messages API(`/v1/messages`) 기반의 초경량·Zero-Dependency 코딩 에이전트 런타임으로, 로컬 [`peer-bridge`](../peer-bridge) 브로커(`pbridged`)에 네이티브 `custom:<name>` 피어로 직결되며 **실시간 스트리밍 & 직접 세팅 입력 TUI(`tui` / `attach`)**와 **`uhd-kanban` 카드 프로필(`--card`)**을 지원한다.

## 핵심 특징

- **Zero-Dependency ESM**: `Node.js >= 22.13.0` 내장 API만 사용 (외부 npm 패키지 0개).
- **전체 14종 Claude API 모델 + `effort` + 2026 공식 단가표**:
  - `fable`/`top`(`claude-fable-5-2`), `opus`/`deep`(`claude-opus-5-5`), `sonnet`/`standard`(`claude-sonnet-5-5`), `haiku`/`fast`(`claude-haiku-5-5`) 및 `/v1/models` 전체 14종 모델 선택 지원.
  - `output_config.effort` (`low` | `medium` | `high` | `xhigh` | `max`) 지원 및 레거시 모델 400 자동 폴백.
- **실시간 스트리밍 & 직접 세팅 입력 TUI (`tui` / `attach`)**:
  - SSE 토큰 스트리밍, 도구 실행 타임라인, `peer-bridge` 수신 태스크를 한 화면에 표시.
  - `Ctrl+S` 또는 `/settings`로 **모델(라이브 `/v1/models` 조회 포함), Effort, API 키(마스킹 입력), Base URL, Read-Only, 예산/턴/토큰 상한**을 즉시 변경하고 `.env`(`0600`) 또는 `~/.config/claude-peer/config.json`(`0600`)에 저장.
  - 백그라운드 `serve` 워커도 자동으로 세션 소켓을 열어 `claude-peer attach` 및 `pbridge tui` `[Enter]`로 언제든 실시간 접속 가능.
- **API 키 격리 & 최소 도구 6종**:
  - `CLI 옵션 → 환경변수 CLAUDE_PEER_API_KEY → 로컬 .env → ~/.config/claude-peer/config.json → ANTHROPIC_API_KEY(fallback)` 순으로 격리 로드.
  - `read_file`, `list_files`(read-only 허용), `write_file`, `edit_file`, `run_command`(API 키 env 자동 제거), `peer_send`.
- **`uhd-kanban` 네이티브 연동**:
  - `--card k10` 플래그 또는 `peer-bridge` 메시지 내 `[kanban:k10]` 태그를 통해 `.uhd-kanban/profiles.json`과 카드의 `model:`/`effort:` 태그를 자동 적용.

## 빠른 시작

### 1. API 키 설정 (CLI 또는 TUI에서 직접 입력)

```bash
# 방법 A: .env 파일 작성
cp .env.example .env   # CLAUDE_PEER_API_KEY=sk-ant-...

# 방법 B: 키 없이 TUI 바로 실행 → 설정 모달이 자동으로 열려 키·모델 입력 후 저장 가능
node ./bin/claude-peer.mjs tui
```

### 2. 사용 가능 모델 확인 & 진단

```bash
node ./bin/claude-peer.mjs models          # API에서 활성 14종 모델·티어·공식 단가 조회
node ./bin/claude-peer.mjs models --probe  # 전 모델 실호출 검증
node ./bin/claude-peer.mjs doctor --card k10
```

### 3. `peer-bridge` 워커 실행 및 실시간 TUI 관전/개입 (`serve` / `attach`)

```bash
# 칸반 카드 태그(model:deep, effort:medium 등)에 맞춰 워커 실행
node ./bin/claude-peer.mjs serve --name cp-deep --card k11

# 또는 티어 직접 지정
node ./bin/claude-peer.mjs serve --name coder --model opus --effort medium --max-budget-usd 1.50
node ./bin/claude-peer.mjs serve --name reviewer --model sonnet --effort high --read-only

# 실행 중인 세션 목록 조회 및 양방향 TUI 접속 (pbridge tui에서 [Enter]로 복사 가능)
node ./bin/claude-peer.mjs sessions
node ./bin/claude-peer.mjs attach coder
```

### 4. TUI 주요 단축키 및 슬래시 명령

- `Ctrl+S` / `/settings` : 설정 모달 열기 (`↑`/`↓` 이동, `m` 모델 순환, `e` Effort 순환, `Enter` 편집/적용/저장, `Esc` 닫기)
- `/models` : Anthropic `/v1/models`에서 최신 모델 목록 실시간 불러오기
- `/model <alias|id>`, `/effort <level|off>`, `/key <sk-...>`, `/readonly <on|off>`, `/budget <usd>`, `/save <dotenv|user>`, `/quit`

## 문서 및 테스트

- 기획서: [docs/01-plan.md](docs/01-plan.md)
- 실전 도그푸딩 평가 보고서: [docs/02-dogfood-report.md](docs/02-dogfood-report.md)
- 테스트 실행: `npm test`
