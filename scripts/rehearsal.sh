#!/usr/bin/env bash
# IR-1 수신 종점 리허설 — terra 쪽 재현 도구.
#
# society 쪽은 발신을 `pnpm rehearsal`로 남겼는데 수신 측 증거는 사람이 psql을
# 치는 상태였다 -- 한쪽만 재현 가능하면 절반만 재현 가능하다(5차 답변 R5-4).
#
# 범위는 **기동 + 읽기 전용 증적 조회**다. 실발신은 society 몫이며, 여기서 쏘는
# 것은 계약 형식을 확인하기 위한 표본이고 전부 `+test` 봉투다 -- 저장되되
# 계산 입력에서 빠진다(5차 답변 R5-1).
#
#   DATABASE_URL=... scripts/rehearsal.sh
#
# 주의: `scripts/test-db.sh`로 감싸 돌리면 그쪽이 NODE_ENV=test를 넘기고,
# 서버는 그 값일 때 listen하지 않는다. 아래에서 풀어 준다.
set -euo pipefail

PORT=${PORT:-18080}
TOKEN=${TERRA_INGEST_TOKENS:-rehearsal-local-only}
PARTY='PARTYAAAA234567BCDEFGHJKLM'   # RFC 4648 base32 26자
SCHEMA_TEST='society.event/1.0+test'

unset NODE_ENV
export TERRA_INGEST_TOKENS="$TOKEN" PORT
export TERRA_ORIGIN="http://localhost:$PORT"

# 빌드 산출물로 돈다 -- 없으면 만든다. `npm run rehearsal`이 빌드를 앞세우지만
# 스크립트를 직접 부르는 경로도 있으므로 여기서도 확인한다.
[ -f dist/server/index.js ] || npx tsc

node dist/infra/migrate.js >/dev/null
node dist/infra/registry.js >/dev/null

node dist/server/index.js >/tmp/terra-rehearsal.log 2>&1 &
trap 'kill %1 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do
  curl -sf --noproxy '*' "http://localhost:$PORT/.well-known/agent-card.json" >/dev/null && break
  sleep 0.25
done

send() {
  curl -s --noproxy '*' -X POST "http://localhost:$PORT/a2a" \
    -H 'content-type: application/json' -H "authorization: Bearer $TOKEN" -d "$1" \
    || echo '(요청 실패)'
}

envelope() { # $1=id $2=data [$3=type] [$4=subject-json]
  printf '{"jsonrpc":"2.0","id":1,"method":"message/send","params":{"message":{"role":"user","messageId":"m","parts":[{"kind":"data","data":{"specversion":"1.0","id":"%s","source":"society","type":"%s","time":"2026-07-15T09:00:00Z"%s,"datacontenttype":"application/json","dataschema":"%s","data":%s}}]}}}' \
    "$1" "${3:-society.party.transition}" "${4-,\"subject\":\"$PARTY\"}" "$SCHEMA_TEST" "$2"
}

TRANSITION='{"partyPid":"'"$PARTY"'","from":"Recruiting","to":"Contracting","roleCount":3,"evidenceAttached":false}'
VIOLATION='{"partyPid":"'"$PARTY"'","from":"Recruiting","to":"Contracting","roleCount":3,"evidenceAttached":false,"realName":"홍길동"}'

echo "── ① 정상 이벤트"
send "$(envelope 0192a1b2-c3d4-7e5f-8a9b-00000000b001 "$TRANSITION")"; echo
echo "── ② 같은 id 재전송 — 멱등"
send "$(envelope 0192a1b2-c3d4-7e5f-8a9b-00000000b001 "$TRANSITION")"; echo
echo "── ③ 계약 위반 — 실명이 섞인 이벤트 (저장 전 거부)"
send "$(envelope 0192a1b2-c3d4-7e5f-8a9b-00000000b002 "$VIOLATION")"; echo
# whitelist/1.2 -- consultedAt이 실린다. subject는 금지이므로 비운다.
CONSULT='{"channelKind":"C1","agentId":"mentor.tutor.v1","agentVersion":"1.4.0","adopted":true,"consultedAt":"2026-07-12T09:00:00Z"}'

echo "── ④ 자문 이벤트 (whitelist/1.2)"
send "$(envelope 0192a1b2-c3d4-7e5f-8a9b-00000000b004 "$CONSULT" society.agent.consult '')"; echo

echo "── ⑤ 인증 없는 요청"
curl -s --noproxy '*' -X POST "http://localhost:$PORT/a2a" -H 'content-type: application/json' \
  -d "$(envelope 0192a1b2-c3d4-7e5f-8a9b-00000000b003 "$TRANSITION")" || echo '(요청 실패)'
echo; echo

node dist/infra/evidence.js
