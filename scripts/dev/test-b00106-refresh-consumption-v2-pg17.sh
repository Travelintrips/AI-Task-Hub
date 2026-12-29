#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-refresh-v2-qa-$$-$RANDOM"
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
if [[ "${1:-}" == "--legacy-trigger" ]]; then
 {
  cat scripts/tests/b00106-refresh-consumption-setup.sql
  cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql
  cat scripts/tests/b00106-refresh-consumption-v2-legacy-trigger.sql
  echo "DO \$\$ BEGIN IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='ai_task_bridge.b00106_refresh_match()'::regprocedure)<>'b6534ec892b03d35dff36b93e520b26f' THEN RAISE EXCEPTION 'legacy fixture mismatch'; END IF; END \$\$;"
  cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
  echo "DO \$\$ BEGIN IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='ai_task_bridge.b00106_refresh_match()'::regprocedure)<>'84e7aaf2e3115020321b04ac27f4fc14' THEN RAISE EXCEPTION 'migration did not install reviewed V2'; END IF; END \$\$;"
  cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-rollback.sql
  echo "DO \$\$ BEGIN IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='ai_task_bridge.b00106_refresh_match()'::regprocedure)<>'f6719ae423f8e824df5f31ab6f7e3059' OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_replacement_refresh_consumption) THEN RAISE EXCEPTION 'rollback failed strengthened V1'; END IF; END \$\$;"
  echo "SELECT 'PASS historical exact fingerprint migrates to reviewed V2 and rollback retains strengthened V1';"
 } | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa
 exit 0
fi
{
 cat scripts/tests/b00106-refresh-consumption-setup.sql
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql
 cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
 cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-rollback.sql
 echo "SELECT 'PASS V2 migration rollback before consumption';"
 cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
 cat scripts/tests/b00106-refresh-consumption-v2-assert.sql
} | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa
if { printf "SET cst.b00106_refresh_fixture='DISPOSABLE_ONLY';\n"; cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-rollback.sql; } | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa; then
 echo 'ERROR V2 rollback after consumption accepted' >&2; exit 1
fi
docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa -Atc "SELECT CASE WHEN count(*)=1 AND min(proof_domain)='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2' THEN 'PASS V2 rollback denied and history retained' ELSE 'FAIL' END FROM ai_task_bridge.b00106_replacement_refresh_consumption" | grep -Fx 'PASS V2 rollback denied and history retained'
