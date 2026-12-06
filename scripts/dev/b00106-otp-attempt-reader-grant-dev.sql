-- CST-DEV B001-06 ONLY. Additive delta for current existing role skeletons.
-- READINESS: all three NOLOGIN roles and 5 rate/audit policies ALREADY exist.
-- This candidate grants ONLY five SELECT digest columns and one exact-job RLS
-- policy to the existing independent approval-reader role.
-- NOT applied automatically; no password, LOGIN, runtime flag, claim or ACK.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='15s';
DO $$
DECLARE
 reader constant text := 'ai_task_b00106_owner_approval_reader_dev';
BEGIN
 IF current_database()<>'postgres' THEN
  RAISE EXCEPTION 'B00106_DELTA_UNEXPECTED_DATABASE';
 END IF;
 IF (SELECT count(*) FROM pg_roles
     WHERE rolname IN (
       'ai_task_b00106_owner_rate_dev',
       'ai_task_b00106_owner_approval_reader_dev',
       'ai_task_b00106_owner_approval_writer_dev')
       AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
       AND NOT rolinherit)<>3 THEN
  RAISE EXCEPTION 'B00106_DELTA_EXISTING_NOLOGIN_ROLES_NOT_PROVEN';
 END IF;
 IF (SELECT count(*) FROM pg_class c WHERE c.oid IN (
      'ai_task_bridge.v2_owner_nonce_intents'::regclass,
      'ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass,
      'ai_task_bridge.b00106_owner_otp_http_rate'::regclass,
      'ai_task_bridge.b00106_owner_approval_evidence'::regclass)
    AND c.relrowsecurity AND c.relforcerowsecurity)<>4 THEN
  RAISE EXCEPTION 'B00106_DELTA_FORCE_RLS_NOT_PROVEN';
 END IF;
 IF (SELECT count(*) FROM pg_policy
    WHERE polrelid='ai_task_bridge.b00106_owner_otp_http_rate'::regclass)<>3
  OR (SELECT count(*) FROM pg_policy
    WHERE polrelid='ai_task_bridge.b00106_owner_approval_evidence'::regclass)<>2
  OR (SELECT count(*) FROM pg_policy
    WHERE polrelid='ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass)<>1
  OR (SELECT count(*) FROM pg_policy
    WHERE polrelid='ai_task_bridge.v2_owner_nonce_intents'::regclass)<>1 THEN
  RAISE EXCEPTION 'B00106_DELTA_POLICY_COUNTS_CHANGED';
 END IF;
 IF (SELECT count(*) FROM pg_policy p
    WHERE p.polrelid='ai_task_bridge.b00106_owner_otp_http_rate'::regclass
      AND p.polcmd IN ('a','r','w')
      AND p.polroles=ARRAY[(SELECT oid FROM pg_roles
        WHERE rolname='ai_task_b00106_owner_rate_dev')])<>3
 OR (SELECT count(*) FROM pg_policy p
    WHERE p.polrelid='ai_task_bridge.b00106_owner_approval_evidence'::regclass
      AND ((p.polcmd='a' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles
            WHERE rolname='ai_task_b00106_owner_approval_writer_dev')])
        OR (p.polcmd='r' AND p.polroles=ARRAY[(SELECT oid FROM pg_roles
            WHERE rolname='ai_task_b00106_owner_approval_reader_dev')])))<>2 THEN
  RAISE EXCEPTION 'B00106_DELTA_EXISTING_POLICY_ROLE_MISMATCH';
 END IF;
 IF (SELECT count(*) FROM pg_policy p
   WHERE p.polrelid='ai_task_bridge.v2_owner_nonce_intents'::regclass
     AND p.polcmd='a'
     AND p.polroles=ARRAY[(SELECT oid FROM pg_roles
                           WHERE rolname='ai_task_b00106_v2_owner_issuer_dev')]
     AND pg_get_expr(p.polwithcheck,p.polrelid)=
      '(job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid)')<>1 THEN
  RAISE EXCEPTION 'B00106_DELTA_ISSUER_SCOPE_CHANGED';
 END IF;
 IF has_table_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','SELECT')
    OR has_column_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','job_id','SELECT')
    OR has_column_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','nonce_sha256','SELECT')
    OR has_column_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','otp_subject_sha256','SELECT')
    OR has_column_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','explicit_consent_sha256','SELECT')
    OR has_column_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','ticket_jti_sha256','SELECT')
    OR has_column_privilege(reader,'ai_task_bridge.v2_owner_nonce_intents','created_at','SELECT') THEN
  RAISE EXCEPTION 'B00106_DELTA_PREEXISTING_READER_ACCESS';
 END IF;
END $$;

GRANT SELECT(job_id,nonce_sha256,otp_subject_sha256,
 explicit_consent_sha256,ticket_jti_sha256)
 ON ai_task_bridge.v2_owner_nonce_intents
 TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_attempt_reader_select_dev
 ON ai_task_bridge.v2_owner_nonce_intents
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
 USING (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMIT;
