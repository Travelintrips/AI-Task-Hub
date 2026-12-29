-- REVIEW ONLY: atomic one-statement candidate. Separate live authorization required.
-- Existing ledger only: three action CHECK constraints and six read/insert policies.
-- No grants, row writes, role renewal, triggers, execution, or new tables.
-- Independently authenticated CST-DEV project selection is required; GUCs are not authentication.
-- Refuse contention and any replacement ledger history, including rollback.
DO $review$
DECLARE
 parent constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 old_action constant text := 'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
 v1 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1';
 v2 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2';
 v3 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V3';
 v4 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
 replacement constant text := 'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 old_check text := format('CHECK ((action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text])))',old_action,v1,v2,v3,v4);
 old_read text := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text])))',parent,old_action,v1,v2,v3,v4);
 old_insert text := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text])))',parent,old_action,v4);
 t record;
 fixture boolean; n integer; before_state jsonb; after_state jsonb; has_replacement boolean;
BEGIN
 PERFORM set_config('search_path','pg_catalog,public',true);
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
  RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_EXACT_ADMIN_REQUIRED'; END IF;
 fixture:=current_database()='b00106_successor_registry_qa'
  AND current_setting('server_version_num')::int BETWEEN 160000 AND 179999
  AND current_setting('cst.b00106_successor_fixture',true) IS NOT DISTINCT FROM 'DISPOSABLE_REGISTRY_ONLY'
  AND coalesce(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet,false)
  AND coalesce(current_setting('cst.verified_supabase_project_ref',true),'')='';
 IF fixture AND current_setting('cst.b00106_replacement_otp_fixture',true) IS NOT DISTINCT FROM 'DISPOSABLE_ONLY' THEN NULL; ELSE
 fixture:=false;
 IF current_database()<>'postgres'
 OR coalesce(current_setting('cst.b00106_successor_fixture',true),'')<>''
 OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
 OR current_setting('cst.b00106_replacement_ledger_review',true) IS DISTINCT FROM 'EXPLICIT_CSTDEV_APPLY_REVIEWED'
 THEN RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED'; END IF;
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_EXACT_ADMIN_PG17_REQUIRED'; END IF;
 IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
  RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_MIGRATION_LINEAGE_REQUIRED'; END IF;
 SELECT count(*) INTO n FROM supabase_migrations.schema_migrations
 WHERE (version='20261207175104' AND name='b00106_v2_custodian_event13_nologin_stage_dev_20261208')
 OR (version='20261207192103' AND name='b00106_event13_writer_expired_nologin_guard_dev_20261208')
 OR (version='20261209090638' AND name='b00106_v2_exact_action_dormant_otp_ledgers_20261209');
 IF n<>3 THEN RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_MIGRATION_LINEAGE_MISMATCH'; END IF;
 END IF;

 PERFORM set_config('lock_timeout','2500ms',true);
 PERFORM set_config('statement_timeout','20s',true);
 LOCK TABLE ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
  ai_task_bridge.b00106_recovery_otp_confirmations IN ACCESS EXCLUSIVE MODE NOWAIT;
 IF NOT fixture THEN
  LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,public.autonomous_batch_jobs IN SHARE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'
  AND rolvaliduntil IS NOT NULL AND rolvaliduntil<clock_timestamp())
 OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='ai_task_b00106_observer_dev')
 THEN RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_OBSERVER_MUST_REMAIN_EXPIRED_AND_DISCONNECTED'; END IF;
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
 THEN RAISE EXCEPTION 'B00106_REPLACEMENT_LEDGER_HISTORICAL_STATE_CHANGED'; END IF;
 END IF;
 IF (SELECT count(*) FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid
  WHERE x.indisunique AND x.indisvalid AND x.indisready
   AND ((i.relname='b00106_otp_historical_issue_once' AND x.indrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass)
   OR (i.relname='b00106_otp_historical_attempt_once' AND x.indrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass))
   AND pg_get_indexdef(i.oid) LIKE '%(job_id, action)%'
   AND pg_get_expr(x.indpred,x.indrelid)=format('(action <> %L::text)',v4))<>2
 OR NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid='ai_task_bridge.b00106_recovery_otp_confirmations'::regclass AND c.contype='p'
  AND pg_get_constraintdef(c.oid)='PRIMARY KEY (job_id, action)')
 OR (SELECT count(*) FROM pg_trigger tr
  WHERE NOT tr.tgisinternal AND tr.tgenabled='O'
  AND ((tr.tgrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass AND tr.tgname='b00106_otp_v4_issue_guard')
   OR (tr.tgrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass AND tr.tgname='b00106_otp_v4_attempt_guard')
   OR (tr.tgrelid='ai_task_bridge.b00106_recovery_otp_confirmations'::regclass AND tr.tgname='b00106_otp_v4_confirm_guard'))
  AND tr.tgfoid=to_regprocedure('ai_task_bridge.b00106_otp_v4_generation_guard()'))<>3
 THEN RAISE EXCEPTION 'REPLACEMENT_OTP_EXISTING_GUARD_MISSING'; END IF;
 SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner,c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.relname,k.conname,k.contype,k.convalidated,pg_get_constraintdef(k.oid)) ORDER BY c.relname,k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND k.conname<>c.relname||'_action_check'),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(c.relname,i.relname,x.indisvalid,x.indisunique,pg_get_indexdef(i.oid)) ORDER BY c.relname,i.relname) FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class c ON c.oid=x.indrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(c.relname,tr.tgname,tr.tgenabled,pg_get_triggerdef(tr.oid),pg_get_functiondef(tr.tgfoid)) ORDER BY c.relname,tr.tgname) FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND NOT tr.tgisinternal),
 'policies',(SELECT jsonb_agg(jsonb_build_array(tablename,policyname,permissive,cmd,roles::text) ORDER BY tablename,policyname) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'rows',jsonb_build_array((SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations i))) INTO before_state;
 FOR t IN SELECT * FROM (VALUES ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),
  ('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
  ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')) v(suffix,stem,writer)
 LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM ai_task_bridge.%I WHERE action=$1)','b00106_recovery_otp_'||t.suffix) INTO has_replacement USING replacement;
  IF has_replacement THEN RAISE EXCEPTION 'REPLACEMENT_OTP_APPLY_HISTORY_EXISTS'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.relrowsecurity AND c.relforcerowsecurity)
  OR NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.conname='b00106_recovery_otp_'||t.suffix||'_action_check' AND c.convalidated AND c.contype='c'
   AND pg_get_constraintdef(c.oid)=old_check)
  OR (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix)<>2
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_insert' AND p.cmd='INSERT' AND p.permissive='PERMISSIVE' AND p.qual IS NULL AND p.roles=ARRAY[t.writer::name] AND p.with_check=old_insert)
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_read' AND p.cmd='SELECT' AND p.permissive='PERMISSIVE' AND p.with_check IS NULL AND p.roles=ARRAY['ai_task_b00106_owner_approval_reader_dev'::name] AND p.qual=old_read)
  THEN RAISE EXCEPTION 'REPLACEMENT_OTP_LEDGER_LAYOUT_CHANGED'; END IF;
 END LOOP;
 -- The historical one-per-action indexes already include replacement, because
 -- only V4 is excluded. No reissue, retry or V4 trigger change in this fixture.
 FOR t IN SELECT * FROM (VALUES ('issues','issue'),('attempts','attempt'),('confirmations','confirmation')) v(suffix,stem)
 LOOP
  EXECUTE format('ALTER TABLE ai_task_bridge.%I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK(action IN (%L,%L,%L,%L,%L,%L))',
   'b00106_recovery_otp_'||t.suffix,'b00106_recovery_otp_'||t.suffix||'_action_check',
   'b00106_recovery_otp_'||t.suffix||'_action_check',old_action,v1,v2,v3,v4,replacement);
  EXECUTE format('ALTER POLICY %I ON ai_task_bridge.%I WITH CHECK(job_id=%L::uuid AND action IN (%L,%L,%L))',
   'b00106_recovery_'||t.stem||'_insert','b00106_recovery_otp_'||t.suffix,parent,old_action,v4,replacement);
  EXECUTE format('ALTER POLICY %I ON ai_task_bridge.%I USING(job_id=%L::uuid AND action IN (%L,%L,%L,%L,%L,%L))',
   'b00106_recovery_'||t.stem||'_read','b00106_recovery_otp_'||t.suffix,parent,old_action,v1,v2,v3,v4,replacement);
 END LOOP;
 old_check := format('CHECK ((action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text, %L::text])))',old_action,v1,v2,v3,v4,replacement);
 old_read := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text, %L::text])))',parent,old_action,v1,v2,v3,v4,replacement);
 old_insert := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text])))',parent,old_action,v4,replacement);
 FOR t IN SELECT * FROM (VALUES ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),
  ('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
  ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')) v(suffix,stem,writer)
 LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM ai_task_bridge.%I WHERE action=$1)','b00106_recovery_otp_'||t.suffix) INTO has_replacement USING replacement;
  IF has_replacement THEN RAISE EXCEPTION 'REPLACEMENT_OTP_APPLY_HISTORY_EXISTS'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.relrowsecurity AND c.relforcerowsecurity)
  OR NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
   AND c.conname='b00106_recovery_otp_'||t.suffix||'_action_check' AND c.convalidated AND c.contype='c'
   AND pg_get_constraintdef(c.oid)=old_check)
  OR (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix)<>2
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_insert' AND p.cmd='INSERT' AND p.permissive='PERMISSIVE' AND p.qual IS NULL AND p.roles=ARRAY[t.writer::name] AND p.with_check=old_insert)
  OR NOT EXISTS(SELECT 1 FROM pg_policies p WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_read' AND p.cmd='SELECT' AND p.permissive='PERMISSIVE' AND p.with_check IS NULL AND p.roles=ARRAY['ai_task_b00106_owner_approval_reader_dev'::name] AND p.qual=old_read)
  THEN RAISE EXCEPTION 'REPLACEMENT_OTP_LEDGER_LAYOUT_CHANGED'; END IF;
 END LOOP;

 SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner,c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.relname,k.conname,k.contype,k.convalidated,pg_get_constraintdef(k.oid)) ORDER BY c.relname,k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND k.conname<>c.relname||'_action_check'),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(c.relname,i.relname,x.indisvalid,x.indisunique,pg_get_indexdef(i.oid)) ORDER BY c.relname,i.relname) FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class c ON c.oid=x.indrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(c.relname,tr.tgname,tr.tgenabled,pg_get_triggerdef(tr.oid),pg_get_functiondef(tr.tgfoid)) ORDER BY c.relname,tr.tgname) FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND NOT tr.tgisinternal),
 'policies',(SELECT jsonb_agg(jsonb_build_array(tablename,policyname,permissive,cmd,roles::text) ORDER BY tablename,policyname) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'rows',jsonb_build_array((SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations i))) INTO after_state;
 IF after_state IS DISTINCT FROM before_state THEN RAISE EXCEPTION 'REPLACEMENT_OTP_PROTECTED_STATE_CHANGED'; END IF;
END $review$;

