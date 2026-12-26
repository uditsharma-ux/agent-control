#!/usr/bin/env bash
# Starts a throwaway PostgreSQL server, applies the migrations and runs the tests that need a real server.
# Usage: scripts/test-postgres.sh   (PG_BIN overrides where initdb and pg_ctl are found)
set -euo pipefail
cd "$(dirname "$0")/.."
PG_BIN=${PG_BIN:-$(dirname "$(command -v pg_ctl || echo /usr/lib/postgresql/16/bin/pg_ctl)")}
PORT=${PGPORT_TEST:-5433}
DIR=$(mktemp -d)
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$DIR"
as_pg "$PG_BIN/initdb -D $DIR/data -U postgres --auth=trust" >/dev/null
as_pg "$PG_BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR -c max_connections=60' -l $DIR/log start" >/dev/null
trap 'as_pg "$PG_BIN/pg_ctl -D $DIR/data -m immediate stop" >/dev/null; rm -rf "$DIR"' EXIT
export PG_URL="postgresql://postgres@127.0.0.1:$PORT/postgres"
for f in scripts/test-db-bootstrap.sql supabase/migrations/*.sql; do psql "$PG_URL" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
"$@"
