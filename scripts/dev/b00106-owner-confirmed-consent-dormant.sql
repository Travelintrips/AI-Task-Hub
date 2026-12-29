-- B001-06 / CST-DEV only: dormant, append-only confirmed Owner consent schema.
-- Separate from the OTP audit candidate. No LOGIN/GRANT/POLICY/claim/ACK/worker.
-- NEVER auto-apply to CST-DEV, and never apply to PROD.
BEGIN;
CREATE TABLE ai_task_bridge.b00106_owner_confirmed_consents (
  job_id uuid PRIMARY KEY
    CHECK (job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
  consent_event_id uuid NOT NULL UNIQUE,
  audit_event_id uuid NOT NULL UNIQUE
    REFERENCES ai_task_bridge.b00106_owner_approval_evidence(event_id) ON DELETE RESTRICT,
  owner_id_sha256 text NOT NULL CHECK (owner_id_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  google_subject_sha256 text NOT NULL CHECK (google_subject_sha256 ~ '^[a-f0-9]{64}$'),
  review_sha256 text NOT NULL CHECK (review_sha256 ~ '^[a-f0-9]{64}$'),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  command_sha256 text NOT NULL CHECK (command_sha256 ~ '^[a-f0-9]{64}$'),
  otp_attempt_sha256 text NOT NULL CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  google_verified_at timestamptz NOT NULL,
  confirmed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (google_verified_at <= confirmed_at),
  CHECK (confirmed_at - google_verified_at <= interval '10 minutes'),
  CHECK (confirmed_at <= created_at + interval '5 seconds')
);
ALTER TABLE ai_task_bridge.b00106_owner_confirmed_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_owner_confirmed_consents FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_owner_confirmed_consents
  FROM PUBLIC, anon, authenticated, service_role, aicore_dev_runtime;
COMMIT;
