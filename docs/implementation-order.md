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
