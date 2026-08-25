# Terra 아키텍처 설계 v1.0 (확정)

> **문서 지위:** [`terra-develop-proposal.md`](terra-develop-proposal.md)(개발 기획서)의 하위 설계 문서. [기획서 검토 의견](terra-proposal-review.md)의 지적을 설계로 해소한다.
> **확정됨:** [확정 결정서](terra-confirmation.md)에서 미결 대장 7건을 처리했다(3 확정·1 기존 해소·3 명시적 연기). 아래 §6 표의 결정 결과는 결정서 §1이 기준이다.
> **기준일:** 2026-08-03, Asia/Seoul (확정 2026-08-05)
> **상태:** 확정, 구현 착수 가능 (T-M1)
> **범위:** 내부 관측(피드백·모니터링) MVP. 외부 공개 통계 관측(S1)은 확장 방향만 기술

| 판 | 변경 |
|---|---|
| v0.1 | 최초 작성 — 제품 가정(S1 외부 관측 MVP), 불변 조건, 컨테이너 구성, 데이터 모델 |
| v0.2 | 개발 기획서 확정 반영 — 제품 가정을 확정 정의로 대체, **내부 관측(S2)을 MVP로 승격**, 피드백 환류 경로 추가. S1은 확장으로 이동 |
| v0.3 | [아키텍처 검토](terra-architecture-review.md) 반영 — 익명화→가명처리(재식별 금지) 정정, `repo_aggregate` 원천 추가, 환류를 Bus 이벤트 발행으로 일원화, 지연 이벤트 마감 규칙 D-7 편입 |

## 1. 제품 정의 (확정)

v0.1의 잠정 가정은 개발 기획서로 대체되었다.

| # | 확정 사항 | 근거 |
|---|---|---|
| A-1 | terra는 **CHOFAM 생태계의 피드백·모니터링 시스템**이다 — 연합 이벤트를 관측해 지표를 계산하고, 결과를 society 채널로 환류한다 | 기능 분담 확정, 개발 기획서 §1 |
| A-2 | MVP는 **내부 관측**이다. 원천은 레포 내 요소(society 이벤트, 각 저장소 집계)뿐이다. 외부 공개 통계 관측(S1)은 확장 | 개발 기획서 구성 원칙 (v0.1의 A-2·A-3 반전) |
| A-3 | 1차 산출물은 재현 가능한 주기 실행(run)과 리포트·경고다. 실시간 스트림 분석·상시 대시보드는 비추진 | 개발 기획서 §8 |
| A-4 | 피드백 전달 표면은 society의 채널이다. 대화형 조회 UI는 확장 시 slime 후보 | 개발 기획서 §2 |

## 2. 설계 목표와 불변 조건

| # | 불변 조건 | 아키텍처 반영 |
|---|---|---|
| I-1 | 지표 계산은 결정론적 엔진만 수행한다. LLM은 수치를 생성·수정하지 못한다 | 계산 엔진은 LLM 비의존 모듈로 분리(§3). LLM은 Finding 서술 보조에만, 수치는 계산 결과 참조로만 삽입 |
| I-2 | **출처 없는 관측치는 저장하지 않는다.** 모든 Observation은 Source에 연결된다. 내부 관측의 Source는 연합 이벤트(발행 저장소·이벤트 ID·페이로드 해시) | 스키마 수준 강제(§4). 보고서의 깨진 인용 토큰 결함(검토 의견 1-2)의 시스템적 재발 방지 |
| I-3 | 관측 실행은 재현 가능하다 — 동일 입력 스냅샷·동일 지표 버전이면 동일 결과(runHash) | afo 배분 엔진과 동일 관례 |
| I-4 | 지표 정의는 불변 버전으로 관리한다. 정의 변경은 새 버전이며 과거 실행의 소급 재해석을 금지한다 | Indicator Registry(§3) |
| I-5 | 추정치를 사실처럼 표현하지 않는다. 모든 Finding·경고는 신뢰 등급과 해석상 주의점을 동반한다 | Finding Builder에서 강제 |
| I-6 | 개인 식별 지표를 산출·저장하지 않는다. 수신 이벤트는 **가명처리**된 것만 — 참여자는 society가 발급한 안정 가명 ID로만 표기되고, terra는 실명 매핑을 보유·요청하지 않으며 재식별을 금지한다. 산출은 최소 집계 단위 이상만 | 개발 기획서 §5 (P-1~P-4), 검토 1. 재참여율 등 참여자 연결 지표는 가명 ID로 계산한다. 가명 ID 발급·순환 정책은 이벤트 스키마(D-3)의 일부. 원천 저장소의 기존 경계(afo 비식별, mentor 무프로파일링)가 관측 요구보다 우선 |

## 3. 컨테이너 구성

```mermaid
flowchart LR
    subgraph Sources["원천 (레포 내)"]
        BUS["society Federation Bus\n(가명처리 이벤트: 전이·참여·평가)"]
        AGG["저장소 집계 제공\n(afo·mentor·ethos·a_guild)"]
        PUB["공개 통계·보고서\n(S1 확장 — 비추진)"]
    end

    subgraph Terra["terra"]
        ING["Ingest Adapters\n(멱등 수신·정규화)"]
        SRC["Source Store\n(이벤트 출처 증적)"]
        OBS["Observation Store\n(출처 연결 관측치)"]
        REG["Indicator Registry\n(지표 정의·불변 버전)"]
        CALC["Computation Engine\n(결정론적, runHash)"]
        FIND["Finding Builder\n(신뢰 등급·주의점·집계 단위 검증)"]
        REP["Report & Alert Generator\n(주기 리포트·임계 경고)"]
    end

    OUT["society Federation Bus\n(환류 이벤트 발행 →\nsociety Messaging이 구독해 채널 게시)"]

    BUS --> ING
    AGG --> ING
    PUB -.-> ING
    ING --> SRC
    ING --> OBS
    SRC --- OBS
    REG --> CALC
    OBS --> CALC
    CALC --> FIND
    FIND --> REP
    REP --> OUT
```

| 컨테이너 | 책임 | 하지 않는 것 |
|---|---|---|
| **Ingest Adapters** | 원천별 수신·정규화. **society 이벤트는 A2A 서버로 수신**([확정 결정서 §7](terra-confirmation.md)). 이벤트 ID 멱등 처리(a_guild Inbox 관례). **계약 위반 이벤트는 저장 전에 거부** | 출처 없는 값 통과(I-2), 메시지 본문·실명 수신(I-6) |
| **Source Store** | 출처 증적 — 내부: 발행 저장소·이벤트 ID·수신 시각·페이로드 해시 / 외부(S1): 기관·문서·URL·확인일 | 원문 재배포 |
| **Observation Store** | 정규화된 관측치. 모든 행이 Source FK 필수 | 파생 수치 저장(파생은 Computation의 몫) |
| **Indicator Registry** | 지표의 정의식·해석 규칙·필요 이벤트·최소 집계 단위를 불변 버전으로 보관 | 계산(정의와 실행의 분리) |
| **Computation Engine** | 지표 버전 + 관측치 스냅샷 → 결정론적 계산, runHash 기록 | LLM 호출(I-1), 정의 즉석 수정(I-4) |
| **Finding Builder** | 계산 결과에 원인 귀속·교차 연결·신뢰 등급·주의점 결합, 개인 지목·소집계 노출 검증 | 수치 생성(수치는 계산 결과 참조만) |
| **Report & Alert Generator** | 실행 단위 리포트 산출, 임계 조건 평가, 환류(리포트·경고)를 **society에 A2A 클라이언트로 발신** | 자동 조치(경고는 전달까지, 조치는 인간), society 메시징 직접 쓰기 — **게시 여부와 대상 채널은 society Messaging이 정한다**(검토 3) |

배포 형태는 MVP에서 단일 프로세스 + 단일 DB로 충분하다. afo의 "결정론적 도메인 코어 우선, 코어는 무엇에도 의존하지 않음" 구조를 따른다.

## 4. 데이터 모델 스케치

```mermaid
erDiagram
    SOURCE ||--o{ OBSERVATION : evidences
    INDICATOR ||--o{ INDICATOR_VERSION : versions
    INDICATOR_VERSION ||--o{ COMPUTATION : computed_by
    OBSERVATION }o--o{ COMPUTATION : inputs
    COMPUTATION_RUN ||--o{ COMPUTATION : contains
    COMPUTATION_RUN ||--o{ FINDING : reports
    COMPUTATION_RUN ||--o{ FINDING_OMISSION : omits
    COMPUTATION ||--o{ FINDING : grounds
    COMPUTATION_RUN ||--o| COMPUTATION_RUN : corrects
    FINDING ||--o{ DELIVERY : published_as

    SOURCE {
        string kind "federation_event | repo_aggregate | public_doc(S1)"
        string publisher "발행 저장소 또는 기관"
        string event_id "이벤트 ID 또는 집계 제출 ID"
        string content_hash "페이로드·원문 해시"
        date occurred_at "봉투 time"
        date received_at
        string dataschema "발신 계약 버전"
        bool is_test "테스트·심사 발신 (R5-1) — 저장되되 계산 입력에서 빠진다"
    }
    OBSERVATION {
        string metric
        string value
        string period
        date occurred_at
        string party_pid "nullable"
        string participant_pid "nullable"
        string source_id "FK, NOT NULL (I-2)"
    }
    REJECTION {
        string envelope_id "저장 전 거부이므로 SOURCE가 없다"
        string code "사유 코드"
        string fields "위반 필드명만 — 값은 남기지 않는다"
        string dataschema
        bool is_test
        date received_at
    }
    INDICATOR_VERSION {
        string definition "정의식·해석 규칙"
        string min_aggregation "최소 집계 단위 (I-6)"
        string caveats "해석상 주의점"
        string required_events
        string upstream_rule "terra 밖의 판정 규칙 (R-8)"
        string bound_dataschema "그 규칙이 실린 계약 버전"
        string definition_hash "정의·주의점이 바뀌면 새 버전이 선다 (I-4)"
    }
    COMPUTATION_RUN {
        date period_start
        date period_end
        date watermark "입력 마감 W (D-7)"
        string run_hash "재현성 (I-3)"
        string input_snapshot "입력 고정 — 건수·집합 해시·거부"
        string previous_run_id "정정 이력. 이전 실행은 재계산하지 않는다 (D-7)"
        int late_arrival_count "마감 뒤 도착분"
    }
    COMPUTATION {
        string indicator_key
        int indicator_version "계산이 참조한 정의 (I-4)"
        string value
        int input_count "최소 집계 단위 판정용"
    }
    FINDING {
        string confidence "확정|추정|전망 (I-5)"
        string narrative
        string caveats "1건 이상 (I-5)"
        string computation_ids "서술의 수치가 가리키는 계산 (I-1)"
        string suppressed_buckets "소집계로 빼낸 구간 (P-1)"
    }
    FINDING_OMISSION {
        string indicator_key
        string reason "보고하지 않은 이유 — 0으로 채우지 않는다"
    }
    DELIVERY {
        string kind "periodic_report | threshold_alert"
        string bus_event_id "발신 메시지 식별자 (terra 생성)"
        string channel_ref "게시 대상 채널 참조"
    }
```

> **이 스케치는 `migrations/`와 맞춰 둔 것이다.** v1.0의 그림에는 **정정 이력을 남길 자리가 없었고**(업무지시서 T-5가 *"별건으로 개정한다"*로 남겨 둔 것), `REJECTION`·`FINDING_OMISSION`·`is_test`·`definition_hash`처럼 **불변식을 실제로 지탱하는 열이 빠져 있었다.** 다른 저장소가 읽는 그림이 스키마와 다르면 그림이 아니라 오해의 근거가 된다.
>
> ~~**`DELIVERY`만 아직 테이블이 없다** — T-7의 몫이다.~~
> **2026-08-25 — 섰다**(`006_delivery.sql`). **보내는 쪽은 아직 없다** — society A2A
> 인바운드(`S-11`)를 기다린다. terra 완료 기준이 게시를 요구하지 않으므로
> (*"게시 자체는 완료 기준이 아니다"*) **받아 적는 자리를 먼저 세워 순환을 끊었다.**

- `OBSERVATION.source_id NOT NULL`이 I-2의 스키마 강제다.
- `FINDING.narrative`에 등장하는 수치는 `COMPUTATION` 참조로만 삽입한다(I-1).
- `DELIVERY`는 환류의 발행 증적이다 — 어떤 Finding이 어떤 발신으로 나가 어느 채널을 대상으로 했는지 추적한다. 게시 자체는 society Messaging의 소관이다.
- `bus_event_id`는 **terra가 생성하는 발신 메시지 식별자**다(3차 답변 R3-4 정정). 환류를 동기 Message 응답으로 받기로 하면서 A2A Task가 열리지 않게 됐고, 따라서 Task ID를 담을 수 없다. `channel_ref`는 society 응답의 `channelRef`를 담으며 **미게시면 null**이다.
- `COMPUTATION_RUN.input_snapshot`은 마감 규칙(D-7) 결정 전까지 "마감 시각까지 수신분"으로 정의한다. 지연 도착분의 처리(정정 실행)는 D-7.

## 5. MVP 지표

초기 지표 목록과 재생산 자본 대응은 개발 기획서 §4가 단일 기준이다. Registry의 초기 내용은 그 목록 중 society 이벤트만으로 계산 가능한 부분집합(T-M2)에서 시작해 저장소 집계 편입(T-M4)으로 확장한다.

비추진: S1 외부 관측, 실시간 스트림 분석, 생태계 순가치의 단일 화폐가치 환산, 개인 단위 랭킹(개발 기획서 §8).

## 6. 미결 결정 대장

**[확정 결정서](terra-confirmation.md) §1에서 처리됐다.**

| # | 항목 | 결정 |
|---|---|---|
| D-1 | ~~개발 기획서 작성 여부~~ | **해소** |
| D-2 | 기술 스택 | **확정** — TypeScript, 자체 서버 compose |
| D-3 | 연합 이벤트 스키마 | **해소** — society `society.event/1.0` 채택 |
| D-4 | 임계 경고 조건의 등록·승인 주체와 dedup·쿨다운 | **연기 유지** — T-M4 착수 전 (지표가 한 바퀴 돌기 전 임계값은 근거가 없다) |
| D-5 | 저장소별 집계 제공 계약 | **연기 유지** — T-M4 착수 전. 후보 표면은 결정서 §3에서 확인 |
| D-6 | S1 확장 시 원문 스냅샷·저작권 | **연기 유지** — S1 착수 시 |
| D-7 | 입력 스냅샷 마감 규칙과 지연 이벤트 정정 | **확정** — watermark 고정, 재계산하지 않고 다음 실행의 정정으로 처리 (결정서 §4) |
| D-8 | **가명 관측치 보존 기간** (신규) | **미결.** `observation.participant_pid`가 무기한 쌓인다 — 연결 지표는 장기 추적일수록 정확하지만 가명 데이터의 무기한 보존은 재식별 표면을 키운다. 보존 기간·집계 후 원본 폐기 여부를 가명 ID 순환 정책과 함께 정한다 |
