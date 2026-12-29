-- CST-DEV B001-06: atomic NOLOGIN event13 admission stage.
-- All preconditions, CREATE ROLE, column GRANT, CREATE POLICY and post-check
-- run as ONE DO statement; any error causes rollback even under autocommit.
-- NEVER execute standalone on hosted projects: the trusted migrator must
-- verify project ref xssrfshdrtdfupgqwfdw via Supabase project API and set
-- transaction/session-local cst.b00106_verified_project_ref before this DO.
-- No account password, login, event13, Owner OTP, Worker or PROD change.
DO $B00106_ATOMIC$
DECLARE
 scoped_table oid := 'ai_task_bridge.job_events'::regclass;
 targetrole oid;
BEGIN
 IF (
   current_user='postgres'
   AND (
    (current_database()='postgres'
     AND current_setting('server_version_num')='170006'
     AND current_setting('cst.b00106_verified_project_ref',true)
         ='xssrfshdrtdfupgqwfdw')
    OR (current_database()='b00106_event13_isolated_20261207'
     AND current_setting('cst.b00106_isolated_admission',true)
         ='LOCAL_PG17_ONLY'
     AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999)
   )
 ) IS NOT TRUE
 THEN RAISE EXCEPTION 'B00106_EXACT_DEV_PROJECT_OR_ISOLATED_QA_PIN_REQUIRED'; END IF;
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
 EXECUTE $ddl$
CREATE ROLE ai_task_b00106_v2_custodian_event_writer_dev
 NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE
 NOREPLICATION CONNECTION LIMIT 0;
$ddl$;
 EXECUTE $ddl$
GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_v2_custodian_event_writer_dev;
$ddl$;
 EXECUTE $ddl$
GRANT INSERT (job_id,event_id,kind,sender,payload)
 ON ai_task_bridge.job_events
 TO ai_task_b00106_v2_custodian_event_writer_dev;
$ddl$;
 EXECUTE $ddl$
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
$ddl$;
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
END $B00106_ATOMIC$;

-- Role remains NOLOGIN, NOINHERIT, CONNECTION LIMIT 0. No live issuer bound.
-- A missing trusted project pin (NULL) fails closed; it is intentionally NOT
-- set inside this SQL source. The trusted typed Supabase project-bound runner
-- must supply it in the same session/transaction before executing this DO.
-- Local QA is admitted only by exact disposable DB name PLUS local-only pin.
-- Later active writer login requires separate signed event13 authorization,
-- strict password TTL, independent direct-TLS RLS reader/readback and Owner OTP.
