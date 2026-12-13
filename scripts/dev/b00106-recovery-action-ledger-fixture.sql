-- Disposable PostgreSQL 17 review candidate only; NEVER apply to hosted DEV or PROD.
-- Separate recovery action; legacy OTP ledgers and event history remain untouched.
BEGIN;
DO $guard$ BEGIN
 IF current_database() NOT IN ('b00106_recovery_qa','b00106_recovery_qa_expiry')
 OR current_setting('cst.b00106_recovery_fixture',true) IS DISTINCT FROM 'DISPOSABLE_PG17_ONLY'
 THEN RAISE EXCEPTION 'DISPOSABLE_RECOVERY_FIXTURE_REQUIRED'; END IF;
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'POSTGRESQL_17_REQUIRED'; END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('ai_task_b00106_v2_owner_issuer_dev','ai_task_b00106_owner_approval_reader_dev','ai_task_b00106_consent_writer_dev')
  AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit
  AND rolconnlimit=CASE WHEN rolname='ai_task_b00106_consent_writer_dev' THEN 2 ELSE 1 END)<>3 THEN RAISE EXCEPTION 'EXISTING_SCOPED_FIXTURE_ROLES_REQUIRED'; END IF;
END $guard$;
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
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_recovery_attempt_freshness_guard() FROM PUBLIC;
CREATE TRIGGER b00106_recovery_attempt_freshness_before_insert
 BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_attempts
 FOR EACH ROW EXECUTE FUNCTION ai_task_bridge.b00106_recovery_attempt_freshness_guard();
ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_recovery_otp_issues FROM PUBLIC;
GRANT INSERT(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, owner_session_sha256, issued_at, expires_at) ON ai_task_bridge.b00106_recovery_otp_issues TO ai_task_b00106_v2_owner_issuer_dev;
GRANT SELECT ON ai_task_bridge.b00106_recovery_otp_issues TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_recovery_issue_insert ON ai_task_bridge.b00106_recovery_otp_issues
 FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev WITH CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
CREATE POLICY b00106_recovery_issue_read ON ai_task_bridge.b00106_recovery_otp_issues
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
ALTER TABLE ai_task_bridge.b00106_recovery_otp_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_recovery_otp_attempts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_recovery_otp_attempts FROM PUBLIC;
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
REVOKE ALL ON ai_task_bridge.b00106_recovery_otp_confirmations FROM PUBLIC;
GRANT INSERT(job_id, action, historical_receipt_sha256, snapshot_sha256, candidate_sha, review_evidence_sha256, ticket_sha256, issue_nonce_sha256, consent_sha256, otp_attempt_sha256) ON ai_task_bridge.b00106_recovery_otp_confirmations TO ai_task_b00106_consent_writer_dev;
GRANT SELECT ON ai_task_bridge.b00106_recovery_otp_confirmations TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_recovery_confirmation_insert ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR INSERT TO ai_task_b00106_consent_writer_dev WITH CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
CREATE POLICY b00106_recovery_confirmation_read ON ai_task_bridge.b00106_recovery_otp_confirmations
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1');
COMMIT;
