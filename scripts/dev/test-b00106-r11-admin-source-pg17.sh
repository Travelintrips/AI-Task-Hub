#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-r11-admin-qa-$$-$RANDOM"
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
 sed -n '/^CREATE ROLE /p' scripts/tests/b00106-refresh-consumption-setup.sql
 cat supabase/migrations/20261013154257_ai_task_unified_job_registry.sql
 sed -n '/^GRANT USAGE /p; /^CREATE TABLE ai_task_bridge.b00106_recovery_otp_/p; /^INSERT INTO ai_task_bridge.b00106_recovery_otp_/p; /^SET cst\./p' scripts/tests/b00106-refresh-consumption-setup.sql
 echo "INSERT INTO ai_task_bridge.jobs(id,status,source,external_id,idempotency_key,title) VALUES ('978fd789-c82f-487a-8a6c-ba5039f0bf5c','BLOCKED','OPENCLAW','qa-parent','qa-parent','synthetic'),('279452c5-0ba9-4ddc-8666-b4bd6aa58819','FAILED','OPENCLAW','qa-archive','qa-archive','synthetic');"
 echo "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) SELECT '978fd789-c82f-487a-8a6c-ba5039f0bf5c','parent-'||n,'QA','fixture' FROM generate_series(1,13)n; INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) SELECT '279452c5-0ba9-4ddc-8666-b4bd6aa58819','archive-'||n,'QA','fixture' FROM generate_series(1,3)n;"
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
 sed '/^DO \$cases\$/,$d' scripts/tests/b00106-refresh-consumption-v2-assert.sql | sed 's/999/549/g' | sed "s/jobs(id,status) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','BLOCKED')/jobs(id,status,source,external_id,idempotency_key,title) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','BLOCKED','OPENCLAW','b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819','synthetic R11')/"
 echo "SELECT pg_temp.v2_pair('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',clock_timestamp()-interval '3 hours',clock_timestamp()+interval '30 minutes');"
 cat scripts/dev/b00106-generation3-ledger-schema.fixture.sql
 echo 'CREATE TABLE public.ai_tasks(id integer PRIMARY KEY);'
 cat artifacts/api-server/migrations/20261129_dev_autonomous_batches.sql artifacts/api-server/migrations/20261130_dev_batch_bridge_identity.sql artifacts/api-server/migrations/20261130_dev_batch_dispatch_outbox.sql
 echo 'PREPARE r11_disposition AS'
 node --input-type=module -e "import {R11_ADMIN_COMPARE_APPEND_SQL as sql} from './scripts/dev/b00106-r11-admin-disposition-writer.mjs'; console.log(sql+';')"
 cat scripts/tests/b00106-r11-admin-source-assert.sql
} | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa
