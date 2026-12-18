-- TWO-POLICY ACK READBACK REVIEW CANDIDATE ONLY. Not an auto-migration; DO NOT run against live CST-DEV without separate approval.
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
  RAISE EXCEPTION 'B00106_ACK_SCOPE_EXACT_ADMIN_PG17_REQUIRED'; END IF;
 fixture:=current_database()='b00106_successor_registry_qa'
  AND current_setting('cst.b00106_successor_fixture',true) IS NOT DISTINCT FROM 'DISPOSABLE_REGISTRY_ONLY'
  AND coalesce(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet,false)
  AND coalesce(current_setting('cst.verified_supabase_project_ref',true),'')='';
 IF fixture AND current_setting('cst.b00106_replacement_ack_scope_review',true)
     IS NOT DISTINCT FROM 'FIXTURE_ONLY_ROLLBACK' THEN RETURN; END IF;
 IF current_database()<>'postgres'
 OR coalesce(current_setting('cst.b00106_successor_fixture',true),'')<>''
 OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
 OR current_setting('cst.b00106_replacement_ack_scope_review',true) IS DISTINCT FROM 'EXPLICIT_CSTDEV_ROLLBACK_REVIEWED'
 THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED'; END IF;
 IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
  RAISE EXCEPTION 'B00106_ACK_SCOPE_MIGRATION_LINEAGE_REQUIRED'; END IF;
 SELECT count(*) INTO n FROM supabase_migrations.schema_migrations
 WHERE (version='20261207175104' AND name='b00106_v2_custodian_event13_nologin_stage_dev_20261208')
 OR (version='20261207192103' AND name='b00106_event13_writer_expired_nologin_guard_dev_20261208')
 OR (version='20261209090638' AND name='b00106_v2_exact_action_dormant_otp_ledgers_20261209');
 IF n<>3 THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_MIGRATION_LINEAGE_MISMATCH'; END IF;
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
 THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_OBSERVER_MUST_REMAIN_EXPIRED_AND_DISCONNECTED'; END IF;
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
 THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_HISTORICAL_STATE_CHANGED'; END IF;
END $live_state$;
DO $scope_before$
DECLARE n bigint; digest text; r record; t record; cols text[]; checked integer:=0;
BEGIN
 SELECT * INTO r FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev';
 IF NOT FOUND OR NOT r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolinherit
 OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)
 OR has_schema_privilege(r.oid,'public','CREATE') OR has_schema_privilege(r.oid,'ai_task_bridge','CREATE')
 THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_PRINCIPAL_DRIFT'; END IF;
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
  THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_RELATION_PRIVILEGE_DRIFT'; END IF;
 END LOOP;
 IF checked<>6 THEN RAISE EXCEPTION 'B00106_ACK_SCOPE_RELATION_COUNT_DRIFT'; END IF;
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox'])
 AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 THEN
  RAISE EXCEPTION 'B00106_ACK_SCOPE_BEFORE_FINGERPRINT_MISMATCH'; END IF;
END $scope_before$;
DO $capture$
DECLARE n integer; digest text; unchanged text;
BEGIN
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex'),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',CASE WHEN schemaname='ai_task_bridge' AND tablename='job_events' AND policyname IN ('b00106_successor_events_guard','b00106_successor_events_read') THEN NULL ELSE qual END,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest,unchanged
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR (SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname='ai_task_bridge' AND tablename='job_events' AND policyname IN ('b00106_successor_events_guard','b00106_successor_events_read') AND cmd='SELECT' AND roles=ARRAY['ai_task_b00106_observer_dev'::name])<>2 THEN
  RAISE EXCEPTION 'B00106_ACK_SCOPE_TARGET_POLICY_DRIFT'; END IF;
 PERFORM set_config('cst.b00106_ack_scope_tx_before',digest,true);
 PERFORM set_config('cst.b00106_ack_scope_tx_unchanged',unchanged,true);
END $capture$;
-- Exact pre-state proof: recompile fixed apply expressions and require the catalog to be unchanged.
-- If any target or unrelated policy drifted, this transaction aborts and restores the original catalog.
ALTER POLICY b00106_successor_events_guard ON ai_task_bridge.job_events
 USING ((((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text))) OR (job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND j.external_id='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')));
ALTER POLICY b00106_successor_events_read ON ai_task_bridge.job_events
 USING ((((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text))) OR (job_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'::uuid AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_events.job_id AND j.source='OPENCLAW' AND j.idempotency_key='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819' AND j.external_id='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819:6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')));
DO $verify_inverse$
DECLARE n integer; digest text; unchanged text;
BEGIN
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex'),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',CASE WHEN schemaname='ai_task_bridge' AND tablename='job_events' AND policyname IN ('b00106_successor_events_guard','b00106_successor_events_read') THEN NULL ELSE qual END,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest,unchanged
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR unchanged IS DISTINCT FROM current_setting('cst.b00106_ack_scope_tx_unchanged',true)
 OR digest IS DISTINCT FROM current_setting('cst.b00106_ack_scope_tx_before',true) THEN
  RAISE EXCEPTION 'B00106_ACK_SCOPE_INVERSE_FINGERPRINT_MISMATCH'; END IF;
 RAISE NOTICE 'B00106_ACK_SCOPE_INVERSE_FINGERPRINT=%',digest;
END $verify_inverse$;
ALTER POLICY b00106_successor_events_guard ON ai_task_bridge.job_events
 USING (((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)));
ALTER POLICY b00106_successor_events_read ON ai_task_bridge.job_events
 USING (((EXISTS ( SELECT 1
   FROM ai_task_bridge.jobs j
  WHERE ((j.id = job_events.job_id) AND (j.source = 'OPENCLAW'::text) AND (((j.id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06'::text)) OR ((j.id = '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid) AND (j.external_id = 'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05'::text)) OR ((j.id <> ALL (ARRAY['978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid, '11a51a2c-05f6-4a4f-972a-6b88f19b6e7d'::uuid, 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid])) AND (j.idempotency_key = 'b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND (j.external_id = ('b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c:'::text || (j.id)::text))))))) OR (event_id = 'b00106-successor-replacement-reserved-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819'::text)));
DO $verify_rollback$
DECLARE n integer; digest text; unchanged text;
BEGIN
 SELECT count(*),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex'),encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,'roles',roles::text,'cmd',cmd,'qual',CASE WHEN schemaname='ai_task_bridge' AND tablename='job_events' AND policyname IN ('b00106_successor_events_guard','b00106_successor_events_read') THEN NULL ELSE qual END,'check',with_check) ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') INTO n,digest,unchanged
 FROM pg_catalog.pg_policies WHERE schemaname||'.'||tablename=ANY(ARRAY['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs','ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']) AND ('ai_task_b00106_observer_dev'::name=ANY(roles) OR 'public'::name=ANY(roles));
 IF n<>15 OR unchanged IS DISTINCT FROM current_setting('cst.b00106_ack_scope_tx_unchanged',true)
 OR digest IS DISTINCT FROM '50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385' THEN
  RAISE EXCEPTION 'B00106_ACK_SCOPE_ROLLBACK_FINGERPRINT_MISMATCH'; END IF;
 RAISE NOTICE 'B00106_ACK_SCOPE_ROLLBACK_FINGERPRINT=%',digest;
END $verify_rollback$;
COMMIT;
