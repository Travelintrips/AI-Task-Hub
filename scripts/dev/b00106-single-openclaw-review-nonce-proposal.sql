-- CST-DEV ONLY: source-only proposed nonce ledger for ONE authenticated
-- AI Core/OpenClaw reviewer. Never apply to PROD. NOLOGIN + default OFF.
-- Separate from command OTP nonce, approval, worker and event13 ledgers.
-- Stage after independent review; local PostgreSQL 17 tests do not mutate DEV.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE ai_task_b00106_openclaw_review_writer_dev
  NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOBYPASSRLS CONNECTION LIMIT 0;
CREATE TABLE ai_task_bridge.b00106_openclaw_review_consumptions (
 nonce_sha256 text PRIMARY KEY
  CHECK(nonce_sha256 ~ '^[0-9a-f]{64}$'),
 job_id uuid NOT NULL
  CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
 source_sha256 text NOT NULL
  CHECK(source_sha256 ~ '^[0-9a-f]{64}$'),
 review_run_id uuid NOT NULL UNIQUE,
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(expires_at - issued_at=interval '90 seconds'),
 -- Database clock, not caller clock, controls the acceptance window.
 CHECK(consumed_at >= issued_at - interval '5 seconds'),
 CHECK(consumed_at <= expires_at - interval '30 seconds')
);
ALTER TABLE ai_task_bridge.b00106_openclaw_review_consumptions
 ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_openclaw_review_consumptions
 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_openclaw_review_consumptions
 FROM PUBLIC,anon,authenticated,service_role,aicore_dev_runtime;
GRANT USAGE ON SCHEMA ai_task_bridge
 TO ai_task_b00106_openclaw_review_writer_dev;
GRANT INSERT(job_id,nonce_sha256,source_sha256,review_run_id,
 issued_at,expires_at)
 ON ai_task_bridge.b00106_openclaw_review_consumptions
 TO ai_task_b00106_openclaw_review_writer_dev;
CREATE POLICY b00106_single_openclaw_review_insert_dev
 ON ai_task_bridge.b00106_openclaw_review_consumptions
 FOR INSERT TO ai_task_b00106_openclaw_review_writer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMENT ON TABLE ai_task_bridge.b00106_openclaw_review_consumptions
 IS 'CST-DEV source-review transport replay ledger: not Owner consent, claim, worker or ACK';
COMMIT;
-- Explicitly NOLOGIN. No key, provider, app binding or OTP activated.
