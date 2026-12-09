-- REVIEW CANDIDATE ONLY: B001-06 V2 OTP issue CHECK, CST-DEV 90s -> 300s.
-- No automatic deployment. External SUPABASE connector MUST select exact project
-- xssrfshdrtdfupgqwfdw. A GUC or SQL fingerprint ALONE is NOT project identity.
-- No role, RLS policy, trigger, historical ledger, event, approval or worker change.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
DO $b00106_cstdev_project_gate$
DECLARE fingerprint_count integer;
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres' OR
    current_setting('cst.verified_supabase_project_ref',true)
      IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw' OR
    current_setting('cst.b00106_otp300_dev_change_approval',true)
      IS DISTINCT FROM 'EXPLICIT_REVIEWED_CST_DEV_OTP300_ONCE' THEN
  RAISE EXCEPTION 'B00106_OTP300_EXACT_CSTDEV_EXTERNAL_PROJECT_APPROVAL_REQUIRED';
 END IF;
 IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
  RAISE EXCEPTION 'B00106_OTP300_SUPABASE_MIGRATION_FINGERPRINT_REQUIRED';
 END IF;
 SELECT count(*) INTO fingerprint_count
 FROM supabase_migrations.schema_migrations
 WHERE (version='20261209090638' AND
        name='b00106_v2_exact_action_dormant_otp_ledgers_20261209') OR
       (version='20261207175104' AND
        name='b00106_v2_custodian_event13_nologin_stage_dev_20261208') OR
       (version='20261207192103' AND
        name='b00106_event13_writer_expired_nologin_guard_dev_20261208');
 IF fingerprint_count<>3 THEN
  RAISE EXCEPTION 'B00106_OTP300_CSTDEV_MIGRATION_LINEAGE_MISMATCH';
 END IF;
 IF to_regclass('ai_task_bridge.b00106_v2_action_otp_issues') IS NULL OR
    to_regclass('ai_task_bridge.b00106_v2_action_otp_consumptions') IS NULL THEN
  RAISE EXCEPTION 'B00106_OTP300_EXISTING_LEDGER_REQUIRED';
 END IF;
END
$b00106_cstdev_project_gate$;
-- Protect the preflight and DDL from concurrent OTP issues/consumptions.
LOCK TABLE ai_task_bridge.b00106_v2_action_otp_issues,
 ai_task_bridge.b00106_v2_action_otp_consumptions
 IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $b00106_cstdev_before$
DECLARE actual text; validated boolean; secure_tables integer;
        issuer record; writer record;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c
 WHERE c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass
   AND c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR actual IS DISTINCT FROM
   'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:01:30''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP300_EXACT_VALIDATED_90S_CHECK_REQUIRED';
 END IF;
 IF EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_issues) OR
    EXISTS (SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_consumptions) THEN
  RAISE EXCEPTION 'B00106_OTP300_EMPTY_NEW_LEDGER_REQUIRED';
 END IF;
 SELECT count(*) INTO secure_tables FROM pg_class c
 WHERE c.oid IN ('ai_task_bridge.b00106_v2_action_otp_issues'::regclass,
                 'ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass)
   AND c.relrowsecurity AND c.relforcerowsecurity;
 IF secure_tables<>2 OR
    (SELECT count(*) FROM pg_policies p WHERE p.schemaname='ai_task_bridge'
      AND p.tablename IN ('b00106_v2_action_otp_issues','b00106_v2_action_otp_consumptions'))<>4 THEN
  RAISE EXCEPTION 'B00106_OTP300_RLS_POLICY_DRIFT';
 END IF;
 SELECT rolcanlogin,rolsuper,rolbypassrls,rolconnlimit
 INTO issuer FROM pg_roles WHERE rolname='ai_task_b00106_v2_owner_issuer_dev';
 IF NOT FOUND OR issuer.rolcanlogin IS DISTINCT FROM TRUE OR
    issuer.rolsuper IS DISTINCT FROM FALSE OR
    issuer.rolbypassrls IS DISTINCT FROM FALSE OR issuer.rolconnlimit<>1 THEN
  RAISE EXCEPTION 'B00106_OTP300_LEAST_PRIVILEGE_ISSUER_REQUIRED';
 END IF;
 SELECT rolcanlogin,rolsuper,rolbypassrls INTO writer FROM pg_roles
 WHERE rolname='ai_task_b00106_v2_custodian_event_writer_dev';
 IF NOT FOUND OR writer.rolcanlogin IS DISTINCT FROM FALSE OR
    writer.rolsuper IS DISTINCT FROM FALSE OR writer.rolbypassrls IS DISTINCT FROM FALSE THEN
  RAISE EXCEPTION 'B00106_OTP300_EVENT13_WRITER_MUST_REMAIN_LOCKED';
 END IF;
 IF NOT has_column_privilege('ai_task_b00106_v2_owner_issuer_dev',
       'ai_task_bridge.b00106_v2_action_otp_issues','issue_nonce_sha256','INSERT') OR
    has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',
       'ai_task_bridge.b00106_v2_action_otp_issues','SELECT') OR
    has_table_privilege('anon','ai_task_bridge.b00106_v2_action_otp_issues','INSERT') OR
    has_table_privilege('authenticated','ai_task_bridge.b00106_v2_action_otp_issues','INSERT') THEN
  RAISE EXCEPTION 'B00106_OTP300_SCOPED_INSERT_ONLY_REQUIRED';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
  WHERE t.tgrelid='ai_task_bridge.b00106_v2_action_otp_consumptions'::regclass
    AND t.tgname='b00106_v2_consumption_freshness_before_insert'
    AND t.tgenabled='O' AND NOT t.tgisinternal
    AND p.proname='b00106_v2_consumption_freshness_guard'
    AND p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
    AND pg_get_userbyid(p.proowner)='postgres'
 ) THEN
  RAISE EXCEPTION 'B00106_OTP300_EXACT_EXPIRY_TRIGGER_REQUIRED';
 END IF;
END
$b00106_cstdev_before$;
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_issues
 DROP CONSTRAINT b00106_v2_action_otp_issues_check,
 ADD CONSTRAINT b00106_v2_action_otp_issues_check
 CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '300 seconds');
DO $b00106_cstdev_after$
DECLARE actual text; validated boolean;
BEGIN
 SELECT pg_get_constraintdef(c.oid),c.convalidated INTO actual,validated
 FROM pg_constraint c
 WHERE c.conrelid='ai_task_bridge.b00106_v2_action_otp_issues'::regclass
 AND c.conname='b00106_v2_action_otp_issues_check' AND c.contype='c';
 IF NOT FOUND OR validated IS DISTINCT FROM TRUE OR actual IS DISTINCT FROM
   'CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + ''00:05:00''::interval))))' THEN
  RAISE EXCEPTION 'B00106_OTP300_POST_CHANGE_INTEGRITY_FAILED';
 END IF;
END
$b00106_cstdev_after$;
COMMIT;
