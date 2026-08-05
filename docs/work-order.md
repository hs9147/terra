# 업무지시서 — terra

> **T-M1은 society M1과 동시에 착수한다.** 늦으면 M1~M3 구간의 전이가 영구히 관측되지 않는다 — 이벤트는 재생성되지 않는다.
> **기준일:** 2026-08-05
> **근거:** [확정 결정서](terra-confirmation.md) · [개발 기획서 v1.0](terra-develop-proposal.md) · [아키텍처 v1.0](terra-architecture.md) · [통합 구현 계획](../../chofam/docs/implementation-plan-build.md)
> **선행 의존:** **해소됨.** 이벤트 스키마(D-3)가 `society.event/1.0`으로 확정됐다. **지금 착수한다**

---

## 0. 작업 요약

| # | 작업 | 단계 | 착수 조건 | 차단하는 것 |
|---|---|---|---|---|
| T-1 | 스캐폴딩 (TypeScript) | T-M1 | 없음 | 전부 |
| T-2 | **A2A 서버 + Ingest** | T-M1 | T-1 | T-M2 이후 |
| T-3 | Source · Observation Store | T-M1 | T-1 | T-M2 |
| T-4 | Indicator Registry | T-M2 | T-3 | T-M2 |
| T-5 | Computation Engine | T-M2 | T-4, society M1 가동 | T-M3 |
| T-6 | Finding Builder | T-M3 | T-5 | T-M3 |
| T-7 | Report·Alert + A2A 클라이언트 | T-M3 | T-6, society M4 | T-M3 |
| T-8 | 임계 경고 · 저장소 집계 편입 | T-M4 | **D-4·D-5** | — |

**배포 형태:** 단일 프로세스 + 단일 DB. `shared_buffers`는 **기본값**에서 시작한다(호스트에 PG가 5개다).

---

## 1. T-M1 — 수집 기반

### T-2 A2A 서버 + Ingest

**terra는 A2A 서버이자 클라이언트다.** T-M1에서는 서버 쪽만 만든다.

| 방향 | 역할 | 단계 |
|---|---|---|
| society → terra | **서버** — 이벤트 수신 (`message/send`) | T-M1 |
| terra → society | 클라이언트 — 리포트·경고 발신 | T-M3 |

**수신 계약 `society.event/1.0`:** CloudEvents 1.0 구조화 봉투, 5종 이벤트(`party.transition`·`party.membership`·`recruitment`·`evaluation.completed`·`agent.consult`), 참여자는 안정 가명 ID(`*Pid`).

**세 가지를 반드시 구현한다.**

| # | 요구 | 이유 |
|---|---|---|
| ① | **멱등 처리** — 봉투 `id`(UUID v7)로 중복 제거 | a_guild Inbox 관례. 재전송이 중복 저장을 만들면 지표가 틀린다 |
| ② | **계약 위반 이벤트를 저장 전에 거부** | **A2A는 페이로드 내용을 검사하지 않는다.** society가 실수로 실명·메시지 본문을 보내면 아무도 막지 않는다. 받아서 지우는 것이 아니라 **저장 전에 거부**한다 |
| ③ | 출처 필수 — 봉투의 `source`·`id`·`time`·페이로드 해시를 `SOURCE`로 | I-2. `OBSERVATION.source_id NOT NULL`이 스키마 강제다 |

> **유실 감지는 terra가 못 한다.** terra는 도착한 것만 다루므로, 이벤트가 사라지면 그 사실을 알 수 없다. **유실 방지는 전적으로 society Outbox에 의존한다.** society가 Outbox를 직접 호출로 대체하지 않았는지가 이 계약의 전제다.

- → **완료:** society 테스트 이벤트가 출처 연결로 저장 / 같은 `id` 재전송 시 중복 없음 / **실명·본문이 든 위반 이벤트가 저장 전에 거부됨**

### T-3 Source · Observation Store

- `SOURCE.kind = "federation_event"` — 발행 저장소·이벤트 ID·수신 시각·페이로드 해시
- `OBSERVATION.source_id` **NOT NULL**
- → **완료:** 출처 없는 관측치를 넣으려 하면 **스키마 수준에서 실패**

---

## 2. T-M2 — 지표·계산

### T-4 Indicator Registry
- 지표의 정의식·해석 규칙·필요 이벤트·**최소 집계 단위**를 **불변 버전**으로 보관
- 초기 내용은 개발 기획서 §4 중 **society 이벤트만으로 계산 가능한 부분집합**
- → **완료:** 지표 정의 변경이 **새 버전을 만들고 과거 실행을 소급 재해석하지 않음**

### T-5 Computation Engine
- **결정론적 엔진만.** LLM 호출 없음(I-1)
- **입력 스냅샷 마감(D-7 확정):** 마감 시각 `W`까지 `time <= W`인 수신분만 입력으로 고정. **`W` 이후 도착한 지연분은 해당 실행을 재계산하지 않고** 다음 실행의 입력에 포함하며 정정 사실을 명시한다. 과거 `run_hash`와 결과는 변경하지 않는다
- → **완료:** 동일 입력 재실행 시 **`runHash` 일치**

> **왜 재계산하지 않는가:** 재계산하면 같은 기간 리포트가 둘이 되고 이미 게시된 `DELIVERY`와 어긋난다. 관측 시스템이 자기 과거를 조용히 고쳐 쓰면 I-5의 신뢰가 무너진다.

---

## 3. T-M3 · T-M4

### T-6 Finding Builder
- 계산 결과에 원인 귀속·교차 연결·신뢰 등급(확정/추정/전망)·주의점 결합
- **수치는 생성하지 않는다.** `FINDING.narrative`의 수치는 `COMPUTATION` 참조로만 삽입(I-1)
- 개인 지목·소집계 노출 검증(P-1·P-4)
- **원인 귀속의 한계를 명시한다:** 내부 이벤트만으로는 "왜"를 못 보는 경우가 많다. **외부 요인 판단은 afo가 하며 terra는 참조할 수 있으나 스스로 산출하지 않는다**
- → **완료:** Finding에 신뢰 등급과 주의점이 **반드시** 붙고, 개인 단위 지목이 검증에서 걸림

### T-7 Report·Alert Generator + A2A 클라이언트
- 환류를 society에 **A2A `message/send`**로 발신한다
- **society 메시징에 직접 쓰지 않는다** — 게시 여부와 대상 채널은 society Messaging이 정한다
- `DELIVERY.bus_event_id`는 **발신한 A2A Task ID**를 담는다
- → **완료:** terra 리포트가 society 피드백 채널에 자동 게시

### T-8 임계 경고 · 저장소 집계 편입
**착수 조건: D-4·D-5 결정.**
- → **완료:** 임계 조건 위반 시 **근거 지표·`runHash`·주의점이 첨부된** 경고 발행

---

## 4. 하지 말 것

| # | 금지 | 근거 |
|---|---|---|
| **I-1** | LLM이 수치를 생성·수정하지 못한다 | 계산 엔진은 LLM 비의존 |
| **I-2** | 출처 없는 관측치를 저장하지 않는다 | 스키마 강제 |
| **I-4** | 지표 정의 변경으로 **과거 실행을 소급 재해석하지 않는다** | 불변 버전 |
| **I-6** | 개인 식별 지표를 산출·저장하지 않는다. **실명 매핑을 보유·요청하지 않으며 재식별하지 않는다** | 가명 pepper는 society만 갖는다 |
| **P-2** | 메시지 본문·대화 내용을 수신·저장하지 않는다 | T-2-② |

**A2A skill로 노출하지 않을 것:** **계산·정정.** 외부에서 실행을 유발할 수 있게 되면 I-3(재현성)의 실행 이력이 society 쪽 요청에 좌우된다. **계산은 terra 내부의 주기 실행으로만 일어난다.**

**노출하는 skill은 둘뿐이다** — 이벤트 수신(T-M1), 리포트 조회(T-M3).

**비추진:** S1 외부 공개 통계 관측(→ **mentor 수집 + afo 판단으로 역할 이관**), 실시간 스트림 분석, 상시 대시보드 서빙, 생태계 순가치의 화폐 환산, 개인 단위 성과 평가·랭킹, 자동 조치.

---

## 5. ANS 이름

`terra.observer.v1`. **단 1차에는 ANS를 런타임 경로로 쓰지 않는다** — ANS는 GCP에 있고 1차는 자체 서버다. society는 배포 설정의 고정 목록으로 terra endpoint를 안다. 등재는 병행하되 의존하지 않는다.

---

## 6. 결정 필요

| # | 항목 | 시점 |
|---|---|---|
| **D-4** | 임계 경고 조건의 등록·승인 주체, dedup·쿨다운 | **T-M4 전 (T-8 차단)** |
| **D-5** | 저장소별 집계 제공 계약 (afo·mentor·ethos·a_guild) | **T-M4 전 (T-8 차단)** |
| D-6 | S1 확장 시 원문 스냅샷·저작권 | S1 착수 시 (현재 비추진) |

**D-5 후보 표면은 확인했다** — a_guild `/v1/monitoring/runs/summary`, ethos `metrics`, mentor `reports`, afo CLI `report`·`audit`. **어느 것도 "terra에게 준다"고 합의된 적이 없다.** 심사 기준은 P-3(원천 저장소의 기존 경계 우선)이다.
