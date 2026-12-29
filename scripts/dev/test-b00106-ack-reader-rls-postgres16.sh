#!/usr/bin/env bash
# Disposable PostgreSQL 16, synthetic B001-06 ACK-stage RLS. NEVER hosted.
set -euo pipefail
docker image inspect postgres:16-alpine >/dev/null
container="b00106-ack-reader-pg16-$RANDOM-$$"
cleanup(){ docker rm -f "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
docker run -d --rm --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
psql(){ docker exec "$container" psql -X -w -qAt -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 -c "$1"; }
reader(){ docker exec "$container" psql -X -w -qAt -h 127.0.0.1 -U ai_task_b00106_observer_dev -d postgres -v ON_ERROR_STOP=1 -c "$1"; }
ready=false
for _ in $(seq 1 75); do
 if psql 'SELECT 1' 2>/dev/null|grep -qx 1;then ready=true;break;fi
 sleep 0.2
done
test "$ready" = true
batch=cca69bba-0582-474b-aec8-1c478afbf09e
bridge=978fd789-c82f-487a-8a6c-ba5039f0bf5c
other=00000000-0000-4000-8000-000000000007
psql "CREATE ROLE ai_task_b00106_observer_dev LOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA ai_task_bridge;
CREATE TABLE public.autonomous_batches(id uuid PRIMARY KEY,company_id text);
CREATE TABLE public.autonomous_batch_jobs(batch_id uuid,job_key text,status text,evidence jsonb,bridge_job_id uuid,bridge_callback_id text);
CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY,source text,external_id text,status text,owner text,callback_id text,result_summary text,callback_received_at timestamptz,result_verified_at timestamptz);
CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY,job_id uuid,event_id text,kind text,sender text,payload jsonb,received_at timestamptz);
GRANT USAGE ON SCHEMA public,ai_task_bridge TO ai_task_b00106_observer_dev;
GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,ai_task_bridge.jobs,ai_task_bridge.job_events TO ai_task_b00106_observer_dev;
ALTER TABLE public.autonomous_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomous_batch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.job_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY b00106_observer_batch ON public.autonomous_batches FOR SELECT TO ai_task_b00106_observer_dev USING (id='$batch'::uuid AND company_id='default');
CREATE POLICY b00106_observer_batch_job ON public.autonomous_batch_jobs FOR SELECT TO ai_task_b00106_observer_dev USING (batch_id='$batch'::uuid AND job_key='B001-06');
CREATE POLICY b00106_observer_bridge ON ai_task_bridge.jobs FOR SELECT TO ai_task_b00106_observer_dev USING (id='$bridge'::uuid AND source='OPENCLAW' AND external_id='batch:$batch:job:B001-06');
CREATE POLICY b00106_observer_events ON ai_task_bridge.job_events FOR SELECT TO ai_task_b00106_observer_dev USING (job_id='$bridge'::uuid);
INSERT INTO public.autonomous_batches VALUES('$batch','default');
INSERT INTO public.autonomous_batch_jobs VALUES('$batch','B001-06','PENDING','[]','$bridge','b00106-owner-$bridge'),('$batch','B001-07','PENDING','[]','$other','other');
INSERT INTO ai_task_bridge.jobs VALUES('$bridge','OPENCLAW','batch:$batch:job:B001-06','RUNNING','gpt02-dev',null,null,null,null),('$other','OPENCLAW','batch:$batch:job:B001-07','RUNNING','gpt02-dev',null,null,null,null);
INSERT INTO ai_task_bridge.job_events VALUES(gen_random_uuid(),'$bridge','synthetic-b00106','JOB_CREATED','OPENCLAW','{}',now()),(gen_random_uuid(),'$other','synthetic-b00107','JOB_CREATED','OPENCLAW','{}',now());" >/dev/null
test "$(reader 'SELECT session_user||chr(124)||current_user')" = 'ai_task_b00106_observer_dev|ai_task_b00106_observer_dev'
test "$(reader 'SELECT count(*) FROM public.autonomous_batch_jobs')" = 1
test "$(reader 'SELECT count(*) FROM ai_task_bridge.jobs')" = 1
test "$(reader 'SELECT count(*) FROM ai_task_bridge.job_events')" = 1
psql "UPDATE public.autonomous_batch_jobs SET status='FAILED' WHERE batch_id='$batch' AND job_key='B001-06';UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id='b00106-owner-$bridge' WHERE id='$bridge';" >/dev/null
after=$(reader "SELECT j.status||chr(124)||b.status||chr(124)||b.callback_id FROM public.autonomous_batches a JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id='$batch' AND a.company_id='default' AND j.job_key='B001-06'")
test "$after" = "FAILED|WAITING_FOR_ACK|b00106-owner-$bridge"
test "$(reader "SELECT count(*) FROM public.autonomous_batch_jobs WHERE job_key='B001-07'")" = 0
if reader "UPDATE ai_task_bridge.jobs SET status='COMPLETED' WHERE id='$bridge'" >/dev/null 2>&1;then echo 'ERROR: observer UPDATE bypass' >&2;exit 1;fi
if reader "INSERT INTO ai_task_bridge.job_events(id,job_id,event_id,kind,sender,payload) VALUES(gen_random_uuid(),'$bridge','attack','CALLBACK_ACK','fake','{}')" >/dev/null 2>&1;then echo 'ERROR: observer INSERT bypass' >&2;exit 1;fi
echo 'PASS isolated ACK-stage direct PostgreSQL reader RLS after FAILED/WAITING_FOR_ACK; other jobs and DML denied'
