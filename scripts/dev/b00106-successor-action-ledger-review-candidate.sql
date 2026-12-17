-- REVIEW CANDIDATE ONLY. Not an automatic migration or runtime admission.
-- Reuse the three existing ledger tables, original parent, and roles.
-- Preserve old action history, global nonce uniqueness, FKs and expiry trigger.
-- Never apply to PROD. Explicit independent project selection/review required.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
DO $gate$
DECLARE t record; n integer;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR NOT (
  (current_database()='postgres'
    AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
    AND current_setting('cst.verified_supabase_project_ref',true)='xssrfshdrtdfupgqwfdw'
    AND current_setting('cst.b00106_successor_ledger_approval',true)='EXPLICIT_REVIEWED_CST_DEV_SUCCESSOR_ACTION_ONCE')
  OR (current_database()='b00106_recovery_qa'
    AND current_setting('cst.b00106_successor_ledger_fixture',true)='DISPOSABLE_ONLY')
 ) IS TRUE THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_EXPLICIT_GATE_REQUIRED'; END IF;
 -- The only permissible starting layout is the already deployed old action.
 FOR t IN SELECT * FROM (VALUES
  ('issues','issue','ai_task_b00106_v2_owner_issuer_dev'),
  ('attempts','attempt','ai_task_b00106_v2_owner_issuer_dev'),
  ('confirmations','confirmation','ai_task_b00106_consent_writer_dev')
 ) v(suffix,stem,writer)
 LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c
   WHERE c.oid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
    AND c.relrowsecurity AND c.relforcerowsecurity)
  THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_OR_RLS_MISSING'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint c
   WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
    AND c.conname='b00106_recovery_otp_'||t.suffix||'_action_check'
    AND c.contype='c' AND c.convalidated
    AND pg_get_constraintdef(c.oid)='CHECK ((action = ''APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1''::text))')
  THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_OLD_ACTION_MISMATCH_OR_ALREADY_APPLIED'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_policies p
   WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_insert' AND p.cmd='INSERT'
   AND p.roles=ARRAY[t.writer::name]
   AND p.with_check='((job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid) AND (action = ''APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1''::text))')
  OR NOT EXISTS(SELECT 1 FROM pg_policies p
   WHERE p.schemaname='ai_task_bridge' AND p.tablename='b00106_recovery_otp_'||t.suffix
   AND p.policyname='b00106_recovery_'||t.stem||'_read' AND p.cmd='SELECT'
   AND p.roles=ARRAY['ai_task_b00106_owner_approval_reader_dev'::name]
   AND p.qual='((job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid) AND (action = ''APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1''::text))')
  THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_OLD_POLICY_MISMATCH'; END IF;
  IF (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge'
   AND p.tablename='b00106_recovery_otp_'||t.suffix)<>2
  THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_UNEXPECTED_POLICY'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint c
   WHERE c.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_'||t.suffix)
    AND c.contype='p' AND pg_get_constraintdef(c.oid)='PRIMARY KEY (job_id, action)')
  THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_ONE_SHOT_KEY_MISSING'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_trigger trig WHERE NOT trig.tgisinternal AND trig.tgenabled='O'
 AND trig.tgfoid=to_regprocedure('ai_task_bridge.b00106_recovery_attempt_freshness_guard()')
 AND ((trig.tgrelid='ai_task_bridge.b00106_recovery_otp_attempts'::regclass AND trig.tgname='b00106_recovery_attempt_freshness_before_insert')
 OR (trig.tgrelid='ai_task_bridge.b00106_recovery_otp_confirmations'::regclass AND trig.tgname='b00106_recovery_confirmation_freshness_before_insert')))<>2
 THEN RAISE EXCEPTION 'SUCCESSOR_LEDGER_FRESHNESS_GUARD_MISSING'; END IF;
END $gate$;
ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues
 DROP CONSTRAINT b00106_recovery_otp_issues_action_check,
 ADD CONSTRAINT b00106_recovery_otp_issues_action_check CHECK(action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER POLICY b00106_recovery_issue_insert ON ai_task_bridge.b00106_recovery_otp_issues
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER POLICY b00106_recovery_issue_read ON ai_task_bridge.b00106_recovery_otp_issues
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER TABLE ai_task_bridge.b00106_recovery_otp_attempts
 DROP CONSTRAINT b00106_recovery_otp_attempts_action_check,
 ADD CONSTRAINT b00106_recovery_otp_attempts_action_check CHECK(action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER POLICY b00106_recovery_attempt_insert ON ai_task_bridge.b00106_recovery_otp_attempts
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER POLICY b00106_recovery_attempt_read ON ai_task_bridge.b00106_recovery_otp_attempts
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER TABLE ai_task_bridge.b00106_recovery_otp_confirmations
 DROP CONSTRAINT b00106_recovery_otp_confirmations_action_check,
 ADD CONSTRAINT b00106_recovery_otp_confirmations_action_check CHECK(action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER POLICY b00106_recovery_confirmation_insert ON ai_task_bridge.b00106_recovery_otp_confirmations
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
ALTER POLICY b00106_recovery_confirmation_read ON ai_task_bridge.b00106_recovery_otp_confirmations
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action IN ('APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'));
-- No grant, role, trigger, FK, nonce, credential, or existing data changes.
COMMIT;
