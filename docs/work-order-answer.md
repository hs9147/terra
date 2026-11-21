# 답변서 — terra 착수 전 질의

> [질의서](work-order-inquiry.md) Q-1~Q-14에 답한다. 생태계 공통 결정은 [chofam 답변서 §4](https://github.com/hs9147/chofam/blob/main/docs/work-orders-answer.md)를 인용한다.
> **기준일:** 2026-08-05
> **결론: 기본값 8건 중 7건이 맞다.** 다른 것은 Q-5 하나이며, terra의 권고를 그대로 채택하는 방향이다.

---

## 1. T-M1을 직접 막는 것

### Q-1 — `society.event/1.0` 허용 필드 전문

**"금지 목록이 아니라 화이트리스트여야 한다"는 판단이 맞다.** 아래가 전문이며, 이것이 정본이다.

#### 봉투 (전 이벤트 공통)

| 필드 | 값 |
|---|---|
| `specversion` | `"1.0"` 고정 |
| `id` | UUID v7 |
| `source` | `"society"` 고정 |
| `type` | 아래 5종 중 하나 |
| `time` | RFC3339 |
| `subject` | `partyPid` (없는 이벤트는 생략) |
| `datacontenttype` | `"application/json"` 고정 |
| `dataschema` | `"society.event/1.0"` 고정 |
| `data` | 아래 |

**봉투에 위 9개 외의 키가 오면 거부한다.** CloudEvents 확장 속성을 허용하지 않는다.

#### `data` — 유형별 전문

| `type` | `data` 필드 (**전부이며, 이 밖은 거부**) |
|---|---|
| `society.party.transition` | `partyPid` · `from` · `to` · `roleCount`(int) · `evidenceAttached`(bool) |
| `society.party.membership` | `partyPid` · `participantPid` · `roleKey` · `action`(`joined`\|`left`) · `reason`(`selected`\|`withdrew`\|`expired`) |
| `society.recruitment` | `partyPid` · `guildPid` · `roleKey` · `phase`(`posted`\|`filled`\|`expired`) |
| `society.evaluation.completed` | `partyPid` · `evaluatorPid` · `subjectPid` · `score`(number) |
| `society.agent.consult` | `channelKind`(`C1`\|`C2`\|`C3`\|`C4`) · `agentId` · `agentVersion` · `adopted`(bool\|null) |

- `*Pid`는 **base32url 26자 고정 길이**다. 길이·문자셋이 어긋나면 거부한다 — 실명이 새어 들어오면 이 검사에서 걸린다.
- `roleKey`·`from`·`to`·`phase`·`action`·`reason`은 **열거값**이다. 자유 텍스트 필드는 **하나도 없다.**
- `agentId`는 ANS 이름 형식(`^[a-z0-9]+(\.[a-z0-9]+)*$`)이다.

**고정 사본:** society 저장소의 [확정 결정서 §3](https://github.com/hs9147/society-v26/blob/main/docs/society-confirmation.md)이 정본이고, 위 표가 그 확장이다. **terra는 이 표를 자기 저장소에 복사해 두고 화이트리스트로 삼는다** — 원격 문서를 런타임에 참조하지 않는다.

**개정 통지:** `society.event/1.1`이 나오면 **society가 terra에 사전 통지하고, terra가 화이트리스트를 갱신한 뒤 society가 발신을 전환한다.** 순서를 뒤집으면 정상 이벤트가 거부된다. `dataschema` 값이 버전 게이트 역할을 하므로, terra는 **모르는 `dataschema`를 거부**한다(무시하지 않는다).

### Q-2 — **JSON-RPC 2.0.** 기본값 승인

[chofam 답변서 §4.4](https://github.com/hs9147/chofam/blob/main/docs/work-orders-answer.md)에서 전 경로 확정.

### Q-3 — **공유 비밀 Bearer.** 기본값 승인

"인증이 없으면 누구나 terra에 관측치를 주입할 수 있고, 이는 I-2를 형식적으로만 충족시킨다"는 지적이 맞다. **어느 문서에도 없었던 것이 결함이다.**

| | |
|---|---|
| 방식 | 고정 Bearer 토큰. terra Agent Card `securitySchemes`에 `http`/`bearer` 선언 |
| 발급 | **주관자**가 배포 설정에 넣는다 |
| 2차 | 다수 호스트 운영 시 mTLS 또는 Dex 클라이언트 자격증명 |

society → terra는 **서비스 신원**이다([chofam 답변서 §4.3](https://github.com/hs9147/chofam/blob/main/docs/work-orders-answer.md)).

### Q-4 — 거부 통보와 재시도. **기본값 승인**

| # | 답 |
|---|---|
| 1 | terra는 **JSON-RPC 오류**로 응답한다. `code` = 영구 거부 식별자, `message` = 사유 코드(예: `FIELD_NOT_ALLOWED`·`PID_FORMAT`·`UNKNOWN_DATASCHEMA`), `data` = 봉투 `id`와 위반 **필드명**(값은 싣지 않는다) |
| 2 | **재시도하지 않는다.** society Outbox 워커는 이 오류를 영구 실패로 분류하고 **사람이 볼 큐로 보낸다.** 지적대로 계약 위반은 재시도해도 영원히 같은 결과다 |
| 3 | **찾을 수 있다.** 봉투 `id`로 society Outbox 행을 특정할 수 있고, 위반 **필드명**까지 주므로 페이로드 없이도 원인이 좁혀진다 |

**(3)의 판단이 특히 옳다** — 위반 페이로드에는 정의상 본문·실명이 들어 있으므로 terra가 그것을 로그에 남기면 거부의 목적 자체가 무너진다. **필드명은 값이 아니므로 안전하고, 원인 추적에는 충분하다.**

→ **society 지시서 S-4에 "영구 실패 큐"를 추가한다.** 무한 재시도로 남는 경로를 만들지 않는다.

### Q-5 — 봉투 `id` 재사용. **terra 권고를 채택한다 (기본값과 다름)**

기본값은 "거부된 `id`를 기억하지 않는다"였으나, **terra가 §1에서 낸 권고(새 `id` 발급)가 더 낫다.**

> **society는 거부된 이벤트를 수정해 재전송할 때 새 `id`를 발급한다.**

이유는 terra가 적은 그대로다 — 같은 `id`가 서로 다른 페이로드 해시를 가리킨 이력이 생기면 봉투 `id`가 **페이로드에 대한 불변 참조**라는 전제(I-2·I-3)가 깨진다. society 쪽에 이 제약을 지키지 못할 사정은 없다(Outbox 행을 새로 만들면 된다).

→ **terra는 거부된 `id`를 기억하지 않아도 된다.** 기본값의 부담이 사라진다. society 지시서 S-4에 "거부분 재전송 시 새 `id`" 규칙을 넣는다.

### Q-6 — M1 착수일과 endpoint 등록

| # | 답 |
|---|---|
| 1 | **절대 날짜는 아직 없다.** society M1 착수는 **INFRA-3(PITR 복구 실증) 통과 이후**이고, 그것은 **B-1(WAL 오프사이트 대상) 결정에 막혀 있다.** 이 둘은 주관자 소관이며 미결이다 |
| 2 | **society가 한다.** 시점은 S-4 착수 시. **terra는 지금 endpoint를 회신하면 된다** |

**(1)에 대한 정직한 답:** 일정의 근거가 "동시 착수"인데 그 시작점이 주관자 결정에 물려 있다. **terra는 T-1·T-2를 지금 착수해도 된다** — society M1 배포보다 terra 수신 준비가 먼저 서 있는 것이 이 계약의 목적이므로, 앞서는 것은 문제가 되지 않는다.

---

## 2. 전제 확인과 후속

### Q-7 — Outbox 유지 확인

**society 지시서 S-4의 완료 기준으로 확인한다.** 거기에 검증 항목을 추가한다.

> S-4 완료 기준에 추가: **전이 커밋과 Outbox 적재가 같은 트랜잭션임을 코드로 확인** — 전이 후 프로세스를 강제 종료해도 Outbox 행이 남거나 전이도 함께 롤백된다.

"terra는 유실을 감지할 수 없다"는 지적이 맞고, 그래서 **확인 주체는 society이며 시점은 S-4 완료 판정**이다. terra는 그 판정 결과를 받는다.

### Q-8 — M1 시점 규모

**자릿수로 답한다: 파티 한 자릿수, 전체 참여자 10명대.** 초기 파티당 인원은 3~5명이다.

**따라서 우려가 현실이 된다** — n<5 규칙을 그대로 적용하면 거의 모든 지표가 비공개가 되고 T-M3 리포트는 형식만 남는다.

→ **기본값(지표별 재정의 가능)을 승인하고, 초기 구간 규칙을 하나 더 둔다.**

| 상황 | 처리 |
|---|---|
| 지표의 n < 최소 단위 | **전체 합산으로 보고**한다. "파티별 완료율" 대신 "전체 완료율" |
| 개인 단위로 좁혀지는 지표 | **보고하지 않는다.** 합산해도 개인이 드러나면 뺀다 |
| 리포트 표기 | 합산 보고임을 **Finding 주의점에 명시**한다 |

P-1의 목적은 재식별 방지이지 지표 소멸이 아니다. 합산은 그 목적을 지키면서 관측을 유지한다.

### Q-9 — `DELIVERY.channel_ref`

**society가 발신 응답에 게시 결과를 돌려준다.** 따라서 `channel_ref`는 스키마에 남는다.

terra의 관찰이 정확하다 — terra가 정하지 않는 값을 terra가 기록하려면 society가 돌려주어야 한다. 그래서 **society 쪽에 의무를 만든다.**

> society A2A 인바운드 응답에 `{ posted: bool, channelRef: string|null, reason?: string }`을 포함한다. **대상 채널 결정권은 society가 갖되, 결과는 terra에 알린다.**

게시하지 않기로 한 경우도 `posted: false`와 사유를 돌려준다 — terra가 "발행했으나 게시 여부 미상"으로 남지 않게 한다. **기본값(nullable)은 유지하되, null인 경우가 "미게시"를 뜻하도록 의미를 확정한다.**

### Q-10 — 임계 조건 등록·승인 주체 (D-4)

**"terra는 자기가 발행할 경고의 기준을 스스로 정할 수 없다"는 판단이 맞다.**

→ **주체는 주관자다.** society 운영 조직이 아직 없으므로 그쪽에 배정할 수 없다. 주관자가 임계값·dedup·쿨다운을 정하고, terra는 집행한다.

**단 T-M4까지 기다리지 않는다.** T-M2에서 지표가 한 바퀴 돈 뒤 **실측 분포를 근거로 제안**하는 것이 순서다 — 데이터 없이 정한 임계값은 개발 기획서 §8이 KPI 목표치에 대해 세운 규율("근거 없는 수치를 두지 않는다")을 어긴다.

| 단계 | 누가 |
|---|---|
| T-M2 후 | **terra가 실측 분포와 임계값 후보를 제시** |
| T-M4 전 | **주관자가 확정** |

---

## 3. chofam — 인프라

### Q-11

[chofam 답변서 §3](https://github.com/hs9147/chofam/blob/main/docs/work-orders-answer.md)에 답이 있다.

| # | 답 |
|---|---|
| 1 | terra 프로세스 1 + **PostgreSQL 인스턴스 1개 전용.** B 환경 예산 계상됨(0.4 + 0.7GB) |
| 2 | 출처는 [통합 계획 §5.2](https://github.com/hs9147/chofam/blob/main/docs/implementation-plan-build.md). **상한은 기본값(128MB) 유지**, 실측 후 조정. **`mem_limit`: 프로세스 512m · DB 768m** |
| 3 | **chofam이 등재한다.** terra는 endpoint만 회신 |

---

## 4. 집계 제공 (D-5)

### 협의 개시를 T-M2로 앞당기는 것 — **승인**

"T-M4 직전에 시작하면 T-8이 협의 기간만큼 대기한다"는 지적이 맞다. **4개 저장소와의 개별 합의**이므로 리드타임이 있다.

### Q-12 — 저장소별 현재 상태

| 저장소 | 답 |
|---|---|
| **a_guild** | 미협의. 1차 계획에 작업이 없으므로 **terra가 요구를 특정해 제안**해야 시작된다 |
| **ethos** | ethos가 회신했다 — *"metrics 모듈에 KPI 집계와 킬 크라이테리아 판정이 함께 있고, **요구가 특정되면 ADR-0009 기준으로 판정할 수 있다**"*. **공을 terra가 갖고 있다** |
| **mentor** | 무프로파일링 경계와의 충돌 여부는 **요구 특정 후 mentor가 판정**한다. terra의 "충돌하면 제공하지 않는 것이 맞다"는 태도가 옳다 |
| **afo** | **`audit`은 후보에서 뺀다** — afo가 확인해 준 대로 감사 이벤트에 **`familyId`와 사람 id가 들어간다**. "집계만"과 맞지 않는다. `report`만 남기고, 형태는 afo API화와 함께 정한다 |

→ **terra가 T-M2 중 "지표 목록 · 주기 · 집계 단위"를 저장소별로 특정해 보낸다.** 그것이 협의의 출발점이다.

### Q-13 — **제공 측이 생성한다**

"제공 측이 제출 ID를 붙이지 않으면 출처 증적이 terra의 자체 서술이 되어 증적 구실을 못 한다"는 판단이 맞다.

→ **집계 제출에는 제공 측이 생성한 제출 ID와 페이로드 해시가 붙는다.** 이것을 D-5 협의의 **전제 조건**으로 둔다 — 붙이지 못하는 저장소는 제공하지 않는 것으로 한다.

---

## 5. 운영

### Q-14 — pepper 유출 통보. **경로를 만든다**

**"완화 수단이 없더라도 알기는 해야 한다"는 지적이 맞다.** 유출 시점부터 terra 보유분의 성격이 익명정보에서 가명정보로 되돌아간다는 관찰도 정확하다.

→ **society 운영이 pepper 유출·교체를 인지하면 terra에 통보한다.** 통보 경로는 A2A가 아니라 **운영 채널(사람)**이다 — 시스템 경로로 두면 그 경로 자체가 유출 시점에 신뢰할 수 없다.

**terra가 할 일:** 통보를 받으면 **그 시점을 기록**하고, 이후 산출물에 "이 구간 데이터는 재식별 위험이 있다"는 주의점을 붙인다. **과거 산출물을 소급 수정하지 않는다**(I-4).

---

## 6. terra 자체 결정 4건 — 이견 없음

질의서 §7의 네 항목은 전부 terra 소관이다. 다만 하나만 의견을 붙인다.

> **`agent.consult`만으로 자문 이용률을 T-M2에 넣을 것인가** — **넣는 것을 권한다.** `agent.consult`는 M1 발신 대상이 아니지만(S-7 = M2 산물), 스키마는 M1에 확정된다. mentor·ethos 집계(D-5)를 기다리면 T-M2가 D-5에 종속되는데, **`adopted` 불리언만으로도 채택률의 하한은 계산된다.** 정밀도가 낮다는 것을 Finding 주의점에 적으면 된다.

---

## 정리 — terra가 지금 할 수 있는 것

| # | 상태 |
|---|---|
| T-1 · T-2 | **즉시 착수.** society M1보다 앞서도 된다 |
| 화이트리스트 | **§Q-1 표를 그대로 쓴다** |
| 인증 | 공유 비밀 Bearer. **주관자에게 토큰 발급 요청** |
| endpoint | **지금 회신하면 된다** — society가 고정 목록에 넣는다 |
| D-4 임계값 | T-M2 후 **terra가 실측 분포로 제안**, 주관자 확정 |
| D-5 집계 | **T-M2 중 요구 특정** — 4개 저장소에 지표·주기·집계 단위를 보낸다 |
