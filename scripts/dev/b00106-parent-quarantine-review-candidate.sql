-- REVIEW CANDIDATE ONLY: permanently quarantine the exact historical bridge.
-- No new worker, signer, credential, ledger, permission grant, or auto-migration.
-- The live gate requires explicit independent approval of the exact old bytes.
-- Database fence is not proof of host/process exclusion.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
SET LOCAL TIME ZONE 'UTC';
DO $gate$
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR NOT (
   (current_database()='postgres' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
    AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw'
    AND current_setting('cst.b00106_parent_quarantine_approval',true)='EXPLICIT_REVIEWED_CST_DEV_PARENT_QUARANTINE_ONCE')
   OR (current_database()='b00106_successor_registry_qa'
    AND current_setting('cst.b00106_parent_quarantine_fixture',true)='DISPOSABLE_ONLY')
 ) IS TRUE THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_EXPLICIT_GATE_REQUIRED'; END IF;
 IF to_regprocedure('ai_task_bridge.b00106_frozen_parent_guard()') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgname LIKE 'b00106_frozen_parent_%')
 THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_ALREADY_PRESENT'; END IF;
END $gate$;
-- Serialize the one-time transition against all legacy writes, including
-- heartbeat and event-only writers. No live table is touched if any lock fails.
LOCK TABLE public.autonomous_batch_jobs,ai_task_bridge.jobs,ai_task_bridge.job_events,
 ai_task_bridge.sessions,public.autonomous_batch_dispatch_outbox IN SHARE ROW EXCLUSIVE MODE;
DO $check$
DECLARE parent ai_task_bridge.jobs%ROWTYPE; h text; row_hash text; fence_hash text; t timestamptz;
BEGIN
 SELECT * INTO STRICT parent FROM ai_task_bridge.jobs WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' FOR UPDATE;
 t:=clock_timestamp();
 IF parent.source<>'OPENCLAW' OR parent.external_id<>'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'
 OR parent.status<>'RUNNING' OR parent.owner IS DISTINCT FROM 'gpt02-dev'
 OR parent.lease_token IS NULL OR parent.lease_until IS NULL OR parent.lease_until>=t
 OR parent.callback_id IS NOT NULL OR parent.callback_received_at IS NOT NULL
 OR parent.result_verified_at IS NOT NULL OR parent.result_summary IS NOT NULL
 OR (SELECT count(*) FROM ai_task_bridge.jobs WHERE source='OPENCLAW' AND external_id=parent.external_id)<>1
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE idempotency_key='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'
    OR external_id LIKE 'b00106-successor:%')
 THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_STATE_CHANGED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.autonomous_batch_jobs j JOIN public.autonomous_batches a ON a.id=j.batch_id
 WHERE j.batch_id='cca69bba-0582-474b-aec8-1c478afbf09e' AND a.company_id='default'
 AND j.job_key='B001-06' AND j.status='PENDING' AND j.bridge_job_id=parent.id
 AND j.bridge_callback_id='b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c')
 OR NOT EXISTS(SELECT 1 FROM public.autonomous_batch_dispatch_outbox
 WHERE batch_id='cca69bba-0582-474b-aec8-1c478afbf09e' AND job_key='B001-06' AND status='DELIVERED')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id=parent.id AND last_seen_at>t-interval '5 minutes')
 THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_LINK_OR_SESSION_CHANGED'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=parent.id)<>13
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=parent.id AND kind='JOB_CLAIMED')<>3
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE job_id=parent.id AND kind IN ('WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK'))
 THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_HISTORY_CHANGED'; END IF;
 SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY e.received_at,e.id)::text,'UTF8')),'hex')
 INTO h FROM ai_task_bridge.job_events e WHERE job_id=parent.id;
 row_hash:=encode(sha256(convert_to(to_jsonb(parent)::text,'UTF8')),'hex');
 fence_hash:=encode(sha256(convert_to(parent.lease_token::text,'UTF8')),'hex');
 IF current_database()='postgres' THEN
  IF row_hash IS DISTINCT FROM '0801587c9631c1f3a8b7068481653d4461551a4ed770787675fb4fe32539c3ee'
   OR h IS DISTINCT FROM 'f5a21f41c732fcf66403e08c1ae83b3e9796fab0305cb98600b5929c2d230cf5'
   OR fence_hash IS DISTINCT FROM 'c045cf6f6ab25e20dc17ff51adc8db8148f9042491ba5ab768e838b7e515456e'
  THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_REVIEWED_DIGEST_MISMATCH'; END IF;
 ELSE
  IF row_hash IS DISTINCT FROM current_setting('cst.b00106_fixture_parent_sha',true)
   OR h IS DISTINCT FROM current_setting('cst.b00106_fixture_history_sha',true)
   OR fence_hash IS DISTINCT FROM current_setting('cst.b00106_fixture_fence_sha',true)
  THEN RAISE EXCEPTION 'B00106_PARENT_QUARANTINE_FIXTURE_DIGEST_MISMATCH'; END IF;
 END IF;
 -- The ONLY historical mutation: change RUNNING to BLOCKED and update timestamp.
 -- Retain old owner, token, lease, all 13 event rows and original batch link.
 UPDATE ai_task_bridge.jobs SET status='BLOCKED',updated_at=t WHERE id=parent.id;
END $check$;
CREATE FUNCTION ai_task_bridge.b00106_frozen_parent_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog
AS $guard$
DECLARE p constant text:='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 a constant text:='cca69bba-0582-474b-aec8-1c478afbf09e';
 x constant text:='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06';
 o jsonb; n jsonb; old_match boolean:=false; new_match boolean:=false;
BEGIN
 IF TG_OP='TRUNCATE' THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_FROZEN_PARENT_TRUNCATE_DENIED';
 END IF;
 IF TG_OP<>'INSERT' THEN o:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN n:=to_jsonb(NEW); END IF;
 IF TG_TABLE_SCHEMA='ai_task_bridge' AND TG_TABLE_NAME='jobs' THEN
  old_match:=o->>'id'=p OR (o->>'source'='OPENCLAW' AND lower(o->>'external_id')=lower(x));
  new_match:=n->>'id'=p OR (n->>'source'='OPENCLAW' AND lower(n->>'external_id')=lower(x));
 ELSIF TG_TABLE_SCHEMA='ai_task_bridge' AND TG_TABLE_NAME IN ('job_events','sessions') THEN
  old_match:=o->>'job_id'=p; new_match:=n->>'job_id'=p;
 ELSIF TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='autonomous_batch_dispatch_outbox' THEN
  old_match:=o->>'batch_id'=a AND upper(o->>'job_key')='B001-06';
  new_match:=n->>'batch_id'=a AND upper(n->>'job_key')='B001-06';
 ELSIF TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='autonomous_batch_jobs' THEN
  old_match:=(o->>'batch_id'=a AND upper(o->>'job_key')='B001-06') OR o->>'bridge_job_id'=p;
  new_match:=(n->>'batch_id'=a AND upper(n->>'job_key')='B001-06') OR n->>'bridge_job_id'=p;
  -- The logical job will eventually be accepted through a separately
  -- reviewed successor proof. Its historical link/identity can never move.
  IF TG_OP='UPDATE' AND old_match AND new_match AND
   (o->>'batch_id',o->>'job_key',o->>'bridge_job_id',o->>'bridge_callback_id')
    IS NOT DISTINCT FROM
   (n->>'batch_id',n->>'job_key',n->>'bridge_job_id',n->>'bridge_callback_id')
  THEN RETURN NEW; END IF;
 ELSE
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_FROZEN_PARENT_WRONG_RELATION';
 END IF;
 IF old_match OR new_match THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_FROZEN_PARENT_NO_GO';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_frozen_parent_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER b00106_frozen_parent_jobs_row BEFORE INSERT OR UPDATE OR DELETE ON ai_task_bridge.jobs
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
CREATE TRIGGER b00106_frozen_parent_jobs_truncate BEFORE TRUNCATE ON ai_task_bridge.jobs
 FOR EACH STATEMENT EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
ALTER TABLE ai_task_bridge.jobs ENABLE ALWAYS TRIGGER b00106_frozen_parent_jobs_row;
ALTER TABLE ai_task_bridge.jobs ENABLE ALWAYS TRIGGER b00106_frozen_parent_jobs_truncate;
CREATE TRIGGER b00106_frozen_parent_events_row BEFORE INSERT OR UPDATE OR DELETE ON ai_task_bridge.job_events
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
CREATE TRIGGER b00106_frozen_parent_events_truncate BEFORE TRUNCATE ON ai_task_bridge.job_events
 FOR EACH STATEMENT EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
ALTER TABLE ai_task_bridge.job_events ENABLE ALWAYS TRIGGER b00106_frozen_parent_events_row;
ALTER TABLE ai_task_bridge.job_events ENABLE ALWAYS TRIGGER b00106_frozen_parent_events_truncate;
CREATE TRIGGER b00106_frozen_parent_sessions_row BEFORE INSERT OR UPDATE OR DELETE ON ai_task_bridge.sessions
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
CREATE TRIGGER b00106_frozen_parent_sessions_truncate BEFORE TRUNCATE ON ai_task_bridge.sessions
 FOR EACH STATEMENT EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
ALTER TABLE ai_task_bridge.sessions ENABLE ALWAYS TRIGGER b00106_frozen_parent_sessions_row;
ALTER TABLE ai_task_bridge.sessions ENABLE ALWAYS TRIGGER b00106_frozen_parent_sessions_truncate;
CREATE TRIGGER b00106_frozen_parent_batch_row BEFORE INSERT OR UPDATE OR DELETE ON public.autonomous_batch_jobs
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
CREATE TRIGGER b00106_frozen_parent_batch_truncate BEFORE TRUNCATE ON public.autonomous_batch_jobs
 FOR EACH STATEMENT EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
ALTER TABLE public.autonomous_batch_jobs ENABLE ALWAYS TRIGGER b00106_frozen_parent_batch_row;
ALTER TABLE public.autonomous_batch_jobs ENABLE ALWAYS TRIGGER b00106_frozen_parent_batch_truncate;
CREATE TRIGGER b00106_frozen_parent_outbox_row BEFORE INSERT OR UPDATE OR DELETE ON public.autonomous_batch_dispatch_outbox
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
CREATE TRIGGER b00106_frozen_parent_outbox_truncate BEFORE TRUNCATE ON public.autonomous_batch_dispatch_outbox
 FOR EACH STATEMENT EXECUTE FUNCTION ai_task_bridge.b00106_frozen_parent_guard();
ALTER TABLE public.autonomous_batch_dispatch_outbox ENABLE ALWAYS TRIGGER b00106_frozen_parent_outbox_row;
ALTER TABLE public.autonomous_batch_dispatch_outbox ENABLE ALWAYS TRIGGER b00106_frozen_parent_outbox_truncate;
-- No role/ACL change. A DBA with DDL power is outside this application fence.
COMMIT;
