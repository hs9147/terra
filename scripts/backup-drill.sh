#!/usr/bin/env bash
# 백업·복구 리허설 — `G-2`(`CS-5`).
#
# **재초기화는 백업이 아니다.** `scripts/rehearsal.sh`가 확인한 것은 빈 데이터에서
# 스키마가 다시 서는 것이고, 여기서 보는 것은 **찍힌 데이터가 그대로 돌아오는가**다.
#
#   scripts/test-db.sh scripts/backup-drill.sh
#
# 판정 둘은 `src/infra/drill.ts`에 있다 — 복구 전후 `definitionHash` 재현과,
# 같은 `event_id` 재전송이 `duplicate`로 떨어지는 것.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL 필요 — scripts/test-db.sh로 감싸 돌린다}"

# **이 드릴은 파괴적이다** -- ③에서 `public` 스키마를 통째로 지운다. 실데이터가
# 있는 저장소를 가리키면 복구가 성공해도 그 사이의 수신분이 사라진다. 그래서
# **실관측이 한 건이라도 있으면 돌지 않는다** -- 이벤트는 재생성되지 않는다.
REAL=$(psql "$DATABASE_URL" -tAc \
  "SELECT count(*) FROM source WHERE NOT is_test" 2>/dev/null || echo 0)
if [ "${REAL:-0}" != "0" ]; then
  echo "거부: 실관측 ${REAL}건이 있는 저장소다. 드릴은 스키마를 지우므로 여기서 돌지 않는다." >&2
  echo "     복구 검증이 목적이면 덤프를 별도 저장소에 복구해 그쪽을 가리킨다." >&2
  exit 1
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
DUMP=$WORK/terra.dump
BEFORE=$WORK/before.json

# 어느 판에서 돌았는지 찍는다. **복구 절차가 판을 넘나들면 그것 자체가 결함이다** --
# pg_dump와 서버 판이 다르면 여기서 드러난다.
echo "── 판"
echo "  pg_dump   $(pg_dump --version | sed -E 's/.* ([0-9.]+).*/\1/')"
echo "  서버      $(psql "$DATABASE_URL" -tAc 'SHOW server_version')"

echo
echo "── ① 적재 — 정의 등록 + 드릴 봉투 1건"
node dist/infra/migrate.js >/dev/null
node dist/infra/drill.js seed > "$BEFORE"

echo
echo "── ② 덤프"
pg_dump --format=custom --file="$DUMP" "$DATABASE_URL"
echo "  $(wc -c < "$DUMP") 바이트"

echo
echo "── ③ 소실 — 스키마를 통째로 지운다"
psql "$DATABASE_URL" -q -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
# 지워진 것을 확인하고 넘어간다. 안 지워졌는데 통과하면 이 드릴은 아무것도
# 증명하지 않는다 -- 복구 없이도 같은 결과가 나온다.
if psql "$DATABASE_URL" -tAc "SELECT to_regclass('public.indicator_version')" | grep -q .; then
  echo "실패: 스키마가 지워지지 않았다 — 이 드릴은 복구를 증명하지 못한다" >&2
  exit 1
fi
echo "  indicator_version 없음 — 확인"

echo
echo "── ④ 복구"
pg_restore --dbname="$DATABASE_URL" --no-owner --no-privileges "$DUMP"

echo
echo "── ⑤ 판정"
node dist/infra/drill.js verify "$BEFORE"

echo
echo "── 통과 — 복구본이 두 기준을 재현한다"
