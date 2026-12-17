-- CST-DEV / B001-06: DBA-reviewed STAGING ONLY for two restricted writers.
-- This is NOT an auto-applied Supabase migration or a release task.
-- It deliberately creates NOLOGIN, NO PASSWORD roles: cannot operate a live
-- worker, claim, result, ACK or Owner acceptance. Do not run in PROD.
--
-- Separate out-of-band DBA review must verify the CST-DEV project ref
-- xssrfshdrtdfupgqwfdw, schema, current B001-06 state, role ownership,
-- and release freeze. The custom GUC below is an error-prevention marker,
-- NOT authentication: the executing DB role must already have CREATE ROLE.
--
-- To test on disposable PG17 only, set the marker in the same psql session:
-- SET cst.b00106_writer_stage_dba_reviewed = 'CST-DEV-B00106-REVIEWED';
-- Executing without it MUST fail before any persistent DDL.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
DO $guard$
DECLARE
  v_batch uuid := 'cca69bba-0582-474b-aec8-1c478afbf09e';
  v_bridge uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
BEGIN
  IF current_setting('cst.b00106_writer_stage_dba_reviewed',true)
       IS DISTINCT FROM 'CST-DEV-B00106-REVIEWED' THEN
    RAISE EXCEPTION 'B00106_WRITER_STAGING_REVIEW_MISSING';
  END IF;
  IF current_setting('server_version_num')::int < 170000 OR
     current_database() <> 'postgres' THEN
    RAISE EXCEPTION 'B00106_WRITER_REQUIRES_POSTGRES17';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_roles
            WHERE rolname IN ('ai_task_b00106_failure_writer_dev',
                              'ai_task_b00106_ack_writer_dev')) THEN
    RAISE EXCEPTION 'B00106_WRITER_STAGING_ROLE_ALREADY_EXISTS';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class
       WHERE oid IN ('public.autonomous_batches'::regclass,
         'public.autonomous_batch_jobs'::regclass,
         'ai_task_bridge.jobs'::regclass,
         'ai_task_bridge.job_events'::regclass)
         AND relrowsecurity) <> 4 THEN
    RAISE EXCEPTION 'B00106_WRITER_BASE_RLS_NOT_READY';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_policies
       WHERE policyname IN ('b00106_observer_batch',
         'b00106_observer_batch_job',
         'b00106_observer_bridge','b00106_observer_events')
         AND 'ai_task_b00106_observer_dev'=ANY(roles)
         AND cmd='SELECT'
         AND qual IS NOT NULL AND trim(lower(qual)) <> 'true') <> 4 THEN
    RAISE EXCEPTION 'B00106_WRITER_OBSERVER_POLICIES_NOT_READY';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.autonomous_batches
       WHERE id=v_batch AND company_id='default') OR
     NOT EXISTS(SELECT 1 FROM public.autonomous_batch_jobs
       WHERE batch_id=v_batch AND job_key='B001-05' AND status='PASS') OR
     NOT EXISTS(SELECT 1 FROM public.autonomous_batch_jobs
       WHERE batch_id=v_batch AND job_key='B001-06' AND status='PENDING'
         AND bridge_job_id=v_bridge) OR
     NOT EXISTS(SELECT 1 FROM ai_task_bridge.jobs
       WHERE id=v_bridge AND source='OPENCLAW' AND owner='gpt02-dev'
         AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
         AND status='RUNNING' AND lease_until<clock_timestamp()
         AND callback_received_at IS NULL AND result_verified_at IS NULL) THEN
    RAISE EXCEPTION 'B00106_WRITER_LIVE_STATE_MISMATCH';
  END IF;
  IF (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=v_bridge) <> 10 OR
     (SELECT count(*) FROM ai_task_bridge.job_events
       WHERE job_id=v_bridge AND kind='JOB_CLAIMED') <> 3 THEN
    RAISE EXCEPTION 'B00106_WRITER_EVENT_HISTORY_MISMATCH';
  END IF;
END
$guard$;

-- NOLOGIN, zero connections, no password, no inherited privileges.
CREATE ROLE ai_task_b00106_failure_writer_dev
  NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE
  NOREPLICATION CONNECTION LIMIT 0;
CREATE ROLE ai_task_b00106_ack_writer_dev
  NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE
  NOREPLICATION CONNECTION LIMIT 0;

GRANT USAGE ON SCHEMA public,ai_task_bridge
  TO ai_task_b00106_failure_writer_dev,ai_task_b00106_ack_writer_dev;
GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,
  ai_task_bridge.jobs,ai_task_bridge.job_events
  TO ai_task_b00106_failure_writer_dev,ai_task_b00106_ack_writer_dev;
-- Exact column-only grants: do not permit updating lease/callback/identity.
GRANT UPDATE(status,checkpoint,evidence,updated_at)
  ON public.autonomous_batch_jobs TO ai_task_b00106_failure_writer_dev;
GRANT UPDATE(status,result_summary,updated_at)
  ON ai_task_bridge.jobs TO ai_task_b00106_failure_writer_dev;
GRANT UPDATE(status,callback_received_at,result_verified_at,updated_at)
  ON ai_task_bridge.jobs TO ai_task_b00106_ack_writer_dev;
GRANT INSERT ON ai_task_bridge.job_events
  TO ai_task_b00106_failure_writer_dev,ai_task_b00106_ack_writer_dev;

-- Role-scoped SELECT: neither writer can read any other batch or bridge.
CREATE POLICY b00106_failure_batch_select ON public.autonomous_batches
  FOR SELECT TO ai_task_b00106_failure_writer_dev
  USING(id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
        AND company_id='default');
CREATE POLICY b00106_ack_batch_select ON public.autonomous_batches
  FOR SELECT TO ai_task_b00106_ack_writer_dev
  USING(id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
        AND company_id='default');
CREATE POLICY b00106_failure_job_select ON public.autonomous_batch_jobs
  FOR SELECT TO ai_task_b00106_failure_writer_dev
  USING(batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
        AND job_key='B001-06');
CREATE POLICY b00106_ack_job_select ON public.autonomous_batch_jobs
  FOR SELECT TO ai_task_b00106_ack_writer_dev
  USING(batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
        AND job_key='B001-06');
CREATE POLICY b00106_failure_bridge_select ON ai_task_bridge.jobs
  FOR SELECT TO ai_task_b00106_failure_writer_dev
  USING(id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
        AND source='OPENCLAW'
        AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06');
CREATE POLICY b00106_ack_bridge_select ON ai_task_bridge.jobs
  FOR SELECT TO ai_task_b00106_ack_writer_dev
  USING(id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
        AND source='OPENCLAW'
        AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06');
CREATE POLICY b00106_failure_events_select ON ai_task_bridge.job_events
  FOR SELECT TO ai_task_b00106_failure_writer_dev
  USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_ack_events_select ON ai_task_bridge.job_events
  FOR SELECT TO ai_task_b00106_ack_writer_dev
  USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);

-- Failure writer may touch exactly B001-06, only PENDING -> FAILED.
CREATE POLICY b00106_failure_job_update ON public.autonomous_batch_jobs
  FOR UPDATE TO ai_task_b00106_failure_writer_dev
  USING(batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
    AND job_key='B001-06' AND status='PENDING')
  WITH CHECK(batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
    AND job_key='B001-06' AND status='FAILED');

CREATE POLICY b00106_failure_bridge_update ON ai_task_bridge.jobs
  FOR UPDATE TO ai_task_b00106_failure_writer_dev
  USING(id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
    AND source='OPENCLAW'
    AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
    AND owner='gpt02-dev' AND status='RUNNING')
  WITH CHECK(id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
    AND source='OPENCLAW'
    AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
    AND owner='gpt02-dev' AND status='FAILED');

-- ACK writer holds only a bridge row lock; never UPDATEs batch jobs.
CREATE POLICY b00106_ack_bridge_update ON ai_task_bridge.jobs
  FOR UPDATE TO ai_task_b00106_ack_writer_dev
  USING(id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
    AND source='OPENCLAW'
    AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
    AND owner='gpt02-dev' AND status='WAITING_FOR_ACK'
    AND callback_id='b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c')
  WITH CHECK(id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
    AND source='OPENCLAW'
    AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
    AND owner='gpt02-dev' AND status='COMPLETED'
    AND callback_id='b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c'
    AND callback_received_at IS NOT NULL AND result_verified_at IS NOT NULL);

-- Event INSERT restricted by both job and event kind/sender.
CREATE POLICY b00106_failure_nonce_insert ON ai_task_bridge.job_events
  FOR INSERT TO ai_task_b00106_failure_writer_dev
  WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
    AND (
      (kind='B00106_POSTNATIVE_NONCE_USED' AND sender='cst-dev-postnative-writer')
      OR (kind='WORKER_FAILED' AND sender='gpt02-dev')
    ));
CREATE POLICY b00106_ack_event_insert ON ai_task_bridge.job_events
  FOR INSERT TO ai_task_b00106_ack_writer_dev
  WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
    AND kind='CALLBACK_ACK' AND sender<>'gpt02-dev');

-- Verify dormant state and exclusions before transaction COMMIT.
DO $verify$
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_roles
      WHERE rolname IN ('ai_task_b00106_failure_writer_dev',
                        'ai_task_b00106_ack_writer_dev')
        AND NOT rolcanlogin AND rolconnlimit=0 AND NOT rolsuper
        AND NOT rolbypassrls AND NOT rolinherit AND NOT rolcreatedb
        AND NOT rolcreaterole AND NOT rolreplication) <> 2 OR
     EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members am
       JOIN pg_catalog.pg_roles r ON r.oid=am.member
       WHERE r.rolname IN ('ai_task_b00106_failure_writer_dev',
                           'ai_task_b00106_ack_writer_dev')) THEN
    RAISE EXCEPTION 'B00106_WRITER_NOLOGIN_CUSTODY_NOT_VERIFIED';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_policies
      WHERE policyname LIKE 'b00106_%'
        AND (
          'ai_task_b00106_failure_writer_dev'=ANY(roles)
          OR 'ai_task_b00106_ack_writer_dev'=ANY(roles)
        )) <> 13 THEN
    RAISE EXCEPTION 'B00106_WRITER_POLICY_SET_NOT_EXACT';
  END IF;
  -- Staging must also prove the effective UPDATE columns are exactly the
  -- mutation columns used by the signed result and ACK CAS transactions.
  -- Table-level UPDATE is forbidden even when job-scoped RLS is present.
  IF has_table_privilege('ai_task_b00106_failure_writer_dev',
       'public.autonomous_batch_jobs','UPDATE')
    OR has_table_privilege('ai_task_b00106_failure_writer_dev',
       'ai_task_bridge.jobs','UPDATE')
    OR has_table_privilege('ai_task_b00106_ack_writer_dev',
       'ai_task_bridge.jobs','UPDATE')
    OR has_any_column_privilege('ai_task_b00106_ack_writer_dev',
       'public.autonomous_batch_jobs','UPDATE')
    OR has_any_column_privilege('ai_task_b00106_failure_writer_dev',
       'ai_task_bridge.job_events','UPDATE')
    OR has_any_column_privilege('ai_task_b00106_ack_writer_dev',
       'ai_task_bridge.job_events','UPDATE')
    OR (SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname::text)
         FILTER (WHERE has_column_privilege('ai_task_b00106_failure_writer_dev',
           a.attrelid,a.attnum,'UPDATE')),ARRAY[]::text[])
        FROM pg_catalog.pg_attribute a
        WHERE a.attrelid='public.autonomous_batch_jobs'::regclass
          AND a.attnum>0 AND NOT a.attisdropped)
       IS DISTINCT FROM ARRAY['checkpoint','evidence','status','updated_at']::text[]
    OR (SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname::text)
         FILTER (WHERE has_column_privilege('ai_task_b00106_failure_writer_dev',
           a.attrelid,a.attnum,'UPDATE')),ARRAY[]::text[])
        FROM pg_catalog.pg_attribute a
        WHERE a.attrelid='ai_task_bridge.jobs'::regclass
          AND a.attnum>0 AND NOT a.attisdropped)
       IS DISTINCT FROM ARRAY['result_summary','status','updated_at']::text[]
    OR (SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname::text)
         FILTER (WHERE has_column_privilege('ai_task_b00106_ack_writer_dev',
           a.attrelid,a.attnum,'UPDATE')),ARRAY[]::text[])
        FROM pg_catalog.pg_attribute a
        WHERE a.attrelid='ai_task_bridge.jobs'::regclass
          AND a.attnum>0 AND NOT a.attisdropped)
       IS DISTINCT FROM ARRAY['callback_received_at','result_verified_at',
                              'status','updated_at']::text[]
  THEN
    RAISE EXCEPTION 'B00106_WRITER_EFFECTIVE_UPDATE_COLUMNS_MISMATCH';
  END IF;
END $verify$;
COMMIT;
