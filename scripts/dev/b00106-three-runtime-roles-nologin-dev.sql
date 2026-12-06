-- CST-DEV B001-06: stage THREE INERT roles for already-existing tables.
-- This script is reviewed source only until separately authorized for CST-DEV.
-- IMPORTANT: NOLOGIN, NO PASSWORD, NO runtime config, no Owner approval, claim, ACK.
-- Never apply to PROD or a database other than the pinned CST-DEV project.
-- Expected baseline: issuer role + 2 issuer INSERT policies already installed.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '15s';
DO $$
DECLARE
 job constant uuid := '978fd789-c82f-487a-8a6c-ba5039f0bf5c';
 n integer;
BEGIN
 IF current_database() <> 'postgres' THEN
  RAISE EXCEPTION 'B00106_STAGING_EXPECTED_POSTGRES_DATABASE';
 END IF;
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN
   ('ai_task_b00106_owner_rate_dev',
    'ai_task_b00106_owner_approval_reader_dev',
    'ai_task_b00106_owner_approval_writer_dev')) <> 0 THEN
  RAISE EXCEPTION 'B00106_STAGING_ROLE_ALREADY_EXISTS';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles
   WHERE rolname='ai_task_b00106_v2_owner_issuer_dev'
   AND rolcanlogin AND NOT rolbypassrls AND NOT rolsuper) THEN
  RAISE EXCEPTION 'B00106_STAGING_ISSUER_BASELINE_MISSING';
 END IF;
 IF (SELECT count(*) FROM pg_class c
    WHERE c.oid IN (
      'ai_task_bridge.v2_owner_nonce_intents'::regclass,
      'ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass,
      'ai_task_bridge.b00106_owner_otp_http_rate'::regclass,
      'ai_task_bridge.b00106_owner_approval_evidence'::regclass)
    AND c.relrowsecurity AND c.relforcerowsecurity)<>4 THEN
  RAISE EXCEPTION 'B00106_STAGING_FORCE_RLS_NOT_PROVEN';
 END IF;
 IF (SELECT count(*) FROM pg_policy
    WHERE polrelid IN (
      'ai_task_bridge.b00106_owner_otp_http_rate'::regclass,
      'ai_task_bridge.b00106_owner_approval_evidence'::regclass))<>0 THEN
  RAISE EXCEPTION 'B00106_STAGING_TARGET_POLICIES_ALREADY_EXIST';
 END IF;
 IF (SELECT count(*) FROM pg_policy
    WHERE polrelid IN (
      'ai_task_bridge.v2_owner_nonce_intents'::regclass,
      'ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass)
    AND polcmd='a'
    AND polroles=ARRAY[(SELECT oid FROM pg_roles
      WHERE rolname='ai_task_b00106_v2_owner_issuer_dev')])<>2 THEN
  RAISE EXCEPTION 'B00106_STAGING_EXISTING_ISSUER_POLICIES_CHANGED';
 END IF;
 IF (SELECT count(*) FROM pg_policy
    WHERE polrelid IN (
      'ai_task_bridge.v2_owner_nonce_intents'::regclass,
      'ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass))<>2 THEN
  RAISE EXCEPTION 'B00106_STAGING_UNEXPECTED_BASELINE_POLICY';
 END IF;
END $$;

CREATE ROLE ai_task_b00106_owner_rate_dev NOLOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1;
CREATE ROLE ai_task_b00106_owner_approval_reader_dev NOLOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1;
CREATE ROLE ai_task_b00106_owner_approval_writer_dev NOLOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 1;

GRANT USAGE ON SCHEMA ai_task_bridge TO
 ai_task_b00106_owner_rate_dev,
 ai_task_b00106_owner_approval_reader_dev,
 ai_task_b00106_owner_approval_writer_dev;

-- Column-only rate admission. No broad table SELECT/INSERT/UPDATE grants.
GRANT INSERT(owner_sha256,phase,bucket_start,attempt_count)
 ON ai_task_bridge.b00106_owner_otp_http_rate TO ai_task_b00106_owner_rate_dev;
GRANT SELECT(owner_sha256,phase,bucket_start,attempt_count)
 ON ai_task_bridge.b00106_owner_otp_http_rate TO ai_task_b00106_owner_rate_dev;
GRANT UPDATE(attempt_count)
 ON ai_task_bridge.b00106_owner_otp_http_rate TO ai_task_b00106_owner_rate_dev;
CREATE POLICY b00106_rate_insert_inert_dev ON ai_task_bridge.b00106_owner_otp_http_rate
 FOR INSERT TO ai_task_b00106_owner_rate_dev
 WITH CHECK (phase IN ('issue','confirm') AND attempt_count BETWEEN 1 AND 5);
CREATE POLICY b00106_rate_select_inert_dev ON ai_task_bridge.b00106_owner_otp_http_rate
 FOR SELECT TO ai_task_b00106_owner_rate_dev
 USING (phase IN ('issue','confirm') AND attempt_count BETWEEN 1 AND 5);
CREATE POLICY b00106_rate_update_inert_dev ON ai_task_bridge.b00106_owner_otp_http_rate
 FOR UPDATE TO ai_task_b00106_owner_rate_dev
 USING (phase IN ('issue','confirm') AND attempt_count BETWEEN 1 AND 5)
 WITH CHECK (phase IN ('issue','confirm') AND attempt_count BETWEEN 1 AND 5);

-- Independent audit reader is unable to see OTP codes or the timestamp.
GRANT SELECT(job_id,nonce_sha256,otp_subject_sha256,
 explicit_consent_sha256,ticket_jti_sha256)
 ON ai_task_bridge.v2_owner_nonce_intents
 TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_otp_attempt_reader_inert_dev
 ON ai_task_bridge.v2_owner_nonce_intents
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);

-- Approval evidence writer cannot read. Reader cannot write.
GRANT INSERT ON ai_task_bridge.b00106_owner_approval_evidence
 TO ai_task_b00106_owner_approval_writer_dev;
GRANT SELECT ON ai_task_bridge.b00106_owner_approval_evidence
 TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_owner_audit_writer_inert_dev
 ON ai_task_bridge.b00106_owner_approval_evidence
 FOR INSERT TO ai_task_b00106_owner_approval_writer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_owner_audit_reader_inert_dev
 ON ai_task_bridge.b00106_owner_approval_evidence
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);

-- No LOGIN switch, password issuance, GRANT to public/authenticated, mutation
-- of OTP/audit data, claim, ACK, lease, worker, or release decisions.
COMMIT;
