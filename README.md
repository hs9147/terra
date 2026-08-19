# terra

CHOFAM 생태계의 피드백·모니터링 시스템. 연합 이벤트를 관측해 재생산성 지표를 계산하고, 리포트·경고를 society 채널로 환류한다.

## 실행

```bash
npm install
npm run test:db          # 로컬 PG를 띄워 전체 검증 (스키마 강제까지)
npm test                 # DB 없이 — 코어·계약·인증만

docker compose up -d      # 배포 형태: 단일 프로세스 + PG 전용 인스턴스 1개
```

**배포는 [배포 절차](docs/deployment.md)를 따른다** — 환경 변수마다 *비어 있으면 무엇이 깨지는가*와 기동 뒤 확인 3항이 거기 있다. 빈 볼륨에서 검증까지 그 문서만으로 간다.

기동은 `migrate → registry:sync → start` 순으로 컨테이너 안에서 자동으로 돈다. 둘 다 여러 번 돌아도 안전하다 — 지표 정의가 같으면 새 버전이 생기지 않는다.

## 구현 상태

**T-M1 수집 기반**(T-1·T-3·T-2) · **T-4 Indicator Registry** · **T-5 Computation Engine** · **T-6 Finding Builder**.
T-7(환류 발신)은 society M4(피드백 채널)를 기다린다.

테스트 156건. `DATABASE_URL` 없이 돌리면 순수 로직 99건이 돌고 DB 57건이 skip된다.

| | |
|---|---|
| `src/core/` | 계약 검증·해시·지표 정의·계산·서술. **인프라도 환경도 시계도 모른다** — 검사로 강제한다 |
| `src/infra/` | 마이그레이션·저장소·지표 등록·실행·Finding |
| `src/server/` | A2A JSON-RPC 서버, Agent Card, 인증 |
| `migrations/` | 스키마. I-2(출처 강제)·I-3(실행 불변)·I-4(불변 버전)·I-5(주의점 필수)는 코드가 아니라 제약이 지킨다 |

**계산은 내부 주기 실행으로만 일어난다** — A2A skill로 노출하지 않는다. 밖에서 실행을 유발할 수 있게 되면 재현성(I-3)의 실행 이력이 남의 요청에 좌우된다.

```bash
npm run compute -- 2026-07-01T00:00:00Z 2026-08-01T00:00:00Z
npm run finding -- <runId>

npm run rehearsal        # 수신 종점 리허설 — 기동 + 표본 발신 + 증적
npm run evidence         # 증적 조회만 (읽기 전용)
```

**테스트·심사 발신은 `society.event/1.0+test`로 갈린다** — 저장되되 계산 입력에서 빠진다. 소급 삭제를 하지 않는 저장소에서는 **받기 전에 갈라야** 하고, 받은 뒤 정리하는 방식은 존재하지 않는다.

**서술의 수치는 형판의 토큰에서만 온다**(I-1). 형판의 글자 부분에 숫자를 쓰면 검사에서 걸리고, 채우지 못한 토큰이 있으면 서술을 만들지 않는다 — 깨진 인용을 남기는 것보다 내지 않는 편이 낫다.

## 문서

| 문서 | 내용 |
|---|---|
| [**배포 절차**](docs/deployment.md) · [백업·복구](docs/backup.md) | **빈 볼륨에서 검증까지** · 복구가 해시를 재현하는지 보는 드릴 |
| [**업무지시서**](docs/work-order.md) | **실행 단위 · 착수 조건 · 완료 기준 · 차단 관계.** §7에 회신 대기 항목과 그때까지 쓰는 가정 |
| 질의–답변 ([1](docs/work-order-inquiry.md)·[2](docs/work-order-inquiry-2.md)·[3](docs/work-order-inquiry-3.md)·[4](docs/work-order-inquiry-4.md)·[5](docs/work-order-inquiry-5.md) / [답1](docs/work-order-answer.md)·[2](docs/work-order-answer-2.md)·[3](docs/work-order-answer-3.md)·[4](docs/work-order-answer-4.md)·[5](docs/work-order-answer-5.md)) | 계약이 선 경위. 수신 계약 전문(`whitelist/1.1`)은 답변서 §Q-1이 정본이다 |
| [자유 질의](docs/open-questions.md) | **D-5** — a_guild·ethos·mentor·afo·chofam ANS에 청하는 집계 15건과 회신 기록 |
| [진행 가능 목록](docs/feasible-scope.md) · [구현 지시서 IR-1](docs/implementation-order.md) | 착수 가능·불가를 실측으로 가른 것과 라운드 목표 |
| [Agent Card 규격 적용](docs/agent-card.md) · [ANS 생태계 지표](docs/ans-harmony-role.md) · [채널 에이전트](docs/society-channel-agents.md) | chofam 규격이 terra에 걸리는 부분 |
| [**확정 결정서**](docs/terra-confirmation.md) | **v1.0 확정 근거** — 미결 대장 7건 처리, 수신 계약, 마감 규칙. **T-M1은 society M1과 동시 착수** |
| [개발 기획서 v1.0](docs/terra-develop-proposal.md) | 제품 정의, 기능, 내부 지표, 프라이버시 불변 조건, MVP 로드맵 |
| [아키텍처 설계 v1.0](docs/terra-architecture.md) | 불변 조건, 컨테이너 구성, 데이터 모델 |
| [기획서 검토 의견](docs/terra-proposal-review.md) | 문서 결함, 기획서로서의 공백, 데이터 현실성 검토 (검토 시점 기록) |
| [아키텍처 검토 의견](docs/terra-architecture-review.md) | 익명화·연결 지표 모순 등 지적과 반영 상태 |
