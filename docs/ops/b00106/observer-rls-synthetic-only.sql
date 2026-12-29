-- CST-DEV Batch001 B001-06, REVIEW ONLY. NOT a live migration.
-- This file must ONLY run against a disposable PostgreSQL fixture. It is
-- intentionally not stored in supabase/migrations or api-server/migrations.
-- Never replace an existing production/DEV RLS policy with a broad one.
BEGIN;
DO $guard$
BEGIN
  IF current_setting('cst.b00106_synthetic_fixture',true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'B00106_SYNTHETIC_FIXTURE_ONLY';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev') THEN
    RAISE EXCEPTION 'B00106_OBSERVER_ALREADY_EXISTS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='aicore_dev_runtime' AND rolbypassrls=false) THEN
    RAISE EXCEPTION 'B00106_CORE_EXISTING_ROLE_CHANGED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_task_hostinger' AND rolbypassrls=true) THEN
    RAISE EXCEPTION 'B00106_HOSTINGER_EXISTING_ROLE_CHANGED';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('public.autonomous_batches'::regclass,'public.autonomous_batch_jobs'::regclass) AND relrowsecurity) THEN
    RAISE EXCEPTION 'B00106_BATCH_RLS_BASELINE_CHANGED';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('ai_task_bridge.jobs'::regclass,'ai_task_bridge.job_events'::regclass) AND NOT relrowsecurity) THEN
    RAISE EXCEPTION 'B00106_BRIDGE_RLS_BASELINE_CHANGED';
  END IF;
END $guard$;

-- Stage an INERT non-login identity: no password and no ability to connect.
-- Subsequent LOGIN / TLS credential custody is deliberately excluded.
CREATE ROLE ai_task_b00106_observer_dev
  NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION;
ALTER ROLE ai_task_b00106_observer_dev SET default_transaction_read_only=on;
GRANT USAGE ON SCHEMA public,ai_task_bridge TO ai_task_b00106_observer_dev;
GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,
  ai_task_bridge.jobs,ai_task_bridge.job_events TO ai_task_b00106_observer_dev;

-- Preserve the *existing*, already granted CRUD scope of aicore_dev_runtime.
-- The WITH CHECK and USING true policies do not extend its table grants,
-- but a real activation still needs independent impact/tenant-isolation review.
CREATE POLICY b00106_keep_existing_core_batches
 ON public.autonomous_batches FOR ALL TO aicore_dev_runtime
 USING (true) WITH CHECK (true);
CREATE POLICY b00106_keep_existing_core_batch_jobs
 ON public.autonomous_batch_jobs FOR ALL TO aicore_dev_runtime
 USING (true) WITH CHECK (true);

-- New principal sees exactly ONE authorized batch and ONE job.
CREATE POLICY b00106_observer_batch
 ON public.autonomous_batches FOR SELECT TO ai_task_b00106_observer_dev
 USING (id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND company_id='default');
CREATE POLICY b00106_observer_batch_job
 ON public.autonomous_batch_jobs FOR SELECT TO ai_task_b00106_observer_dev
 USING (batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key='B001-06');
CREATE POLICY b00106_observer_bridge
 ON ai_task_bridge.jobs FOR SELECT TO ai_task_b00106_observer_dev
 USING (id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
        AND source='OPENCLAW'
        AND external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06');
CREATE POLICY b00106_observer_events
 ON ai_task_bridge.job_events FOR SELECT TO ai_task_b00106_observer_dev
 USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);

-- The bridge tables keep their existing RLS state and existing monitoring
-- policies. The two batch tables get row protection, not a global grant.
ALTER TABLE public.autonomous_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomous_batch_jobs ENABLE ROW LEVEL SECURITY;
COMMIT;
