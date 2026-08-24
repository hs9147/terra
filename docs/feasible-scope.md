# 진행 가능 목록 — terra

> 단독 구현 세션에서 **지금 착수해 검증까지 끝낼 수 있는 것**과 **막혀 있는 것**을 가른다.
> **기준일:** 2026-08-10
> **근거:** 실측. [총괄 목록](https://github.com/hs9147/chofam/blob/main/docs/feasible-scope.md) · [업무지시서](work-order.md)

---

## 0. 검증 기반

**테스트 88 / 88 통과** (PostgreSQL 16 + pgvector 연결 시). `DATABASE_URL` 없이 돌리면 **59건이 돌고 DB 테스트 29건만 skip된다.**

**이 구조가 생태계에서 가장 낫다.** `test/store.test.ts`가 `const describeDb = url ? describe : describe.skip`으로 갈라 두어, 인프라 없는 환경에서도 순수 로직(`validate`·`auth`·`core-purity`)이 검증된다. society는 같은 조건에서 한 건도 돌지 못한다.

---

## 1. 진행 가능

| # | 작업 | 완료 기준 | 비고 |
|---|---|---|---|
| **T-5** | Computation Engine | 지표 산출이 **Registry의 불변 버전을 참조**해 재현됨 | T-4가 완료돼 있다(`dabce73`) |
| **T-6** | Finding Builder | Finding에 **신뢰 등급과 주의점이 붙고 인과 귀속이 없음** | T-5 후 |

**T-5의 착수 조건 "society M1 가동"은 검증 환경에서 대체할 수 있다** — society가 44/44로 돌고 Outbox 발신 2종이 구현돼 있어, 로컬 기동으로 실제 이벤트를 받을 수 있다.

### 가정으로 진행하는 부분

[3차 재질의](work-order-inquiry-3.md)의 R3-1 · R3-6 · R3-7이 T-4·T-5에 걸려 있으나 **하드 차단은 아니다.** 업무지시서 §7이 이미 가정을 기록해 뒀다.

| # | 가정 |
|---|---|
| R3-1 | `time`을 판정 시점으로 읽는다. **매 실행이 정정 실행이 되는지 관측하고 기록한다** |
| R3-6 | C2~C4도 72시간 뒤 `null`로 발신된다고 본다 |
| R3-7 | 전이 순서를 검증하지 않는다. **계산이 가정하는 순서를 Registry에 명시**한다 |

**가정으로 구현한 부분은 코드에 표시한다** — 지시서 §7의 규칙 그대로다.

---

## 2. 진행 불가

| # | 작업 | 막는 것 | 주체 |
|---|---|---|---|
| **T-7** | Report·Alert + A2A 클라이언트 | **society M4 선행.** society는 M2 절반에 있다 | society |
| **T-8** | 임계 경고 · 저장소 집계 편입 | **D-4**(임계 조건) · **D-5**(저장소별 집계 제공 계약) | 주관자 · 각 저장소 |
| **T-10** | ANS 생태계 지표 산출 | **chofam ANS 집계를 `repo_aggregate` 출처로 받아야 한다.** ANS는 GCP에 있고 **자격증명이 없다** | chofam |

**T-8의 D-5는 terra가 공을 쥐고 있다.** T-9로 4개 저장소에 요구를 보냈고(`4258199`), **거절도 유효한 답**이다. ethos는 "요구가 특정되면 ADR-0009 기준으로 판정하겠다"고 회신했다.

**T-10은 코드를 쓸 수는 있으나 통합 검증이 막힌다.** 완료 기준 1번이 "chofam ANS 집계가 출처 연결로 저장되고, 출처 없는 집계는 스키마에서 실패"인데, 그 집계를 내주는 쪽이 닿지 않는 곳에 있다.

---

## 3. ~~이 저장소가 앞서 있다~~ — **낡았다 (2026-08-24 정정)**

T-M1(T-1·T-2·T-3)에 더해 **T-4 Indicator Registry까지 구현돼 있고**, Agent Card를 코드로 서빙한다.

```
src/server/index.ts:26   GET /.well-known/agent-card.json
```

> ~~**afo·mentor·ethos는 아직 문서만 있다.**~~ ~~Agent Card를 **코드로 서빙하는 유일한 저장소**다.~~
>
> **둘 다 더 이상 사실이 아니다 (2026-08-24, 총괄 §54).** 넷 다 카드를 코드로 서빙하고,
> `INFRA-11`에서 **넷 다 `registered`로 등재됐다** — `mentor.knowledge.v1` · `ethos.decision.v1` ·
> `afo.finance.v1` · `terra.observer.v1`, 넷 다 `signals: []`.
>
> | 저장소 | 카드 코드 |
> |---|---|
> | mentor | `services/backend/src/http/routes/agent-card.ts` |
> | ethos | `apps/core-api/src/a2a/agent-card.controller.ts` |
> | afo | `src/serve/card.ts` |
>
> **이 줄이 mentor 쪽 낡은 줄과 짝이었다.** mentor 문서는 *"mentor에는 카드를 서빙하는 코드가 없다"*고
> 적고 있었다 — **둘 다 상대를 기다린다고 적혀 있었고, 실제로는 둘 다 서 있었다. 서로가 서로의 근거였다.**

**남은 것은 `T-7`·`T-8`이다**([총괄 미구현 목록](https://github.com/hs9147/chofam/blob/main/docs/unimplemented-inventory.md)).
`T-7`은 코드가 없고(`DELIVERY` 테이블 없음), `T-8`은 `D-4`·`D-5` 결정 대기다.
