# Terra 아키텍처 설계 v0.1

> **문서 지위:** `chofam-terra-proposal.md`(연구 보고서)의 하위 설계 문서. [기획서 검토 의견](terra-proposal-review.md)의 지적을 설계로 해소한다. 저장소에 개발 기획서가 아직 없으므로(검토 의견 1-1), §1의 제품 가정이 그 공백을 임시로 메우며, 개발 기획서 작성 시 §1과 충돌하면 개발 기획서가 우선한다.
> **기준일:** 2026-08-03, Asia/Seoul
> **상태:** 설계 초안, 구현 착수 전
> **범위:** S1(외부 관측) MVP. S2(CHOFAM 내부 관측)는 society 아키텍처 확정에 종속되므로 확장 방향만 기술

| 판 | 변경 |
|---|---|
| v0.1 | 최초 작성 — 제품 가정, 불변 조건, 컨테이너 구성, 데이터 모델, 미결 대장 |

## 1. 제품 가정

연구 보고서에서 도출한 잠정 정의다. 개발 기획서 작성 전까지의 기준이며, 각 가정은 뒤집힐 수 있다.

| # | 가정 | 근거 |
|---|---|---|
| A-1 | terra는 **생태계 재생산성 관측 시스템(observatory)**이다 — 지표를 정의·수집·계산하고 근거가 연결된 Finding을 산출한다 | 보고서의 측정 체계 표와 "보이지 않는 분포와 비용을 보이게 하는 것" 우선순위 |
| A-2 | 적용 범위는 이원화한다 — **S1 외부**(한국 콘텐츠 생태계, 공개 데이터), **S2 내부**(CHOFAM Society 지표, 연합 이벤트) | 검토 의견 §4 |
| A-3 | MVP는 **S1 + T1 지표**(공개 통계로 지금 계산 가능한 것)만 다룬다 | 검토 의견 §3의 지표 3계층(T1 공개/T2 협약/T3 제도 필요) |
| A-4 | 1차 산출물은 실시간 서비스가 아니라 **재현 가능한 관측 실행(run)과 보고서**다 | 원천 데이터가 연 단위 통계 중심이므로 상시 서빙의 근거 없음 |
| A-5 | UI는 미확정이다. 파일 기반 보고서로 시작하고, 대화형 표면이 필요해지면 slime 렌더링을 후보로 검토한다 | society의 "slime UI를 통한 구현" 방침과 정합. terra 자체 UI 투자는 보류 |

## 2. 설계 목표와 불변 조건

| # | 불변 조건 | 아키텍처 반영 |
|---|---|---|
| I-1 | 지표 계산은 결정론적 엔진만 수행한다. LLM은 수치를 생성·수정하지 못한다 | 계산 엔진은 LLM 비의존 모듈로 분리(§3). LLM은 Finding 서술 보조에만, 수치는 계산 결과 참조로만 삽입 |
| I-2 | **출처 없는 관측치는 저장하지 않는다.** 모든 Observation은 Source(기관·문서·URL·확인일)에 연결된다 | 스키마 수준 강제(§4). 보고서의 깨진 인용 토큰 결함(검토 의견 1-2)의 시스템적 재발 방지 |
| I-3 | 관측 실행은 재현 가능하다 — 동일 입력·동일 지표 버전이면 동일 결과(runHash) | afo 배분 엔진과 동일 관례. 입력 스냅샷과 지표 버전을 실행에 고정 |
| I-4 | 지표 정의는 불변 버전으로 관리한다. 정의 변경은 새 버전이며, 과거 실행의 소급 재해석을 금지한다 | 보고서의 "표준계약서 존재와 실제 채택률을 구분" 같은 해석 규칙까지 정의에 포함 |
| I-5 | 추정치를 사실처럼 표현하지 않는다. 모든 Finding은 신뢰 등급(확정/추정/전망)과 해석상 주의점을 동반한다 | 보고서 스스로 지킨 규율(예측치 단서)의 강제화 |

## 3. 컨테이너 구성

```mermaid
flowchart LR
    subgraph Inputs["원천 (S1·T1)"]
        PUB["공개 통계·보고서\n(생활시간조사, 콘텐츠산업조사,\n공정위·OECD·IEA 발표 등)"]
    end

    subgraph Terra["terra"]
        REG["Indicator Registry\n(지표 정의·불변 버전)"]
        SRC["Source Store\n(출처 증적)"]
        ING["Ingest Adapters\n(원천별 정규화)"]
        OBS["Observation Store\n(출처 연결 관측치)"]
        CALC["Computation Engine\n(결정론적, runHash)"]
        FIND["Finding Builder\n(신뢰 등급·주의점 포함)"]
        REP["Report Generator\n(파일 기반 보고서)"]
    end

    subgraph Future["확장 (S2, society 확정 후)"]
        BUS["society Federation Bus\n(익명화된 지표 이벤트)"]
    end

    PUB --> ING
    ING --> SRC
    ING --> OBS
    SRC --- OBS
    REG --> CALC
    OBS --> CALC
    CALC --> FIND
    FIND --> REP
    BUS -.-> ING
```

| 컨테이너 | 책임 | 하지 않는 것 |
|---|---|---|
| **Indicator Registry** | 지표의 정의식·단위·해석 규칙·데이터 요구·계층(T1/T2/T3)을 불변 버전으로 보관 | 계산(정의와 실행의 분리) |
| **Source Store** | 출처 증적(기관, 문서명, URL, 확인일, 원문 스냅샷 해시) | 원문 재배포(저작권 — 참조와 해시만) |
| **Ingest Adapters** | 원천별 수집·정규화. 수동 입력도 어댑터의 하나로 취급 | 출처 없는 값 통과(I-2) |
| **Observation Store** | 정규화된 관측치. 모든 행이 Source FK 필수 | 파생 수치 저장(파생은 Computation의 몫) |
| **Computation Engine** | 지표 버전 + 관측치 스냅샷 → 결정론적 계산, runHash 기록 | LLM 호출(I-1), 정의 즉석 수정(I-4) |
| **Finding Builder** | 계산 결과에 원인 귀속·교차 연결·신뢰 등급·주의점을 결합 | 수치 생성(수치는 계산 결과 참조만) |
| **Report Generator** | 실행 단위의 파일 기반 보고서 산출 | 상시 서빙(A-4) |

배포 형태는 MVP에서 단일 프로세스 + 파일/단일 DB로 충분하다. afo의 "결정론적 도메인 코어 우선, 코어는 무엇에도 의존하지 않음" 구조를 따른다.

## 4. 데이터 모델 스케치

```mermaid
erDiagram
    SOURCE ||--o{ OBSERVATION : evidences
    INDICATOR ||--o{ INDICATOR_VERSION : versions
    INDICATOR_VERSION ||--o{ COMPUTATION : computed_by
    OBSERVATION }o--o{ COMPUTATION : inputs
    COMPUTATION ||--o{ FINDING : grounds
    COMPUTATION_RUN ||--o{ COMPUTATION : contains

    SOURCE {
        string publisher "기관"
        string title "문서명"
        string url
        date verified_at "확인일"
        string content_hash "원문 스냅샷 해시"
    }
    OBSERVATION {
        string metric
        string value
        string period "관측 대상 기간"
        string source_id "FK, NOT NULL (I-2)"
    }
    INDICATOR_VERSION {
        string definition "정의식·해석 규칙"
        string tier "T1|T2|T3"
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
```

- `OBSERVATION.source_id NOT NULL`이 I-2의 스키마 강제다.
- `FINDING.narrative`에 등장하는 수치는 `COMPUTATION` 참조로만 삽입한다(I-1) — 서술과 수치의 분리.

## 5. MVP 지표 후보 (T1)

보고서의 측정 체계 표에서 공개 데이터로 지금 계산 가능한 부분집합. 착수 시 Registry의 초기 내용이 된다.

| 측정 영역 | T1 지표 예 | 원천 |
|---|---|---|
| 이용자 시간 | 여가 중 미디어 이용 비중, 수면시간 추이 | 통계청 생활시간조사 |
| 시장 구조 | 산업 매출·수출 대비 영세 사업체 비중, 플랫폼 유통 집중도 | 문체부·콘진원 산업조사 |
| 권리·계약 | 약관 시정·표준계약 제·개정 건수 | 공정위·문체부 발표 |
| 제도 신뢰 | 로비 규제 이행 평가 | OECD 평가 |
| 물질·환경 | 데이터센터 전력수요 전망 | 에경연·IEA |

비추진(MVP): T2·T3 전 지표, 실시간 대시보드, 생태계 순가치의 단일 화폐가치 환산(보고서도 "당장 환산할 필요는 없다"고 명시).

## 6. 미결 결정 대장

| # | 항목 | 현재 상태 | 결정 시점 |
|---|---|---|---|
| D-1 | 개발 기획서 작성 여부와 §1 가정의 승인 | 미확정 | 다음 기획 사이클 |
| D-2 | 기술 스택 | 미확정 (생태계는 TypeScript 우세) | 구현 착수 시 |
| D-3 | UI 표면 (파일 보고서 유지 vs slime 렌더링) | 파일 보고서로 시작(A-5) | S1 MVP 산출물 평가 후 |
| D-4 | S2 내부 관측의 이벤트 스키마 | 미확정 | society 아키텍처 확정 시점 (society 미결 대장 D-6과 동일 항목) |
| D-5 | 원문 스냅샷 보관 방식과 저작권 경계 | 해시만 저장으로 시작 | 법률 검토 후 |
