-- SOURCE REVIEW CANDIDATE: B001-06 CST-DEV V2 exact-action OTP.
-- NOT a production migration or an approval/dispatch action. Apply only after
-- independent review. The explicit session guard is absent by default.
-- Reuses TWO existing DEV login roles; creates ZERO logins/connectors.
-- Existing B001-06 OTP issues, v2 nonce intents and Owner consents are UNTOUCHED.
BEGIN;
DO $$
DECLARE issuer record; reader record;
BEGIN
 IF current_setting('cst.b00106_v2_exact_action_review',true)
      IS DISTINCT FROM 'EXPLICIT_DEV_OR_LOCAL_QA_REVIEWED' THEN
   RAISE EXCEPTION 'B00106_V2_ACTION_LEDGER_REVIEW_GATE_REQUIRED';
 END IF;
 IF current_database() NOT IN ('b00106_v2_action_qa','postgres') THEN
   RAISE EXCEPTION 'B00106_LOCAL_OR_DEV_DATABASE_REQUIRED';
 END IF;
 IF current_database()='postgres' AND
    current_setting('cst.verified_supabase_project_ref',true)
      IS DISTINCT FROM 'xssrfshdrtdfupgqwfdw' THEN
   RAISE EXCEPTION 'B00106_EXACT_DEV_PROJECT_VERIFICATION_REQUIRED';
 END IF;
 IF to_regnamespace('ai_task_bridge') IS NULL THEN
   RAISE EXCEPTION 'EXISTING_BRIDGE_SCHEMA_REQUIRED';
 END IF;
 SELECT rolcanlogin,rolsuper,rolbypassrls INTO issuer FROM pg_roles
 WHERE rolname='ai_task_b00106_v2_owner_issuer_dev';
 SELECT rolcanlogin,rolsuper,rolbypassrls INTO reader FROM pg_roles
 WHERE rolname='ai_task_b00106_owner_approval_reader_dev';
 IF NOT FOUND OR issuer.rolcanlogin IS DISTINCT FROM TRUE OR
    issuer.rolsuper IS DISTINCT FROM FALSE OR
    issuer.rolbypassrls IS DISTINCT FROM FALSE OR
    reader.rolcanlogin IS DISTINCT FROM TRUE OR
    reader.rolsuper IS DISTINCT FROM FALSE OR
    reader.rolbypassrls IS DISTINCT FROM FALSE THEN
   RAISE EXCEPTION 'EXISTING_LEAST_PRIVILEGE_LOGIN_REQUIRED';
 END IF;
 IF to_regclass('ai_task_bridge.b00106_v2_action_otp_issues') IS NOT NULL OR
    to_regclass('ai_task_bridge.b00106_v2_action_otp_consumptions') IS NOT NULL THEN
   RAISE EXCEPTION 'ONE_TIME_MIGRATION_ALREADY_APPLIED';
 END IF;
END $$;
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_issues (
 job_id uuid NOT NULL CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
 action text NOT NULL CHECK(action='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT'),
 custodian_receipt_sha256 text NOT NULL CHECK(custodian_receipt_sha256 ~ '^[a-f0-9]{64}$'),
 owner_session_sha256 text NOT NULL CHECK(owner_session_sha256 ~ '^[a-f0-9]{64}$'),
 ticket_sha256 text NOT NULL UNIQUE CHECK(ticket_sha256 ~ '^[a-f0-9]{64}$'),
 issue_nonce_sha256 text NOT NULL UNIQUE CHECK(issue_nonce_sha256 ~ '^[a-f0-9]{64}$'),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(job_id,action),
 UNIQUE(job_id,action,issue_nonce_sha256,custodian_receipt_sha256),
 CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '300 seconds'),
 CHECK (created_at>=issued_at-interval '5 seconds'),
 CHECK (created_at<expires_at)
);
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_consumptions (
 job_id uuid NOT NULL,
 action text NOT NULL,
 issue_nonce_sha256 text NOT NULL,
 consent_sha256 text NOT NULL CHECK(consent_sha256 ~ '^[a-f0-9]{64}$'),
 otp_attempt_sha256 text NOT NULL UNIQUE CHECK(otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
 custodian_receipt_sha256 text NOT NULL CHECK(custodian_receipt_sha256 ~ '^[a-f0-9]{64}$'),
 consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(job_id,action),
 FOREIGN KEY(job_id,action,issue_nonce_sha256,custodian_receipt_sha256)
 REFERENCES ai_task_bridge.b00106_v2_action_otp_issues(job_id,action,issue_nonce_sha256,custodian_receipt_sha256)
);
-- A composite FK only binds the correct issue row; it does NOT enforce
-- expiry at consumption time. This internal trigger refuses expired usage.
-- SECURITY DEFINER is necessary because the writer has INSERT-only privileges
-- and must not receive SELECT on the issue table. The function has no inputs
-- outside the NEW row, runs with a fixed pg_catalog search path, and is
-- REVOKED from PUBLIC before any role can access the relation.
CREATE FUNCTION ai_task_bridge.b00106_v2_consumption_freshness_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog AS $b00106_v2_freshness$
DECLARE expiry timestamptz;
BEGIN
 IF NEW.job_id IS DISTINCT FROM '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid OR
    NEW.action IS DISTINCT FROM 'APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT'
 THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_V2_WRONG_ACTION_OR_JOB';
 END IF;
 SELECT i.expires_at INTO expiry
 FROM ai_task_bridge.b00106_v2_action_otp_issues i
 WHERE i.job_id=NEW.job_id AND i.action=NEW.action
   AND i.issue_nonce_sha256=NEW.issue_nonce_sha256
   AND i.custodian_receipt_sha256=NEW.custodian_receipt_sha256;
 IF NOT FOUND OR expiry<=clock_timestamp() THEN
  RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='B00106_V2_ISSUE_EXPIRED_OR_UNBOUND';
 END IF;
 RETURN NEW;
END
$b00106_v2_freshness$;
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_v2_consumption_freshness_guard()
 FROM PUBLIC;
CREATE TRIGGER b00106_v2_consumption_freshness_before_insert
BEFORE INSERT ON ai_task_bridge.b00106_v2_action_otp_consumptions
FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_v2_consumption_freshness_guard();
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_issues FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_v2_action_otp_consumptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_v2_action_otp_issues FROM PUBLIC;
REVOKE ALL ON ai_task_bridge.b00106_v2_action_otp_consumptions FROM PUBLIC;
GRANT USAGE ON SCHEMA ai_task_bridge TO
 ai_task_b00106_v2_owner_issuer_dev,ai_task_b00106_owner_approval_reader_dev;
GRANT INSERT(job_id,action,custodian_receipt_sha256,owner_session_sha256,
 ticket_sha256,issue_nonce_sha256,issued_at,expires_at)
 ON ai_task_bridge.b00106_v2_action_otp_issues
 TO ai_task_b00106_v2_owner_issuer_dev;
GRANT INSERT(job_id,action,issue_nonce_sha256,consent_sha256,
 otp_attempt_sha256,custodian_receipt_sha256)
 ON ai_task_bridge.b00106_v2_action_otp_consumptions
 TO ai_task_b00106_v2_owner_issuer_dev;
GRANT SELECT ON ai_task_bridge.b00106_v2_action_otp_issues,
 ai_task_bridge.b00106_v2_action_otp_consumptions
 TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_v2_action_issue_exact_insert_dev
 ON ai_task_bridge.b00106_v2_action_otp_issues
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
 AND action='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT');
CREATE POLICY b00106_v2_action_consumption_exact_insert_dev
 ON ai_task_bridge.b00106_v2_action_otp_consumptions
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
 AND action='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT');
CREATE POLICY b00106_v2_action_issue_exact_read_dev
 ON ai_task_bridge.b00106_v2_action_otp_issues
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_v2_action_consumption_exact_read_dev
 ON ai_task_bridge.b00106_v2_action_otp_consumptions
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMENT ON TABLE ai_task_bridge.b00106_v2_action_otp_issues IS
 'DORMANT CST-DEV B001-06 V2 exact-action issue reservation; not Owner consent or worker authorization';
COMMENT ON TABLE ai_task_bridge.b00106_v2_action_otp_consumptions IS
 'DORMANT CST-DEV B001-06 V2 once-only consent evidence; not an Owner signature, worker claim or ACK';
COMMIT;
