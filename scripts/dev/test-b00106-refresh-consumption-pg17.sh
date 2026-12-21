#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-refresh-qa-$$-$RANDOM"
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --detach --name "$c" --network none --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_refresh_qa postgres:17-alpine >/dev/null
for i in $(seq 1 40); do
 if docker exec "$c" pg_isready -U postgres -d b00106_refresh_qa >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec "$c" pg_isready -U postgres -d b00106_refresh_qa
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
