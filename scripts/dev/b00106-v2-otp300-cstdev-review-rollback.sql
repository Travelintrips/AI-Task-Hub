-- REVIEW CANDIDATE ONLY: B001-06 V2 OTP CHECK 300s -> 90s rollback.
-- External Supabase connector must select exact CST-DEV project xssrfshdrtdfupgqwfdw.
-- GUC / schema fingerprint alone is not authentic project identification.
-- Never rollback if ANY issue or consumption exists. No historical data touched.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
DO $b00106_cstdev_rollback_gate$
DECLARE fingerprint_count integer;
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR
    current_setting('cst.verified_supabase_project_ref',true)
       IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw' OR
    current_setting('cst.b00106_otp300_dev_change_approval',true)
       IS DISTINCT FROM 'EXPLICIT_REVIEWED_CST_DEV_OTP300_ONCE' THEN
  RAISE EXCEPTION 'B00106_OTP90_EXACT_CSTDEV_EXTERNAL_PROJECT_APPROVAL_REQUIRED';
 END IF;
 IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
  RAISE EXCEPTION 'B00106_OTP90_SUPABASE_MIGRATION_FINGERPRINT_REQUIRED';
 END IF;
 SELECT count(*) INTO fingerprint_count FROM supabase_migrations.schema_migrations
 WHERE (version='20261209090638' AND
        name='b00106_v2_exact_action_dormant_otp_ledgers_20261209') OR
       (version='20261207175104' AND
        name='b00106_v2_custodian_event13_nologin_stage_dev_20261208') OR
       (version='20261207192103' AND
        name='b00106_event13_writer_expired_nologin_guard_dev_20261208');
 IF fingerprint_count<>3 THEN
  RAISE EXCEPTION 'B00106_OTP90_CSTDEV_MIGRATION_LINEAGE_MISMATCH';
 END IF;
 IF to_regclass('ai_task_bridge.b00106_v2_action_otp_issues') IS NULL OR
    to_regclass('ai_task_bridge.b00106_v2_action_otp_consumptions') IS NULL THEN
  RAISE EXCEPTION 'B00106_OTP90_EXISTING_LEDGER_REQUIRED';
 END IF;
END
$b00106_cstdev_rollback_gate$;
LOCK TABLE ai_task_bridge.b00106_v2_action_otp_issues,
 ai_task_bridge.b00106_v2_action_otp_consumptions
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $b00106_cstdev_rollback_before$
DECLARE actual text; validated boolean; secure_tables integer;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c WHERE
 c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass AND
 c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR actual IS DISTINCT FROM
  'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:05:00''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP90_EXACT_VALIDATED_300S_CHECK_REQUIRED';
 END IF;
 IF EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_issues) OR
    EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_consumptions) THEN
  RAISE EXCEPTION 'B00106_OTP90_EMPTY_NEW_LEDGER_REQUIRED';
 END IF;
 SELECT count(*) INTO secure_tables FROM pg_class c WHERE c.oid IN
  ('ai_task_bridge.b00106_v2_action_otp_issues'::regclass,
   'ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass)
    AND c.relrowsecurity AND c.relforcerowsecurity;
 IF secure_tables<>2 THEN
  RAISE EXCEPTION 'B00106_OTP90_RLS_CHANGED';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
  WHERE t.tgrelid='ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass
   AND t.tgname='b00106_v2_consumption_freshness_before_insert'
   AND t.tgenabled='O' AND NOT t.tgisinternal AND p.prosecdef
   AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
 ) THEN
  RAISE EXCEPTION 'B00106_OTP90_EXPIRY_TRIGGER_CHANGED';
 END IF;
END
$b00106_cstdev_rollback_before$;
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_issues
 DROP CONSTRAINT b00106_v2_action_otp_issues_check,
 ADD CONSTRAINT b00106_v2_action_otp_issues_check
 CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds');
DO $b00106_cstdev_rollback_after$
DECLARE actual text; validated boolean;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c WHERE c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass
  AND c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR actual IS DISTINCT FROM
   'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:01:30''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP90_POST_ROLLBACK_INTEGRITY_FAILED';
 END IF;
END
$b00106_cstdev_rollback_after$;
COMMIT;
