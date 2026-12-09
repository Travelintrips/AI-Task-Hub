#!/usr/bin/env bash
set -euo pipefail
BIN=/usr/lib/postgresql/16/bin
SOURCE=/mnt/c/Users/user/ai-task-b00106-receipt-lifecycle-fix-20261209/scripts/dev
TMP=$(mktemp -d /tmp/b00106-renewal-pg16-XXXXXX)
PORT=59432
cleanup(){ runuser -u postgres -- "$BIN/pg_ctl" -D "$TMP/data" -m immediate -w stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
chown postgres:postgres "$TMP"
runuser -u postgres -- "$BIN/initdb" -D "$TMP/data" -A trust -U qa_admin --encoding=UTF8 --no-instructions >/dev/null
runuser -u postgres -- "$BIN/pg_ctl" -D "$TMP/data" -o "-h 127.0.0.1 -p $PORT" -l "$TMP/log" -w start >/dev/null
PSQL=("$BIN/psql" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U qa_admin -d postgres -At)
TABLE=ai_task_bridge.b00106_review_renewal_nonces
WRITER=ai_task_b00106_owner_approval_writer_dev
READER=ai_task_b00106_owner_approval_reader_dev
"${PSQL[@]}" -c "CREATE SCHEMA ai_task_bridge; CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;CREATE ROLE service_role NOLOGIN;CREATE ROLE aicore_dev_runtime NOLOGIN;CREATE ROLE $WRITER LOGIN NOINHERIT;CREATE ROLE $READER LOGIN NOINHERIT;"
"${PSQL[@]}" -f "$SOURCE/b00106-review-renewal-ledger-dev.sql" >/dev/null
VALUE="(repeat('a',64),'978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid,'4b311293-aef8-432e-827a-a74813b2f18b'::uuid,repeat('b',64),repeat('c',64),now(),now()+interval '90 seconds')"
SQL="INSERT INTO $TABLE(nonce_sha256,job_id,review_run_id,source_sha256,review_sha256,issued_at,expires_at) VALUES $VALUE ON CONFLICT DO NOTHING"
FIRST=$("${PSQL[@]}" -c "SET SESSION AUTHORIZATION $WRITER; $SQL")
[[ "$FIRST" == *"INSERT 0 1"* ]]
DUP=$("${PSQL[@]}" -c "SET SESSION AUTHORIZATION $WRITER; $SQL")
[[ "$DUP" == *"INSERT 0 0"* ]]
VISIBLE=$("${PSQL[@]}" -c "SET SESSION AUTHORIZATION $READER; BEGIN READ ONLY; SELECT COUNT(*) FROM $TABLE; COMMIT;")
[[ "$VISIBLE" == *$'\n1\n'* ]]
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION $WRITER; SELECT * FROM $TABLE" >/dev/null 2>&1; then echo WRITER_CAN_READ;exit 1;fi
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION $READER; UPDATE $TABLE SET nonce_sha256=repeat('f',64)" >/dev/null 2>&1; then echo READER_CAN_UPDATE;exit 1;fi
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION $READER; INSERT INTO $TABLE(nonce_sha256) VALUES(repeat('f',64))" >/dev/null 2>&1; then echo READER_CAN_INSERT;exit 1;fi
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION $WRITER; INSERT INTO $TABLE(nonce_sha256,job_id,review_run_id,source_sha256,review_sha256,issued_at,expires_at) VALUES(repeat('d',64),'11111111-1111-4111-8111-111111111111','4b311293-aef8-432e-827a-a74813b2f18b',repeat('b',64),repeat('c',64),now(),now()+interval '90 seconds')" >/dev/null 2>&1; then echo FOREIGN_JOB_ALLOWED;exit 1;fi
COUNTS=$("${PSQL[@]}" -c "SELECT count(*) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename='b00106_review_renewal_nonces'")
test "$COUNTS" = 2
echo "PG16_ISOLATED_RENEWAL_LEDGER=PASS"
echo "ONCE_AND_REPLAY=PASS; WRITER_NO_READ=PASS; READER_NO_WRITE=PASS; WRONG_JOB=DENY; RLS=PASS"
