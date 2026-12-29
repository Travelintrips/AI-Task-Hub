-- B001-06 CST-DEV event13 technical writer policy -- ISOLATED PG17 QA ONLY.
-- Reuse EXISTING Windows technical signer and V2 signing-bytes verifier.
-- This creates no signing capability, Owner login, app service or live permission.
-- NEVER apply this file to a hosted Supabase database: exact isolated name guard.
-- Future DEV activation requires an independently reviewed migration/issuer binding.
DO $B00106$
DECLARE scoped_table oid := 'ai_task_bridge.job_events'::regclass;
BEGIN
 IF current_database() <> 'b00106_event13_isolated_20261207'
    OR current_setting('cst.b00106_isolated_admission',true) IS DISTINCT FROM 'LOCAL_PG17_ONLY'
 THEN RAISE EXCEPTION 'B00106_ONLY_DISPOSABLE_PG17_ALLOWED'; END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=scoped_table)
 THEN RAISE EXCEPTION 'B00106_EXISTING_RLS_MUST_REMAIN_ENABLED'; END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid=scoped_table AND contype='u' AND conname='job_events_event_id_key')
 THEN RAISE EXCEPTION 'B00106_EXISTING_UNIQUE_EVENT_ID_REQUIRED'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_v2_custodian_event_writer_dev')
 THEN RAISE EXCEPTION 'B00106_EXISTING_WRITER_ROLE_CANNOT_BE_REUSED_IMPLICITLY'; END IF;
 IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=scoped_table
    AND polname='b00106_v2_custodian_event13_insert_dev')
 THEN RAISE EXCEPTION 'B00106_EXISTING_EVENT13_POLICY_CANNOT_BE_OVERWRITTEN'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=scoped_table
    AND polname IN ('b00106_ack_event_insert','b00106_failure_nonce_insert')) <> 2
 THEN RAISE EXCEPTION 'B00106_OLD_RLS_POLICIES_MUST_REMAIN_UNALTERED'; END IF;
END $B00106$;

-- NOLOGIN is deliberate: this is NOT an active database event13 issuer.
CREATE ROLE ai_task_b00106_v2_custodian_event_writer_dev
 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE
 NOREPLICATION CONNECTION LIMIT 0;

GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_v2_custodian_event_writer_dev;

-- Five immutable event columns only. No id, received_at, SELECT, UPDATE, DELETE.
GRANT INSERT (job_id,event_id,kind,sender,payload)
 ON ai_task_bridge.job_events
 TO ai_task_b00106_v2_custodian_event_writer_dev;

CREATE POLICY b00106_v2_custodian_event13_insert_dev
 ON ai_task_bridge.job_events
 AS PERMISSIVE FOR INSERT
 TO ai_task_b00106_v2_custodian_event_writer_dev
 WITH CHECK (
  job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
  AND event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'
  AND kind='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'
  AND sender='cst-dev-independent-source-verifier'
  AND jsonb_typeof(payload)='object'
  AND payload->>'scope'='CST-DEV-B00106-POSTNATIVE-V2'
  AND jsonb_typeof(payload->'authProof')='object'
  AND payload#>>'{authProof,version}'='1'
  AND coalesce(payload#>>'{authProof,signature}','') ~ '^[A-Za-z0-9_-]{86}$'
 );

-- The SQL rule CANNOT verify cryptographic signatures or OS identity.
-- The app MUST validate pinned Ed25519 signing bytes + source identity,
-- fresh 12-event lineage, exact authenticated session and DB clock before
-- attempting INSERT via a dedicated direct-TLS principal. No silent SET ROLE.
-- A SEPARATE read-only DB principal must validate event13 receipt after COMMIT.
-- This file never enables LOGIN, issues event13, or permits Owner/worker/ACK.
