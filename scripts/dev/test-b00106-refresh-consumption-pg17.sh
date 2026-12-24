#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-refresh-qa-$$-$RANDOM"
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --detach --name "$c" --network none --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_refresh_qa postgres:17-alpine >/dev/null
# The image runs a temporary socket server during init. Wait for the
# final postgres process as PID 1 and a working connection to our database.
ready=false
for i in $(seq 1 40); do
 if docker exec "$c" sh -ec '
  test "$(cat /proc/1/comm)" = postgres
  exec psql -X -w -U postgres -d b00106_refresh_qa -v ON_ERROR_STOP=1 -Atqc "SELECT 1"
 ' >/dev/null 2>&1; then
  ready=true
  break
 fi
 sleep 1
done
if [[ "$ready" != true ]]; then
 echo "PG17 QA final server unavailable after 40 checks" >&2
 docker logs --tail 25 "$c" >&2 || true
 exit 2
fi
{
 cat scripts/tests/b00106-refresh-consumption-setup.sql
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-rollback.sql
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql
 cat scripts/tests/b00106-refresh-consumption-assert.sql
} | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa
if { printf "SET cst.b00106_refresh_fixture='DISPOSABLE_ONLY';\n"; cat scripts/dev/b00106-refresh-consumption-cstdev-review-rollback.sql; } | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa; then
 echo 'ERROR rollback after consumption accepted' >&2; exit 1
fi
docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa -Atc "SELECT CASE WHEN count(*)=1 THEN 'B00106_ROLLBACK_DENIED_HISTORY_RETAINED' ELSE 'FAIL' END FROM ai_task_bridge.b00106_replacement_refresh_consumption" | grep -Fx B00106_ROLLBACK_DENIED_HISTORY_RETAINED
