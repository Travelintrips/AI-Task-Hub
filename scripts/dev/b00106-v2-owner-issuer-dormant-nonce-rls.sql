-- CST-DEV B001-06 only. Dormant Owner-issuer ONE-SHOT nonce INSERT stage.
-- Apply only after isolated PG17 QA, independent source review, and using
-- the exact CST-DEV project xssrfshdrtdfupgqwfdw.
-- Does not create an issuer, log it in, issue a nonce, sign, approve, claim,
-- alter existing events, change runtime feature flags, or touch PROD.
-- Existing NOLOGIN, NOINHERIT issuer must remain inert.
\set ON_ERROR_STOP on
BEGIN;
DO $stage$
DECLARE
  issuer oid;
  t oid;
  role_count integer;
  table_policy_count integer;
  other_writer_count integer;
BEGIN
  IF current_setting('cst.b00106_v2_owner_nonce_staging',true)
     IS DISTINCT FROM 'DEV_SOURCE_REVIEWED_ONCE' THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_EXPLICIT_DEV_ONLY_GATE_REQUIRED';
  END IF;
  SELECT oid INTO issuer FROM pg_roles WHERE rolname='ai_task_b00106_v2_owner_issuer_dev'
    AND NOT rolcanlogin AND rolconnlimit=0 AND NOT rolinherit
    AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole;
  IF issuer IS NULL THEN
    RAISE EXCEPTION 'B00106_OWNER_ISSUER_NOLOGIN_ROLE_DRIFT';
  END IF;
  SELECT c.oid INTO t FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='ai_task_bridge' AND c.relname='v2_owner_nonce_intents'
     AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
     AND c.relowner='postgres'::regrole;
  IF t IS NULL THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_FORCE_RLS_TABLE_DRIFT';
  END IF;
  SELECT count(*) INTO role_count FROM pg_auth_members
    WHERE roleid=issuer AND member<>'postgres'::regrole;
  IF role_count<>0 THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_UNTRUSTED_ROLE_MEMBER';
  END IF;
  SELECT count(*) INTO role_count FROM pg_auth_members
    WHERE roleid=issuer AND member='postgres'::regrole
      AND NOT inherit_option AND NOT set_option;
  IF role_count<>1 THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_ROLE_MEMBERSHIP_NOT_PINNED';
  END IF;
  SELECT count(*) INTO role_count FROM pg_auth_members WHERE member=issuer;
  IF role_count<>0 THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_ISSUER_INHERITANCE_FORBIDDEN';
  END IF;
  SELECT count(*) INTO table_policy_count FROM pg_policies
   WHERE schemaname='ai_task_bridge' AND tablename='v2_owner_nonce_intents';
  IF table_policy_count<>0 THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_EXISTING_POLICIES_REQUIRE_INDEPENDENT_REVIEW';
  END IF;
  IF has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',t,'SELECT')
     OR has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',t,'INSERT')
     OR has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',t,'UPDATE')
     OR has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',t,'DELETE')
     OR has_table_privilege('aicore_dev_runtime',t,'INSERT')
     OR has_table_privilege('engineering_owner_otp_dev_login',t,'INSERT')
     OR has_table_privilege('authenticated',t,'INSERT')
     OR has_table_privilege('anon',t,'INSERT') THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_BASELINE_GRANT_DRIFT';
  END IF;
  -- Schema USAGE must not unlock ANY pre-existing table, function, or
  -- sequence privileges outside the single reviewed nonce relation.
  SELECT count(*) INTO other_writer_count FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='ai_task_bridge' AND c.oid<>t AND
      CASE WHEN c.relkind IN ('r','p','v','m','f') THEN
        has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',c.oid,'SELECT')
        OR has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',c.oid,'INSERT')
        OR has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',c.oid,'UPDATE')
        OR has_table_privilege('ai_task_b00106_v2_owner_issuer_dev',c.oid,'DELETE')
      WHEN c.relkind='S' THEN
        has_sequence_privilege('ai_task_b00106_v2_owner_issuer_dev',c.oid,'USAGE')
      ELSE false END;
  IF other_writer_count<>0 THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_OTHER_SCHEMA_PRIVILEGES_FORBIDDEN';
  END IF;
  SELECT count(*) INTO other_writer_count FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='ai_task_bridge'
      AND has_function_privilege('ai_task_b00106_v2_owner_issuer_dev',p.oid,'EXECUTE');
  IF other_writer_count<>0 THEN
    RAISE EXCEPTION 'B00106_OWNER_NONCE_OTHER_ROUTINE_EXECUTE_FORBIDDEN';
  END IF;
END $stage$;
GRANT USAGE ON SCHEMA ai_task_bridge TO ai_task_b00106_v2_owner_issuer_dev;
GRANT INSERT (job_id,nonce_sha256,otp_subject_sha256,
              explicit_consent_sha256,ticket_jti_sha256)
  ON ai_task_bridge.v2_owner_nonce_intents
  TO ai_task_b00106_v2_owner_issuer_dev;
CREATE POLICY b00106_v2_owner_nonce_once_insert_dev
  ON ai_task_bridge.v2_owner_nonce_intents
  FOR INSERT TO ai_task_b00106_v2_owner_issuer_dev
  WITH CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMIT;
-- NOLOGIN remains FALSE; no SELECT/UPDATE/DELETE or event grants added.
-- No other role gains table access; no Owner sign or OTP receipt is created.
