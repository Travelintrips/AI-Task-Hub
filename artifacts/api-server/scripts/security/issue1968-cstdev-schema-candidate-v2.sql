-- Issue #1968 CST-DEV schema candidate v2.
-- SOURCE-ONLY: DO NOT APPLY to Supabase CST-DEV or PROD from this file.
-- This is reviewable DDL, not a migration. All roles are NOLOGIN. Passwords
-- and connection credentials require a separate approved provisioning step.
-- No B001-06 / Issue #1947 roles, tables, tickets, or approvals are reused.
--
-- Target: CST-DEV project xssrfshdrtdfupgqwfdw, database postgres, PG17+.
-- Private schema: ai_platform. No PostgREST/public-schema exposure is added.
--
-- Trust boundaries:
--   issuer: insert reservation + one atomic attempt burn
--   receipt writer: append signed OpenClaw receipt only
--   evidence reader: read-only OTP/Auth/reviewer evidence; no decision writes
--   revoker: append-only receipt revocation
--   decision writer/reader: separate append and independent readback roles
-- No service_role, anon, or authenticated privileges are granted.

BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_schema_owner') THEN
    EXECUTE 'CREATE ROLE issue1968_schema_owner NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_owner_otp_issuer') THEN
    EXECUTE 'CREATE ROLE issue1968_owner_otp_issuer NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_openclaw_review_receipt_writer') THEN
    EXECUTE 'CREATE ROLE issue1968_openclaw_review_receipt_writer NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_review_receipt_revoker') THEN
    EXECUTE 'CREATE ROLE issue1968_review_receipt_revoker NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_signer_evidence_reader') THEN
    EXECUTE 'CREATE ROLE issue1968_signer_evidence_reader NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_owner_decision_writer') THEN
    EXECUTE 'CREATE ROLE issue1968_owner_decision_writer NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='issue1968_owner_decision_reader') THEN
    EXECUTE 'CREATE ROLE issue1968_owner_decision_reader NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION';
  END IF;
END
$roles$;

DO $role_guard$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT oid,rolname,rolcanlogin,rolbypassrls,rolsuper,rolcreatedb,
           rolcreaterole,rolinherit,rolreplication
    FROM pg_roles
    WHERE rolname IN (
      'issue1968_schema_owner','issue1968_owner_otp_issuer',
      'issue1968_openclaw_review_receipt_writer','issue1968_review_receipt_revoker',
      'issue1968_signer_evidence_reader','issue1968_owner_decision_writer',
      'issue1968_owner_decision_reader'
    )
  LOOP
    IF r.rolcanlogin OR r.rolbypassrls OR r.rolsuper OR r.rolcreatedb
       OR r.rolcreaterole OR r.rolinherit OR r.rolreplication
       OR EXISTS (SELECT 1 FROM pg_auth_members m
                  WHERE m.member=r.oid OR m.roleid=r.oid) THEN
      RAISE EXCEPTION 'ISSUE1968_RESERVED_ROLE_PRIVILEGE_OR_MEMBERSHIP_DRIFT: %',r.rolname;
    END IF;
  END LOOP;
END
$role_guard$;

GRANT CONNECT ON DATABASE postgres TO
  issue1968_owner_otp_issuer,
  issue1968_openclaw_review_receipt_writer,
  issue1968_review_receipt_revoker,
  issue1968_signer_evidence_reader,
  issue1968_owner_decision_writer,
  issue1968_owner_decision_reader;
GRANT USAGE ON SCHEMA ai_platform TO
  issue1968_owner_otp_issuer,
  issue1968_openclaw_review_receipt_writer,
  issue1968_review_receipt_revoker,
  issue1968_signer_evidence_reader,
  issue1968_owner_decision_writer,
  issue1968_owner_decision_reader;
GRANT USAGE ON SCHEMA auth TO issue1968_signer_evidence_reader;

CREATE TABLE ai_platform.issue1968_openclaw_review_receipts (
  receipt_sha256 text PRIMARY KEY CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  review_run_id text NOT NULL UNIQUE CHECK (review_run_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$'),
  reviewed_signer_source_sha text NOT NULL CHECK (reviewed_signer_source_sha ~ '^[a-f0-9]{40}$'),
  reviewed_candidate_sha text NOT NULL CHECK (reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  reviewed_baseline_sha text NOT NULL CHECK (reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  reviewed_archive_sha256 text NOT NULL CHECK (reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  reviewed_rollback_plan_sha256 text NOT NULL CHECK (reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  reviewer_agent text NOT NULL CHECK (reviewer_agent='cst-engineering-reviewer'),
  executor_agent text NOT NULL CHECK (executor_agent='gpt02-dev'),
  verdict text NOT NULL CHECK (verdict='PASS_SCOPED_SOURCE_ONLY'),
  receipt_claims_json jsonb NOT NULL,
  reviewer_spki_sha256 text NOT NULL CHECK (reviewer_spki_sha256 ~ '^[a-f0-9]{64}$'),
  signature_base64url text NOT NULL CHECK (signature_base64url ~ '^[A-Za-z0-9_-]{86}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_review_claims_exact CHECK (
    jsonb_typeof(receipt_claims_json)='object'
    AND receipt_claims_json ?& ARRAY[
      'kind','issue','environment','reviewerAgent','executorAgent',
      'reviewedSignerSourceRepo','reviewedSignerSourceSha','reviewedReleaseRepo',
      'reviewedBaselineSha','reviewedCandidateSha','reviewedArchiveSha256',
      'reviewedRollbackPlanSha256','verdict','reviewRunId',
      'reviewedSignerSourcePr','reviewBundleSha256',
      'reviewExecutionId','reviewContextId','issuedAtMs'
    ]::text[]
    AND receipt_claims_json - ARRAY[
      'kind','issue','environment','reviewerAgent','executorAgent',
      'reviewedSignerSourceRepo','reviewedSignerSourceSha','reviewedReleaseRepo',
      'reviewedBaselineSha','reviewedCandidateSha','reviewedArchiveSha256',
      'reviewedRollbackPlanSha256','verdict','reviewRunId',
      'reviewedSignerSourcePr','reviewBundleSha256',
      'reviewExecutionId','reviewContextId','issuedAtMs'
    ]::text[] = '{}'::jsonb
    AND receipt_claims_json->>'kind'='ISSUE1968_OPENCLAW_REVIEW_CLAIMS_V1'
    AND receipt_claims_json->>'issue'='1968'
    AND receipt_claims_json->>'environment'='CST-DEV'
    AND receipt_claims_json->>'reviewerAgent'='cst-engineering-reviewer'
    AND receipt_claims_json->>'executorAgent'='gpt02-dev'
    AND receipt_claims_json->>'reviewedSignerSourceRepo'='Travelintrips/AI-Task-Hub'
    AND receipt_claims_json->>'reviewedSignerSourceSha'=reviewed_signer_source_sha
    AND receipt_claims_json->>'reviewedSignerSourcePr'='360'
    AND receipt_claims_json->>'reviewBundleSha256' ~ '^[a-f0-9]{64}$'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.

    AND receipt_claims_json->>'reviewExecutionId' ~ '^[!-~]{1,256}$'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.

    AND receipt_claims_json->>'reviewContextId' ~ '^[!-~]{1,256}$'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.

    AND receipt_claims_json->>'reviewedReleaseRepo'='Travelintrips/Core-AI-Foundation'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.
),
  reviewed_signer_source_sha text NOT NULL CHECK (reviewed_signer_source_sha ~ '^[a-f0-9]{40}$'),
  reviewed_candidate_sha text NOT NULL CHECK (reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  reviewed_baseline_sha text NOT NULL CHECK (reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  reviewed_archive_sha256 text NOT NULL CHECK (reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  reviewed_rollback_plan_sha256 text NOT NULL CHECK (reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  reviewer_agent text NOT NULL CHECK (reviewer_agent='cst-engineering-reviewer'),
  executor_agent text NOT NULL CHECK (executor_agent='gpt02-dev'),
  verdict text NOT NULL CHECK (verdict='PASS_SCOPED_SOURCE_ONLY'),
  receipt_claims_json jsonb NOT NULL,
  reviewer_spki_sha256 text NOT NULL CHECK (reviewer_spki_sha256 ~ '^[a-f0-9]{64}$'),
  signature_base64url text NOT NULL CHECK (signature_base64url ~ '^[A-Za-z0-9_-]{86}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_review_claims_exact CHECK (
    jsonb_typeof(receipt_claims_json)='object'
    AND receipt_claims_json ?& ARRAY[
      'kind','issue','environment','reviewerAgent','executorAgent',
      'reviewedSignerSourceRepo','reviewedSignerSourceSha','reviewedReleaseRepo',
      'reviewedBaselineSha','reviewedCandidateSha','reviewedArchiveSha256',
      'reviewedRollbackPlanSha256','verdict','reviewRunId',
      'reviewedSignerSourcePr','reviewBundleSha256',
      'reviewExecutionId','reviewContextId','issuedAtMs'
    ]::text[]
    AND receipt_claims_json - ARRAY[
      'kind','issue','environment','reviewerAgent','executorAgent',
      'reviewedSignerSourceRepo','reviewedSignerSourceSha','reviewedReleaseRepo',
      'reviewedBaselineSha','reviewedCandidateSha','reviewedArchiveSha256',
      'reviewedRollbackPlanSha256','verdict','reviewRunId',
      'reviewedSignerSourcePr','reviewBundleSha256',
      'reviewExecutionId','reviewContextId','issuedAtMs'
    ]::text[] = '{}'::jsonb
    AND receipt_claims_json->>'kind'='ISSUE1968_OPENCLAW_REVIEW_CLAIMS_V1'
    AND receipt_claims_json->>'issue'='1968'
    AND receipt_claims_json->>'environment'='CST-DEV'
    AND receipt_claims_json->>'reviewerAgent'='cst-engineering-reviewer'
    AND receipt_claims_json->>'executorAgent'='gpt02-dev'
    AND receipt_claims_json->>'reviewedSignerSourceRepo'='Travelintrips/AI-Task-Hub'
    AND receipt_claims_json->>'reviewedSignerSourceSha'=reviewed_signer_source_sha
    AND receipt_claims_json->>'reviewedSignerSourcePr'='360'
    AND receipt_claims_json->>'reviewBundleSha256' ~ '^[a-f0-9]{64}$'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.

    AND receipt_claims_json->>'reviewExecutionId' ~ '^[!-~]{1,256}$'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.

    AND receipt_claims_json->>'reviewContextId' ~ '^[!-~]{1,256}$'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.

    AND receipt_claims_json->>'reviewedReleaseRepo'='Travelintrips/Core-AI-Foundation'
    AND receipt_claims_json->>'reviewedBaselineSha'=reviewed_baseline_sha
    AND receipt_claims_json->>'reviewedCandidateSha'=reviewed_candidate_sha
    AND receipt_claims_json->>'reviewedArchiveSha256'=reviewed_archive_sha256
    AND receipt_claims_json->>'reviewedRollbackPlanSha256'=reviewed_rollback_plan_sha256
    AND receipt_claims_json->>'verdict'='PASS_SCOPED_SOURCE_ONLY'
    AND receipt_claims_json->>'reviewRunId'=review_run_id
    AND receipt_claims_json->>'issuedAtMs' ~ '^[0-9]{10,16}$'
  )
);
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_openclaw_review_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_openclaw_review_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_review_receipt_revocations (
  receipt_sha256 text PRIMARY KEY
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason_sha256 text NOT NULL CHECK (reason_sha256 ~ '^[a-f0-9]{64}$')
);
ALTER TABLE ai_platform.issue1968_review_receipt_revocations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_review_receipt_revocations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_review_receipt_revocations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_owner_otp_reservations (
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  ticket_id text PRIMARY KEY CHECK (ticket_id ~ '^[a-f0-9]{32}$'),
  ticket_id_sha256 text NOT NULL UNIQUE CHECK (ticket_id_sha256 ~ '^[a-f0-9]{64}$'),
  nonce_sha256 text NOT NULL UNIQUE CHECK (nonce_sha256 ~ '^[a-f0-9]{64}$'),
  owner_google_uid uuid NOT NULL REFERENCES auth.users(id),
  owner_google_uid_sha256 text NOT NULL CHECK (owner_google_uid_sha256 ~ '^[a-f0-9]{64}$'),
  owner_auth_session_id uuid NOT NULL REFERENCES auth.sessions(id),
  owner_internal_user_id integer NOT NULL REFERENCES ai_platform.internal_users(id)
    CHECK (owner_internal_user_id>0),
  owner_email_sha256 text NOT NULL CHECK (owner_email_sha256 ~ '^[a-f0-9]{64}$'),
  owner_session_sha256 text NOT NULL CHECK (owner_session_sha256 ~ '^[a-f0-9]{64}$'),
  review_receipt_sha256 text NOT NULL
    REFERENCES ai_platform.issue1968_openclaw_review_receipts(receipt_sha256),
  rollback_plan_sha256 text NOT NULL CHECK (rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'),
  baseline_sha text NOT NULL CHECK (baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'),
  candidate_sha text NOT NULL CHECK (candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'),
  archive_sha256 text NOT NULL CHECK (archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'),
  scope text NOT NULL DEFAULT 'ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    CHECK (scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL
    CHECK (expires_at>issued_at AND expires_at<=issued_at+interval '90 seconds'),
  attempt_used_at timestamptz DEFAULT NULL
    CHECK (attempt_used_at IS NULL OR
      (attempt_used_at>=issued_at AND attempt_used_at<=expires_at)),
  attempt_sha256 text UNIQUE DEFAULT NULL
    CHECK (attempt_sha256 IS NULL OR attempt_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((attempt_used_at IS NULL)=(attempt_sha256 IS NULL))
);
ALTER TABLE ai_platform.issue1968_owner_otp_reservations OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_owner_otp_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_owner_otp_reservations FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE ai_platform.issue1968_signed_owner_decisions (
  otp_attempt_sha256 text PRIMARY KEY CHECK (otp_attempt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL UNIQUE CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  issue integer NOT NULL DEFAULT 1968 CHECK (issue=1968),
  environment text NOT NULL DEFAULT 'CST-DEV' CHECK (environment='CST-DEV'),
  scope text NOT NULL DEFAULT 'ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'
    CHECK (scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV'),
  receipt_json jsonb NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT issue1968_decision_exact_scope CHECK (
    jsonb_typeof(receipt_json)='object'
    AND receipt_json->>'kind'='ISSUE1968_SIGNED_DEV_DECISION_RECEIPT_V1'
    AND receipt_json->'decision'->>'kind'='ISSUE1968_OWNER_DEV_DECISION_V1'
    AND receipt_json->'decision'->>'issue'='1968'
    AND receipt_json->'decision'->>'environment'='CST-DEV'
    AND receipt_json->'decision'->>'action'='APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE'
    AND receipt_json->'decision'->>'decision'='APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY'
    AND receipt_json->'decision'->>'baselineSha'='bd179706aa2ee578f01d630145249db7e4c28549'
    AND receipt_json->'decision'->>'candidateSha'='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND receipt_json->'decision'->>'archiveSha256'='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND receipt_json->'decision'->>'rollbackPlanSha256'='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND receipt_json->'decision'->>'otpAttemptSha256'=otp_attempt_sha256
    AND receipt_json->>'signerSpkiSha256'='63212496aac3b4cf204577d320944c23760e640dbaee70f7d878afaf8bc6b24b'
    AND receipt_json->>'signatureBase64url' ~ '^[A-Za-z0-9_-]{86}$'
  )
);
ALTER TABLE ai_platform.issue1968_signed_owner_decisions OWNER TO issue1968_schema_owner;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_platform.issue1968_signed_owner_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ai_platform.issue1968_signed_owner_decisions FROM PUBLIC,anon,authenticated,service_role;

GRANT INSERT(receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,
  reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,
  reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,
  receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_openclaw_review_receipts
  TO issue1968_openclaw_review_receipt_writer;
GRANT INSERT(receipt_sha256,reason_sha256)
  ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_review_receipt_revoker;

GRANT INSERT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT UPDATE(attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;
GRANT SELECT(ticket_id,nonce_sha256,owner_google_uid,owner_auth_session_id,
  owner_internal_user_id,owner_email_sha256,owner_session_sha256,
  review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,
  archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_owner_otp_issuer;

GRANT SELECT(ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,
  owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,
  owner_email_sha256,owner_session_sha256,review_receipt_sha256,
  rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,scope,
  issued_at,expires_at,attempt_used_at,attempt_sha256)
  ON ai_platform.issue1968_owner_otp_reservations TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256,receipt_claims_json,reviewer_spki_sha256,signature_base64url)
  ON ai_platform.issue1968_openclaw_review_receipts TO issue1968_signer_evidence_reader;
GRANT SELECT(receipt_sha256) ON ai_platform.issue1968_review_receipt_revocations
  TO issue1968_signer_evidence_reader;

GRANT INSERT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_writer;
GRANT SELECT(otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at)
  ON ai_platform.issue1968_signed_owner_decisions TO issue1968_owner_decision_reader;

GRANT SELECT(id,user_id,created_at,not_after) ON auth.sessions
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,email_confirmed_at,deleted_at,is_anonymous) ON auth.users
  TO issue1968_signer_evidence_reader;
GRANT SELECT(user_id,provider,provider_id) ON auth.identities
  TO issue1968_signer_evidence_reader;
GRANT SELECT(id,email,role,account_type,status,must_change_password)
  ON ai_platform.internal_users TO issue1968_signer_evidence_reader;
CREATE POLICY issue1968_evidence_reader_owner_profile
  ON ai_platform.internal_users FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (role='owner' AND account_type='internal'
    AND status='active' AND must_change_password IS FALSE);

CREATE POLICY issue1968_review_receipt_writer_insert
  ON ai_platform.issue1968_openclaw_review_receipts FOR INSERT
  TO issue1968_openclaw_review_receipt_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND reviewer_agent='cst-engineering-reviewer'
    AND executor_agent='gpt02-dev'
    AND reviewed_baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND reviewed_candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND reviewed_archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
    AND reviewed_rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND verdict='PASS_SCOPED_SOURCE_ONLY');
CREATE POLICY issue1968_review_receipt_reader_select
  ON ai_platform.issue1968_openclaw_review_receipts FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_review_revoker_insert
  ON ai_platform.issue1968_review_receipt_revocations FOR INSERT
  TO issue1968_review_receipt_revoker
  WITH CHECK (issue=1968 AND environment='CST-DEV');
CREATE POLICY issue1968_review_revocation_reader_select
  ON ai_platform.issue1968_review_receipt_revocations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV');

CREATE POLICY issue1968_otp_issuer_insert
  ON ai_platform.issue1968_owner_otp_reservations FOR INSERT
  TO issue1968_owner_otp_issuer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp()
    AND expires_at<=clock_timestamp()+interval '90 seconds'
    AND rollback_plan_sha256='c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    AND baseline_sha='bd179706aa2ee578f01d630145249db7e4c28549'
    AND candidate_sha='823a17fcaa0edd047991dc327bfd39713ca8a649'
    AND archive_sha256='9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
CREATE POLICY issue1968_otp_issuer_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');
CREATE POLICY issue1968_otp_issuer_consume
  ON ai_platform.issue1968_owner_otp_reservations FOR UPDATE
  TO issue1968_owner_otp_issuer
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV'
    AND attempt_used_at IS NULL AND attempt_sha256 IS NULL
    AND expires_at>clock_timestamp())
  WITH CHECK (attempt_used_at IS NOT NULL AND attempt_sha256 ~ '^[a-f0-9]{64}$'
    AND attempt_used_at<=clock_timestamp()+interval '1 second');
CREATE POLICY issue1968_otp_evidence_reader_select
  ON ai_platform.issue1968_owner_otp_reservations FOR SELECT
  TO issue1968_signer_evidence_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV');

CREATE POLICY issue1968_decision_writer_insert
  ON ai_platform.issue1968_signed_owner_decisions FOR INSERT
  TO issue1968_owner_decision_writer
  WITH CHECK (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');
CREATE POLICY issue1968_decision_reader_select
  ON ai_platform.issue1968_signed_owner_decisions FOR SELECT
  TO issue1968_owner_decision_reader
  USING (issue=1968 AND environment='CST-DEV'
    AND scope='ISSUE1968_SIGNED_OWNER_DECISION_CST_DEV');

COMMIT;

-- Separate post-DDL steps; not performed by this candidate:
-- 1. Provision role credentials via a secret manager, then enable LOGIN only
--    for each approved service role.
-- 2. Pin the independent OpenClaw reviewer public key and exact signer-source SHA.
-- 3. Create the dedicated Linux evidence-reader OS identity and socket unit.
-- 4. Verify direct TLS to db.xssrfshdrtdfupgqwfdw.supabase.co as
--    issue1968_signer_evidence_reader; require current_user=session_user,
--    PG17+, read-only transaction, FORCE RLS, and no write privileges.
-- 5. No OTP, signing, worker dispatch, DEV deployment, or PROD change is
--    authorized by this schema candidate.
