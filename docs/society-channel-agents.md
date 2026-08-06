# society 채널의 에이전트 참여 — terra에 걸리는 것

> **society 구성이 확정됐다** — 사람과 에이전트가 함께 있는 메신저 앱이고, 화면은 society(사람+에이전트) · guild(파티+등록·공인 에이전트, 파티 간 대화) · ethos · afo · mentor · terra 6개 메뉴다.
> **에이전트가 호출 대상에서 방의 참여자로 바뀌었다.** terra에는 **관측 경계가 파티를 넘는 문제**와 **메뉴가 대화가 아니라는 사실**이 걸린다.
> **기준일:** 2026-08-06
> **전문:** [chofam ANS·A2A 설계 §13](https://github.com/hs9147/chofam/blob/main/docs/ans-a2a-design.md)

---

## 0. 카드 작업과 조화 역할은 바뀌지 않는다

[`agent-card.md`](agent-card.md)와 [`ans-harmony-role.md`](ans-harmony-role.md)는 그대로 유효하다. **Agent Card 규격은 v1.2로 올랐지만 규격 자체는 바뀌지 않았고**, v1.1로 만든 카드는 다시 할 일이 없다. `society → terra`가 **서비스 신원**인 것도 그대로다 — 사용자 개념이 없는 관측 경로라 다자 방 문제(D-17)가 걸리지 않는다.

---

## 1. terra 메뉴는 대화가 아니다

**메뉴 여섯이 균질하지 않다.**

| 메뉴 | 성격 |
|---|---|
| society · guild | 대화 |
| ethos · afo · mentor | 대화 (자문 세션) |
| **terra** | **조회** |

[설계 §11.5](https://github.com/hs9147/chofam/blob/main/docs/ans-a2a-design.md)가 terra의 A2A 표면을 **"이벤트 수신 · 리포트 조회"**로 한정하고 **계산·정정은 노출하지 않는다**로 정했다. 그 배치는 그대로 맞다.

→ **terra 메뉴는 누가 열어도 같은 화면이다.** 생태계 관측은 개인의 것이 아니므로 `serviceBearer`가 맞고, "내 대화 기록"이 없는 것이 정상이다. **UI 계약(slime)에 이 차이가 전달돼야 한다** — 다른 다섯 메뉴와 같은 모양으로 그리면 사용자가 개인 세션으로 오해한다.

이것은 terra가 결정할 일은 아니나, **terra 표면의 성질에서 나오는 요구**이므로 여기 적어 둔다.

---

## 2. 파티 간 채널에서 관측 경계가 넘어간다

**파티는 terra에게도 의미를 갖는 단위다** — `society.party.transition` · `society.party.membership`이 terra가 SOURCE로 받는 이벤트이고, `terra I-2`가 발행 저장소·이벤트 ID·페이로드 해시 없는 관측치를 저장하지 않는다.

**확정 구성에서 두 가지가 파티 경계를 넘는다.**

| # | 무엇이 넘는가 |
|---|---|
| ① | **파티 간 대화**(C2, society M3) — A 파티와 B 파티가 같은 채널에서 말한다 |
| ② | **파티에 붙은 에이전트** — A 파티의 에이전트가 B 파티의 발화를 본다 |

②가 [설계 §13.5·§13.7](https://github.com/hs9147/chofam/blob/main/docs/ans-a2a-design.md)의 D-16이며 **society가 mentor와 정한다.** terra가 정할 것은 아니나 **관측치의 귀속에 직접 걸린다.**

### 2.1 terra가 확인할 것

- **파티 간 채널의 전이 이벤트를 어느 파티에 귀속시키는가** — 양쪽 다인지, 발행한 쪽인지. `terra I-5`가 Finding에 **원인 귀속**을 요구하므로 여기가 모호하면 원인이 붙지 않는다
- **에이전트 참여를 `society.party.membership`으로 볼 것인가** — 파티의 구성원이 사람만이 아니게 된다. 이벤트 스키마에 에이전트 참여자가 들어오는지 확인이 필요하다

**둘 다 society와 이벤트 계약을 확정할 때 함께 본다**(CloudEvents 공통 봉투 — [공통 인프라 검토](https://github.com/hs9147/chofam/blob/main/docs/common-infrastructure-review.md)).

---

## 3. 파티 에이전트가 생태계 지표의 대상이 된다

[`ans-harmony-role.md`](ans-harmony-role.md)에 이어진다. **등록·공인 에이전트가 파티에 참여하기 시작하면 terra가 볼 것이 늘어난다.**

| 지표 후보 | 왜 terra인가 |
|---|---|
| 파티당 에이전트 수의 분포 | 소수 에이전트가 다수 파티에 붙는 집중이 생기는지 |
| 에이전트 참여 파티와 미참여 파티의 완료율 차이 | 참여가 파티에 실제로 도움이 되는지 |
| 공인 에이전트와 등록 에이전트의 채택 격차 | **G6**([설계 §12.13](https://github.com/hs9147/chofam/blob/main/docs/ans-a2a-design.md)) — chofam의 발급·결정 결과가 수치에 나타난다 |

**셋째가 G6 그대로다.** chofam이 공인을 팔면서 공인만 파티에 들이도록 하면 그 편향이 채택 격차로 나타난다. **terra는 지표를 꺼내고 판정하지 않는다** — 수치가 남는 것 자체가 방어다.

**단, D-18(파티 추가 자격)이 정해지기 전에는 셋째가 측정되지 않는다.** 등록만으로 들어올 수 없으면 격차 자체가 생기지 않는다.

---

## 4. 요약

| # | 항목 | 소관 | 시점 |
|---|---|---|---|
| — | terra 메뉴가 조회임을 UI 계약에 전달 | society · slime | society M1 |
| — | 파티 간 채널 전이 이벤트의 귀속 | **terra + society** | 이벤트 계약 확정 시 |
| — | `society.party.membership`에 에이전트 참여자가 들어오는가 | **terra + society** | 〃 |
| — | 파티 에이전트 관련 생태계 지표 3종 | terra (`ans-harmony-role.md`) | D-18 확정 후 |

**카드 작업은 영향받지 않는다** — `agent-card.md` 그대로 진행하면 된다.
