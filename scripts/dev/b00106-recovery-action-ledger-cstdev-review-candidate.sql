-- REVIEW CANDIDATE ONLY: exact CST-DEV recovery ledger, not automatic migration.
-- The operator MUST select project xssrfshdrtdfupgqwfdw independently.
-- GUC and lineage are additional guards, not proof of project identity.
-- No role creation, historical mutation, OTP, worker or PROD activation.
BEGIN;
SET LOCAL lock_timeout='2500ms';
SET LOCAL statement_timeout='20s';
DO $gate$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres'
 OR current_setting('cst.verified_supabase_project_ref',true) IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw'
 OR current_setting('cst.b00106_recovery_migration_approval',true) IS DISTINCT FROM 'EXPLICIT_REVIEWED_CST_DEV_RECOVERY_LEDGER_ONCE'
 THEN RAISE EXCEPTION 'EXACT_CST_DEV_RECOVERY_MIGRATION_GATE_REQUIRED'; END IF;
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'POSTGRESQL_17_REQUIRED'; END IF;
 IF to_regclass('supabase_migrations.schema_migrations') IS NULL
 THEN RAISE EXCEPTION 'DEV_MIGRATION_LINEAGE_REQUIRED'; END IF;
 IF (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE
 (version='20261209090638' AND name='b00106_v2_exact_action_dormant_otp_ledgers_20261209') OR
 (version='20261207175104' AND name='b00106_v2_custodian_event13_nologin_stage_dev_20261208') OR
 (version='20261207192103' AND name='b00106_event13_writer_expired_nologin_guard_dev_20261208'))<>3
 THEN RAISE EXCEPTION 'DEV_MIGRATION_LINEAGE_MISMATCH'; END IF;
 IF to_regclass('ai_task_bridge.b00106_v2_action_otp_issues') IS NULL OR
 to_regclass('ai_task_bridge.b00106_v2_action_otp_consumptions') IS NULL
 THEN RAISE EXCEPTION 'EXISTING_V2_LEDGER_REQUIRED'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN
 ('ai_task_b00106_v2_owner_issuer_dev','ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_consent_writer_dev')
 AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit
 AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication
 AND rolconnlimit=CASE WHEN rolname='ai_task_b00106_consent_writer_dev' THEN 2 ELSE 1 END
 AND has_schema_privilege(rolname,'ai_task_bridge','USAGE')
 AND NOT has_schema_privilege(rolname,'ai_task_bridge','CREATE'))<>3
 THEN RAISE EXCEPTION 'EXISTING_DEV_SCOPED_ROLES_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls)
 THEN RAISE EXCEPTION 'INTERNAL_FRESHNESS_TRIGGER_OWNER_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='ai_task_bridge' AND c.relname LIKE 'b00106_recovery_otp_%')
 OR to_regprocedure('ai_task_bridge.b00106_recovery_attempt_freshness_guard()') IS NOT NULL
 THEN RAISE EXCEPTION 'RECOVERY_MIGRATION_ALREADY_PRESENT_OR_PARTIAL'; END IF;
END $gate$;
CREATE TABLE ai_task_bridge.b00106_recovery_otp_issues (
 job_id uuid NOT NULL CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid), action text NOT NULL CHECK (action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'), historical_receipt_sha256 text NOT NULL CHECK (historical_receipt_sha256 ~ '^[a-f0-9]{64}$'), snapshot_sha256 text NOT NULL CHECK (snapshot_sha256 ~ '^[a-f0-9]{64}$'), candidate_sha text NOT NULL CHECK (candidate_sha ~ '^[a-f0-9]{40}$'), review_evidence_sha256 text NOT NULL CHECK (review_evidence_sha256 ~ '^[a-f0-9]{64}$'), ticket_sha256 text NOT NULL CHECK (ticket_sha256 ~ '^[a-f0-9]{64}$'), issue_nonce_sha256 text NOT NULL CHECK (issue_nonce_sha256 ~ '^[a-f0-9]{64}$'),
 owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(job_id,action),
 UNIQUE(ticket_sha256), UNIQUE(issue_nonce_sha256),
 UNIQUE(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256),
 CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '300 seconds'),
 CHECK (created_at>=issued_at AND created_at<expires_at)
);
CREATE TABLE ai_task_bridge.b00106_recovery_otp_attempts (
 job_id uuid NOT NULL CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid), action text NOT NULL CHECK (action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'), historical_receipt_sha256 text NOT NULL CHECK (historical_receipt_sha256 ~ '^[a-f0-9]{64}$'), snapshot_sha256 text NOT NULL CHECK (snapshot_sha256 ~ '^[a-f0-9]{64}$'), candidate_sha text NOT NULL CHECK (candidate_sha ~ '^[a-f0-9]{40}$'), review_evidence_sha256 text NOT NULL CHECK (review_evidence_sha256 ~ '^[a-f0-9]{64}$'), ticket_sha256 text NOT NULL CHECK (ticket_sha256 ~ '^[a-f0-9]{64}$'), issue_nonce_sha256 text NOT NULL CHECK (issue_nonce_sha256 ~ '^[a-f0-9]{64}$'),
 consent_sha256 text NOT NULL CHECK (consent_sha256 ~ '^[a-f0-9]{64}$'),
 otp_attempt_sha256 text NOT NULL CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
 attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(job_id,action),
 UNIQUE(otp_attempt_sha256),
 UNIQUE(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, consent_sha256, otp_attempt_sha256),
 FOREIGN KEY(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256) REFERENCES ai_task_bridge.b00106_recovery_otp_issues(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256)
);
-- A consumed attempt is NOT proof of a correct OTP. No approval or claim table
-- is touched. Only the later independently authenticated confirmation may
-- record successful consent, after a separate reviewed integration.
CREATE FUNCTION ai_task_bridge.b00106_recovery_attempt_freshness_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $freshness$
DECLARE expires timestamptz;
BEGIN
 SELECT i.expires_at INTO expires FROM ai_task_bridge.b00106_recovery_otp_issues i
 WHERE i.job_id=NEW.job_id
 AND i.action=NEW.action
 AND i.historical_receipt_sha256=NEW.historical_receipt_sha256
 AND i.snapshot_sha256=NEW.snapshot_sha256
 AND i.candidate_sha=NEW.candidate_sha
 AND i.review_evidence_sha256=NEW.review_evidence_sha256
 AND i.ticket_sha256=NEW.ticket_sha256
 AND i.issue_nonce_sha256=NEW.issue_nonce_sha256
 AND i.issued_at<=clock_timestamp();
 IF NOT FOUND OR expires<=clock_timestamp() THEN
  RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='RECOVERY_ISSUE_EXPIRED_OR_UNBOUND';
 END IF;
 RETURN NEW;
END $freshness$;
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_recovery_attempt_freshness_guard() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER b00106_recovery_attempt_freshness_before_insert
 BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_attempts
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_recovery_attempt_freshness_guard();
ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_recovery_otp_issues FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, owner_session_sha256, issued_at, expires_at) ON ai_task_bridge.b00106_recovery_otp_issues TO ai_task_b00106_v2_owner_issuer_dev;
GRANT SELECT ON ai_task_bridge.b00106_recovery_otp_issues TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_recovery_issue_insert ON ai_task_bridge.b00106_recovery_otp_issues
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev WITH CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
CREATE POLICY b00106_recovery_issue_read ON ai_task_bridge.b00106_recovery_otp_issues
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
ALTER TABLE ai_task_bridge.b00106_recovery_otp_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_recovery_otp_attempts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_recovery_otp_attempts FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, consent_sha256, otp_attempt_sha256) ON ai_task_bridge.b00106_recovery_otp_attempts TO ai_task_b00106_v2_owner_issuer_dev;
GRANT SELECT ON ai_task_bridge.b00106_recovery_otp_attempts TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_recovery_attempt_insert ON ai_task_bridge.b00106_recovery_otp_attempts
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev WITH CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
CREATE POLICY b00106_recovery_attempt_read ON ai_task_bridge.b00106_recovery_otp_attempts
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');

-- Correct-code confirmation is separate from the attempt ledger. Only the
-- dedicated consent writer may append it; the issue/attempt writer may not.
-- This fixture models persistence, not authentication of a real OTP.
CREATE TABLE ai_task_bridge.b00106_recovery_otp_confirmations (
 job_id uuid NOT NULL CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid), action text NOT NULL CHECK (action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'), historical_receipt_sha256 text NOT NULL CHECK (historical_receipt_sha256 ~ '^[a-f0-9]{64}$'), snapshot_sha256 text NOT NULL CHECK (snapshot_sha256 ~ '^[a-f0-9]{64}$'), candidate_sha text NOT NULL CHECK (candidate_sha ~ '^[a-f0-9]{40}$'), review_evidence_sha256 text NOT NULL CHECK (review_evidence_sha256 ~ '^[a-f0-9]{64}$'), ticket_sha256 text NOT NULL CHECK (ticket_sha256 ~ '^[a-f0-9]{64}$'), issue_nonce_sha256 text NOT NULL CHECK (issue_nonce_sha256 ~ '^[a-f0-9]{64}$'),
 consent_sha256 text NOT NULL CHECK (consent_sha256 ~ '^[a-f0-9]{64}$'),
 otp_attempt_sha256 text NOT NULL CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
 confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(job_id,action),
 UNIQUE(otp_attempt_sha256),
 FOREIGN KEY(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, consent_sha256, otp_attempt_sha256) REFERENCES ai_task_bridge.b00106_recovery_otp_attempts(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, consent_sha256, otp_attempt_sha256)
);
CREATE TRIGGER b00106_recovery_confirmation_freshness_before_insert
 BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_recovery_attempt_freshness_guard();
ALTER TABLE ai_task_bridge.b00106_recovery_otp_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_recovery_otp_confirmations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_recovery_otp_confirmations FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, consent_sha256, otp_attempt_sha256) ON ai_task_bridge.b00106_recovery_otp_confirmations TO ai_task_b00106_consent_writer_dev;
GRANT SELECT ON ai_task_bridge.b00106_recovery_otp_confirmations TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_recovery_confirmation_insert ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR INSERT TO ai_task_b00106_consent_writer_dev WITH CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
CREATE POLICY b00106_recovery_confirmation_read ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
DO $verify$
DECLARE t record; role_name text; writer text; is_reader boolean; is_writer boolean;
BEGIN
 FOR t IN SELECT c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='ai_task_bridge' AND c.relname IN
 ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations')
 LOOP
  IF NOT t.relrowsecurity OR NOT t.relforcerowsecurity THEN RAISE EXCEPTION 'RECOVERY_RLS_REQUIRED'; END IF;
  writer:=CASE WHEN t.relname='b00106_recovery_otp_confirmations' THEN 'ai_task_b00106_consent_writer_dev'
    ELSE 'ai_task_b00106_v2_owner_issuer_dev' END;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','ai_task_b00106_v2_owner_issuer_dev',
    'ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_consent_writer_dev']
  LOOP
   is_reader:=role_name='ai_task_b00106_owner_approval_reader_dev';
   is_writer:=role_name=writer;
   IF has_any_column_privilege(role_name,t.oid,'SELECT') IS DISTINCT FROM is_reader
    OR has_any_column_privilege(role_name,t.oid,'INSERT') IS DISTINCT FROM is_writer
    OR has_any_column_privilege(role_name,t.oid,'UPDATE')
    OR has_table_privilege(role_name,t.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
   THEN RAISE EXCEPTION 'RECOVERY_ROLE_PRIVILEGE_DRIFT: % %',t.relname,role_name; END IF;
  END LOOP;
 END LOOP;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='ai_task_bridge' AND tablename IN
 ('b00106_recovery_otp_issues','b00106_recovery_otp_attempts','b00106_recovery_otp_confirmations'))<>6
 THEN RAISE EXCEPTION 'RECOVERY_POLICY_COUNT_MISMATCH'; END IF;
END $verify$;
COMMIT;
