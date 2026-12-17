-- CST-DEV B001-06: one-purpose renewal nonce ledger. DORMANT migration.
-- Reuses existing Owner approval writer and reader; creates NO new login.
-- This table never stores Owner consent, authorizes worker, or touches PROD.
BEGIN;
CREATE TABLE ai_task_bridge.b00106_review_renewal_nonces (
  nonce_sha256 text PRIMARY KEY CHECK(nonce_sha256 ~ '^[a-f0-9]{64}$'),
  job_id uuid NOT NULL CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
  review_run_id uuid NOT NULL,
  source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[a-f0-9]{64}$'),
  review_sha256 text NOT NULL CHECK(review_sha256 ~ '^[a-f0-9]{64}$'),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(expires_at-issued_at=interval '90 seconds'),
  CHECK(created_at>=issued_at-interval '5 seconds'),
  CHECK(created_at<=expires_at-interval '30 seconds')
);
ALTER TABLE ai_task_bridge.b00106_review_renewal_nonces ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_review_renewal_nonces FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_review_renewal_nonces FROM PUBLIC,anon,authenticated,service_role,aicore_dev_runtime;
GRANT USAGE ON SCHEMA ai_task_bridge TO
 ai_task_b00106_owner_approval_writer_dev,ai_task_b00106_owner_approval_reader_dev;
GRANT INSERT(nonce_sha256,job_id,review_run_id,source_sha256,review_sha256,issued_at,expires_at)
 ON ai_task_bridge.b00106_review_renewal_nonces TO ai_task_b00106_owner_approval_writer_dev;
GRANT SELECT(nonce_sha256,job_id,review_run_id,source_sha256,review_sha256,issued_at,expires_at)
 ON ai_task_bridge.b00106_review_renewal_nonces TO ai_task_b00106_owner_approval_reader_dev;
CREATE POLICY b00106_renewal_insert_dev
 ON ai_task_bridge.b00106_review_renewal_nonces
 FOR INSERT TO ai_task_b00106_owner_approval_writer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
CREATE POLICY b00106_renewal_read_dev
 ON ai_task_bridge.b00106_review_renewal_nonces
 FOR SELECT TO ai_task_b00106_owner_approval_reader_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid);
COMMENT ON TABLE ai_task_bridge.b00106_review_renewal_nonces IS
 'DEV only; replay-resistant source-review renewal evidence, not Owner consent or execution';
COMMIT;
