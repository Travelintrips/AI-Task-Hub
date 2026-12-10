#!/usr/bin/env bash
set -euo pipefail
BIN=/usr/lib/postgresql/16/bin
SOURCE=/mnt/c/Users/user/ai-task-b00106-receipt-lifecycle-fix-20261209/scripts/dev
TMP=$(mktemp -d /tmp/b00106-reader-pg16-XXXXXX)
PORT=59431
cleanup() {
  runuser -u postgres -- "$BIN/pg_ctl" -D "$TMP/data" -m immediate -w stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT
chown postgres:postgres "$TMP"
runuser -u postgres -- "$BIN/initdb" -D "$TMP/data" -A trust -U qa_admin --encoding=UTF8 --no-instructions >/dev/null
runuser -u postgres -- "$BIN/pg_ctl" -D "$TMP/data" -o "-h 127.0.0.1 -p $PORT" -l "$TMP/log" -w start >/dev/null
PSQL=("$BIN/psql" -X -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p "$PORT" -U qa_admin -d postgres -At)
"${PSQL[@]}" -c "CREATE SCHEMA ai_task_bridge; CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;CREATE ROLE service_role NOLOGIN;CREATE ROLE aicore_dev_runtime NOLOGIN;CREATE ROLE ai_task_b00106_owner_approval_reader_dev LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS;"
"${PSQL[@]}" -f "$SOURCE/b00106-single-openclaw-review-nonce-proposal.sql" >/dev/null
"${PSQL[@]}" -c "INSERT INTO ai_task_bridge.b00106_openclaw_review_consumptions(nonce_sha256,job_id,source_sha256,review_run_id,issued_at,expires_at) VALUES (repeat('b',64),'978fd789-c82f-487a-8a6c-ba5039f0bf5c',repeat('a',64),'4b311293-aef8-432e-827a-a74813b2f18b',now()-interval '1 second',now()+interval '89 seconds');"
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION ai_task_b00106_owner_approval_reader_dev; SELECT job_id FROM ai_task_bridge.b00106_openclaw_review_consumptions" >/dev/null 2>&1; then echo UNAUTHORIZED_INITIAL_SELECT; exit 1; fi
"${PSQL[@]}" -f "$SOURCE/b00106-review-original-nonce-reader-grant-dev.sql" >/dev/null
"${PSQL[@]}" -f "$SOURCE/b00106-review-original-nonce-reader-grant-dev.sql" >/dev/null
PERMS=$("${PSQL[@]}" -c "SELECT has_column_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','job_id','SELECT')::int,has_column_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','source_sha256','SELECT')::int,has_column_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','review_run_id','SELECT')::int,has_column_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','nonce_sha256','SELECT')::int,has_table_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','INSERT')::int,has_table_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','UPDATE')::int,has_table_privilege('ai_task_b00106_owner_approval_reader_dev','ai_task_bridge.b00106_openclaw_review_consumptions','DELETE')::int")
test "$PERMS" = "1|1|1|0|0|0|0"
ROWS=$("${PSQL[@]}" -c "SET SESSION AUTHORIZATION ai_task_b00106_owner_approval_reader_dev; BEGIN READ ONLY; SELECT job_id::text,review_run_id::text FROM ai_task_bridge.b00106_openclaw_review_consumptions; COMMIT;")
[[ "$ROWS" == *"978fd789-c82f-487a-8a6c-ba5039f0bf5c"* ]]
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION ai_task_b00106_owner_approval_reader_dev; SELECT nonce_sha256 FROM ai_task_bridge.b00106_openclaw_review_consumptions" >/dev/null 2>&1; then echo NONCE_SECRET_EXPOSED;exit 1;fi
if "${PSQL[@]}" -c "SET SESSION AUTHORIZATION ai_task_b00106_owner_approval_reader_dev; DELETE FROM ai_task_bridge.b00106_openclaw_review_consumptions" >/dev/null 2>&1; then echo DELETE_ALLOWED;exit 1;fi
# Synthetic hostile row: remove the table job constraint in this isolated QA
# only, then verify that the reader policy still hides the foreign job.
"${PSQL[@]}" -c "ALTER TABLE ai_task_bridge.b00106_openclaw_review_consumptions DROP CONSTRAINT b00106_openclaw_review_consumptions_job_id_check;" >/dev/null
"${PSQL[@]}" -c "INSERT INTO ai_task_bridge.b00106_openclaw_review_consumptions(nonce_sha256,job_id,source_sha256,review_run_id,issued_at,expires_at) VALUES(repeat('d',64),'11111111-1111-4111-8111-111111111111',repeat('e',64),'5c311293-aef8-432e-827a-a74813b2f18b',now()-interval '1 second',now()+interval '89 seconds');" >/dev/null
VISIBLE=$("${PSQL[@]}" -c "SET SESSION AUTHORIZATION ai_task_b00106_owner_approval_reader_dev; SELECT COUNT(*) FROM ai_task_bridge.b00106_openclaw_review_consumptions WHERE job_id='11111111-1111-4111-8111-111111111111';")
test "${VISIBLE##*$'\n'}" = "0"
POLICIES=$("${PSQL[@]}" -c "SELECT COUNT(*) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename='b00106_openclaw_review_consumptions' AND policyname='b00106_owner_reader_original_nonce_dev'")
test "$POLICIES" = 1
echo "PG16_ISOLATED_READER_MIGRATION=PASS"
echo "COLUMN_GRANTS=PASS; DENY_NONCE_SELECT=PASS; DENY_DELETE=PASS; RLS_POLICY=PASS; IDEMPOTENT=PASS"
