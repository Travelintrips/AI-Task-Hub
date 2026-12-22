#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-g3-ledger-qa-$$-$RANDOM"
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --detach --name "$c" --network none --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_refresh_qa postgres:17-alpine >/dev/null
for i in $(seq 1 40); do
 if docker exec "$c" pg_isready -U postgres -d b00106_refresh_qa >/dev/null 2>&1; then break; fi
 sleep 1
done
{
 cat scripts/tests/b00106-refresh-consumption-setup.sql
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql
 cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
 # Reuse V2 setup function only, not its previously completed regression suite.
 sed '/^DO \$cases\$/,$d' scripts/tests/b00106-refresh-consumption-v2-assert.sql
 echo "SELECT pg_temp.v2_pair('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',clock_timestamp()-interval '3 hours',clock_timestamp()+interval '30 minutes');"
 echo "CREATE TEMP TABLE generation3_before AS SELECT to_jsonb(l) AS old_ledger FROM ai_task_bridge.b00106_replacement_refresh_consumption l;"
 cat scripts/dev/b00106-generation3-ledger-schema.fixture.sql
 cat scripts/tests/b00106-generation3-ledger-assert.sql
} | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa
