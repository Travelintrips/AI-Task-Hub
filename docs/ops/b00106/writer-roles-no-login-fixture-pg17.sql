-- Only disposable PostgreSQL 17 test data, not a Supabase migration.
CREATE ROLE aicore_dev_runtime NOLOGIN;
CREATE ROLE ai_task_b00106_observer_dev NOLOGIN NOBYPASSRLS;
CREATE SCHEMA ai_task_bridge;
CREATE TABLE public.autonomous_batches(
 id uuid PRIMARY KEY,company_id text NOT NULL,label text,
 created_at timestamptz DEFAULT now()
);
CREATE TABLE public.autonomous_batch_jobs(
 batch_id uuid NOT NULL,job_key text NOT NULL,
 status text NOT NULL,checkpoint text,evidence jsonb DEFAULT '[]'::jsonb,
 updated_at timestamptz DEFAULT now(),bridge_job_id uuid,
 bridge_callback_id text,PRIMARY KEY(batch_id,job_key)
);
CREATE TABLE ai_task_bridge.jobs(
 id uuid PRIMARY KEY,source text NOT NULL,external_id text NOT NULL,
 owner text,status text NOT NULL,lease_token uuid,
 lease_until timestamptz,callback_id text,
 callback_received_at timestamptz,result_verified_at timestamptz,
 result_summary text,updated_at timestamptz DEFAULT now()
);
CREATE TABLE ai_task_bridge.job_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 job_id uuid NOT NULL,event_id text UNIQUE NOT NULL,
 kind text NOT NULL,sender text NOT NULL,payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 received_at timestamptz DEFAULT clock_timestamp()
);
ALTER TABLE public.autonomous_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomous_batch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.job_events ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public,ai_task_bridge TO aicore_dev_runtime,ai_task_b00106_observer_dev;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.autonomous_batches,public.autonomous_batch_jobs TO aicore_dev_runtime;
GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,
 ai_task_bridge.jobs,ai_task_bridge.job_events TO ai_task_b00106_observer_dev;
GRANT SELECT ON ai_task_bridge.jobs TO aicore_dev_runtime;
CREATE POLICY b00106_keep_existing_core_batches ON public.autonomous_batches
 FOR ALL TO aicore_dev_runtime USING (true) WITH CHECK (true);
CREATE POLICY b00106_keep_existing_core_batch_jobs ON public.autonomous_batch_jobs
 FOR ALL TO aicore_dev_runtime USING (true) WITH CHECK (true);
CREATE POLICY aicore_dev_runtime_monitor_read ON ai_task_bridge.jobs
 FOR SELECT TO aicore_dev_runtime USING (true);
CREATE POLICY b00106_observer_batch ON public.autonomous_batches
 FOR SELECT TO ai_task_b00106_observer_dev USING (
 id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND company_id='default');
CREATE POLICY b00106_observer_batch_job ON public.autonomous_batch_jobs
 FOR SELECT TO ai_task_b00106_observer_dev USING (
 batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND job_key='B001-06');
CREATE POLICY b00106_observer_bridge ON ai_task_bridge.jobs
 FOR SELECT TO ai_task_b00106_observer_dev USING (
 id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND
 source='OPENCLAW' AND
 external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06');
CREATE POLICY b00106_observer_events ON ai_task_bridge.job_events
 FOR SELECT TO ai_task_b00106_observer_dev USING (
 job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
INSERT INTO public.autonomous_batches(id,company_id,label)
 VALUES('cca69bba-0582-474b-aec8-1c478afbf09e','default','Synthetic Batch 001');
INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,status,bridge_job_id)
 VALUES
 ('cca69bba-0582-474b-aec8-1c478afbf09e','B001-05','PASS',NULL),
 ('cca69bba-0582-474b-aec8-1c478afbf09e','B001-06','PENDING',
  '978fd789-c82f-487a-8a6c-ba5039f0bf5c'),
 ('cca69bba-0582-474b-aec8-1c478afbf09e','B001-07','PENDING',
  '00000000-0000-4000-8000-000000000007');
INSERT INTO ai_task_bridge.jobs(id,source,external_id,owner,status,lease_until)
 VALUES
 ('978fd789-c82f-487a-8a6c-ba5039f0bf5c','OPENCLAW',
  'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06',
  'gpt02-dev','RUNNING',clock_timestamp()-interval '10 minutes'),
 ('00000000-0000-4000-8000-000000000007','OPENCLAW',
  'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-07',
  'gpt02-dev','RUNNING',clock_timestamp()-interval '10 minutes');
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)
 SELECT '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid,
  'synthetic-b00106-'||n::text,
  CASE WHEN n IN(2,5,8) THEN 'JOB_CLAIMED' ELSE 'OTHER' END,
  CASE WHEN n IN(2,5,8) THEN 'gpt02-dev' ELSE 'OPENCLAW' END
 FROM generate_series(1,10) n;
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)
 VALUES('00000000-0000-4000-8000-000000000007',
        'synthetic-b00107-created','JOB_CREATED','OPENCLAW');
