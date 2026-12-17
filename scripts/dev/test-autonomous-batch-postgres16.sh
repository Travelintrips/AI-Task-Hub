#!/usr/bin/env bash
set -euo pipefail
name="batch001-registry-pg-$$"
cleanup(){ docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --rm --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
# pg_isready can report the temporary bootstrap server before its restart.
# Verify a real SQL query; retry only transient connection/startup errors.
pg_sql(){
  local attempt output rc
  for attempt in $(seq 1 60); do
    if output=$(docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 "$@" 2>&1); then
      printf '%s\n' "$output"
      return 0
    else
      rc=$?
    fi
    if [[ "$output" != *"connection to server"* && "$output" != *"could not connect"* && "$output" != *"database system is starting up"* && "$output" != *"server closed the connection"* ]]; then
      printf '%s\n' "$output" >&2
      return "$rc"
    fi
    sleep 1
  done
  printf 'POSTGRES_STARTUP_TIMEOUT: %s\n' "$output" >&2
  return 1
}
pg_sql -c 'CREATE TABLE ai_tasks(id INTEGER PRIMARY KEY);' >/dev/null
docker cp artifacts/api-server/migrations/20261129_dev_autonomous_batches.sql "$name":/tmp/migration.sql
pg_sql -f /tmp/migration.sql >/dev/null
pg_sql -f /tmp/migration.sql >/dev/null
batch='a181ae7c-52cb-4f7c-92e9-f18a6e4fb001'
docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 -c "INSERT INTO autonomous_batches(id,company_id,label) VALUES ('$batch','synthetic-company','Batch 001');" >/dev/null
for i in $(seq -w 1 12); do docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 -c "INSERT INTO autonomous_batch_jobs(batch_id,job_key,title) VALUES ('$batch','J$i','Synthetic Job $i');" >/dev/null; done
count=$(docker exec "$name" psql -U postgres -tAc "SELECT count(*) FROM autonomous_batch_jobs WHERE batch_id='$batch'")
[[ "$count" == '12' ]] || { echo "FAILED_COUNT=$count"; exit 1; }
if docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 -c "INSERT INTO autonomous_batch_jobs(batch_id,job_key,title) VALUES ('$batch','J01','Duplicate');" >/dev/null 2>&1; then echo DUPLICATE_GUARD_FAILED; exit 1; fi
if docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 -c "UPDATE autonomous_batch_jobs SET status='PASS' WHERE batch_id='$batch' AND job_key='J01';" >/dev/null 2>&1; then echo EVIDENCE_GUARD_FAILED; exit 1; fi
docker exec "$name" psql -U postgres -v ON_ERROR_STOP=1 -c "UPDATE autonomous_batch_jobs SET status='PASS', evidence='[\"synthetic-proof\"]'::jsonb WHERE batch_id='$batch' AND job_key='J01';" >/dev/null
pass=$(docker exec "$name" psql -U postgres -tAc "SELECT count(*) FROM autonomous_batch_jobs WHERE batch_id='$batch' AND status='PASS'")
[[ "$pass" == '1' ]] || { echo "FAILED_PASS_COUNT=$pass"; exit 1; }
echo 'POSTGRES16_BATCH_12_OF_12_PERSISTED; DUPLICATE_GUARD_PASS; EVIDENCE_GUARD_PASS; PASS_READBACK_1_OF_12'
