-- CST-DEV B001-06 ONLY. Stage one canonical issued OTP intent per job.
-- Exact one-shot ticket issuance BEFORE any SMTP delivery; failed delivery
-- does not release the reservation. Additive schema, default DENY.
-- No RLS policies, no role grants, no API route, no worker/claim/ACK.
BEGIN;
CREATE TABLE ai_task_bridge.b00106_owner_otp_issue_reservations (
  job_id uuid PRIMARY KEY CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
  owner_id_sha256 text NOT NULL CHECK (owner_id_sha256 ~ '^[0-9a-f]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[0-9a-f]{64}$'),
  review_sha256 text NOT NULL CHECK (review_sha256 ~ '^[0-9a-f]{64}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[0-9a-f]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT b00106_issue_ttl CHECK (expires_at>created_at AND expires_at<=created_at + interval '90 seconds')
);
ALTER TABLE ai_task_bridge.b00106_owner_otp_issue_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_owner_otp_issue_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_owner_otp_issue_reservations FROM
 PUBLIC, anon, authenticated, service_role, aicore_dev_runtime,
 ai_task_b00106_v2_owner_issuer_dev;
COMMIT;
