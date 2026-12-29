-- REVIEW CANDIDATE: no live authorization. One atomic statement, no row writes.
-- A human must independently authenticate exact CST-DEV target and authorize
-- the precise reviewed SHA. GUCs are guard markers, not authentication.
DO $review$
DECLARE
 v4 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
 replacement constant text := 'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 parent constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 old_action constant text := 'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
 v1 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1';
 v2 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2';
 v3 constant text := 'APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V3';
 old_check text := format('CHECK ((action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text, %L::text])))',old_action,v1,v2,v3,v4,replacement);
 old_read text := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text, %L::text, %L::text, %L::text])))',parent,old_action,v1,v2,v3,v4,replacement);
 old_insert text := format('((job_id = %L::uuid) AND (action = ANY (ARRAY[%L::text, %L::text, %L::text])))',parent,old_action,v4,replacement);
 fixture boolean; n integer; t record; before_state jsonb; after_state jsonb; history_sha text;
BEGIN
 PERFORM set_config('search_path','pg_catalog,public',true);
 PERFORM set_config('TimeZone','UTC',true);
 PERFORM set_config('lock_timeout','2500ms',true);
 PERFORM set_config('statement_timeout','20s',true);
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_EXACT_ADMIN_PG17_REQUIRED'; END IF;
 fixture:=(current_database()='b00106_successor_registry_qa'
  AND current_setting('cst.b00106_successor_fixture',true)='DISPOSABLE_REGISTRY_ONLY'
  AND current_setting('cst.b00106_replacement_reissue_fixture',true)='DISPOSABLE_ONLY'
  AND coalesce(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet,false)
  AND coalesce(current_setting('cst.verified_supabase_project_ref',true),'')='') IS TRUE;
 IF NOT fixture THEN
  IF current_database()<>'postgres' OR coalesce(current_setting('cst.b00106_successor_fixture',true),'')<>''
   OR coalesce(current_setting('cst.b00106_replacement_reissue_fixture',true),'')<>''
   OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
   OR current_setting('cst.b00106_replacement_reissue_review',true) IS DISTINCT FROM 'EXPLICIT_CSTDEV_REISSUE_APPLY_REVIEWED'
   OR current_setting('cst.b00106_reissue_expected_history_sha256',true) IS DISTINCT FROM 'bf37700348bce6bd8ce9dd107f71cb717659e7dbaa926f162c7efb13de041e9b'
  THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED'; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_MIGRATION_LINEAGE_REQUIRED'; END IF;
  SELECT count(*) INTO n FROM supabase_migrations.schema_migrations
   WHERE (version='20261207175104' AND name='b00106_v2_custodian_event13_nologin_stage_dev_20261208')
   OR (version='20261207192103' AND name='b00106_event13_writer_expired_nologin_guard_dev_20261208')
   OR (version='20261209090638' AND name='b00106_v2_exact_action_dormant_otp_ledgers_20261209');
  IF n<>3 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_MIGRATION_LINEAGE_MISMATCH'; END IF;
 END IF;
 LOCK TABLE ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,
  ai_task_bridge.b00106_recovery_otp_confirmations IN ACCESS EXCLUSIVE MODE NOWAIT;
 IF NOT fixture THEN
  LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,public.autonomous_batch_jobs IN SHARE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'
  AND rolvaliduntil IS NOT NULL AND rolvaliduntil<clock_timestamp())
 OR EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename IN ('ai_task_b00106_observer_dev','ai_task_b00106_v2_owner_issuer_dev','ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_consent_writer_dev') OR application_name='b00106-successor-fixed-dev-writer')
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

 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('ai_task_b00106_v2_owner_issuer_dev','ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_consent_writer_dev')
   AND rolcanlogin AND NOT(rolsuper OR rolbypassrls OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication)
   AND rolconnlimit=CASE WHEN rolname='ai_task_b00106_consent_writer_dev' THEN 2 ELSE 1 END)<>3
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_SCOPED_ROLE_DRIFT'; END IF;

 FOR t IN SELECT * FROM (VALUES ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),
  ('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
  ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')) v(suffix,stem,writer)
 LOOP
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

 IF (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=replacement)<>1
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=replacement AND (job_id<>parent OR expires_at>clock_timestamp()))
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE action=replacement)
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE action=replacement)
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_OR_ROLLBACK_HISTORY_REQUIRED'; END IF;
 SELECT encode(sha256(convert_to(jsonb_build_array(
  (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY job_id,action,issue_nonce_sha256),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),
  (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY job_id,action,issue_nonce_sha256),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts a),
  (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY job_id,action,issue_nonce_sha256),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations c))::text,'UTF8')),'hex') INTO history_sha;
 IF NOT fixture AND history_sha IS DISTINCT FROM 'bf37700348bce6bd8ce9dd107f71cb717659e7dbaa926f162c7efb13de041e9b'
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_HISTORY_DIGEST_CHANGED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid='ai_task_bridge.b00106_recovery_otp_confirmations'::regclass AND c.contype='p' AND pg_get_constraintdef(c.oid)='PRIMARY KEY (job_id, action)')
 OR (SELECT count(*) FROM pg_trigger tr WHERE NOT tr.tgisinternal AND tr.tgenabled='O'
  AND ((tr.tgrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass AND tr.tgname='b00106_otp_v4_issue_guard')
   OR (tr.tgrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass AND tr.tgname='b00106_otp_v4_attempt_guard')
   OR (tr.tgrelid='ai_task_bridge.b00106_recovery_otp_confirmations'::regclass AND tr.tgname='b00106_otp_v4_confirm_guard'))
  AND tr.tgfoid=to_regprocedure('ai_task_bridge.b00106_otp_v4_generation_guard()'))<>3
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_EXISTING_GUARD_MISSING'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_issue_once')
  AND i.indrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass AND i.indisunique AND i.indisvalid
  AND pg_get_indexdef(i.indexrelid)=format('CREATE UNIQUE INDEX b00106_otp_historical_issue_once ON ai_task_bridge.b00106_recovery_otp_issues USING btree (job_id, action) WHERE (action <> %L::text)',v4))
 OR NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_attempt_once')
  AND i.indrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass AND i.indisunique AND i.indisvalid
  AND pg_get_indexdef(i.indexrelid)=format('CREATE UNIQUE INDEX b00106_otp_historical_attempt_once ON ai_task_bridge.b00106_recovery_otp_attempts USING btree (job_id, action) WHERE (action <> %L::text)',v4))

 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_BASELINE_REQUIRED'; END IF;
 SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner,c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'columns',(SELECT jsonb_agg(jsonb_build_array(c.relname,a.attname,a.attacl::text) ORDER BY c.relname,a.attname) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.relname,k.conname,k.contype,k.convalidated,pg_get_constraintdef(k.oid)) ORDER BY c.relname,k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND k.conname<>'b00106_otp_replacement_no_overlap'),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(c.relname,i.relname,x.indisvalid,x.indisunique,pg_get_indexdef(i.oid)) ORDER BY c.relname,i.relname) FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class c ON c.oid=x.indrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND i.relname NOT IN ('b00106_otp_historical_issue_once','b00106_otp_replacement_no_overlap')),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(c.relname,tr.tgname,tr.tgenabled,pg_get_triggerdef(tr.oid),pg_get_functiondef(tr.tgfoid)) ORDER BY c.relname,tr.tgname) FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND NOT tr.tgisinternal AND tr.tgname NOT IN ('b00106_otp_replacement_issue_guard','b00106_otp_replacement_attempt_guard','b00106_otp_replacement_confirm_guard')),
 'policies',(SELECT jsonb_agg(jsonb_build_array(tablename,policyname,permissive,cmd,roles::text,qual,with_check) ORDER BY tablename,policyname) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'rows',jsonb_build_array((SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations i))) INTO before_state;
 EXECUTE $ddl$DROP INDEX ai_task_bridge.b00106_otp_historical_issue_once$ddl$;
 EXECUTE $ddl$CREATE UNIQUE INDEX b00106_otp_historical_issue_once ON ai_task_bridge.b00106_recovery_otp_issues(job_id,action)
 WHERE action NOT IN ('APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4','APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')$ddl$;
 EXECUTE $ddl$ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues
 ADD CONSTRAINT b00106_otp_replacement_no_overlap EXCLUDE USING gist (tstzrange(issued_at,expires_at,'[)') WITH &&)
 WHERE (action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')$ddl$;
 EXECUTE $ddl$CREATE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $guard$
DECLARE
 scope constant text := 'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 parent constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 at_time timestamptz;
BEGIN
 IF NEW.action<>scope OR NEW.job_id<>parent OR TG_OP<>'INSERT' OR TG_TABLE_SCHEMA<>'ai_task_bridge'
 OR TG_TABLE_NAME NOT IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')
 OR current_setting('transaction_isolation')<>'serializable'
 OR session_user<>(CASE WHEN TG_TABLE_NAME='b00106_recovery_otp_confirmations'
  THEN 'ai_task_b00106_consent_writer_dev' ELSE 'ai_task_b00106_v2_owner_issuer_dev' END)
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='B00106_REPLACEMENT_REISSUE_SCOPE_REQUIRED'; END IF;
 PERFORM pg_advisory_xact_lock(1460604371,475);
 at_time:=clock_timestamp();
 IF EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE job_id=parent AND action=scope)
 THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_ALREADY_CONFIRMED'; END IF;
 IF TG_TABLE_NAME='b00106_recovery_otp_issues' THEN
  IF NEW.issued_at>at_time OR NEW.expires_at<=at_time
   OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=parent AND action=scope AND expires_at>at_time)
   OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=parent AND action=scope)
   OR (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=parent AND action=scope)>=2
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_REISSUE_DENIED'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE i.job_id=parent AND i.action=scope
   AND i.issue_nonce_sha256=NEW.issue_nonce_sha256 AND i.ticket_sha256=NEW.ticket_sha256
   AND i.issued_at<=at_time AND i.expires_at>at_time)
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_EXPIRED_OR_WRONG_GENERATION'; END IF;
  IF TG_TABLE_NAME='b00106_recovery_otp_attempts' AND EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE job_id=parent AND action=scope)
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_ATTEMPT_ALREADY_USED'; END IF;
  IF TG_TABLE_NAME='b00106_recovery_otp_confirmations' AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts
   WHERE job_id=parent AND action=scope AND issue_nonce_sha256=NEW.issue_nonce_sha256 AND ticket_sha256=NEW.ticket_sha256)
  THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_REPLACEMENT_ATTEMPT_REQUIRED'; END IF;
 END IF;
 RETURN NEW;
END $guard$$ddl$;
 EXECUTE $ddl$REVOKE ALL ON FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard() FROM PUBLIC$ddl$;
 EXECUTE $ddl$CREATE TRIGGER b00106_otp_replacement_issue_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_issues
 FOR EACH ROW WHEN (NEW.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()$ddl$;
 EXECUTE $ddl$CREATE TRIGGER b00106_otp_replacement_attempt_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_attempts
 FOR EACH ROW WHEN (NEW.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()$ddl$;
 EXECUTE $ddl$CREATE TRIGGER b00106_otp_replacement_confirm_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR EACH ROW WHEN (NEW.action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()$ddl$;
 IF NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_issue_once')
   AND i.indrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass AND i.indisvalid AND i.indisunique
   AND pg_get_indexdef(i.indexrelid)=format('CREATE UNIQUE INDEX b00106_otp_historical_issue_once ON ai_task_bridge.b00106_recovery_otp_issues USING btree (job_id, action) WHERE (action <> ALL (ARRAY[%L::text, %L::text]))',v4,replacement))
 OR NOT EXISTS(SELECT 1 FROM pg_constraint k WHERE k.conrelid='ai_task_bridge.b00106_recovery_otp_issues'::regclass AND k.conname='b00106_otp_replacement_no_overlap' AND k.contype='x' AND k.convalidated
  AND pg_get_constraintdef(k.oid)=format('EXCLUDE USING gist (tstzrange(issued_at, expires_at, %L::text) WITH &&) WHERE ((action = %L::text))','[)',replacement))
 OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('ai_task_bridge.b00106_otp_replacement_reissue_guard()')
  AND p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog'] AND pg_get_userbyid(p.proowner)='postgres'
  AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='5eea0a2920ea994a417141ab19af69f2963416de2d2a2dbfdb28a288ac1b69ed'
  AND NOT has_function_privilege('ai_task_b00106_v2_owner_issuer_dev',p.oid,'EXECUTE')
  AND NOT has_function_privilege('ai_task_b00106_owner_approval_reader_dev',p.oid,'EXECUTE')
  AND NOT has_function_privilege('ai_task_b00106_consent_writer_dev',p.oid,'EXECUTE'))
 OR (SELECT count(*) FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace
  WHERE ns.nspname='ai_task_bridge' AND tr.tgfoid=to_regprocedure('ai_task_bridge.b00106_otp_replacement_reissue_guard()') AND tr.tgenabled='O' AND NOT tr.tgisinternal
  AND ((c.relname='b00106_recovery_otp_issues' AND tr.tgname='b00106_otp_replacement_issue_guard') OR (c.relname='b00106_recovery_otp_attempts' AND tr.tgname='b00106_otp_replacement_attempt_guard') OR (c.relname='b00106_recovery_otp_confirmations' AND tr.tgname='b00106_otp_replacement_confirm_guard'))
  AND pg_get_triggerdef(tr.oid)=format('CREATE TRIGGER %I BEFORE INSERT ON ai_task_bridge.%I FOR EACH ROW WHEN ((new.action = %L::text)) EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()',tr.tgname,c.relname,replacement))<>3
 THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_NEW_LAYOUT_MISMATCH'; END IF;
 SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner,c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'columns',(SELECT jsonb_agg(jsonb_build_array(c.relname,a.attname,a.attacl::text) ORDER BY c.relname,a.attname) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(c.relname,k.conname,k.contype,k.convalidated,pg_get_constraintdef(k.oid)) ORDER BY c.relname,k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND k.conname<>'b00106_otp_replacement_no_overlap'),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(c.relname,i.relname,x.indisvalid,x.indisunique,pg_get_indexdef(i.oid)) ORDER BY c.relname,i.relname) FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class c ON c.oid=x.indrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND i.relname NOT IN ('b00106_otp_historical_issue_once','b00106_otp_replacement_no_overlap')),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(c.relname,tr.tgname,tr.tgenabled,pg_get_triggerdef(tr.oid),pg_get_functiondef(tr.tgfoid)) ORDER BY c.relname,tr.tgname) FROM pg_trigger tr JOIN pg_class c ON c.oid=tr.tgrelid JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='ai_task_bridge' AND c.relname IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations') AND NOT tr.tgisinternal AND tr.tgname NOT IN ('b00106_otp_replacement_issue_guard','b00106_otp_replacement_attempt_guard','b00106_otp_replacement_confirm_guard')),
 'policies',(SELECT jsonb_agg(jsonb_build_array(tablename,policyname,permissive,cmd,roles::text,qual,with_check) ORDER BY tablename,policyname) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename IN ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')),
 'rows',jsonb_build_array((SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations i))) INTO after_state;
 IF after_state IS DISTINCT FROM before_state THEN RAISE EXCEPTION 'REPLACEMENT_REISSUE_PROTECTED_STATE_CHANGED'; END IF;
END $review$;
