# terra

CHOFAM 생태계의 피드백·모니터링 시스템. 연합 이벤트를 관측해 재생산성 지표를 계산하고, 리포트·경고를 society 채널로 환류한다.

## 실행

```bash
npm install
npm run test:db          # 로컬 PG를 띄워 전체 검증 (스키마 강제까지)
npm test                 # DB 없이 — 코어·계약·인증만

docker compose up        # 배포 형태: 단일 프로세스 + PG 전용 인스턴스 1개
```

필요한 환경 변수는 `docker-compose.yml`에 있다. `TERRA_INGEST_TOKENS`는 쉼표로 여럿을 받는다 — 회전 90일에 7일 중첩 구간이 있다.

## 구현 상태

**T-M1 수집 기반** — T-1 스캐폴딩 · T-3 Source·Observation Store · T-2 A2A 서버 + Ingest.
T-M2 이후는 society M1 가동을 기다린다.

| | |
|---|---|
| `src/core/` | 계약 검증·해시. **인프라를 모른다** — 검사로 강제한다 |
| `src/infra/` | 마이그레이션·저장소 |
| `src/server/` | A2A JSON-RPC 서버, Agent Card, 인증 |
| `migrations/` | 스키마. I-2는 코드가 아니라 제약이 지킨다 |

## 문서

| 문서 | 내용 |
|---|---|
| [**업무지시서**](docs/work-order.md) | **실행 단위 · 착수 조건 · 완료 기준 · 차단 관계** |
| [**확정 결정서**](docs/terra-confirmation.md) | **v1.0 확정 근거** — 미결 대장 7건 처리, 수신 계약, 마감 규칙. **T-M1은 society M1과 동시 착수** |
| [개발 기획서 v1.0](docs/terra-develop-proposal.md) | 제품 정의, 기능, 내부 지표, 프라이버시 불변 조건, MVP 로드맵 |
| [아키텍처 설계 v1.0](docs/terra-architecture.md) | 불변 조건, 컨테이너 구성, 데이터 모델 |
| [기획서 검토 의견](docs/terra-proposal-review.md) | 문서 결함, 기획서로서의 공백, 데이터 현실성 검토 (검토 시점 기록) |
| [아키텍처 검토 의견](docs/terra-architecture-review.md) | 익명화·연결 지표 모순 등 지적과 반영 상태 |
