-- LOCAL-ONLY PostgreSQL 17 synthetic QA fixture for Issue #1968.
-- NOT a CST-DEV / PROD migration. Run on localhost DB "issue1968_qa" only.
BEGIN;
DO $$
BEGIN
 IF current_database() <> 'issue1968_qa'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'ISSUE1968_LOCAL_PG17_ONLY';
 END IF;
END
$$;
CREATE ROLE issue1968_qa_owner NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE issue1968_qa_issuer LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 2;
CREATE ROLE issue1968_qa_reader LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 2;
REVOKE ALL ON DATABASE issue1968_qa FROM PUBLIC;
GRANT CONNECT ON DATABASE issue1968_qa TO issue1968_qa_issuer,issue1968_qa_reader;
CREATE SCHEMA issue1968_qa AUTHORIZATION issue1968_qa_owner;
REVOKE ALL ON SCHEMA issue1968_qa FROM PUBLIC;
GRANT USAGE ON SCHEMA issue1968_qa TO issue1968_qa_issuer,issue1968_qa_reader;
CREATE TABLE issue1968_qa.otp_reservations (
 ticket_id text PRIMARY KEY CHECK(ticket_id ~ '^[a-f0-9]{32}$'),
 ticket_id_sha256 text NOT NULL UNIQUE CHECK(ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
 nonce_sha256 text NOT NULL UNIQUE CHECK(nonce_sha256 ~ '^[a-f0-9]{64}$'),
 owner_google_uid uuid NOT NULL,
 owner_google_uid_sha256 text NOT NULL CHECK(owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
 owner_auth_session_id uuid NOT NULL,
 owner_internal_user_id bigint NOT NULL CHECK(owner_internal_user_id > 0),
 owner_email_sha256 text NOT NULL CHECK(owner_email_sha256 ~ '^[a-f0-9]{64}$'),
 owner_session_sha256 text NOT NULL CHECK(owner_session_sha256 ~ '^[a-f0-9]{64}$'),
 review_receipt_sha256 text NOT NULL CHECK(review_receipt_sha256 ~ '^[a-f0-9]{64}$'),
 rollback_plan_sha256 text NOT NULL CHECK(rollback_plan_sha256 = 'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
 baseline_sha text NOT NULL CHECK(baseline_sha = 'bd179706aa2ee578f01d630145249db7e4c28549'),
 candidate_sha text NOT NULL CHECK(candidate_sha = '823a17fcaa0edd047991dc327bfd39713ca8a649'),
 archive_sha256 text NOT NULL CHECK(archive_sha256 = '9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
 scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
   CHECK(scope = 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL
   CHECK(expires_at > issued_at AND expires_at <= issued_at + interval '90 seconds'),
 attempt_used_at timestamptz DEFAULT NULL
   CHECK(attempt_used_at IS NULL OR
     (attempt_used_at >= issued_at AND attempt_used_at <= expires_at)),
 attempt_sha256 text UNIQUE DEFAULT NULL
   CHECK(attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
 CHECK((attempt_used_at IS NULL) = (attempt_sha256 IS NULL))
);
ALTER TABLE issue1968_qa.otp_reservations OWNER TO issue1968_qa_owner;
ALTER TABLE issue1968_qa.otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE issue1968_qa.otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE issue1968_qa.otp_reservations FROM PUBLIC;
GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
 owner_email_sha256,owner_session_sha256,review_receipt_sha256,rollback_plan_sha256,
 baseline_sha,candidate_sha,archive_sha256,expires_at)
 ON issue1968_qa.otp_reservations TO issue1968_qa_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
 ON issue1968_qa.otp_reservations TO issue1968_qa_issuer;
GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,owner_email_sha256,owner_session_sha256,review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,attempt_sha256,attempt_used_at,expires_at,scope)
 ON issue1968_qa.otp_reservations TO issue1968_qa_issuer;
GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,owner_email_sha256,owner_session_sha256,review_receipt_sha256,attempt_sha256,attempt_used_at,expires_at,scope,baseline_sha,candidate_sha,archive_sha256,rollback_plan_sha256)
 ON issue1968_qa.otp_reservations TO issue1968_qa_reader;
CREATE POLICY issue1968_issuer_insert ON issue1968_qa.otp_reservations
 AS PERMISSIVE FOR INSERT TO issue1968_qa_issuer WITH CHECK(
 scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
 AND attempt_used_at IS NULL
 AND expires_at>clock_timestamp()
 AND expires_at<=clock_timestamp()+interval '90 seconds'
 AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
 AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
 AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
 AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_issuer_select ON issue1968_qa.otp_reservations
 AS PERMISSIVE FOR SELECT TO issue1968_qa_issuer
 USING(scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_issuer_consume ON issue1968_qa.otp_reservations
 AS PERMISSIVE FOR UPDATE TO issue1968_qa_issuer
 USING(scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
 AND attempt_used_at IS NULL AND attempt_sha256 IS NULL AND expires_at>clock_timestamp()
 AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
 AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
 AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
 AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5')
 WITH CHECK(scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
 AND attempt_used_at IS NOT NULL AND attempt_sha256 IS NOT NULL
 AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_reader_select ON issue1968_qa.otp_reservations
 AS PERMISSIVE FOR SELECT TO issue1968_qa_reader
 USING(scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
COMMIT;

-- Issue1968 signed Owner decision evidence: separate source-only QA principals.
-- This second transaction is also LOCAL QA ONLY, never Supabase migration.
BEGIN;
DO $$
BEGIN
 IF current_database() <> 'issue1968_qa'
 OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR current_setting('server_version_num')::integer < 170000 THEN
   RAISE EXCEPTION 'ISSUE1968_DECISION_LOCAL_PG17_ONLY';
 END IF;
END
$$;
CREATE ROLE issue1968_qa_decision_writer LOGIN NOINHERIT NOBYPASSRLS
 NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 2;
CREATE ROLE issue1968_qa_decision_reader LOGIN NOINHERIT NOBYPASSRLS
 NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 2;
GRANT CONNECT ON DATABASE issue1968_qa
 TO issue1968_qa_decision_writer,issue1968_qa_decision_reader;
GRANT USAGE ON SCHEMA issue1968_qa
 TO issue1968_qa_decision_writer,issue1968_qa_decision_reader;
CREATE TABLE issue1968_qa.signed_owner_decisions (
 otp_attempt_sha256 text PRIMARY KEY CHECK(otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
 receipt_sha256 text NOT NULL UNIQUE CHECK(receipt_sha256 ~ '^[a-f0-9]{64}$'),
 receipt_json jsonb NOT NULL,
 scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_DEV_DECISION'
   CHECK(scope='ISSUE1968_SIGNED_DEV_DECISION'),
 inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT issue1968_decision_exact_scope CHECK(
   jsonb_typeof(receipt_json)='object'
   AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
   AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
   AND receipt_json->'decision'->>'issue'='1968'
   AND receipt_json->'decision'->>'environment'='CST-DEV'
   AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
   AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
   AND receipt_json->'decision'->>'baselineSha'=
     'bd179706aa2ee578f01d630145249db7e4c28549'
   AND receipt_json->'decision'->>'candidateSha'=
     '823a17fcaa0edd047991dc327bfd39713ca8a649'
   AND receipt_json->'decision'->>'archiveSha256'=
     '9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
   AND receipt_json->'decision'->>'rollbackPlanSha256'=
     'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
   AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
   AND receipt_json->>'signerSpkiSha256' ~ '^[a-f0-9]{64}$'
   AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
 )
);
ALTER TABLE issue1968_qa.signed_owner_decisions OWNER TO issue1968_qa_owner;
ALTER TABLE issue1968_qa.signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE issue1968_qa.signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE issue1968_qa.signed_owner_decisions FROM PUBLIC;
GRANT INSERT(otp_attempt_sha256,receipt_sha256,receipt_json)
 ON TABLE issue1968_qa.signed_owner_decisions TO issue1968_qa_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,receipt_json,scope)
 ON TABLE issue1968_qa.signed_owner_decisions TO issue1968_qa_decision_reader;
CREATE POLICY issue1968_decision_writer_append
 ON issue1968_qa.signed_owner_decisions AS PERMISSIVE
 FOR INSERT TO issue1968_qa_decision_writer
 WITH CHECK(scope='ISSUE1968_SIGNED_DEV_DECISION');
CREATE POLICY issue1968_decision_reader_select
 ON issue1968_qa.signed_owner_decisions AS PERMISSIVE
 FOR SELECT TO issue1968_qa_decision_reader
 USING(scope='ISSUE1968_SIGNED_DEV_DECISION');
COMMIT;
