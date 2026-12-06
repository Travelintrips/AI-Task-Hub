-- CST-DEV B001-06 single Owner consent evidence candidate.
-- Source-only additive migration. NEVER auto-apply or use for claim/ACK.
-- Distinct audited writer and independent reader roles are not created.
BEGIN;
CREATE TABLE ai_task_bridge.b00106_owner_approval_evidence (
 job_id uuid PRIMARY KEY
   CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
 event_id uuid NOT NULL UNIQUE,
 owner_id_sha256 text NOT NULL CHECK (owner_id_sha256 ~ '^[a-f0-9]{64}$'),
 owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
 review_sha256 text NOT NULL CHECK (review_sha256 ~ '^[a-f0-9]{64}$'),
 source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
 command_sha256 text NOT NULL CHECK (command_sha256 ~ '^[a-f0-9]{64}$'),
 otp_attempt_sha256 text NOT NULL UNIQUE
   CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE ai_task_bridge.b00106_owner_approval_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_owner_approval_evidence FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_owner_approval_evidence FROM PUBLIC;
-- No login roles, grants, RLS policies, triggers or execution privileges.
COMMIT;
