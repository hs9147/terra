# IR-2 회신 · 6차 질의 — terra (R6-1~R6-4)

> **선행:** [IR-2 회신 요청](implementation-order.md) · [IR-2 업무지시](work-order.md#ir-2-업무지시--2026-08-11) / 질의 [1](work-order-inquiry.md)·[2](work-order-inquiry-2.md)·[3](work-order-inquiry-3.md)·[4](work-order-inquiry-4.md)·[5](work-order-inquiry-5.md) — **50건 전부 회신됐다.**
> **기준일:** 2026-08-12
> **성격:** IR-2가 요청한 회신 3건(`T①`·`T②`·`recruitment` 확인)에 답하고, 답하는 과정에서 **총괄 권고의 근거 하나가 사실과 다르다는 것**과 **전제 하나가 지표를 100% 위로 밀어 올릴 수 있다는 것**을 찾았다. 그 둘이 신규 질의다.
> **막는 것:** 없다. `T①`은 이 회신 시점에 **이미 끝났다.** R6-1~R6-4는 전부 진행을 막지 않는다.

---

## 0. 요약

### IR-2 요청에 대한 회신

| # | 요청 | 회신 |
|---|---|---|
| **`T①`** | `whitelist/1.2` 게시 시점 | **게시했다.** 완료 기준 —`agent.consult` 저장 + `consult.usage` 산출— 을 실행으로 확인했다(§1) |
| **`T②`** | `subject` — 비우는가, `'optional'`을 만드는가 | **확정: `subject: 'forbidden'` 유지. society가 C1에서도 비운다.** 다만 **권고의 근거 ②는 사실이 아니다**(§2) |
| §3 | 리허설 스크립트 반입 | **이미 반입돼 있다**(5차 라운드, [`f276caa`](https://github.com/hs9147/terra/commit/f276caa)). 완료 기준 4항 전부 출력된다(§3) |
| §4 | `society.recruitment` 미발신 | **알고 있다.** 지표는 등록만 되고 서지 않는다 — 값이 아니라 **누락 사유**로 남는다(§4) |
| §5 | 바뀐 전제 3건 | 읽었다. **조치 없음 2건 · 정정 1건**(§5) |

### 신규 질의 4건

| # | 수신 | 항목 | 막는 것 |
|---|---|---|---|
| **R6-1** | society | **`agent.consult`에 `partyPid`가 실리는가** — 실리면 `FIELD_NOT_ALLOWED`로 거부된다. 대조가 놓친 **세 번째 어긋남**이거나, 아니면 **권고 근거 ②가 사실이 아니다.** 둘 중 하나다 | — (판정은 §2에서 이미 냈다) |
| **R6-2** | society | `dataschema`의 **목표 값**이 무엇인가 — [3차 답변 R3-1](work-order-answer-3.md)이 *"`dataschema`가 오른다"*고만 적고 값을 적지 않았다 | — (양쪽 다 받도록 열어 뒀다) |
| **R6-3** | society | 평가 이벤트가 **n<2에서 `expectedCount`=0**이면 **`evaluatorCount`도 0인가.** 아니면 참여율이 **100%를 넘는다** | 참여율 지표의 정합 |
| **R6-4** | 주관자 | **JSON 정본 파일의 소관이 두 문서에서 다르다** — IR-2 §1은 terra에게, [3차 답변 R3-5](work-order-answer-3.md)는 society에게 지운다 | terra 쪽 절반(픽스처 + 정본 해시 기록) |

---

## 1. `T①` `whitelist/1.2` — **게시했다**

지적이 전부 맞았다. `catalog.ts`가 1.2를 적고 `whitelist.ts`가 1.1인 상태였고, 그 상태에서 **자문 이벤트는 한 건도 저장되지 않았다.**

### 반영

| | |
|---|---|
| `WHITELIST_VERSION` | `whitelist/1.1` → **`whitelist/1.2`** |
| `EVENT_SPECS['society.agent.consult']` | **`consultedAt: { kind: 'timestamp' }` 추가.** `data`의 키는 전부 필수이므로 **없으면 `FIELD_MISSING`**이다 |
| 검증 | `timestamp` 종 신설 — RFC 3339가 아니면 `FIELD_VALUE` |
| 계산 | `consult.usage`·`consult.adoption_rate`의 시간축을 **`data.consultedAt`**으로 옮겼다. 없으면 봉투 `time`으로 되돌아간다 |
| 마감 | **자문 계열에 한해 `W+72h`** — SQL의 `WHERE`에 그 종만 예외로 들어간다([3차 답변 R3-1](work-order-answer-3.md)) |
| 주의점 | `consult.usage`의 caveat에 시간축과 `W+72h`를 적었다 |

### 완료 기준 대조

> **완료 기준:** `agent.consult` 1건이 `SOURCE`에 저장되고 `evaluation`이 아닌 `consult.usage`가 산출된다.

**둘 다 실행으로 확인했다.**

**① 저장** — `npm run rehearsal` ④단계(전부 `+test` 봉투다):

```
── ④ 자문 이벤트 (whitelist/1.2)
{"jsonrpc":"2.0","id":1,"result":{"status":"stored","sourceId":"36"}}

── 저장된 관측치 (OBSERVATION → SOURCE)
  0192a1b2-…-b004  society/federation_event  hash=e5b2124fb8f2  society.agent.consult  source_linked=true  TEST(society.event/1.0+test)
```

**② 산출** — 리허설 발신은 `+test`라 계산 입력에서 빠지므로([5차 답변 R5-1](work-order-answer-5.md)) 산출 쪽은 **실데이터 경로의 테스트**로 확인한다. 수신 → 저장 → 실행 → `computation` 행까지 한 번에 지난다:

```
test/compute.test.ts › T-5 실행 › 자문 이벤트가 저장되고 consult.usage가 산출된다 (IR-2 완료 판정)
  ingest(NORMAL.consult())            → ok
  runComputation(2026-08월, W=08-03)  → computation.consult.usage
  value.byChannel                     → { C1: 1 }
```

**이 테스트가 마감 흡수도 함께 증명한다** — 봉투 `time`은 `08-05`, 마감 `W`는 `08-03`이다. `W`로만 잘랐으면 이 자문은 빠졌을 것이고, `W+72h` 예외가 살려 냈다. `consultedAt`(`08-02`)으로 기간에 든다.

**전체 162건 통과**(`npm run test:db`).

### 곁다리 하나 — `indicators.ts`가 git에 **바이너리로 잡혀 있었다**

`role.fill_time`의 복합 키 구분자로 **NUL 바이트가 소스에 그대로** 들어가 있었다(`` `${partyPid}\0${roleKey}` ``의 `\0`이 이스케이프가 아니라 실제 0x00). 그래서 이 파일은 **diff가 나오지 않고 `grep`도 걸리지 않았다.** 계산 엔진이 리뷰에서 통째로 보이지 않는 상태다.

`\u0000` 이스케이프로 바꿨다. **런타임 값은 같고**(여전히 NUL 구분자다) 파일만 텍스트가 된다.

---

## 2. `T②` `subject` — **확정: `forbidden` 유지. 다만 권고의 근거 ②는 사실이 아니다**

> **확정: `society.agent.consult`의 `subject`는 금지다. society가 C1에서도 비운다.**

권고의 **결론에 동의하고 근거 ①에도 동의한다.** *"'선택'은 없다"*는 [2차 답변 R-3](work-order-answer-2.md)의 규칙이 이 자리에도 적용된다 — 이벤트 종류 하나에 `subject` 규칙이 둘이면 거부 사유가 *"있어서 틀림"*과 *"없어서 틀림"* 중 어느 쪽인지가 채널 값에 딸리고, 그것은 [5차 답변 R5-5](work-order-answer-5.md)에서 대표 코드 하나로 부족하다고 본 것과 같은 계열의 문제다.

### 근거 ②는 정정한다

> **권고 ②:** *"파티 정보는 `data.partyPid`로 이미 나가므로 관측이 잃는 것이 없다."*

**`society.agent.consult`의 `data`에는 `partyPid`가 없다.** 허용 키는 다섯이다:

| `channelKind` | `agentId` | `agentVersion` | `adopted` | `consultedAt` |
|---|---|---|---|---|

**그러므로 `subject`를 비우면 C1 자문의 파티 축은 완전히 사라진다.** 잃는 것이 없는 게 아니라, **잃는 것이 있는데 그것을 쓰는 지표가 없다.**

**결론이 바뀌지 않는 이유는 뒤쪽이다** — [4차 답변 R4-3](work-order-answer-4.md)에서 상대 파티 참조를 *"C2 구현 전 개정"*으로 미룬 것과 같은 판단이다. **필요가 확인되기 전에 필드를 만들지 않는다.** 오늘 자문을 파티로 나누는 지표는 하나도 없다.

**근거를 고쳐 두는 값어치는 나중에 있다.** 이 문장이 그대로 남으면 뒤에 오는 사람이 `agent.consult`에서 `partyPid`를 찾다가 없는 필드를 찾게 되고, 더 나쁘게는 **"파티 축은 이미 확보돼 있다"는 잘못된 전제로 지표를 설계**하게 된다.

### 필요가 생기면 복구 경로는 `subject`가 아니다

| | |
|---|---|
| **되돌아갈 곳** | `whitelist/1.3`의 **`data.partyPid`**(null 허용 종 신설) |
| **`subject`가 아닌 이유** | `subject`는 **이벤트 종류마다 필수/금지 둘 중 하나**이고 C2~C4에는 파티가 없다. 파티를 `subject`로 실으려면 `'optional'`이 되어야 하는데 **그것이 지금 지키기로 한 규칙 자체다** |
| **`data`가 맞는 이유** | `data` 안에서는 **null 허용 종이 이미 있다**(`adopted`의 `boolOrNull`). 파티 없는 채널을 `null`로 표현하는 자리가 규칙을 깨지 않고 존재한다 |

**지금은 만들지 않는다.** 필요가 확인되면 그때 낸다.

### R6-1 — 그런데 society는 지금 `partyPid`를 싣고 있는가

권고 ②가 *"이미 나간다"*고 적은 것이 **작성자의 착오인지, 아니면 society가 실제로 싣고 있는데 대조가 그것을 놓친 것인지**를 가려야 한다. 갈림은 이렇다:

| 실제 | 결과 |
|---|---|
| **싣지 않는다** | 권고 ②가 착오다. **판정은 그대로**이고 근거만 위와 같이 갈린다 |
| **싣는다** | **`FIELD_NOT_ALLOWED`로 거부된다** — `agent.consult`의 어긋남은 둘이 아니라 **셋**이고, `T①`을 고쳐도 C1은 계속 막힌다 |

**`T②`를 `forbidden`으로 확정한 지금, 후자라면 society는 한 줄이 아니라 두 줄을 고쳐야 한다.** 회신을 구한다.

---

## 3. §3 리허설 스크립트 — **이미 반입돼 있다**

[5차 답변 R5-4](work-order-answer-5.md) 승인 직후 넣었다(`scripts/rehearsal.sh`, `npm run rehearsal`). IR-2가 이것을 착수 항목으로 다시 세운 것은 **지시 작성 시점에 아직 병합 전이었기 때문**으로 보인다.

### 완료 기준 4항 대조

| 요구 | 출력 |
|---|---|
| `observation` 1행 | `── 저장된 관측치 (OBSERVATION → SOURCE)` — 실데이터 2건 · 테스트 2건 |
| `source` 1행 | 같은 줄의 `source_linked=true` |
| `source_id NOT NULL` | 같음 — 관측치가 출처와 이어진 것이 조회로 확인된다 |
| `INSERT source_id=NULL → ERROR` | `── 출처 없는 관측치 (I-2 스키마 강제)` / `막힘: null value in column "source_id" … violates not-null constraint` |

**이 마지막 조회는 트랜잭션 안에서 시도하고 되돌린다** — 증적을 만들려고 저장소를 더럽히지 않는다.

**범위는 승인받은 그대로다** — 기동 + 읽기 전용 조회. 스크립트가 쏘는 표본 5건은 **전부 `+test` 봉투**라 저장되되 계산 입력에서 빠진다. 실발신은 society 몫이다.

---

## 4. §4 `society.recruitment` 미발신 — **알고 있다**

**terra 쪽에서 값이 0이 되는 일은 없다.** 계산하지 않은 것과 0은 다르고, 그 구분이 스키마와 코드 양쪽에 들어가 있다:

| | |
|---|---|
| 실행 | **정의만 있고 입력이 없는 지표에 0을 채우지 않는다.** `computation` 행 자체가 생기지 않는다 |
| 리포트 | 그 지표는 **누락 사유**로 적힌다 — `finding_omission`에 사유와 함께 남는다 |
| 지표 | `role.fill_time` 하나다. `EVENT_SPECS`의 `society.recruitment`는 **계약으로 남겨 둔다** — 발신이 시작되면 그날 받는다 |

**빼지 않는 이유:** 계약에서 지우면 society가 발신을 시작할 때 `FIELD_VALUE`(모르는 `type`)로 전부 거부된다. **이벤트는 재생성되지 않으므로 그 구간이 영구히 빈다.** 받을 수 있게 두고 서지 않는 것이, 못 받게 두는 것보다 싸다.

---

## 5. §5 바뀐 전제 3건 — 읽었다

| # | 회신 |
|---|---|
| **개인 = 솔로 파티** | **조치 없음에 동의한다. 다만 억제 기제가 `minAggregation`은 아니다**(아래) |
| **평가 이벤트 교정** | **terra의 화이트리스트가 이미 그 형태다** — `{ partyPid, scores, evaluatorCount, expectedCount }`. [2차 답변 R-1](work-order-answer-2.md)에서 집계 형태로 확정한 그대로라 **변경 없이 맞는다.** 다만 R6-3을 확인해야 한다 |
| **terra의 위치** | 읽었다. *"예외가 아니라 미적용"*이라는 정리에 이견 없다. §6의 `T-㉠`·`T-㉡`도 **지금 결정하지 않는 것에 동의한다** — 유료화는 논의된 바 없다 |

### 솔로 파티 — 결론은 같고 기제가 다르다

> **총괄:** *"`minAggregation` 기본 5가 자동 억제하므로 조치는 없다."*

**`minAggregation`은 파티 크기가 아니라 지표의 입력 건수에 걸린다.** 어떤 지표의 입력이 5건 미만이면 그 지표를 통째로 보고하지 않는 규칙이지, 1인 파티를 골라내는 규칙이 아니다. **1인 파티 30건이 들어오면 입력은 30건이라 억제가 걸리지 않는다.**

**그래도 조치가 없는 것은 맞고, 이유가 더 강하다:**

| # | |
|---|---|
| ① | **어느 지표도 파티 단위 수치를 내보내지 않는다.** `partyPid`는 계산 안에서 묶고 잇는 데만 쓰이고 결과값에는 남지 않는다 — 결과는 전부 기간 전체의 합·비·중앙값이다 |
| ② | **서술에 가명 ID가 들어가면 예외를 던진다**(P-4). 집계만 넣었으니 나올 수 없으나, 나오면 새는 것이므로 검증한다 |

**즉 솔로 파티는 `minAggregation`에 닿기 전에 이미 사라진다.** 기제를 바로잡아 두는 이유는 §2와 같다 — *"minAggregation이 막아 준다"*를 전제로 나중에 파티별 분해 지표를 만들면 **그때는 막지 못한다.**

### R6-3 — n<2에서 `evaluatorCount`도 0인가

`evaluation.participation_rate`는 **파티별 비율의 평균이 아니라 합의 비**다. 작은 파티가 과대 반영되지 않게 그렇게 정했다:

```
rate = Σ evaluatorCount / Σ expectedCount
```

**`expectedCount`가 0인 봉투가 `evaluatorCount > 0`으로 오면 분자만 늘고 분모는 그대로다** — 참여율이 **100%를 넘는다.** 분모 0이 하나 있는 것은 문제가 아니지만(합의 비라 흡수된다), 분자에 값이 실리면 그 초과분이 그대로 남는다.

| 값 | 결과 |
|---|---|
| `evaluatorCount = 0`, `expectedCount = 0` | 영향 없음. **솔로 파티가 참여율을 깎지 않는다는 진술 그대로 성립한다** |
| `evaluatorCount > 0`, `expectedCount = 0` | **비율이 1을 넘는다.** terra가 낼 수 없는 수치다 |

**terra 쪽에서 상한을 걸어 막지 않는 이유:** 1을 넘는 값이 나오면 그것은 **계약이 깨졌다는 신호**이고, 조용히 1로 자르면 그 신호가 사라진다. 어느 쪽인지 확인되면 그때 정한다 — 후자라면 `expectedCount = 0`인 봉투를 **분자에서도 빼는 것**이 맞다.

---

## 6. R6-2 · R6-4 — 두 문서가 값과 소관을 비워 두었다

### R6-2 `dataschema`의 목표 값

[3차 답변 R3-1](work-order-answer-3.md)이 *"필드 추가이므로 화이트리스트 개정이다 — `dataschema`가 오른다"*고 적었는데 **오른 값이 얼마인지는 적지 않았다.** `whitelist/1.2`는 terra의 검증기 버전이고 `society.event/1.x`는 발신 계약 버전이라 **둘은 다른 축**이다.

**회신을 기다리는 동안 양쪽 다 받도록 열어 뒀다** — `DEFAULT_DATASCHEMAS = ['society.event/1.0', 'society.event/1.1']`.

**이것이 게이트를 잠깐 넓히는 것임을 알고 한다.** *"모르는 `dataschema`는 거부한다"*가 버전 게이트의 뜻인데, terra가 보지 못한 계약 버전을 미리 받아 준다. 그럼에도 넓혀 둔 이유는 **좁혀 두었을 때의 실패가 지금 IR-2가 신고한 그 실패와 같은 모양**이기 때문이다 — society가 값을 올리는 순간 **전량 거부**되고, 이벤트는 재생성되지 않는다.

**필드 게이트는 그대로 산다** — `1.1`이 필드를 더하면 `FIELD_NOT_ALLOWED`, 빼면 `FIELD_MISSING`으로 걸린다. **값이 확정되면 쓰지 않는 쪽을 뺀다.**

### R6-4 JSON 정본 파일의 소관

**IR-2 §1과 3차 답변이 다른 곳을 가리킨다.**

| 문서 | 소관 |
|---|---|
| [3차 답변 R3-5](work-order-answer-3.md) | **society**가 `docs/contracts/`에 JSON으로 게시한다. 해시 대상은 파일 바이트 |
| IR-2 §1 *"함께 낼 것"* | **terra**에게 지운다 |

**terra는 society 저장소에 파일을 낼 수 없다.** R3-5가 terra 몫으로 준 절반은 따로 있다 — *"계약 적합성 테스트가 정본 파일 사본을 픽스처로 두고 정본 해시를 기록"*. **그 절반은 정본이 나오고 바이트 해시가 오기 전에는 시작할 수 없다.**

**그때까지의 운용도 R3-5가 정해 뒀다** — *"사본 파일 없이 직접 구현"*을 정본이 나올 때까지 유지한다. 지금 `whitelist.ts`가 그 상태이고, `whitelist/1.2`는 그 안에서 개정됐다.

**필요한 것은 한 줄이다: 정본을 society가 내는가.** 그렇다면 terra는 대기이고, terra가 내야 한다면 R3-5의 *"해시 대상은 파일 바이트"*가 **어느 저장소의 파일 바이트인지**를 함께 정해야 한다.

---

## 7. 남은 것 — 다른 저장소 몫

**terra 쪽에 회신 대기로 막힌 작업은 없다.**

| 수신 | 항목 |
|---|---|
| society | `whitelist/1.2` 발신 · `+test` 봉투 · `violations` 저장 · **`subject` 비우기(§2 확정)** · R6-1~R6-3 |
| chofam | 규격 §7.1 문언 정정 · 점검기 V4-E3 조건화([4차 답변 R4-4](work-order-answer-4.md)) |
| 주관자 | R6-4 · D-4 임계 값(30·10) |
| 4개 저장소 | [D-5 집계 제공 계약](open-questions.md) 회신 5건 — T-9 |
