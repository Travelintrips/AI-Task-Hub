-- B001-06 OTP V2 90s -> 300s CHECK migration: DISPOSABLE PostgreSQL ONLY.
-- SOURCE-ONLY candidate, NOT a CST-DEV migration. Refuse even Supabase DEV/PROD.
-- Requires explicit local QA session opt-in; no logins, grants or live events.
BEGIN;
SET LOCAL lock_timeout = '2500ms';
SET LOCAL statement_timeout = '15s';
DO $b00106_otp300_gate$
BEGIN
 IF current_database() IS DISTINCT FROM 'b00106_v2_action_qa' OR
    current_setting('cst.b00106_otp300_local_review',true)
      IS DISTINCT FROM 'EXPLICIT_DISPOSABLE_PG17_ONLY' THEN
  RAISE EXCEPTION 'B00106_OTP300_LOCAL_QA_ONLY_NOT_AUTHORIZED';
 END IF;
 IF to_regclass('ai_task_bridge.b00106_v2_action_otp_issues') IS NULL OR
    to_regclass('ai_task_bridge.b00106_v2_action_otp_consumptions') IS NULL THEN
  RAISE EXCEPTION 'B00106_OTP300_EXISTING_V2_TABLES_REQUIRED';
 END IF;
END
$b00106_otp300_gate$;
-- Prevent a write between the old CHECK/readback and the new CHECK.
LOCK TABLE ai_task_bridge.b00106_v2_action_otp_issues,
 ai_task_bridge.b00106_v2_action_otp_consumptions
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $b00106_otp300_before$
DECLARE actual text; validated boolean; secure_tables bigint;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c
 WHERE c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass
  AND c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR
    actual IS DISTINCT FROM
       'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:01:30''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP300_EXACT_VALIDATED_90S_CHECK_REQUIRED';
 END IF;
 SELECT count(*) INTO secure_tables
 FROM pg_class c WHERE c.oid IN
  ('ai_task_bridge.b00106_v2_action_otp_issues'::regclass,
   'ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass)
   AND c.relrowsecurity AND c.relforcerowsecurity;
 IF secure_tables<>2 OR
    NOT has_column_privilege('ai_task_b00106_v2_owner_issuer_dev',
       'ai_task_bridge.b00106_v2_action_otp_issues','issue_nonce_sha256','INSERT') OR
    has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',
       'ai_task_bridge.b00106_v2_action_otp_issues','SELECT') OR
    EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_issues) OR
    EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_consumptions) THEN
  RAISE EXCEPTION 'B00106_OTP300_EMPTY_RLS_SCOPED_LEDGER_REQUIRED';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_trigger
  WHERE tgrelid='ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass
    AND tgname='b00106_v2_consumption_freshness_before_insert'
    AND tgenabled='O' AND NOT tgisinternal
 ) THEN
  RAISE EXCEPTION 'B00106_OTP300_EXPIRY_TRIGGER_REQUIRED';
 END IF;
END
$b00106_otp300_before$;
-- Atomic replacement; PostgreSQL rolls back both DDL statements on failure.
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_issues
 DROP CONSTRAINT b00106_v2_action_otp_issues_check,
 ADD CONSTRAINT b00106_v2_action_otp_issues_check
 CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '300 seconds');
DO $b00106_otp300_after$
DECLARE actual text; validated boolean;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c WHERE
 c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass AND
 c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR
    actual IS DISTINCT FROM
       'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:05:00''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP300_POST_CHANGE_INTEGRITY_FAILED';
 END IF;
END
$b00106_otp300_after$;
COMMIT;
