#!/usr/bin/env bash
# New G3 only, no preceding lifecycle regression scenarios.
set -euo pipefail
cd "$(dirname "$0")/../.."
# Each scenario seeds the same fixed parent and archived identities. A fresh
# disposable registry per scenario preserves the actual frozen-parent guard.
if [[ $# == 0 ]]; then
  bash scripts/dev/test-b00106-generation3-lifecycle-pg17.sh --normal-only
  exec bash scripts/dev/test-b00106-generation3-lifecycle-pg17.sh --noeffect-only
fi
if [[ $# != 1 || ( "$1" != "--normal-only" && "$1" != "--noeffect-only" ) ]]; then exit 2; fi
c="b00106-g3-lifecycle-qa-$$-$RANDOM"
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --pull=never --detach --name "$c" -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_refresh_qa postgres:17-alpine >/dev/null
for i in $(seq 1 40); do if [ "$(docker exec "$c" cat /proc/1/comm 2>/dev/null)" = postgres ] && docker exec "$c" pg_isready -U postgres -d b00106_refresh_qa >/dev/null 2>&1; then break; fi; sleep 1; done
{
 sed -n '/^CREATE ROLE /p' scripts/tests/b00106-refresh-consumption-setup.sql | grep -v 'CREATE ROLE ai_task_b00106_observer_dev'
 cat supabase/migrations/20261013154257_ai_task_unified_job_registry.sql
 echo 'CREATE TABLE public.ai_tasks(id integer PRIMARY KEY);'
 cat artifacts/api-server/migrations/20261129_dev_autonomous_batches.sql artifacts/api-server/migrations/20261130_dev_batch_bridge_identity.sql artifacts/api-server/migrations/20261130_dev_batch_dispatch_outbox.sql
 echo 'CREATE ROLE aicore_dev_runtime NOLOGIN NOINHERIT NOBYPASSRLS; CREATE ROLE ai_task_hostinger LOGIN BYPASSRLS; GRANT USAGE ON SCHEMA public,ai_task_bridge TO aicore_dev_runtime,ai_task_hostinger; GRANT SELECT,INSERT,UPDATE,DELETE ON public.autonomous_batches,public.autonomous_batch_jobs,public.autonomous_batch_dispatch_outbox TO aicore_dev_runtime,ai_task_hostinger;'
 echo "SET cst.b00106_synthetic_fixture='on';"
 cat docs/ops/b00106/observer-rls-synthetic-only.sql
 echo "ALTER ROLE ai_task_b00106_observer_dev LOGIN VALID UNTIL 'infinity';"
 sed -n '/^GRANT USAGE /p; /^CREATE TABLE ai_task_bridge.b00106_recovery_otp_/p; /^INSERT INTO ai_task_bridge.b00106_recovery_otp_/p; /^SET cst\./p' scripts/tests/b00106-refresh-consumption-setup.sql
 echo "INSERT INTO ai_task_bridge.jobs(id,status,source,external_id,idempotency_key,title) VALUES ('978fd789-c82f-487a-8a6c-ba5039f0bf5c','BLOCKED','OPENCLAW','qa-parent','qa-parent','synthetic'),('279452c5-0ba9-4ddc-8666-b4bd6aa58819','FAILED','OPENCLAW','qa-archive','qa-archive','synthetic');"
 echo "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) SELECT '978fd789-c82f-487a-8a6c-ba5039f0bf5c','parent-'||n,CASE WHEN n IN(2,5,8) THEN 'JOB_CLAIMED' ELSE 'QA' END,'fixture' FROM generate_series(1,13)n; INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) SELECT '279452c5-0ba9-4ddc-8666-b4bd6aa58819','archive-'||n,'QA','fixture' FROM generate_series(1,3)n;"
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
 sed '/^DO \$cases\$/,$d' scripts/tests/b00106-refresh-consumption-v2-assert.sql | sed 's/999/549/g' | sed "s/jobs(id,status) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','BLOCKED')/jobs(id,status,source,external_id,idempotency_key,title) VALUES('6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','BLOCKED','OPENCLAW','b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a','b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819','synthetic R11')/"
 echo "SELECT pg_temp.v2_pair('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',clock_timestamp()-interval '3 hours',clock_timestamp()+interval '30 minutes');"
 cat scripts/dev/b00106-generation3-ledger-schema.fixture.sql
} | docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa >/dev/null
docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -c 'ALTER DATABASE b00106_refresh_qa RENAME TO b00106_successor_registry_qa' -c "ALTER DATABASE b00106_successor_registry_qa SET cst.b00106_successor_fixture='DISPOSABLE_REGISTRY_ONLY'" >/dev/null
{
 echo "SET cst.b00106_successor_observer_fixture='DISPOSABLE_ONLY'; SET cst.b00106_successor_fixture='DISPOSABLE_REGISTRY_ONLY';"
 cat scripts/dev/b00106-successor-observer-review-candidate.sql scripts/dev/b00106-replacement-observer-scope.fixture.sql
 sed -n '/^ALTER POLICY b00106_successor_events_guard/,/^DO \$verify_apply\$/{ /^DO \$verify_apply\$/d; p; }' scripts/dev/b00106-replacement-ack-scope-cstdev-review-apply.sql
 cat scripts/dev/b00106-generation3-observer-scope.fixture.sql
} | docker exec -i "$c" psql -h 127.0.0.1 -X -v ON_ERROR_STOP=1 -U postgres -d b00106_successor_registry_qa >/dev/null
port=$(docker port "$c" 5432/tcp | sed -n 's/^127\.0\.0\.1:\([0-9][0-9]*\)$/\1/p')
[[ "$port" =~ ^[0-9]+$ ]]
test_args=()
if [[ "$1" == "--noeffect-only" ]]; then test_args+=(--test-name-pattern='G3 no-effect continuation'); else test_args+=(--test-name-pattern='new G3 actual isolated lifecycle'); fi
env -i PATH="$PATH" HOME=/tmp NODE_PATH="${NODE_PATH:-}" NODE_ENV=test APP_ENV=development B00106_SUCCESSOR_DISPOSABLE_REGISTRY=true B00106_GENERATION3_LIFECYCLE_FIXTURE=true B00106_G3_NATIVE_NOEFFECT_FIXTURE=true B00106_SUCCESSOR_TEST_DSN="postgres://postgres@127.0.0.1:$port/b00106_successor_registry_qa" timeout 110 node --test "${test_args[@]}" scripts/dev/b00106-generation3-lifecycle-pg.qa.mjs
