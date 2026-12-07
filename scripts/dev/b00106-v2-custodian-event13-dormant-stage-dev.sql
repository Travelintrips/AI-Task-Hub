-- CST-DEV B001-06 event13: inert NOLOGIN permission stage ONLY.
-- Adapted from the already tested isolated b00106-v2-custodian-event13-dormant-rls.isolated.sql.
-- No signer invocation, credential/password, OTP issuance, event insert, claim or Worker.
-- DO NOT apply to production. Requires EXACT CST-DEV 12-event history.
DO $B00106$
DECLARE scoped_table oid := 'ai_task_bridge.job_events'::regclass;
BEGIN
 IF current_user <> 'postgres'
  OR NOT (
   (current_database()='postgres'
     AND current_setting('server_version_num')='170006')
   OR (current_database()='b00106_event13_isolated_20261207'
     AND current_setting('cst.b00106_isolated_admission',true)='LOCAL_PG17_ONLY'
     AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999)
  )
 THEN RAISE EXCEPTION 'B00106_CST_DEV_POSTGRES_17_6_OR_EXACT_ISOLATED_QA_REQUIRED'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
   WHERE oid=scoped_table AND relrowsecurity AND relowner='postgres'::regrole::oid)
 THEN RAISE EXCEPTION 'B00106_EXISTING_EVENT_RLS_OR_TABLE_OWNER_CHANGED'; END IF;
 IF (SELECT count(*) FROM public.autonomous_batch_jobs
   WHERE batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
     AND job_key='B001-06' AND status='PENDING'
     AND bridge_job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)<>1
 THEN RAISE EXCEPTION 'B00106_EXACT_PENDING_BATCH_JOB_REQUIRED'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.jobs
   WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
     AND source='OPENCLAW' AND status='RUNNING'
     AND callback_received_at IS NULL AND result_verified_at IS NULL)<>1
 THEN RAISE EXCEPTION 'B00106_EXISTING_BRIDGE_STATE_CHANGED'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.job_events
   WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)<>12
 THEN RAISE EXCEPTION 'B00106_EXACT_TWELVE_HISTORICAL_EVENTS_REQUIRED'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.b00106_owner_confirmed_consents
   WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)<>0
 THEN RAISE EXCEPTION 'B00106_OWNER_CONSENT_ALREADY_RECORDED'; END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid=scoped_table AND contype='u' AND conname='job_events_event_id_key')
 THEN RAISE EXCEPTION 'B00106_EXISTING_UNIQUE_EVENT_ID_REQUIRED'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_v2_custodian_event_writer_dev')
 THEN RAISE EXCEPTION 'B00106_WRITER_ROLE_ALREADY_EXISTS_NO_REUSE'; END IF;
 IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=scoped_table
    AND polname='b00106_v2_custodian_event13_insert_dev')
 THEN RAISE EXCEPTION 'B00106_EVENT13_POLICY_ALREADY_EXISTS_NO_OVERWRITE'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=scoped_table
    AND polcmd IN ('a','*'))<>2
    OR (SELECT count(*) FROM pg_policy WHERE polrelid=scoped_table
        AND polcmd='a' AND polpermissive
        AND polname IN ('b00106_ack_event_insert','b00106_failure_nonce_insert'))<>2
    OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=scoped_table
        AND polcmd IN ('a','*') AND 0::oid=ANY(polroles))
 THEN RAISE EXCEPTION 'B00106_OLD_INSERT_POLICIES_CHANGED_OR_PUBLIC'; END IF;
END $B00106$;

CREATE ROLE ai_task_b00106_v2_custodian_event_writer_dev
 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE
 NOREPLICATION CONNECTION LIMIT 0;

GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_v2_custodian_event_writer_dev;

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

-- Fail closed post-check. The role MUST remain unusable for direct login.
DO $B00106_POST$
DECLARE targetrole oid;
BEGIN
 SELECT oid INTO targetrole FROM pg_catalog.pg_roles
 WHERE rolname='ai_task_b00106_v2_custodian_event_writer_dev'
   AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper
   AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole
   AND NOT rolreplication AND rolconnlimit=0;
 IF targetrole IS NULL THEN RAISE EXCEPTION 'B00106_WRITER_NOT_DORMANT'; END IF;
 IF EXISTS(SELECT 1 FROM pg_auth_members WHERE member=targetrole)
 THEN RAISE EXCEPTION 'B00106_WRITER_MEMBER_OF_ANOTHER_ROLE'; END IF;
 IF has_table_privilege('ai_task_b00106_v2_custodian_event_writer_dev',
      'ai_task_bridge.job_events','SELECT')
  OR has_table_privilege('ai_task_b00106_v2_custodian_event_writer_dev',
      'ai_task_bridge.job_events','UPDATE')
  OR has_table_privilege('ai_task_b00106_v2_custodian_event_writer_dev',
      'ai_task_bridge.job_events','DELETE')
 THEN RAISE EXCEPTION 'B00106_WRITER_UNEXPECTED_TABLE_PRIVILEGE'; END IF;
 IF (SELECT count(*) FROM pg_policy
      WHERE polrelid='ai_task_bridge.job_events'::regclass
        AND polcmd IN ('a','*') AND
        (targetrole=ANY(polroles) OR 0::oid=ANY(polroles)))<>1
 THEN RAISE EXCEPTION 'B00106_WRITER_NOT_EXACTLY_ONE_INSERT_POLICY'; END IF;
 IF (SELECT count(*) FROM pg_policy
      WHERE polrelid='ai_task_bridge.job_events'::regclass
       AND polname='b00106_v2_custodian_event13_insert_dev'
       AND polcmd='a' AND polpermissive AND polroles=ARRAY[targetrole]::oid[]
       AND polwithcheck IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'B00106_EVENT13_SCOPE_POLICY_INVALID'; END IF;
END $B00106_POST$;

-- Absolute runtime boundaries:
-- Role has no LOGIN, no password, 0 connections. This is *not* event13 issuance.
-- Never use SET ROLE, superuser writes, DESIGN_ONLY receipts or fake Owner OTP.
-- Actual event13 requires independently authenticated Windows signing, a new
-- separately authenticated writer login with strict TTL, and separate RLS readback.
