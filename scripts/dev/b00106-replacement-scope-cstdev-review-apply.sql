-- REVIEW CANDIDATE ONLY. Not an auto-migration; DO NOT run against live CST-DEV without separate approval.
-- External authenticated Supabase project selection MUST be xssrfshdrtdfupgqwfdw.
-- Caller-set GUCs and policy/migration fingerprints alone do NOT authenticate a project or Owner.
-- No role renewal/grants, row mutation, reservation, execution, worker, ACK, or deployment.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog,public;
DO $project$
DECLARE fixture boolean; n integer;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres'
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN
  RAISE EXCEPTION 'B00106_SCOPE_EXACT_ADMIN_PG17_REQUIRED'; END IF;
 fixture:=current_database()='b00106_successor_registry_qa'
  AND current_setting('cst.b00106_successor_fixture',true) IS NOT DISTINCT FROM 'DISPOSABLE_REGISTRY_ONLY'
  AND coalesce(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet,false)
  AND coalesce(current_setting('cst.verified_supabase_project_ref',true),'')='';
 IF fixture AND current_setting('cst.b00106_replacement_scope_review',true)
     IS NOT DISTINCT FROM 'FIXTURE_ONLY_APPLY' THEN RETURN; END IF;
 IF current_database()<>'postgres'
 OR coalesce(current_setting('cst.b00106_successor_fixture',true),'')<>''
 OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
 OR current_setting('cst.b00106_replacement_scope_review',true) IS DISTINCT FROM 'EXPLICIT_CSTDEV_APPLY_REVIEWED'
 THEN RAISE EXCEPTION 'B00106_SCOPE_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED'; END IF;
 IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
  RAISE EXCEPTION 'B00106_SCOPE_MIGRATION_LINEAGE_REQUIRED'; END IF;
 SELECT count(*) INTO n FROM supabase_migrations.schema_migrations
 WHERE (version='20261207175104' AND name='b00106_v2_custodian_event13_nologin_stage_dev_20261208')
 OR (version='20261207192103' AND name='b00106_event13_writer_expired_nologin_guard_dev_20261208')
 OR (version='20261209090638' AND name='b00106_v2_exact_action_dormant_otp_ledgers_20261209');
 IF n<>3 THEN RAISE EXCEPTION 'B00106_SCOPE_MIGRATION_LINEAGE_MISMATCH'; END IF;
END $project$;
-- Stable pre/post catalog for all six relations; fail immediately on contention.
LOCK TABLE ai_task_bridge.job_events,ai_task_bridge.jobs,ai_task_bridge.sessions,
 public.autonomous_batch_dispatch_outbox,public.autonomous_batch_jobs,public.autonomous_batches
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $live_state$
BEGIN
 IF current_database()='b00106_successor_registry_qa' THEN RETURN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'
  AND rolvaliduntil IS NOT NULL AND rolvaliduntil<clock_timestamp())
 OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='ai_task_b00106_observer_dev')
 THEN RAISE EXCEPTION 'B00106_SCOPE_OBSERVER_MUST_REMAIN_EXPIRED_AND_DISCONNECTED'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.jobs WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c' AND status='BLOCKED')<>1
 OR (SELECT count(*) FROM ai_task_bridge.jobs WHERE id='279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND status='FAILED')<>1
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c')<>13
 OR (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='279452c5-0ba9-4ddc-8666-b4bd6aa58819')<>3
 OR EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id IN ('978fd789-c82f-487a-8a6c-ba5039f0bf5c','279452c5-0ba9-4ddc-8666-b4bd6aa58819','6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'))
 OR EXISTS(SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'
  OR (source='OPENCLAW' AND idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
  OR external_id='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events WHERE event_id='b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819')
 OR (SELECT count(*) FROM public.autonomous_batch_jobs WHERE batch_id='cca69bba-0582-474b-aec8-1c478afbf09e'
 AND job_key IN ('B001-06','B001-07') AND status='PENDING')<>2
 THEN RAISE EXCEPTION 'B00106_SCOPE_HISTORICAL_STATE_CHANGED'; END IF;
END $live_state$;
DO $scope_before$
DECLARE n bigint; digest text; r record; t record; cols text[]; checked integer:=0;
BEGIN
 SELECT * INTO r FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev';
 IF NOT FOUND OR NOT r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit
 OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 OR has_schema_privilege(r.oid,'public','CREATE') OR has_schema_privilege(r.oid,'ai_task_bridge','CREATE')
 THEN RAISE EXCEPTION 'B00106_SCOPE_PRINCIPAL_DRIFT'; END IF;
 FOR t IN SELECT c.oid,c.relrowsecurity,n.nspname||'.'||c.relname AS relation
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname||'.'||c.relname=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) LOOP
  checked:=checked+1;
  SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname),'{}'::text[]) INTO cols
  FROM pg_attribute a WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
   AND has_column_privilege(r.oid,t.oid,a.attnum,'SELECT');
  IF NOT t.relrowsecurity OR has_any_column_privilege(r.oid,t.oid,'INSERT,UPDATE,REFERENCES')
  OR has_table_privilege(r.oid,t.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')
  OR (t.relation='ai_task_bridge.sessions' AND
   (has_table_privilege(r.oid,t.oid,'SELECT') OR cols IS DISTINCT FROM ARRAY['job_id','last_seen_at']))
  OR (t.relation='public.autonomous_batch_dispatch_outbox' AND
   (has_table_privilege(r.oid,t.oid,'SELECT') OR cols IS DISTINCT FROM ARRAY['batch_id','job_key','status']))
  OR (t.relation NOT IN ('ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox')
   AND (NOT has_table_privilege(r.oid,t.oid,'SELECT') OR cardinality(cols)=0))
  THEN RAISE EXCEPTION 'B00106_SCOPE_RELATION_PRIVILEGE_DRIFT'; END IF;
 END LOOP;
 IF checked<>6 THEN RAISE EXCEPTION 'B00106_SCOPE_RELATION_COUNT_DRIFT'; END IF;
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox'])
 AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR digest IS DISTINCT FROM 'ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4' THEN
  RAISE EXCEPTION 'B00106_SCOPE_BEFORE_FINGERPRINT_MISMATCH'; END IF;
END $scope_before$;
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
DO $scope_after$
DECLARE n bigint; digest text; r record; t record; cols text[]; checked integer:=0;
BEGIN
 SELECT * INTO r FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev';
 IF NOT FOUND OR NOT r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit
 OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 OR has_schema_privilege(r.oid,'public','CREATE') OR has_schema_privilege(r.oid,'ai_task_bridge','CREATE')
 THEN RAISE EXCEPTION 'B00106_SCOPE_PRINCIPAL_DRIFT'; END IF;
 FOR t IN SELECT c.oid,c.relrowsecurity,n.nspname||'.'||c.relname AS relation
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname||'.'||c.relname=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) LOOP
  checked:=checked+1;
  SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname),'{}'::text[]) INTO cols
  FROM pg_attribute a WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
   AND has_column_privilege(r.oid,t.oid,a.attnum,'SELECT');
  IF NOT t.relrowsecurity OR has_any_column_privilege(r.oid,t.oid,'INSERT,UPDATE,REFERENCES')
  OR has_table_privilege(r.oid,t.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')
  OR (t.relation='ai_task_bridge.sessions' AND
   (has_table_privilege(r.oid,t.oid,'SELECT') OR cols IS DISTINCT FROM ARRAY['job_id','last_seen_at']))
  OR (t.relation='public.autonomous_batch_dispatch_outbox' AND
   (has_table_privilege(r.oid,t.oid,'SELECT') OR cols IS DISTINCT FROM ARRAY['batch_id','job_key','status']))
  OR (t.relation NOT IN ('ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox')
   AND (NOT has_table_privilege(r.oid,t.oid,'SELECT') OR cardinality(cols)=0))
  THEN RAISE EXCEPTION 'B00106_SCOPE_RELATION_PRIVILEGE_DRIFT'; END IF;
 END LOOP;
 IF checked<>6 THEN RAISE EXCEPTION 'B00106_SCOPE_RELATION_COUNT_DRIFT'; END IF;
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox'])
 AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR digest IS DISTINCT FROM '50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385' THEN
  RAISE EXCEPTION 'B00106_SCOPE_AFTER_FINGERPRINT_MISMATCH'; END IF;
END $scope_after$;
COMMIT;
