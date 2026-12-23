#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-g3-observer-qa-$$-$RANDOM"
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --detach --name "$c" --network none --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_successor_registry_qa postgres:17-alpine >/dev/null
# Wait for the final TCP listener, not the initdb temporary Unix socket.
ready=false
for i in $(seq 1 60); do
 if docker exec "$c" pg_isready -h 127.0.0.1 -p 5432 -U postgres -d b00106_successor_registry_qa >/dev/null 2>&1; then
  ready=true
  break
 fi
 sleep 1
done
if [[ "$ready" != true ]]; then
 echo 'Disposable PostgreSQL 17 observer did not become ready on its final listener.' >&2
 docker logs --tail 30 "$c" >&2 || true
 exit 1
fi
{
 echo 'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;'
 cat supabase/migrations/20261013154257_ai_task_unified_job_registry.sql
 echo 'CREATE TABLE public.ai_tasks(id integer PRIMARY KEY);'
 cat artifacts/api-server/migrations/20261129_dev_autonomous_batches.sql artifacts/api-server/migrations/20261130_dev_batch_bridge_identity.sql artifacts/api-server/migrations/20261130_dev_batch_dispatch_outbox.sql
 echo 'CREATE ROLE aicore_dev_runtime NOLOGIN NOINHERIT NOBYPASSRLS; CREATE ROLE ai_task_hostinger LOGIN BYPASSRLS; GRANT USAGE ON SCHEMA public,ai_task_bridge TO aicore_dev_runtime,ai_task_hostinger; GRANT SELECT,INSERT,UPDATE,DELETE ON public.autonomous_batches,public.autonomous_batch_jobs,public.autonomous_batch_dispatch_outbox TO aicore_dev_runtime,ai_task_hostinger;'
 echo "SET cst.b00106_synthetic_fixture='on';"
 cat docs/ops/b00106/observer-rls-synthetic-only.sql
 echo "ALTER ROLE ai_task_b00106_observer_dev LOGIN; SET cst.b00106_successor_observer_fixture='DISPOSABLE_ONLY'; SET cst.b00106_successor_fixture='DISPOSABLE_REGISTRY_ONLY';"
 cat scripts/dev/b00106-successor-observer-review-candidate.sql scripts/dev/b00106-replacement-observer-scope.fixture.sql
 # Apply ONLY the exact two old reviewed ACK policy expressions to disposable schema.
 sed -n '/^ALTER POLICY b00106_successor_events_guard/,/^DO \$verify_apply\$/{ /^DO \$verify_apply\$/d; p; }' scripts/dev/b00106-replacement-ack-scope-cstdev-review-apply.sql
 cat scripts/dev/b00106-generation3-observer-scope.fixture.sql
 cat scripts/tests/b00106-generation3-observer-assert.sql
} | docker exec -i "$c" psql -h 127.0.0.1 -X -v ON_ERROR_STOP=1 -U postgres -d b00106_successor_registry_qa
