#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
c="b00106-r10-atomic-pair-qa-$$-$RANDOM"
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
psqlqa(){ docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_refresh_qa "$@"; }
{
 cat scripts/tests/b00106-refresh-consumption-setup.sql
 cat scripts/dev/b00106-refresh-consumption-cstdev-review-apply.sql
 cat scripts/dev/b00106-refresh-consumption-v2-cstdev-review-apply.sql
 sed '/^DO \$cases\$/,$d' scripts/tests/b00106-refresh-consumption-v2-assert.sql
 cat <<'SQL'
ALTER TABLE ai_task_bridge.job_events ALTER COLUMN received_at SET DEFAULT now();
ALTER TABLE ai_task_bridge.jobs ADD COLUMN source text,ADD COLUMN external_id text,ADD COLUMN title text,ADD UNIQUE(source,idempotency_key);
DO $proof$
BEGIN
  BEGIN
    PERFORM pg_sleep(6);
    PERFORM pg_temp.v2_pair('CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2','CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',transaction_timestamp()-interval '1 minute',transaction_timestamp()+interval '20 minutes');
    RAISE EXCEPTION USING ERRCODE='PZ001', MESSAGE='unexpected admitted old pair';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM<>'B00106 refresh: reservation binding mismatch' THEN RAISE; END IF;
    RAISE NOTICE 'PASS reproduced R10 binding mismatch with actual transaction-time default';
  END;
END $proof$;
SQL
} | psqlqa
zero(){ psqlqa -Atc "SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption; SELECT count(*) FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'; SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';" | diff -u <(printf '0\n0\n0\n') -; }
zero
for mode in mismatch expired; do
 if output=$(node scripts/tests/b00106-r10-atomic-pair-fixture.mjs "$mode" | psqlqa 2>&1); then echo "FAIL accepted $mode"; exit 1; fi
 if [[ "$mode" == mismatch ]]; then grep -Fq 'B00106 refresh: reservation binding mismatch' <<< "$output"; else grep -Fq 'violates check constraint' <<< "$output"; fi
 zero; echo "PASS $mode rolled back all three rows"
done
node scripts/tests/b00106-r10-atomic-pair-fixture.mjs valid | psqlqa
psqlqa -Atc "SELECT CASE WHEN count(*)=1 AND bool_and(abs(extract(epoch FROM(e.received_at-l.consumed_at)))<=5 AND e.received_at>l.reviewed_at AND e.received_at<l.deadline AND j.status='BLOCKED' AND j.owner IS NULL AND j.lease_token IS NULL AND j.callback_id IS NULL AND j.result_verified_at IS NULL AND NOT l.global_workers AND NOT l.production_changes) THEN 'PASS atomic pair after 6 seconds, unchanged trigger and no grants' ELSE 'FAIL' END FROM ai_task_bridge.b00106_replacement_refresh_consumption l JOIN ai_task_bridge.job_events e ON e.id=l.receipt_id JOIN ai_task_bridge.jobs j ON j.id=l.replacement_id" | grep -Fx 'PASS atomic pair after 6 seconds, unchanged trigger and no grants'
node scripts/tests/b00106-r10-atomic-pair-fixture.mjs duplicate | psqlqa
psqlqa -Atc "SELECT CASE WHEN (SELECT count(*) FROM ai_task_bridge.b00106_replacement_refresh_consumption)=1 AND (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')=1 THEN 'PASS duplicate produced no new event or ledger' ELSE 'FAIL' END" | grep -Fx 'PASS duplicate produced no new event or ledger'
