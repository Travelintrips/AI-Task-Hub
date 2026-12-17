-- CST-DEV B001-06: DORMANT append-only recovery-generation candidate.
-- SOURCE ONLY. DO NOT APPLY to active CST-DEV or PROD until independent review.
-- The legacy v2_owner_nonce_intents PK/UNIQUE constraints are NOT changed.
-- No role is granted access to this candidate table.
BEGIN;
CREATE TABLE ai_task_bridge.b00106_owner_otp_recovery_generations (
  job_id uuid NOT NULL CHECK (job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
  generation smallint NOT NULL CHECK (generation BETWEEN 2 AND 3),
  previous_attempt_sha256 text NOT NULL CHECK (previous_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  owner_stepup_sha256 text NOT NULL CHECK (owner_stepup_sha256 ~ '^[a-f0-9]{64}$'),
  review_sha256 text NOT NULL CHECK (review_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  ticket_jti_sha256 text NOT NULL UNIQUE CHECK (ticket_jti_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (job_id,generation)
);
ALTER TABLE ai_task_bridge.b00106_owner_otp_recovery_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_owner_otp_recovery_generations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_owner_otp_recovery_generations FROM PUBLIC;
-- NO RLS policies or GRANTs here. Explicitly NOLOGIN and no insert permitted.
COMMIT;
