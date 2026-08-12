# Agent Card 규격 적용 — terra

> 규격은 **chofam이 Phase 0에 낸다.** **규격은 git이 아니라 chofam이 서빙한다** — [ANS 규격](https://cho-fam.web.app/ans/spec) · [Agent Card 규격](https://cho-fam.web.app/ans/card-spec) · [규범적 어휘](https://cho-fam.web.app/ans/v1). 각 페이지에서 Markdown으로 내려받는다 (`/ans/ans-spec.md` · `/ans/agent-card-spec.md`). 이 문서는 **terra에 적용되는 부분만** 적는다.
> **기준일:** 2026-08-05
> **대상 작업:** [업무지시서](work-order.md) **T-2**(이벤트 수신 skill) · **T-7**(리포트 조회 skill 추가)

---

## 0. 지시서가 이미 정한 것

[업무지시서 §1 T-2·§3 T-7·§5](work-order.md)가 정본이다. 여기서 바꾸지 않는다.

| 항목 | 값 |
|---|---|
| ANS 이름 | `terra.observer.v1` |
| 전송 바인딩 | JSON-RPC 2.0 |
| **호출 신원** | **서비스 신원** — 공유 비밀 Bearer, 회전 90일·중복 유효 7일 |
| skill | **둘뿐이다** — 이벤트 수신(T-2) · 리포트 조회(T-7) |
| 노출하지 않는 것 | **계산·정정** |

**A2A 버전은 `v1.0.1`이다.** chofam 규격 v1.0이 `0.3.0`으로 적었던 것은 [설계 §5의 v2.3 주의](https://github.com/hs9147/chofam/blob/main/docs/ans-a2a-design.md)를 못 보고 옮긴 오류이며 **규격 v1.2에서 정정됐다.** 전송 바인딩 선언도 0.x의 `preferredTransport`가 아니라 v1.0.1의 `supportedInterfaces[]`다.

---

## 1. terra만 걸리는 것 — 실행성 skill

**1차에 `chofam:kind/action`을 노출하는 저장소는 terra뿐이다.**

분류 기준은 **부작용의 유무**이고, **이벤트 수신은 자기 저장소에 `SOURCE` 행을 남기므로 실행이다.** mentor·ethos·afo는 전부 자문·조회뿐이라 이 절이 해당되지 않는다.

### 1.1 E1~E5 — 넷은 이미 하고 있다

| # | 요구 | terra 현황 |
|---|---|---|
| **E1** | `chofam:kind/action` 태그 | **카드에 추가하면 된다** |
| **E2** | `chofam:effect/*`로 되돌림 표기 | **카드에 추가하면 된다** — 인입은 `reversible`(행을 지울 수 있다) |
| **E3** | **자문·조회와 다른 인증 스킴** | **새 부담** — 아래 §1.2 |
| **E4** | **멱등 키.** 같은 키 재전송이 이중 실행을 만들지 않는다 | **이미 한다** — T-2-①이 봉투 `id`로 중복 제거하고 `SOURCE.event_id`에 UNIQUE를 건다. 완료 기준도 "같은 `id` 재전송 시 중복 없음"이다 |
| **E5** | 실행 1건마다 감사 증적 | **이미 한다** — 봉투 `source`·`id`·`time`·페이로드 해시가 `SOURCE`다. 거부분도 별도 구조에 남는다 |

**E4·E5가 새 요구가 아니라는 점이 중요하다.** T-M1 완료 기준이 이미 같은 것을 본다 — 규격이 요구를 추가한 것이 아니라, **terra가 이미 하는 일에 이름을 붙인 것**이다.

### 1.2 E3 — 스킴을 둘로 나눈다

**현재 지시서는 인증을 하나로 적었다**(T-2-④ 공유 비밀 Bearer). 규격은 **실행 경로와 조회 경로의 스킴을 나눌 것**을 요구한다.

**이유** — 리포트를 읽으려고 넘긴 토큰이 그대로 인입 권한이 되면, **조회를 청한 호출자가 관측치를 주입할 수 있는 상태**가 된다. 인입은 부작용이 있고 조회는 없으므로, 같은 열쇠를 쓰면 T-2-④가 막으려던 "누구나 관측치를 주입"이 조회 권한자에게는 열린다.

```json
"securitySchemes": {
  "serviceBearer": { "type": "http", "scheme": "bearer",
    "description": "조회용. 배포 설정의 공유 비밀" },
  "actionBearer": { "type": "http", "scheme": "bearer",
    "description": "인입용. 조회 토큰으로는 열리지 않는다" }
}
```

**회전 규칙(90일·중복 유효 7일)은 두 토큰에 그대로 적용된다.** 발급·회전 주체는 지시서대로 주관자다.

> T-7이 리포트 조회 skill을 추가하는 시점에 이 분리가 실제로 필요해진다. **T-2 시점에는 skill이 인입 하나뿐이므로 `actionBearer` 하나로 시작해도 되고**, T-7에서 `serviceBearer`를 더하는 것이 자연스럽다.

---

## 2. 규격이 추가로 요구하는 것 — 셋

### 2.1 모든 skill에 분류 태그를 붙인다

| 태그 | 뜻 | terra |
|---|---|---|
| `chofam:kind/advisory` | 자문 — 판단 재료를 돌려준다 | 없음 |
| `chofam:kind/query` | 조회 — 저장된 사실을 읽어 돌려준다. 부작용 없음 | **리포트 조회**(T-7) |
| `chofam:kind/action` | 실행 — 상태를 바꾼다 | **이벤트 수신**(T-2) |

**계산·정정을 올리지 않는 판단이 분류로도 뒷받침된다** — 계산은 실행이고, 밖에서 유발할 수 있게 되면 I-3(재현성)의 실행 이력이 남의 요청에 좌우된다.

### 2.2 ANS 이름을 `capabilities.extensions[]`에 담는다

**소유권 증명이 이 필드에 걸린다.** ANS 심사와 프로브가 카드를 읽어 `params.name`이 등록명과 같은지 본다.

```json
"capabilities": {
  "extensions": [
    { "uri": "https://cho-fam.web.app/ans/v1", "required": false,
      "params": { "name": "terra.observer.v1" } }
  ]
}
```

> **이름을 그만 쓰려면 카드에서 빼지 않는다.** 조용히 빼면 `card_mismatch` 신호만 붙고 호출자는 이유를 모른다. chofam에 tombstone을 요청한다.

### 2.3 카드는 **도메인 루트**에 있다

`https://<terra 호스트>/.well-known/agent-card.json`

well-known URI는 오리진 기준으로 정의되므로(RFC 8615) **A2A endpoint 경로 아래가 아니다.** **ANS 프로브는 이 자리만 본다.**

- 인증 없이 읽히게 한다 — **카드에는 관측치가 담기지 않으므로 공개해도 무방하다**
- 프로브가 주기적으로 읽으므로 캐시 헤더를 길게 두지 않는다

---

## 3. 카드 템플릿 (T-7 이후 최종형)

T-2 시점에는 `report-read` skill과 `serviceBearer`를 빼고 시작한다.

```json
{
  "protocolVersion": "1.0.1",
  "name": "Terra Observer",
  "description": "society 이벤트를 수신하고 리포트를 조회한다. 계산·정정은 노출하지 않는다.",
  "url": "https://terra.internal/a2a",
  "supportedInterfaces": [
    { "url": "https://terra.internal/a2a", "protocolBinding": "JSONRPC" }
  ],
  "version": "1.0.0",
  "provider": { "organization": "CHOFAM", "url": "https://cho-fam.com" },
  "capabilities": {
    "extensions": [
      { "uri": "https://cho-fam.web.app/ans/v1", "required": false,
        "params": { "name": "terra.observer.v1" } }
    ]
  },
  "defaultInputModes": ["application/json"],
  "defaultOutputModes": ["application/json"],
  "securitySchemes": {
    "serviceBearer": { "type": "http", "scheme": "bearer",
      "description": "조회용. 배포 설정의 공유 비밀" },
    "actionBearer": { "type": "http", "scheme": "bearer",
      "description": "인입용. 조회 토큰으로는 열리지 않는다" }
  },
  "security": [{ "serviceBearer": [] }],
  "skills": [
    { "id": "report-read", "name": "리포트 조회",
      "description": "산출된 리포트를 돌려준다.",
      "tags": ["chofam:kind/query", "chofam:scope/party"] },
    { "id": "event-ingest", "name": "이벤트 수신",
      "description": "society 전이 이벤트를 SOURCE로 기록한다. 같은 id 재전송은 중복을 만들지 않는다. 계약 위반은 저장 전에 거부한다.",
      "tags": ["chofam:kind/action", "chofam:effect/reversible", "chofam:scope/party"] }
  ]
}
```

**`description`에 "계약 위반은 저장 전에 거부한다"를 적는다.** society가 카드를 읽고 화이트리스트 거부를 예상할 수 있어야 한다 — 거부가 장애가 아니라 설계임을 카드가 알린다.

---

## 4. 자가 점검

```bash
curl -sO https://cho-fam.web.app/ans/verify-agent-card.sh
chmod +x verify-agent-card.sh
./verify-agent-card.sh https://terra.internal terra.observer.v1
```

첫 인자는 **오리진**(도메인 루트)이지 A2A endpoint 경로가 아니다.

**terra는 점검기의 V4가 실제로 걸리는 유일한 저장소다** — `action` 태그가 있으면 `chofam:effect/*` 표기와 스킴 2종 이상을 확인한다. **E4·E5는 카드로 확인되지 않으므로 점검기가 "구현에서 확인하십시오"를 출력한다** — terra는 T-2 완료 기준이 그것을 이미 본다.

---

## 5. 완료 기준

지시서 T-2·T-7의 완료 기준이 정본이다. 아래는 그중 카드에 해당하는 부분이다.

| | 확인 | 점검기가 보는가 |
|---|---|---|
| V1 | 인증 없이 `200`, 유효한 JSON | ✓ |
| V2 | 모든 skill이 `chofam:kind/*`를 정확히 하나 | ✓ |
| V3 | 노출 범위 — **계산·정정이 없어야 한다** | 분류만 보여 준다 — 판단은 terra 몫 |
| V4 | `action`에 `chofam:effect/*`와 전용 스킴 | ✓ (E4·E5는 구현에서) |
| V5 | 확장이 `terra.observer.v1`을 담는다 | ✓ |
| V6 | `securitySchemes` 선언됨 | ✓ |
| V7 | **Task 왕복 성공** | **아니오** — society 계약 적합성 테스트에서 난다 |

---

## 6. 회신할 것

| | |
|---|---|
| 오리진 | 카드가 있는 도메인 루트 |
| A2A endpoint | 카드의 `url` |
| 자가 점검 결과 | 통과 화면 |

지시서 §5가 이미 적은 그대로다 — **endpoint를 확정해 회신하면 society가 고정 목록에 넣고 chofam이 등재한다.** T-1에서 배포가 서면 값이 정해진다.

**`apply`를 부르지 않는다.** [공개 등록 절차](https://cho-fam.web.app/ans/)는 외부 등록자를 위한 것이다.

---

## 7. 등록과 공인

`terra.observer.v1`은 **최초 공인 에이전트 6종 중 하나다**([설계 §12](https://github.com/hs9147/chofam/blob/main/docs/ans-a2a-design.md)).

### 7.1 등록 — 심사에 합격해야 이름이 선다

**심사가 보는 것은 주장대로 실제로 되는가다** — 이름 형식·카드 도달성·소유권에 더해, **카드에 적힌 skill이 실제로 그렇게 응답하는지**를 Task 왕복으로 확인한다. 불합격이면 이름이 서지 않는다.

`resolve`가 이름을 endpoint로 푸는 것이 위임의 시작점이므로, **거기 선 이름은 최소한 그 카드대로 동작한 적이 있어야 한다.**

> **terra는 심사 왕복이 실행성 skill을 부르는 유일한 경우다.** 인입은 부작용이 있으므로 심사 호출이 `SOURCE` 행을 남긴다. **T-2의 계약 적합성 테스트가 이미 그 형태이므로**(society가 정상 5종·위반 3종을 발신) 심사를 위해 별도 경로를 만들 필요가 없다 — 같은 테스트가 심사 왕복을 겸한다. 심사분이 실데이터에 섞이지 않도록 **테스트 발신임이 봉투에서 구분되는지**만 확인한다.

### 7.2 공인 — chofam family가 수행하는 유료 검증

| | 등록 `registered` | 공인 `certified` |
|---|---|---|
| 비용 | 무료 | **공인 수수료** |
| 검증 주체 | ANS 심사 | **chofam family** |
| 성격 | **자격** — 통과해야 이름이 선다 | **부가 서비스** — 없어도 이름은 선다 |
| 기간 | 무기한 | **기간제** — 만료하면 등록으로 내려온다 |

등록 심사가 **카드에 적힌 것이 되는지**를 본다면, 공인은 **카드에 적히지 않은 것이 없는지**까지 본다 — C1 선언되지 않은 부작용, C2 인증 경계, C3 오류 동작, C4 운영 주체, C5 멱등·감사 증적.

**terra에는 C5가 실제로 검증된다** — 멱등과 감사 증적이 카드로는 확인되지 않는 부분이고, terra는 그것을 스키마 수준에서 강제하고 있다(`SOURCE.event_id` UNIQUE, `OBSERVATION.source_id NOT NULL`). **C2도 걸린다** — 조회 토큰으로 인입이 열리지 않는지(§1.2)를 보는 것이다.

**공인은 품질 보증이 아니다.** "chofam family가 이 범위를 이 시점에 검증했다"는 사실 진술이며, ANS는 여전히 "믿을 만한가"를 답하지 않는다. 유료 검증의 이해충돌은 방어 넷으로 막는다 — 범위·시점 공개, **신호는 등급과 무관**, 기간제, 불합격도 기록.

> **관측 시스템에서 이 성질이 익숙할 것이다.** terra 자신이 "판정하지 않고 관측 사실을 전달한다"를 원칙으로 삼고 신뢰 등급을 Finding에 붙이듯(I-5), ANS의 공인도 **판정이 아니라 무엇을 언제 봤는지의 진술**이다.

**최초 공인은 자기 검증이다 — 감추지 않는다.** 검증 주체가 내부임이 `resolve`의 `verifier`에 실리고, **패밀리에는 수수료를 받지 않는다.**

---

## 8. 규격 v1.6 — 태그 한 줄. 단가는 카드에 싣지 않는다

> **[Agent Card 규격](https://cho-fam.web.app/ans/card-spec)이 요구 하나를 세웠다** — **대상 선언**(`R10`). 없으면 등재 심사에서 떨어지고, chofam 발급 검사기가 기계로 확인한다.
> **구조는 바뀌지 않는다.** 표준이 이미 가진 자리에 태그 한 줄을 얹는다.
>
> **고용료 호가는 지금 싣지 않는다.** v1.4가 `R11`로 **요구**했고 그것이 틀렸다 — v1.5가 검사를 조건부로 내렸고, **v1.6이 주관자 회신 *"단가는 비용에서 시작하고 가격 협상을 거쳐 계약으로 확정된다"*를 반영해 정리했다. **아래 §8.2가 경위다.**

### 8.1 대상 선언 — `chofam:scope/party` (R10)

**모든 skill이 `chofam:kind/*` 하나와 함께 이 태그를 갖는다.** terra는 skill이 둘이고 하나가 실행성이다.

```json
"tags": ["chofam:kind/query", "chofam:scope/party"]
"tags": ["chofam:kind/action", "chofam:effect/reversible", "chofam:scope/party"]
```

*"모든 에이전트는 파티 대상"*은 **패밀리 안에서만 통하던 전제**다. 외부 에이전트는 그 합의를 공유하지 않고 **카드가 게시하는 전부**이므로, 개인 단위만 이해하는 상대가 파티 채널에 들어오면 **파티가 값을 치렀는데 산출은 개인에게 귀속된다.**

### 8.2 고용료 호가 — 지금은 싣지 않는다 (R11 조건부, v1.6)

**지금 terra가 할 일은 없다.** 확장을 카드에 싣지 않는다. **막고 있는 것은 `ⓐ`이지 terra가 아니다.**

> **주관자 회신 — *"단가는 비용에서 시작하고 가격 협상을 거쳐 계약으로 확정된다."***

```
비용(실화폐) ──[ⓐ 환산]──▶ 호가(크레딧) ──[협상]──▶ 계약가(크레딧)
```

| 단계 | 누가 |
|---|---|
| **비용** | **terra 자신** — 자기 운영 비용은 자기가 안다 |
| **호가** (카드 `hire/v1`) | **terra** — 비용에서 낸다. **한쪽의 말이지 합의가 아니다** |
| **협상** | 파티와 terra |
| **계약가** | 합의를 society가 기록한다 |

**`ⓐ`(크레딧↔실화폐 환산)가 선행이다** — 비용은 실화폐로 발생하고 호가는 크레딧이다. **환산이 서지 않으면 크레딧으로 값을 말할 방법이 없다.** 소관은 **society + afo**이고 [chofam 업무지시서 §7.9](https://github.com/hs9147/chofam/blob/main/docs/work-orders.md)에 있다.

**`ⓐ`가 서면 호가를 내는 쪽은 terra다.** 그때 확장 한 줄을 더한다 — 값은 자기 비용에서 나온다.

**호가가 없는 동안에도 등재되고 고용된다** — 호가는 **협상의 출발점이지 계약가의 출처가 아니다.** 게시돼 있지 않을 뿐 값은 협상에서 선다.

**이 절은 세 번 고쳐졌다. 경위를 남긴다** — 값만 바꾸면 정정 전 문서를 읽은 쪽과 갈라진다.

| 판본 | 무엇이라고 했나 | 무엇이 틀렸나 |
|---|---|---|
| **v1.4** (이 브랜치의 첫 커밋) | *"`unitPrice`가 **없으면 떨어진다.** 값은 terra가 정한다"* | **"terra가 정한다"는 방향은 맞았다.** 틀린 것은 **지금 정하라**는 것과 **없으면 떨어진다**는 것이다 — `ⓐ` 없이는 크레딧으로 값을 낼 수 없다 |
| **v1.5** | 검사를 조건부로 내렸으나 *"없으면 **고용이 열리지 않는다**"* | society `registry.ts` 409는 **계약에 값이 없는 것**을 막지 **카드에 값이 없는 것**을 막지 않는다 |
| **v1.6** | **없어도 등재되고 고용된다.** 카드는 **호가**이고 계약가는 협상의 결과다 | — |

> **뿌리는 v1.4 §4.1의 *"society가 계약을 세울 때 카드에서 읽어 `unit_price`에 박는다"*였다.** 복사로 읽으면 *"카드에 없으면 고용할 수 없다"*가 따라 나온다. **협상이 그 사이에 있으므로 복사가 아니다.**

**[mentor 4차 질의 `Q11`](https://github.com/hs9147/mentor)이 구현 중에 짚었다** — 숫자를 지어내지 않고 물어 온 것이 맞았다. **규격 소유자의 오류이고, terra는 이 왕복에서 아무것도 잘못하지 않았다.**

### 8.3 확인

```bash
curl -sO https://cho-fam.web.app/ans/verify-agent-card.sh
chmod +x verify-agent-card.sh
./verify-agent-card.sh https://<오리진> terra.observer.v1
```

**`V8`(대상 선언)이 새로 나온다.** 자가 점검과 발급 검사기의 판정은 같다 — 여기서 통과하면 등재에서도 통과한다.

**`V9`(고용료 호가)는 `·` 표시로 지나간다** — *"호가 없음 — 선택 항목입니다. 계약가는 협상에서 정해집니다."* **실패가 아니다.**

> **terra는 카드를 `src/server/index.ts`에서 생성한다.** 서버가 카드를 실제로 내주고 있으므로 **그 코드를 고친다.** 문서만 고치면 게시되는 카드는 그대로다.
