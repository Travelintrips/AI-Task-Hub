-- Shared payload: same proof/check contract as the reviewed isolated schema.
-- Guarded fixed entrypoints retain separate live and loopback target boundaries.
SELECT pg_temp.b00106_linux_nonce_preflight('prepare');

CREATE TABLE ai_task_bridge.b00106_linux_custody_nonce_consumptions (
 nonce_sha256 text PRIMARY KEY CHECK(nonce_sha256 ~ '^[a-f0-9]{64}$'),
 job_id uuid NOT NULL CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
 event_id text NOT NULL CHECK(event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'),
 purpose text NOT NULL CHECK(purpose='CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2'),
 attestation_sha256 text NOT NULL CHECK(attestation_sha256 ~ '^[a-f0-9]{64}$'),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 event_payload_sha256 text NOT NULL CHECK(event_payload_sha256 ~ '^[a-f0-9]{64}$'),
 source_sha256 text NOT NULL CHECK(source_sha256=
   encode(sha256(convert_to('3f4fd7d8bdfd9254e987b462eb93dc56da718299','UTF8')),'hex')),
 custodian_key_sha256 text NOT NULL CHECK(custodian_key_sha256 ~ '^[a-f0-9]{64}$'),
 verifier_key_sha256 text NOT NULL CHECK(verifier_key_sha256 ~ '^[a-f0-9]{64}$'),
 host_identity_sha256 text NOT NULL CHECK(host_identity_sha256 ~ '^[a-f0-9]{64}$'),
 enrollment_sha256 text NOT NULL CHECK(enrollment_sha256 ~ '^[a-f0-9]{64}$'),
 principal text NOT NULL CHECK(principal ~ '^cst[a-z0-9_-]{3,60}$'),
 uid bigint NOT NULL CHECK(uid>0 AND uid<4294967295),
 observed_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 attestation_json text NOT NULL CHECK(octet_length(attestation_json) BETWEEN 2 AND 8192),
 attestation_signature text NOT NULL CHECK(attestation_signature ~ '^[A-Za-z0-9_-]{86}$'),
 enrollment_json text NOT NULL CHECK(octet_length(enrollment_json) BETWEEN 2 AND 8192),
 consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 -- Public proof bytes survive process exit. These checks bind stored text and
 -- metadata; PostgreSQL does NOT verify Ed25519 signatures or host custody.
 CHECK(attestation_sha256=encode(sha256(convert_to(
   E'CST_DEV_B00106_LINUX_ENROLLED_OS_ATTESTATION_V2\n'||attestation_json||E'\n','UTF8')),'hex')),
 CHECK(enrollment_sha256=encode(sha256(convert_to(
   E'CST_DEV_B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_V1\n'||enrollment_json||E'\n','UTF8')),'hex')),
 CHECK((jsonb_typeof(attestation_json::jsonb)='object'
   AND attestation_json::jsonb->>'version'='2'
   AND attestation_json::jsonb->>'environment'='CST-DEV'
   AND attestation_json::jsonb->>'platform'='linux'
   AND attestation_json::jsonb->>'jobId'=job_id::text
   AND attestation_json::jsonb->>'eventId'='B00106_V2_CUSTODIAN_EVENT13'
   AND attestation_json::jsonb->>'purpose'=purpose
   AND attestation_json::jsonb->>'sourceSha256'=source_sha256
   AND attestation_json::jsonb->>'payloadSha256'=payload_sha256
   AND attestation_json::jsonb->>'custodianKeySha256'=custodian_key_sha256
   AND attestation_json::jsonb->>'hostIdentitySha256'=host_identity_sha256
   AND attestation_json::jsonb->>'enrollmentSha256'=enrollment_sha256
   AND attestation_json::jsonb->>'principal'=principal
   AND attestation_json::jsonb->>'uid'=uid::text
   AND (attestation_json::jsonb->>'observedAt')::timestamptz=observed_at
   AND (attestation_json::jsonb->>'expiresAt')::timestamptz=expires_at
   AND attestation_json::jsonb->>'nonce' ~ '^[A-Za-z0-9_-]{43}$'
   AND nonce_sha256=encode(sha256(decode(
     translate(attestation_json::jsonb->>'nonce','-_','+/')||'=','base64')),'hex')
 ) IS TRUE),
 CHECK((jsonb_typeof(enrollment_json::jsonb)='object'
   AND enrollment_json::jsonb->>'kind'='B00106_V2_LINUX_CUSTODY_ENROLLMENT'
   AND enrollment_json::jsonb->>'version'='1'
   AND enrollment_json::jsonb->>'environment'='CST-DEV'
   AND enrollment_json::jsonb->>'projectRef'='xssrfshdrtdfupgqwfdw'
   AND enrollment_json::jsonb->>'platform'='linux'
   AND enrollment_json::jsonb->>'bridgeJobId'=job_id::text
   AND enrollment_json::jsonb->>'eventId'=event_id
   AND enrollment_json::jsonb->>'sourceCommit'='3f4fd7d8bdfd9254e987b462eb93dc56da718299'
   AND enrollment_json::jsonb->>'custodianKeySha256'=custodian_key_sha256
   AND enrollment_json::jsonb->>'verifierKeySha256'=verifier_key_sha256
   AND enrollment_json::jsonb->>'hostIdentitySha256'=host_identity_sha256
   AND enrollment_json::jsonb->>'principal'=principal
   AND enrollment_json::jsonb->>'uid'=uid::text
 ) IS TRUE),
 UNIQUE(job_id,event_id),
 FOREIGN KEY(event_id) REFERENCES ai_task_bridge.job_events(event_id)
  DEFERRABLE INITIALLY DEFERRED,
 CHECK(custodian_key_sha256<>verifier_key_sha256),
 CHECK(expires_at>observed_at AND expires_at-observed_at<=interval '90 seconds'),
 CHECK(consumed_at>=observed_at-interval '5 seconds' AND consumed_at<expires_at)
);
-- Native FK checks bind the event row; this INVOKER trigger reads no table
-- and needs no parent SELECT or privileged SECURITY DEFINER capability.
-- For this fixed executor, deferred checking catches a commit delayed past expiry.
-- A raw SQL writer can SET CONSTRAINTS IMMEDIATE before expiry; the trigger is
-- not an anti-bypass authority boundary. Independent readback remains required.
CREATE FUNCTION ai_task_bridge.b00106_linux_nonce_commit_freshness_dev()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog AS $fresh$
BEGIN
 IF NEW.expires_at<=clock_timestamp()
    OR NEW.observed_at>clock_timestamp()+interval '5 seconds'
 THEN RAISE EXCEPTION USING ERRCODE='23514',
  MESSAGE='B00106_LINUX_NONCE_EXPIRED_AT_COMMIT'; END IF;
 RETURN NEW;
END $fresh$;
REVOKE ALL ON FUNCTION ai_task_bridge.b00106_linux_nonce_commit_freshness_dev() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER b00106_linux_nonce_commit_freshness_dev
 AFTER INSERT ON ai_task_bridge.b00106_linux_custody_nonce_consumptions
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION ai_task_bridge.b00106_linux_nonce_commit_freshness_dev();

ALTER TABLE ai_task_bridge.b00106_linux_custody_nonce_consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.b00106_linux_custody_nonce_consumptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.b00106_linux_custody_nonce_consumptions FROM PUBLIC;
GRANT INSERT(job_id,event_id,purpose,nonce_sha256,attestation_sha256,payload_sha256,
 event_payload_sha256,source_sha256,custodian_key_sha256,verifier_key_sha256,
 host_identity_sha256,enrollment_sha256,principal,uid,observed_at,expires_at,
 attestation_json,attestation_signature,enrollment_json)
 ON ai_task_bridge.b00106_linux_custody_nonce_consumptions
 TO ai_task_b00106_v2_custodian_event_writer_dev;
GRANT SELECT ON ai_task_bridge.b00106_linux_custody_nonce_consumptions
 TO ai_task_b00106_observer_dev;
CREATE POLICY b00106_linux_custody_nonce_insert_dev
 ON ai_task_bridge.b00106_linux_custody_nonce_consumptions
 FOR INSERT TO ai_task_b00106_v2_custodian_event_writer_dev
 WITH CHECK(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
  AND event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'
  AND purpose='CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2');
CREATE POLICY b00106_linux_custody_nonce_read_dev
 ON ai_task_bridge.b00106_linux_custody_nonce_consumptions
 FOR SELECT TO ai_task_b00106_observer_dev
 USING(job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
  AND event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'
  AND purpose='CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2');
COMMENT ON TABLE ai_task_bridge.b00106_linux_custody_nonce_consumptions IS
 'B00106 Linux custody nonce ledger V1: public proof persistence only; no OS authentication, Owner OTP or release authority';

ALTER TABLE ai_task_bridge.job_events FORCE ROW LEVEL SECURITY;
SELECT pg_temp.b00106_linux_nonce_postflight('prepare');
