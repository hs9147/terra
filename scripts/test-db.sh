#!/usr/bin/env bash
# 테스트용 PostgreSQL을 기동하고 명령을 실행한 뒤 정리한다.
#
# compose를 쓰지 않는 이유 -- 스키마 강제(I-2)를 검증하려면 실제 PG가 필요한데,
# 도커 데몬이 없는 환경에서도 테스트가 돌아야 한다.
set -euo pipefail

PGBIN=${PGBIN:-/usr/lib/postgresql/18/bin}
PGROOT=${PGROOT:-$PWD/.pgtest}
PGDATA=$PGROOT/data
PGPORT=${PGPORT:-54329}

# PostgreSQL은 root로 기동되지 않는다. root면 postgres 계정으로 낮춰 실행한다.
if [ "$(id -u)" = 0 ]; then
  PGUSER_OS=${PGUSER_OS:-postgres}
  as_pg() { runuser -u "$PGUSER_OS" -- "$@"; }
else
  PGUSER_OS=$(id -un)
  as_pg() { "$@"; }
fi

DBUSER=terra

cleanup() {
  as_pg "$PGBIN/pg_ctl" -D "$PGDATA" -m immediate stop >/dev/null 2>&1 || true
}
trap cleanup EXIT

mkdir -p "$PGROOT"
chown "$PGUSER_OS" "$PGROOT"

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  rm -rf "$PGDATA"
  as_pg "$PGBIN/initdb" -D "$PGDATA" -U "$DBUSER" --auth=trust >/dev/null
fi

as_pg "$PGBIN/pg_ctl" -D "$PGDATA" \
  -o "-p $PGPORT -k $PGDATA -c listen_addresses=localhost" -w start >/dev/null

as_pg "$PGBIN/createdb" -h localhost -p "$PGPORT" -U "$DBUSER" terra_test 2>/dev/null || true

export DATABASE_URL="postgres://$DBUSER@localhost:$PGPORT/terra_test"
export NODE_ENV=test
"$@"
