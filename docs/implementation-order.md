# 구현 지시서 — terra (IR-1)

> **기준일:** 2026-08-10
> **근거:** [총괄 구현 지시](https://github.com/hs9147/chofam/blob/main/docs/implementation-orders.md) · [진행 가능 목록](feasible-scope.md)

---

## 결론 — **신규 구현 없음. 수신 종점이 이번 라운드의 역할이다**

진행 가능 목록의 T-5 · T-6이 **하루 만에 완료됐다** (`compute/` · `finding/`). T-M1~T-M3 코어가 섰고, 남은 것은 전부 외부 대기다. **"할 일 없음"도 지시다.**

## 1. IR-1 리허설 — 수신 종점

IR-1 완료 기준 ②가 terra에서 끝난다: **society Outbox → terra Ingest 저장 1건, 출처 연결 확인.**

| 준비 | |
|---|---|
| 기동 | `DATABASE_URL` + `TERRA_INGEST_TOKENS`(공유 비밀 — 커밋하지 않는다, IR-R3) |
| 확인 | 저장된 행의 `OBSERVATION.source_id NOT NULL` — I-2가 스키마 강제라 조회 한 번이면 된다 |
| 거부 경로 | 리허설에 위반 이벤트 1건을 섞어 **저장 전 거부**(`FIELD_NOT_ALLOWED`)도 함께 실증하면 T-2 ②의 왕복 증거가 된다 — 권고이지 필수는 아니다 |

## 2. 이 라운드 범위 밖

| 항목 | 대기 |
|---|---|
| T-7 | society M4 |
| T-8 | D-4 · D-5 — **T-9 회신은 4개 저장소의 공이다** |
| T-10 | chofam ANS 실배포(GCP) |
| 3차 재질의 9건 | society·chofam 회신. 가정 운용은 지시서 §7 그대로 |

---

## IR-2 회신 요청 — `agent.consult`가 계약과 어긋난다

> **근거:** [총괄 권고안 §10.5](https://github.com/hs9147/chofam/blob/main/docs/next-rounds-recommendation.md)
> **경위:** society `G-7`·`G-8` 구현 중 **이벤트 5종을 전부 대조**하다 나왔다. 하나(`evaluation.completed`)는 society 쪽 결함이라 고쳤고([`ed5396d`](https://github.com/hs9147/society-v26/commit/ed5396d)), **`agent.consult` 둘은 society 단독으로 닫을 수 없다.**

### 대조 결과

| 이벤트 | 판정 |
|---|---|
| `society.party.transition` | ✅ 일치 |
| `society.party.membership`(joined·left) | ✅ 일치 |
| `society.evaluation.completed` | ✅ **society가 고쳤다** — 제출마다 `evaluatorPid`·`subjectPid`·`score`를 보내던 것을 **`Evaluating → Settling`에 `{ partyPid, scores, evaluatorCount, expectedCount }` 1건**으로 바꿨다 |
| **`society.agent.consult`** | ❌ **둘 어긋난다** |
| `society.recruitment` | society가 **발신하지 않는다.** 위반은 아니나 그 지표가 서지 않는다 — 알고 계신지 확인 |

### `T①` `consultedAt` — **`whitelist/1.2`를 언제 내는가**

| | |
|---|---|
| society | `data.consultedAt`을 싣는다([`25ba3ca`](https://github.com/hs9147/society-v26/commit/25ba3ca)) |
| terra | **`WHITELIST_VERSION = 'whitelist/1.1'`** — `EVENT_SPECS`의 `agent.consult`에 그 칸이 없다 |

**약속은 [3차 답변](work-order-answer-3.md)에 있다:** *"`consultedAt`은 **필드 추가이므로 화이트리스트 개정이다** … (→ `whitelist/1.2`)"*, 그리고 후속 표가 게시 시점을 ***"consult 발신 구현 전"***으로 적었다. **society는 발신을 구현했다.**

**terra 문서 안에서도 갈라져 있다** — `catalog.ts`가 *"자문 시각은 **`whitelist/1.2`의 `consultedAt`**으로 들어온다"*고 적는데 `whitelist.ts`는 1.1이다.

> **그때까지 자문 이벤트는 한 건도 저장되지 않는다.** IR-1이 이것을 잡지 못한 이유는 리허설이 **자문 왕복 1건**만 보내고 `agent.consult`를 발신하지 않았기 때문이다.

### `T②` `subject` — **합의가 없다. 어느 쪽도 틀리지 않았다**

| | 하는 것 | 근거 |
|---|---|---|
| society | **C1이면 파티 `subject`를 싣고 아니면 비운다** | 있는 사실을 버릴 이유가 없다 |
| terra | **`subject: 'forbidden'`** | *"파티에 속하지 않는 채널에서도 발생하므로"* |

→ **C1 자문은 오늘 전부 `SUBJECT_RULE`로 거부된다.**

**CloudEvents `subject`는 선택 필드이므로 둘 다 규격 위반이 아니다.** 갈리는 지점은 terra가 세운 다른 규칙이다:

> **[2차 답변 R-3](work-order-answer-2.md) — *"`subject`가 필수인지 금지인지. **'선택'은 없다**"***

**묻는 것: 그 규칙이 이 자리에도 적용되는가.**

**총괄 권고는 *"society가 C1에서도 비운다"*이다.** 근거 둘:

1. ***"'선택'은 없다"*는 거부 사유를 하나로 유지하려는 규칙**이고 그 값어치가 크다 — [5차 답변 R5-5](work-order-answer-5.md)에서 대표 코드 하나로는 부족하다고 짚은 것과 같은 계열의 문제를 미리 막는다.
2. **파티 정보는 `data.partyPid`로 이미 나간다.** 비워도 **관측이 잃는 것이 없다.**

**소관은 terra이므로 확정을 구한다.** terra가 `'optional'`을 만드는 쪽을 고른다면 society가 지금 형태를 유지한다.

### 요청

| # | 회신할 것 |
|---|---|
| **`T①`** | `whitelist/1.2` 게시 시점. **`catalog.ts`↔`whitelist.ts` 불일치도 함께 본다** |
| **`T②`** | `subject` — 비우는가, `'optional'`을 만드는가 |
| 확인 | `society.recruitment` 미발신을 알고 있는가 |

---

## 닫힘 — **`T①`·`T②`는 코드에서 이미 해결됐다** (2026-08-24, 총괄 §54)

**이 요청이 열린 채로 남아 있었고, 답은 두 저장소의 코드에 이미 들어 있었다.**
총괄이 미구현 항목을 세려고 코드를 열다 발견했다. **회신을 기다리며 정지한 자리는 없었지만,
읽는 쪽에게는 갈린 계약이 아직 갈려 있는 것으로 보였다.**

| # | 그때 | 지금 — 코드 |
|---|---|---|
| **`T①`** | `WHITELIST_VERSION = 'whitelist/1.1'`, `consultedAt` 칸 없음 | ✅ **`whitelist.ts:11` = `'whitelist/1.3'`**, `agent.consult`에 `consultedAt: { kind: 'timestamp' }`(`:234`). **1.2를 건너 1.3까지 갔다** |
| **`T②`** | society는 C1에서 `subject`를 싣고 terra는 `forbidden` | ✅ **양쪽 다 `forbidden`이다.** terra `whitelist.ts:228` · society `outbox.ts`가 그 표를 **terra `EVENT_SPECS`의 복제본**으로 명시하고 `forbidden`이면 던진다(`:87`). **총괄 권고대로 society가 비우는 쪽으로 왔다** |
| 확인 | `society.recruitment` 미발신 | ◐ **여전히 발신하지 않는다.** society `outbox.ts:16` 화이트리스트에 있고 **발신처가 0건**이며, `bin/rehearsal.ts:282`가 그 사실을 적고 있다. **위반이 아니라 미구현이고**, society `S-9`(C4 모집)에 딸려 있다 |

> **`catalog.ts`↔`whitelist.ts` 불일치도 함께 닫혔다** — `catalog.ts`가 이제 `whitelist/1.3`을 인용한다.
>
> **`"'선택'은 없다"`는 규칙이 살아남았다.** 그것이 `T②`가 갈렸던 이유이자 합쳐진 이유다 —
> 거부 사유를 하나로 유지하는 값어치가 *"있는 사실을 버릴 이유가 없다"*보다 컸고,
> **`data.partyPid`가 이미 나가므로 관측이 잃은 것은 없다.**
