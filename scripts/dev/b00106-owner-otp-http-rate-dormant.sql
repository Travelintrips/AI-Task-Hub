-- CST-DEV only. Candidate schema, intentionally never applied automatically.
-- No application grants, policies, issuer login, claim, worker or ACK.
BEGIN;
CREATE TABLE ai_task_bridge.b00106_owner_otp_http_rate (
 owner_sha256 text NOT NULL CHECK(owner_sha256 ~ '^[a-f0-9]{64}$'),
 phase text NOT NULL CHECK(phase IN ('issue','confirm')),
 bucket_start timestamptz NOT NULL,
 attempt_count integer NOT NULL CHECK(attempt_count BETWEEN 1 AND 5),
 PRIMARY KEY(owner_sha256,phase,bucket_start)
);
ALTER TABLE ai_task_bridge.b00106_owner_otp_http_rate ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_owner_otp_http_rate FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_owner_otp_http_rate FROM
 PUBLIC, anon, authenticated, service_role, aicore_dev_runtime,
 ai_task_b00106_v2_owner_issuer_dev;
COMMIT;
