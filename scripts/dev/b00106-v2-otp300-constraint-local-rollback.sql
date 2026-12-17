-- B001-06 OTP V2 300s -> 90s rollback. DISPOSABLE PostgreSQL ONLY.
-- NEVER apply to CST-DEV/PROD without separate approved project-scoped migration.
-- Requires both new action ledgers EMPTY to prevent invalidating live tickets.
BEGIN;
SET LOCAL lock_timeout = '2500ms';
SET LOCAL statement_timeout = '15s';
DO $b00106_otp90_gate$
BEGIN
 IF current_database() IS DISTINCT FROM 'b00106_v2_action_qa' OR
    current_setting('cst.b00106_otp300_local_review',true)
       IS DISTINCT FROM 'EXPLICIT_DISPOSABLE_PG17_ONLY' THEN
  RAISE EXCEPTION 'B00106_OTP90_LOCAL_QA_ONLY_NOT_AUTHORIZED';
 END IF;
 IF to_regclass('ai_task_bridge.b00106_v2_action_otp_issues') IS NULL OR
    to_regclass('ai_task_bridge.b00106_v2_action_otp_consumptions') IS NULL THEN
  RAISE EXCEPTION 'B00106_OTP90_EXISTING_V2_TABLES_REQUIRED';
 END IF;
END
$b00106_otp90_gate$;
LOCK TABLE ai_task_bridge.b00106_v2_action_otp_issues,
 ai_task_bridge.b00106_v2_action_otp_consumptions
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $b00106_otp90_before$
DECLARE actual text; validated boolean; secured bigint;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c
 WHERE c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass
  AND c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR
    actual IS DISTINCT FROM
      'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:05:00''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP90_EXACT_VALIDATED_300S_CHECK_REQUIRED';
 END IF;
 SELECT count(*) INTO secured FROM pg_class c WHERE c.oid IN
  ('ai_task_bridge.b00106_v2_action_otp_issues'::regclass,
   'ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass)
   AND c.relrowsecurity AND c.relforcerowsecurity;
 IF secured<>2 OR
    EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_issues) OR
    EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_consumptions) THEN
  RAISE EXCEPTION 'B00106_OTP90_EMPTY_RLS_SCOPED_LEDGER_REQUIRED';
 END IF;
END
$b00106_otp90_before$;
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_issues
 DROP CONSTRAINT b00106_v2_action_otp_issues_check,
 ADD CONSTRAINT b00106_v2_action_otp_issues_check
 CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds');
DO $b00106_otp90_after$
DECLARE actual text; validated boolean;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c WHERE
 c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass AND
 c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR
   actual IS DISTINCT FROM
     'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:01:30''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP90_POST_ROLLBACK_INTEGRITY_FAILED';
 END IF;
END
$b00106_otp90_after$;
COMMIT;
