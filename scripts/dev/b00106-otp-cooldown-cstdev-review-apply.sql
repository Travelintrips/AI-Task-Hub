-- REVIEW ONLY: separate CST-DEV approval required. No ledger row writes.
DO $review$
DECLARE before_rows jsonb; after_rows jsonb;
BEGIN
 PERFORM set_config('search_path','pg_catalog',true);
 PERFORM set_config('lock_timeout','2500ms',true);
 IF current_user<>'postgres' OR session_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_PG17_ADMIN_REQUIRED'; END IF;
 IF NOT (current_database()='b00106_successor_registry_qa'
  AND current_setting('cst.b00106_successor_fixture',true)='DISPOSABLE_REGISTRY_ONLY'
  AND current_setting('cst.b00106_otp_cooldown_fixture',true)='DISPOSABLE_ONLY'
  AND coalesce(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet,false)
  AND coalesce(current_setting('cst.verified_supabase_project_ref',true),'')=''
  OR current_database()='postgres'
  AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw'
  AND current_setting('cst.b00106_otp_cooldown_approval',true)='EXPLICIT_CSTDEV_COOLDOWN_APPLY_REVIEWED'
  AND coalesce(current_setting('cst.b00106_otp_cooldown_fixture',true),'')=''
  AND coalesce(current_setting('cst.b00106_successor_fixture',true),'')='') IS TRUE
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_EXPLICIT_REVIEW_REQUIRED'; END IF;
 LOCK TABLE ai_task_bridge.b00106_recovery_otp_issues,ai_task_bridge.b00106_recovery_otp_attempts,ai_task_bridge.b00106_recovery_otp_confirmations IN ACCESS EXCLUSIVE MODE NOWAIT;
 IF current_database()='postgres' THEN
  LOCK TABLE ai_task_bridge.jobs,ai_task_bridge.job_events,ai_task_bridge.sessions,public.autonomous_batch_jobs IN SHARE MODE NOWAIT;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev' AND rolvaliduntil<clock_timestamp())
   OR EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename IN ('ai_task_b00106_observer_dev','ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_v2_owner_issuer_dev','ai_task_b00106_consent_writer_dev'))
   OR EXISTS (SELECT 1 FROM ai_task_bridge.jobs WHERE id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a')
  THEN RAISE EXCEPTION 'OTP_COOLDOWN_LIVE_STATE_CHANGED'; END IF;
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
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_PARENT_STATE_CHANGED'; END IF;
 IF (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')<>2
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1' AND expires_at>clock_timestamp())
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_attempts WHERE action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1')
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_EXACT_UNUSED_EXPIRED_HISTORY_REQUIRED'; END IF;

 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('ai_task_bridge.b00106_otp_replacement_reissue_guard()')
   AND p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog'] AND pg_get_userbyid(p.proowner)='postgres'
   AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='5eea0a2920ea994a417141ab19af69f2963416de2d2a2dbfdb28a288ac1b69ed'
   AND NOT has_function_privilege('ai_task_b00106_v2_owner_issuer_dev',p.oid,'EXECUTE')
   AND NOT has_function_privilege('ai_task_b00106_owner_approval_reader_dev',p.oid,'EXECUTE')
   AND NOT has_function_privilege('ai_task_b00106_consent_writer_dev',p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_BASELINE_REQUIRED'; END IF;
 IF (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid=to_regprocedure('ai_task_bridge.b00106_otp_replacement_reissue_guard()') AND t.tgenabled='O' AND NOT t.tgisinternal)<>3
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_TRIGGER_REQUIRED'; END IF;
 SELECT jsonb_build_array((SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations i)) INTO before_rows;
 EXECUTE $ddl$CREATE OR REPLACE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $guard$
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
   OR (SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues WHERE job_id=parent AND action=scope AND issued_at>at_time-interval '15 minutes')>=2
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
 IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('ai_task_bridge.b00106_otp_replacement_reissue_guard()') AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='bb48c7616d761469221f2ba0d42820c10c50b69e6b3c9cfe57b49e15d3a87e98')
 THEN RAISE EXCEPTION 'OTP_COOLDOWN_READBACK_FAILED'; END IF;
 SELECT jsonb_build_array((SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_issues i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_attempts i),(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY to_jsonb(i)::text),'[]'::jsonb) FROM ai_task_bridge.b00106_recovery_otp_confirmations i)) INTO after_rows;
 IF after_rows IS DISTINCT FROM before_rows THEN RAISE EXCEPTION 'OTP_COOLDOWN_HISTORY_CHANGED'; END IF;
END $review$;
