#!/usr/bin/env bash
# B001-06 column-only privileges: disposable local PostgreSQL 16 fixture.
# NO hosted DB, credentials, production, OpenClaw or live B001-06 state.
set -euo pipefail
command -v docker >/dev/null
docker image inspect postgres:16-alpine >/dev/null
container="b00106-column-grants-${RANDOM}-$$"
cleanup(){ docker rm -f "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
docker run -d --rm --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
ready=false
for _ in $(seq 1 75); do
 if docker exec -e PGCONNECT_TIMEOUT=1 "$container" psql -X -w -At -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 -c 'SELECT 1' 2>/dev/null | grep -qx 1; then ready=true; break; fi
 sleep 0.2
done
[ "$ready" = true ] || { echo 'FAILED: isolated PostgreSQL TCP not ready' >&2; exit 1; }
psql(){ docker exec "$container" psql -X -w -At -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 -c "$1"; }
psql "CREATE ROLE ai_task_b00106_observer_dev LOGIN;
 CREATE TABLE public.b00106_fixture(id integer PRIMARY KEY,payload text NOT NULL);
 GRANT INSERT(payload), UPDATE(payload), REFERENCES(id)
 ON public.b00106_fixture TO ai_task_b00106_observer_dev;" >/dev/null
# PostgreSQL differentiates column privileges from table-wide privileges.
# First value in each pair MUST be false and second MUST be true.
result=$(psql "SELECT
 has_table_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','INSERT')::int,
 has_any_column_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','INSERT')::int,
 has_table_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','UPDATE')::int,
 has_any_column_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','UPDATE')::int,
 has_table_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','REFERENCES')::int,
 has_any_column_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','REFERENCES')::int;")
[ "$result" = '0|1|0|1|0|1' ] || { echo "FAILED: unexpected column grant evidence $result" >&2; exit 1; }
psql 'REVOKE INSERT(payload), UPDATE(payload), REFERENCES(id) ON public.b00106_fixture FROM ai_task_b00106_observer_dev;' >/dev/null
result=$(psql "SELECT
 has_any_column_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','INSERT')::int,
 has_any_column_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','UPDATE')::int,
 has_any_column_privilege('ai_task_b00106_observer_dev','public.b00106_fixture','REFERENCES')::int;")
[ "$result" = '0|0|0' ] || { echo 'FAILED: revoked column grants persist' >&2; exit 1; }
echo 'PASS B001-06 disposable PostgreSQL column-level INSERT/UPDATE/REFERENCES admission (no live DB)'
