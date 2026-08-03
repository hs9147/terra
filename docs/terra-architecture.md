# Terra 아키텍처 설계 v0.5

> **문서 지위:** [`terra-develop-proposal.md`](terra-develop-proposal.md)(개발 기획서)의 하위 설계 문서. [기획서 검토 의견](terra-proposal-review.md)의 지적을 설계로 해소한다.
> **기준일:** 2026-08-03, Asia/Seoul
> **상태:** 설계 초안, 구현 착수 전
> **범위:** 내부 관측(피드백·모니터링·균형·조정) MVP. 외부 공개 통계 관측(S1)은 확장 방향만 기술

| 판 | 변경 |
|---|---|
| v0.1 | 최초 작성 — 제품 가정(S1 외부 관측 MVP), 불변 조건, 컨테이너 구성, 데이터 모델 |
| v0.2 | 개발 기획서 확정 반영 — 제품 가정을 확정 정의로 대체, **내부 관측(S2)을 MVP로 승격**, 피드백 환류 경로 추가. S1은 확장으로 이동 |
| v0.3 | [아키텍처 검토](terra-architecture-review.md) 반영 — 익명화→가명처리(재식별 금지) 정정, `repo_aggregate` 원천 추가, 환류를 Bus 이벤트 발행으로 일원화, 지연 이벤트 마감 규칙 D-7 편입 |
| v0.4 | [스키마 검토](terra-schema-review.md) 반영 — OBSERVATION에 차원(`subject_ref`)·단위 추가, COMPUTATION–FINDING·FINDING–DELIVERY를 N:M으로 정정, 입력 매니페스트 명시, D-8 편입 |
| v0.5 | 개념적 역할 확장(개발 기획서 v0.2) — **균형·조정** 추가. I-7(조정은 제안) 신설, DELIVERY에 `adjustment_proposal` 유형, 이행 점검 경로 |

## 1. 제품 정의 (확정)

v0.1의 잠정 가정은 개발 기획서로 대체되었다.

| # | 확정 사항 | 근거 |
|---|---|---|
| A-1 | terra는 **CHOFAM 생태계의 피드백·모니터링·균형·조정 시스템**이다 — 연합 이벤트를 관측해 지표를 계산하고 불균형을 진단하며, 조정 제안을 포함한 결과를 society 채널로 환류한다 | 기능 분담 확정 + 역할 확장, 개발 기획서 §1 |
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
| I-7 | **조정은 제안이다.** terra는 society의 상태를 직접 변경하지 않는다 — 조정 제안의 채택·기각은 수신 채널의 인간이 결정하고, terra는 그 결정과 후속 효과를 다음 실행에서 대조한다(이행 점검) | 개발 기획서 F6. afo 이행 점검(followthrough) 관례의 생태계 수준 적용. 자동 조치·강제 조정은 비추진 |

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
        REP["Report & Alert Generator\n(주기 리포트·임계 경고·조정 제안)"]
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
| **Ingest Adapters** | 원천별 수신·정규화. 이벤트 ID 멱등 처리(a_guild Inbox 관례) | 출처 없는 값 통과(I-2), 메시지 본문·실명 수신(I-6) |
| **Source Store** | 출처 증적 — 내부: 발행 저장소·이벤트 ID·수신 시각·페이로드 해시 / 외부(S1): 기관·문서·URL·확인일 | 원문 재배포 |
| **Observation Store** | 정규화된 관측치. 모든 행이 Source FK 필수 | 파생 수치 저장(파생은 Computation의 몫) |
| **Indicator Registry** | 지표의 정의식·해석 규칙·필요 이벤트·최소 집계 단위를 불변 버전으로 보관 | 계산(정의와 실행의 분리) |
| **Computation Engine** | 지표 버전 + 관측치 스냅샷 → 결정론적 계산, runHash 기록 | LLM 호출(I-1), 정의 즉석 수정(I-4) |
| **Finding Builder** | 계산 결과에 원인 귀속·교차 연결·신뢰 등급·주의점 결합, 개인 지목·소집계 노출 검증 | 수치 생성(수치는 계산 결과 참조만) |
| **Report & Alert Generator** | 실행 단위 리포트 산출, 임계 조건 평가, 균형 진단 기반 조정 제안 구성, 환류 이벤트(리포트·경고·조정 제안)의 Federation Bus 발행 | 자동 조치·강제 조정(전달까지만 — 채택·조치는 인간, I-7), society 메시징 직접 쓰기(게시는 society Messaging의 구독으로 수행, 검토 3) |

배포 형태는 MVP에서 단일 프로세스 + 단일 DB로 충분하다. afo의 "결정론적 도메인 코어 우선, 코어는 무엇에도 의존하지 않음" 구조를 따른다.

## 4. 데이터 모델 스케치

```mermaid
erDiagram
    SOURCE ||--o{ OBSERVATION : evidences
    INDICATOR ||--o{ INDICATOR_VERSION : versions
    INDICATOR_VERSION ||--o{ COMPUTATION : computed_by
    OBSERVATION }o--o{ COMPUTATION : inputs
    COMPUTATION }o--o{ FINDING : grounds
    COMPUTATION_RUN ||--o{ COMPUTATION : contains
    FINDING }o--o{ DELIVERY : published_in

    SOURCE {
        string kind "federation_event | repo_aggregate | public_doc(S1)"
        string publisher "발행 저장소 또는 기관"
        string event_id "이벤트 ID 또는 집계 제출 ID"
        string content_hash "페이로드·원문 해시"
        date received_at
    }
    OBSERVATION {
        string metric
        string value
        string unit "단위 (결정론 계산 입력 요건)"
        string period
        string subject_ref "차원: 가명 ID·파티·길드 등 (선택)"
        string source_id "FK, NOT NULL (I-2)"
    }
    INDICATOR_VERSION {
        string definition "정의식·해석 규칙"
        string min_aggregation "최소 집계 단위 (I-6)"
        string caveats "해석상 주의점"
    }
    COMPUTATION_RUN {
        string run_hash "재현성 (I-3)"
        string input_snapshot "입력 고정"
    }
    FINDING {
        string confidence "확정|추정|전망 (I-5)"
        string narrative
    }
    DELIVERY {
        string kind "periodic_report | threshold_alert | adjustment_proposal"
        string bus_event_id "발행한 환류 이벤트 ID"
        string channel_ref "게시 대상 채널 참조"
    }
```

- `OBSERVATION.source_id NOT NULL`이 I-2의 스키마 강제다.
- `OBSERVATION.subject_ref`는 이벤트 유래 관측치의 차원(가명 ID·파티 ID·길드 ID 등)이다([스키마 검토](terra-schema-review.md) 1) — 재참여율 등 연결 지표와 길드·파티 단위 절단의 입력이 된다. 집계 관측치는 차원 없이 저장한다. 가명 ID 형식은 이벤트 스키마(D-3), 보존 기간은 D-8.
- `OBSERVATION }o--o{ COMPUTATION`은 구현 시 **불변 입력 매니페스트**(계산별 관측치 ID 목록, append-only)로 실체화하며, runHash 산출에 매니페스트가 포함된다(스키마 검토 4) — 어떤 관측치가 입력이었는지 항상 재구성 가능해야 I-3이 감사 가능한 주장이 된다.
- `FINDING`은 복수 계산에 근거할 수 있다(N:M, 스키마 검토 2) — 교차 연결 Finding의 근거 집합. `FINDING.narrative`에 등장하는 수치는 이 근거 집합의 `COMPUTATION` 참조로만 삽입한다(I-1).
- `DELIVERY`는 환류의 발행 증적이다 — 리포트 1건이 여러 Finding을 담고, 같은 Finding이 리포트와 경고 양쪽에 실릴 수 있다(N:M, 스키마 검토 3). 어떤 Bus 이벤트로 발행되어 어느 채널을 대상으로 했는지 추적하며, 게시 자체는 society Messaging의 소관이다.
- `adjustment_proposal` 유형의 DELIVERY는 **이행 점검의 기준점**이다(I-7) — 수신 채널의 채택·기각 결정이 society 이벤트로 돌아오면, 다음 실행에서 제안 시점 지표와 후속 지표를 대조해 제안-효과 Finding을 산출한다.
- `COMPUTATION_RUN.input_snapshot`은 마감 규칙(D-7) 결정 전까지 "마감 시각까지 수신분"으로 정의한다. 지연 도착분의 처리(정정 실행)는 D-7.

## 5. MVP 지표

초기 지표 목록과 재생산 자본 대응은 개발 기획서 §4가 단일 기준이다. Registry의 초기 내용은 그 목록 중 society 이벤트만으로 계산 가능한 부분집합(T-M2)에서 시작해 저장소 집계 편입(T-M4)으로 확장한다.

비추진: S1 외부 관측, 실시간 스트림 분석, 생태계 순가치의 단일 화폐가치 환산, 개인 단위 랭킹(개발 기획서 §8).

## 6. 미결 결정 대장

| # | 항목 | 현재 상태 | 결정 시점 |
|---|---|---|---|
| D-1 | ~~개발 기획서 작성 여부~~ | **해소** — `terra-develop-proposal.md` v0.1 작성 | — |
| D-2 | 기술 스택 | 미확정 (생태계는 TypeScript 우세) | 구현 착수 시 |
| D-3 | 연합 이벤트 스키마 | 미확정 | society 아키텍처 확정 시점 (society 미결 대장 D-6과 동일 항목) |
| D-4 | 임계 경고·조정 제안의 등록·승인 주체와 반복 억제 규칙(dedup·쿨다운), 제안 수신 대상 채널 정책 | 미확정 (검토 5 병합, v0.5에서 조정 제안 포함으로 확장) | T-M4 착수 전 |
| D-5 | 저장소별 집계 제공 계약 (afo·mentor·ethos·a_guild) | 미확정 | T-M4 착수 전, 각 저장소 합의 |
| D-6 | S1 확장 시 원문 스냅샷 보관·저작권 경계 | 해시만 저장으로 시작 | S1 착수 시 법률 검토 |
| D-7 | 입력 스냅샷 마감 규칙과 지연 이벤트 정정 처리 | 미확정 — 잠정: 마감 시각(watermark) 고정, 지연분은 다음 실행의 정정으로 처리·이력 명시(검토 4) | 이벤트 스키마(D-3)와 함께 결정 |
| D-8 | 가명 관측치 보존 기간 | 미확정 — 집계 후 원본 폐기 여부 포함([스키마 검토](terra-schema-review.md) 5) | 가명 ID 순환 정책(D-3)과 함께 결정 |
