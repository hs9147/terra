# 배포 절차 — `INFRA-14`

> **근거:** [IR-8 업무지시](work-order.md#ir-8-업무지시--2026-08-20) · chofam 배포 가이드 `INFRA-14`
> **기준일:** 2026-08-19
> **범위:** **빈 볼륨에서 검증까지.** 이 문서 밖의 명령이 필요하면 그것은 이 문서의 결함이다.

---

## 0. 무엇을 세우는가

단일 프로세스 + **PostgreSQL 전용 인스턴스 1개**. 애플리케이션은 무상태이므로 **상태는 데이터베이스에만 있다**(되돌리기는 [백업·복구 절차](backup.md)).

| | |
|---|---|
| 필요한 것 | Docker · Docker Compose |
| 여는 것 | **HTTP 하나** — `PORT`(기본 8080) |
| 노출되는 경로 | `GET /.well-known/agent-card.json` · `POST /a2a` **둘뿐이다** |

> **`/health`는 없다.** liveness는 카드 엔드포인트로 본다 — 그 경로가 200이면 프로세스가 살아 있고 카드도 서 있다. 헬스 경로를 따로 두면 *"프로세스는 살았는데 카드가 안 선"* 상태를 통과시킨다.

---

## 1. 환경 변수 — **비어 있으면 무엇이 깨지는가**

`.env`를 `docker-compose.yml` 옆에 둔다.

```bash
POSTGRES_PASSWORD=<긴 무작위 문자열>
TERRA_INGEST_TOKENS=<society와 나눈 공유 비밀>
TERRA_ORIGIN=https://<바깥에서 닿는 호스트>
```

| 변수 | 필수 | **비어 있으면** | **틀리면** |
|---|---|---|---|
| `POSTGRES_PASSWORD` | ✅ | **기동하지 않는다** — compose가 `${...:?...}`로 거부한다 | — |
| `TERRA_INGEST_TOKENS` | ✅ | **기동하지 않는다** — 같은 가드 | **society 발신이 전부 `-32002 UNAUTHENTICATED`로 떨어진다.** 토큰 미설정은 개방이 아니라 **차단**이다(`auth.ts`) — 조용히 열리는 경로가 없다 |
| **`TERRA_ORIGIN`** | ✅ | **기동하지 않는다** — 가드를 새로 걸었다(아래 참조) | **가장 위험한 값이다.** 카드가 그 주소를 광고하므로 **바깥에서 닿지 않으면 ANS 프로브가 `endpoint_unreachable`을 붙인다.** 기동은 정상이고 로그도 깨끗하다 — **§3의 확인으로만 잡힌다** |
| `PORT` | — | `8080` | 컨테이너 안 포트다. 바깥 포트는 compose의 `ports:`가 정한다 — **둘을 함께 바꾼다** |
| `TERRA_KNOWN_DATASCHEMAS` | — | `society.event/1.0` | **정상 봉투가 전량 `UNKNOWN_DATASCHEMA`로 거부된다.** 버전 게이트이므로 society가 계약 버전을 올릴 때만 손댄다 |
| `DATABASE_URL` | — | compose가 조립한다. 직접 띄울 때만 필요하고, 없으면 마이그레이션이 *"DATABASE_URL이 없다"*로 멈춘다 | 연결 실패로 기동이 멈춘다 |

### `TERRA_ORIGIN`에 기본값을 두지 않는 이유

**`INFRA-11` 리허설에서 terra 카드가 `http://localhost:...`을 광고하고 있었다.** 값이 없어서가 아니라 **기본값이 있어서** 조용히 그렇게 됐다.

> `${...:?...}` 가드는 **비어 있음을 잡지 틀림을 잡지 못한다.** 그래서 둘로 나눈다 — **비어 있음은 compose가**, **틀림은 §3의 확인이** 잡는다. 어느 쪽도 로그만 보고는 알 수 없다.

`TERRA_ORIGIN`은 **오리진이지 A2A endpoint가 아니다.** 카드는 well-known URI라 오리진 기준으로 자리가 정해지고(RFC 8615), endpoint는 그 아래 `/a2a`다. **`.../a2a`를 넣으면 카드가 `.../a2a/a2a`를 광고한다.**

### `TERRA_INGEST_TOKENS` 회전 규약

**쉼표로 여럿을 받는다. 회전 90일, 교체 시 7일 중첩.**

```bash
# 교체 7일 전 — 새 토큰을 뒤에 붙인다. 둘 다 유효하다
TERRA_INGEST_TOKENS=<옛 토큰>,<새 토큰>
# 7일 뒤 — 옛 토큰을 뺀다
TERRA_INGEST_TOKENS=<새 토큰>
```

**중첩 구간을 두는 이유:** 두 저장소가 동시에 값을 바꿀 수 없다. 겹치는 구간이 없으면 그 사이의 발신이 전부 거부되고, **이벤트는 재생성되지 않는다.**

---

## 2. 기동

```bash
docker compose up -d
docker compose logs -f app        # 'terra ingest listening on 8080'이 뜨면 선 것이다
```

**기동은 `migrate → registry:sync → start` 순으로 컨테이너 안에서 자동으로 돈다.** 둘 다 여러 번 돌아도 안전하다 — 스키마는 적용된 것을 건너뛰고, 지표는 정의가 같으면 새 버전을 만들지 않는다.

DB가 `healthy`가 될 때까지 app이 기다리므로 **순서를 사람이 맞출 필요가 없다.**

---

## 3. 검증 — **여기까지 와야 배포가 끝난 것이다**

아래 `$ORIGIN`은 `.env`의 `TERRA_ORIGIN`과 **같은 값**이다. **바깥에서** 실행한다 — 컨테이너 안이나 같은 호스트에서만 확인하면 `TERRA_ORIGIN`이 틀린 것을 잡지 못한다.

```bash
ORIGIN=https://<바깥에서 닿는 호스트>
TOKEN=<TERRA_INGEST_TOKENS의 값 하나>
```

### ① 카드가 오리진 루트에 선다

```bash
curl -s "$ORIGIN/.well-known/agent-card.json" | head -20
```

| 확인 | 값 |
|---|---|
| 상태 | `200` — **인증 없이 읽힌다** |
| `url` | **`$ORIGIN/a2a`** — 여기에 `localhost`가 보이면 `TERRA_ORIGIN`이 틀린 것이다 |
| `protocolVersion` | `1.0.1` |
| `capabilities.extensions[0].params.name` | `terra.observer.v1` |

```bash
# 카드는 오리진 루트에만 있다 — A2A 경로 아래에는 없다(RFC 8615)
curl -s -o /dev/null -w '%{http_code}\n' "$ORIGIN/a2a/.well-known/agent-card.json"   # 404
```

### ② `E4` 멱등 — 같은 `id` 재전송이 중복을 만들지 않는다

> **봉투의 `dataschema`가 `+test`다.** 검증 발신은 실데이터와 섞이면 안 된다 — terra는 소급 삭제를 하지 않으므로 **받은 뒤 정리하는 방식이 존재하지 않는다.** `+test`는 저장되되 계산 입력에서 빠진다.

```bash
SEND='{"jsonrpc":"2.0","id":1,"method":"message/send","params":{"message":{"role":"user","messageId":"m","parts":[{"kind":"data","data":{
  "specversion":"1.0",
  "id":"0192a1b2-c3d4-7e5f-8a9b-00000000e001",
  "source":"society",
  "type":"society.party.transition",
  "time":"2026-08-19T09:00:00Z",
  "subject":"PARTYAAAA234567BCDEFGHJKLM",
  "datacontenttype":"application/json",
  "dataschema":"society.event/1.0+test",
  "data":{"partyPid":"PARTYAAAA234567BCDEFGHJKLM","from":"Recruiting","to":"Contracting","roleCount":3,"evidenceAttached":false}
}}]}}}'

curl -s -X POST "$ORIGIN/a2a" -H 'content-type: application/json' \
  -H "authorization: Bearer $TOKEN" -d "$SEND"
curl -s -X POST "$ORIGIN/a2a" -H 'content-type: application/json' \
  -H "authorization: Bearer $TOKEN" -d "$SEND"
```

| 회차 | 기대 |
|---|---|
| 1회 | `{"result":{"status":"stored","sourceId":"…"}}` |
| **2회** | **`{"result":{"status":"duplicate","sourceId":"…"}}`** — 같은 `sourceId`다 |

**`duplicate`가 나와야 한다.** `stored`가 두 번 나오면 `source.event_id` UNIQUE가 서지 않은 것이고, `hash_mismatch`가 나오면 같은 `id`로 **다른 페이로드**를 보낸 것이다(위 봉투를 그대로 쓰면 나오지 않는다).

### ③ 인증이 실제로 막는다

```bash
curl -s -X POST "$ORIGIN/a2a" -H 'content-type: application/json' -d "$SEND"
```

**`{"error":{"code":-32002,"message":"UNAUTHENTICATED"}}`** — 토큰 없이 통과하면 누구나 관측치를 주입할 수 있다는 뜻이다.

---

## 4. 정지·백업

```bash
docker compose down          # 볼륨은 남는다
docker compose down -v       # 볼륨까지 지운다 — 관측치가 사라진다
```

**백업·복구는 [별도 절차](backup.md)다.** 판을 올릴 때 특히 그렇다 — **`postgres:18` 이미지는 16 데이터 디렉터리로 기동하지 않는다.** 이미지 태그만 바꾸는 것으로는 판 올리기가 끝나지 않고, 덤프·복구가 필요하다.

> **볼륨 마운트가 상위 디렉터리다** — `terra-db:/var/lib/postgresql`. `pg18+` 이미지가 버전별 서브디렉터리를 쓰므로 `/var/lib/postgresql/data`에 직접 걸면 부팅을 거부한다.

---

## 5. 실행 기록

### 2026-08-19 — 부분 확인

**이 저장소의 작업 환경에는 도커 데몬이 없다**(`/var/run/docker.sock` 부재). 그래서 §2의 도커 기동은 **여기서 돌지 않았다.** 문서를 실행으로 대조한 범위를 그대로 적는다 — *"통과했다"*로 뭉뚱그리면 무엇이 확인되지 않았는지가 사라진다.

| 절 | 확인 |
|---|---|
| §1 환경 변수 | **compose 파싱으로 확인** — `TERRA_ORIGIN`을 빼면 기동이 거부된다 |
| §2 도커 기동 | **미확인** — 데몬 없음 |
| **§3 검증 3항** | **실행으로 확인** — 도커 없이 같은 이미지 내용(`npx tsc` + `node dist/server/index.js`)으로 세우고 §3의 명령을 **글자 그대로** 돌렸다 |
| §4 정지·백업 | 미확인(도커) · 백업 절차는 [별도 문서](backup.md)에서 확인됨 |

**문서 밖 명령:** §3에 대해 **0개**. §2를 대신한 기동만 문서 밖이고, 그것이 도커 데몬이 없어서 생긴 유일한 차이다.

> **남은 것:** 데몬이 있는 기계에서 §2부터 §3까지를 **문서만 보고** 한 번 돌리고 이 절에 결과를 덧붙인다. 그때 확인할 것은 §3의 기대값이 아니라 **§2가 그것만으로 충분한가**다.

### 2026-08-20 — **전체 확인. 게이트 합격**

**§5가 남긴 숙제를 채운다** — 도커 데몬이 있는 기계(Mac mini, 자체 호스팅)에서 **빈 볼륨부터 §3까지 문서만 보고** 돌렸다.

```
docker compose down -v      ← 빈 상태를 만든다
docker compose up -d        ← §2. 이것 하나다
```

| 절 | 확인 | 결과 |
|---|---|---|
| §2 기동 | `migrate → registry:sync → start`가 컨테이너 안에서 자동으로 돈다 | ✅ 마이그레이션 5개 적용 · 지표 13종 등록 · `terra ingest listening on 8080` |
| §3① 카드 | 바깥에서 `$ORIGIN/.well-known/agent-card.json` | ✅ `url`이 `https://terra.cho-fam.com/a2a` — **`localhost`가 아니다** · `1.0.1` · `terra.observer.v1` · A2A 경로 아래는 `404` |
| §3② `E4` 멱등 | 같은 봉투를 두 번 | ✅ `stored` → **`duplicate`**, 같은 `sourceId` |
| §3③ 인증 | 토큰 없이 | ✅ `-32002 UNAUTHENTICATED` |

**문서 밖 명령: 0개.** `INFRA-14`의 합격 기준 그대로다.

> **§2가 그것만으로 충분한가** — §5가 남긴 진짜 질문이었고, **충분했다.** 빈 볼륨에서 `up -d` 하나로 스키마·지표·프로세스가 다 섰다. 사람이 순서를 맞추거나 마이그레이션을 따로 부르는 자리가 없다.
>
> **`TERRA_ORIGIN`의 가드가 실제로 값을 했다.** [`INFRA-11` 리허설](https://github.com/hs9147/chofam)에서 이 카드가 `localhost`를 광고하던 것이 이 문서를 낳았고, 이번 재구축에서는 §3①이 그 자리를 바로 본다.
