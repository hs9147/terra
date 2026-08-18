#!/usr/bin/env bash
# 테스트용 PostgreSQL을 기동하고 명령을 실행한 뒤 정리한다.
#
# compose를 쓰지 않는 이유 -- 스키마 강제(I-2)를 검증하려면 실제 PG가 필요한데,
# 도커 데몬이 없는 환경에서도 테스트가 돌아야 한다.
set -euo pipefail

# 확정판은 **PostgreSQL 18**이다(주관자 확정 `PG-1`). 없는 기계에서는 설치된 것
# 중 가장 높은 판으로 돌되 **무엇으로 돌았는지 반드시 찍는다** — 스키마 강제(I-2)를
# 18에서 통과했는지 다른 판에서 통과했는지는 **결과만 보고는 알 수 없다.**
PG_WANT=${PG_WANT:-18}
if [ -z "${PGBIN:-}" ]; then
  if [ -d "/usr/lib/postgresql/$PG_WANT/bin" ]; then
    PGBIN=/usr/lib/postgresql/$PG_WANT/bin
  else
    PGBIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
  fi
fi
if [ -z "$PGBIN" ] || [ ! -x "$PGBIN/initdb" ]; then
  echo "PostgreSQL 실행 파일을 찾지 못했다: ${PGBIN:-/usr/lib/postgresql/$PG_WANT/bin}" >&2
  exit 1
fi
PG_MAJOR=$("$PGBIN/initdb" --version | sed -E 's/.* ([0-9]+).*/\1/')
if [ "$PG_MAJOR" = "$PG_WANT" ]; then
  echo "PostgreSQL $PG_MAJOR" >&2
else
  echo "PostgreSQL $PG_MAJOR — 확정판은 $PG_WANT이다(PG-1). 이 결과는 $PG_WANT에서의 통과를 증명하지 않는다." >&2
fi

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

# 판이 바뀌면 옛 데이터 디렉터리로는 기동되지 않는다. 시험용이므로 다시 만든다.
if [ ! -s "$PGDATA/PG_VERSION" ] || [ "$(cat "$PGDATA/PG_VERSION")" != "$PG_MAJOR" ]; then
  rm -rf "$PGDATA"
  as_pg "$PGBIN/initdb" -D "$PGDATA" -U "$DBUSER" --auth=trust >/dev/null
fi

as_pg "$PGBIN/pg_ctl" -D "$PGDATA" \
  -o "-p $PGPORT -k $PGDATA -c listen_addresses=localhost" -w start >/dev/null

as_pg "$PGBIN/createdb" -h localhost -p "$PGPORT" -U "$DBUSER" terra_test 2>/dev/null || true

export DATABASE_URL="postgres://$DBUSER@localhost:$PGPORT/terra_test"
export NODE_ENV=test
"$@"
