\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE ai_task_b00106_owner_approval_reader_dev NOLOGIN NOINHERIT;
CREATE ROLE ai_task_b00106_observer_dev LOGIN NOINHERIT CONNECTION LIMIT 1 VALID UNTIL '2026-12-20 10:18:08.507771+00';
CREATE SCHEMA ai_task_bridge;
GRANT USAGE ON SCHEMA ai_task_bridge TO ai_task_b00106_owner_approval_reader_dev,ai_task_b00106_observer_dev,anon,authenticated,service_role;
CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY,status text NOT NULL,idempotency_key text UNIQUE,owner text,lease_token text,lease_until timestamptz,callback_id text,result_verified_at timestamptz);
CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE,kind text,sender text,payload jsonb,received_at timestamptz DEFAULT clock_timestamp());
CREATE TABLE ai_task_bridge.sessions(job_id uuid);
CREATE TABLE ai_task_bridge.b00106_recovery_otp_issues(job_id uuid,action text,issue_nonce_sha256 text,candidate_sha text,snapshot_sha256 text,historical_receipt_sha256 text,ticket_sha256 text,review_evidence_sha256 text,issued_at timestamptz,created_at timestamptz,expires_at timestamptz);
CREATE TABLE ai_task_bridge.b00106_recovery_otp_attempts(job_id uuid,action text,issue_nonce_sha256 text,candidate_sha text,snapshot_sha256 text,historical_receipt_sha256 text,ticket_sha256 text,review_evidence_sha256 text,consent_sha256 text,otp_attempt_sha256 text,attempted_at timestamptz);
CREATE TABLE ai_task_bridge.b00106_recovery_otp_confirmations(job_id uuid,action text,candidate_sha text,snapshot_sha256 text,historical_receipt_sha256 text);
INSERT INTO ai_task_bridge.jobs(id,status) VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','BLOCKED'),('279452c5-0ba9-4ddc-8666-b4bd6aa58819','FAILED');
INSERT INTO ai_task_bridge.job_events(job_id,event_id) SELECT '978fd789-c82f-487a-8a6c-ba5039f0bf5c','parent-'||n FROM generate_series(1,13)n;
INSERT INTO ai_task_bridge.job_events(job_id,event_id) SELECT '279452c5-0ba9-4ddc-8666-b4bd6aa58819','archive-'||n FROM generate_series(1,3)n;
INSERT INTO ai_task_bridge.b00106_recovery_otp_confirmations VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1','52390b9007385ae152372f51cb05b5a50bec763b','1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a','d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb');
SET cst.b00106_refresh_fixture='DISPOSABLE_ONLY';
