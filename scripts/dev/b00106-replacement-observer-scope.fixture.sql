-- Source-only CST-DEV proposal. Deliberately executable ONLY in the existing disposable registry QA database.
-- Never use this file as a production or live CST-DEV migration. No grants, roles, or row mutations.
BEGIN;
DO $guard$
DECLARE n bigint; digest text;
BEGIN
 IF current_database()<>'b00106_successor_registry_qa'
 OR current_user<>'postgres' OR session_user<>'postgres'
 OR current_setting('cst.b00106_successor_fixture',true) IS DISTINCT FROM 'DISPOSABLE_REGISTRY_ONLY'
 OR NOT coalesce(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet,false)
 THEN RAISE EXCEPTION 'B00106_REPLACEMENT_SCOPE_DISPOSABLE_FIXTURE_ONLY'; END IF;
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies
 WHERE (schemaname||'.'||tablename)=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox'])
 AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR digest<>'ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4' THEN
  RAISE EXCEPTION 'B00106_REPLACEMENT_SCOPE_BASELINE_DRIFT'; END IF;
END $guard$;
ALTER POLICY b00106_successor_events_guard ON ai_task_bridge.job_events
 USING (((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)));
ALTER POLICY b00106_successor_events_read ON ai_task_bridge.job_events
 USING (((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)));
ALTER POLICY b00106_successor_bridge_guard ON ai_task_bridge.jobs
 USING ((((source = 'OPENCLAW'::text) AND (((id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (id)::text))))) OR (id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid) OR ((source = 'OPENCLAW'::text) AND (idempotency_key = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)) OR (external_id = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::text)));
ALTER POLICY b00106_successor_bridge_read ON ai_task_bridge.jobs
 USING ((((source = 'OPENCLAW'::text) AND (((id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (id)::text))))) OR (id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid) OR ((source = 'OPENCLAW'::text) AND (idempotency_key = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)) OR (external_id = 'b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::text)));
ALTER POLICY b00106_successor_sessions_guard ON ai_task_bridge.sessions
 USING (((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) OR (job_id = '279452c5-0ba9-4ddc-8666-b4bd6aa58819'::uuid) OR (job_id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid)));
ALTER POLICY b00106_successor_sessions_read ON ai_task_bridge.sessions
 USING (((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) OR (job_id = '279452c5-0ba9-4ddc-8666-b4bd6aa58819'::uuid) OR (job_id = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid)));
DO $guard$
DECLARE n bigint; digest text;
BEGIN
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies
 WHERE (schemaname||'.'||tablename)=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox'])
 AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR digest<>'50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385' THEN
  RAISE EXCEPTION 'B00106_REPLACEMENT_SCOPE_CANDIDATE_FINGERPRINT_MISMATCH'; END IF;
END $guard$;
COMMIT;
