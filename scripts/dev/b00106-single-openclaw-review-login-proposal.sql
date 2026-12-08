-- CST-DEV ONLY. Source-only proposal, default OFF. Not for PROD.
-- The existing writer remains NOLOGIN and FORCE RLS. No password here.
-- Apply only after independent review and separately provision a protected
-- TLS client password to this dedicated LOGIN role; never use browser secrets.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE ai_task_b00106_openclaw_review_login_dev
  LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD NULL;
GRANT ai_task_b00106_openclaw_review_writer_dev
  TO ai_task_b00106_openclaw_review_login_dev
  WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
REVOKE ALL ON SCHEMA ai_task_bridge
  FROM ai_task_b00106_openclaw_review_login_dev;
REVOKE ALL ON ai_task_bridge.b00106_openclaw_review_consumptions
  FROM ai_task_b00106_openclaw_review_login_dev;
COMMIT;
-- Runtime transaction: BEGIN; SET LOCAL ROLE writer; verify both identities,
-- authenticated TLS, RLS, narrow INSERT; INSERT nonce; COMMIT.
-- Password NULL means this proposal alone cannot enable a real DB connection.
