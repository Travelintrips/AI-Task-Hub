#!/usr/bin/env bash
# Test-only v2 claim CAS model on disposable PostgreSQL 16. No hosted DB or API.
set -euo pipefail
docker image inspect postgres:16-alpine >/dev/null
name="b00106-v2-cas-test-$$"
cleanup(){ docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
docker run --rm -d --name "$name" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
psql(){ docker exec "$name" psql -X -w -At -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "$1"; }
ready=false
for i in $(seq 1 65); do
 if psql 'SELECT 1' >/dev/null 2>&1; then ready=true; break; fi
 sleep 0.2
done
[ "$ready" = true ] || { echo 'PG16_NOT_READY'; exit 2; }
psql "CREATE TABLE test_job (
 id integer primary key, status text not null, lease_token uuid not null,
 lease_until timestamptz not null, callback_received_at timestamptz,
 result_verified_at timestamptz);
 CREATE TABLE test_event (id bigserial primary key, job_id integer not null,
 event_id text not null, kind text not null, source text not null,
 received_at timestamptz not null default clock_timestamp(),
 UNIQUE(job_id,event_id));
 CREATE TABLE test_intent(job_id integer primary key, intent_id uuid not null UNIQUE);
 INSERT INTO test_job VALUES
 (1,'RUNNING','00000000-0000-4000-8000-000000000103',now()-interval '1 hour',NULL,NULL),
 (2,'RUNNING','00000000-0000-4000-8000-000000000203',now()-interval '1 hour',NULL,NULL),
 (3,'RUNNING','00000000-0000-4000-8000-000000000303',now()-interval '1 hour',NULL,NULL),
 (4,'RUNNING','00000000-0000-4000-8000-000000000403',now()+interval '1 hour',NULL,NULL);"
# In this synthetic fixture 12 archived events are already frozen, with no claim4.
psql "INSERT INTO test_event(job_id,event_id,kind,source)
 SELECT j,'old-'||n,'ARCHIVED','historical'
 FROM generate_series(1,4) j,generate_series(1,12) n;
 INSERT INTO test_event(job_id,event_id,kind,source)
 VALUES(1,'v2-custodian','V2_CUSTODIAN','independent'),
 (1,'v2-owner','V2_OWNER','OWNER'),
 (2,'v2-custodian','V2_CUSTODIAN','independent'),
 (3,'v2-custodian','V2_CUSTODIAN','independent'),
 (3,'v2-owner','V2_OWNER','OWNER'),
 (4,'v2-custodian','V2_CUSTODIAN','independent'),
 (4,'v2-owner','V2_OWNER','OWNER');" >/dev/null
# Single statement: structural preconditions, one-shot intent, CAS and event15.
# The test deliberately does NOT authenticate signatures or owner identity.
attempt(){
 psql "WITH approval AS (
 SELECT j.id FROM test_job j
 WHERE j.id=$1 AND j.status='RUNNING'
 AND j.lease_token='$2'::uuid AND j.lease_until<clock_timestamp()
 AND j.callback_received_at IS NULL AND j.result_verified_at IS NULL
 AND (SELECT count(*) FROM test_event e WHERE e.job_id=j.id)=14
 AND EXISTS(SELECT 1 FROM test_event e WHERE e.job_id=j.id
   AND e.kind='V2_CUSTODIAN' AND e.source='independent'
   AND e.received_at>=clock_timestamp()-interval '120 seconds')
 AND EXISTS(SELECT 1 FROM test_event e WHERE e.job_id=j.id
   AND e.kind='V2_OWNER' AND e.source='OWNER'
   AND e.received_at>=clock_timestamp()-interval '120 seconds')
 ), reserved AS (
 INSERT INTO test_intent(job_id,intent_id)
 SELECT id,'$3'::uuid FROM approval
 ON CONFLICT DO NOTHING RETURNING job_id,intent_id
 ), changed AS (
 UPDATE test_job j SET lease_token=r.intent_id,
 lease_until=clock_timestamp()+interval '900 seconds'
 FROM reserved r WHERE j.id=r.job_id
 AND j.lease_token='$2'::uuid
 AND j.lease_until<clock_timestamp()
 RETURNING j.id,j.lease_token
 ), receipt AS (
 INSERT INTO test_event(job_id,event_id,kind,source)
 SELECT id,'claimed:'||lease_token::text,'JOB_CLAIMED','synthetic-producer'
 FROM changed RETURNING id
 ) SELECT count(*) FROM receipt;"
}
old1=00000000-0000-4000-8000-000000000103
new1=00000000-0000-4000-8000-000000000104
[ "$(attempt 1 "$old1" "$new1")" = 1 ] || { echo CAS_FIRST_FAILED; exit 2; }
[ "$(attempt 1 "$old1" "$new1")" = 0 ] || { echo CAS_REPLAY_ACCEPTED; exit 2; }
[ "$(attempt 1 "$new1" '00000000-0000-4000-8000-000000000105')" = 0 ] || { echo CAS_FIFTH_ACCEPTED; exit 2; }
[ "$(attempt 2 '00000000-0000-4000-8000-000000000203' '00000000-0000-4000-8000-000000000204')" = 0 ] || { echo OWNER_MISSING_ACCEPTED; exit 2; }
[ "$(attempt 4 '00000000-0000-4000-8000-000000000403' '00000000-0000-4000-8000-000000000404')" = 0 ] || { echo ACTIVE_OLD_LEASE_ACCEPTED; exit 2; }
# Two synthetic producers race the same expired third lease on the same row.
# Only one transaction may create the one-shot intent and fourth event.
result_a=$(mktemp); result_b=$(mktemp)
attempt 3 '00000000-0000-4000-8000-000000000303' '00000000-0000-4000-8000-000000000304' > "$result_a" & pid_a=$!
attempt 3 '00000000-0000-4000-8000-000000000303' '00000000-0000-4000-8000-000000000305' > "$result_b" & pid_b=$!
wait "$pid_a"; wait "$pid_b"
combined=$(($(cat "$result_a") + $(cat "$result_b")))
rm -f "$result_a" "$result_b"
[ "$combined" = 1 ] || { echo CAS_CONCURRENT_DOUBLE_WIN_OR_NO_WIN; exit 2; }
[ "$(psql "SELECT count(*) FROM test_event WHERE job_id=3 AND kind='JOB_CLAIMED';")" = 1 ] || { echo CONCURRENT_EVENT_COUNT; exit 2; }
[ "$(psql "SELECT count(*) FROM test_event WHERE kind='JOB_CLAIMED';")" = 2 ] || { echo EVENT_COUNT_MISMATCH; exit 2; }
[ "$(psql 'SELECT count(*) FROM test_intent;')" = 2 ] || { echo INTENT_COUNT_MISMATCH; exit 2; }
echo 'B00106_V2_DISPOSABLE_POSTGRES16_CAS_8_GATES_PASS'
