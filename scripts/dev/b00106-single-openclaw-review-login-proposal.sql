-- CST-DEV ONLY, source-only: one dedicated authenticated nonce writer.
-- Existing NOLOGIN writer remains untouched. No SET ROLE or new broad grants.
-- Password NULL prevents password-authenticated runtime activation until
-- separate approved credential provisioning; never commit credentials.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE ai_task_b00106_openclaw_review_login_dev
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD NULL;
GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_openclaw_review_login_dev;
GRANT INSERT(job_id,nonce_sha256,source_sha256,review_run_id,
 issued_at,expires_at)
 ON ai_task_bridge.b00106_openclaw_review_consumptions
 TO ai_task_b00106_openclaw_review_login_dev;
CREATE POLICY b00106_single_openclaw_review_login_insert_dev
 ON ai_task_bridge.b00106_openclaw_review_consumptions
 FOR INSERT TO ai_task_b00106_openclaw_review_login_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMIT;
-- current_user=session_user=dedicated LOGIN; never SET ROLE.
-- RLS/FORCE RLS, exact job, unique nonce/run, atomic INSERT remain mandatory.
