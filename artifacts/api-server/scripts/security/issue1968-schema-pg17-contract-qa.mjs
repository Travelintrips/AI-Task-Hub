import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.ISSUE1968_PG17_QA_URL;
if (!url) throw new Error('ISSUE1968_PG17_QA_URL_REQUIRED');
const target = new URL(url);
if (target.hostname !== '127.0.0.1' || target.port !== '5432' || target.pathname !== '/postgres' || target.username !== 'postgres') {
  throw new Error('ISSUE1968_PG17_QA_REQUIRES_LOOPBACK_DISPOSABLE_DATABASE');
}
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
const ddl = await readFile(new URL('./issue1968-cstdev-schema-candidate-v2.sql', import.meta.url), 'utf8');
const migration = await readFile(
  new URL('../../migrations/20261212_issue1968_evidence_reader_roles.sql', import.meta.url),
  'utf8'
);
const withoutHeader = (source) => source.replace(/^(?:--[^\n]*\n)+\n/, '');
if (withoutHeader(ddl) !== withoutHeader(migration)) {
  throw new Error('ISSUE1968_MIGRATION_CANDIDATE_BODY_DRIFT');
}
if (ddl.includes('{1,256}') ||
    !ddl.includes("char_length(receipt_claims_json->>'reviewExecutionId') BETWEEN 1 AND 256") ||
    !ddl.includes("char_length(receipt_claims_json->>'reviewContextId') BETWEEN 1 AND 256")) {
  throw new Error('POSTGRESQL_REGEX_COMPATIBILITY_GUARD_MISSING');
}
const pass = (label) => process.stdout.write('PASS ' + label + '\n');

try {
  await client.connect();
  const version = Number((await client.query('SHOW server_version_num')).rows[0].server_version_num);
  if (version < 170000 || version >= 180000) throw new Error('POSTGRESQL_17_REQUIRED');
  pass('POSTGRESQL_17_LOOPBACK');

  await client.query([
    'CREATE ROLE anon NOLOGIN;',
    'CREATE ROLE authenticated NOLOGIN;',
    'CREATE ROLE service_role NOLOGIN;',
    'CREATE SCHEMA auth;',
    'CREATE SCHEMA ai_platform;',
    'CREATE TABLE auth.users(id uuid PRIMARY KEY,email text NOT NULL,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean NOT NULL DEFAULT false);',
    'CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),not_after timestamptz);',
    'CREATE TABLE auth.identities(user_id uuid NOT NULL REFERENCES auth.users(id),provider text NOT NULL,provider_id text NOT NULL);',
    'ALTER TABLE auth.sessions ENABLE ROW LEVEL SECURITY;',
    'ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY;',
    'ALTER TABLE auth.identities ENABLE ROW LEVEL SECURITY;',
    'CREATE SCHEMA extensions;',
    'CREATE EXTENSION pgcrypto WITH SCHEMA extensions;',
    'CREATE TABLE ai_platform.internal_users(id integer PRIMARY KEY,email text NOT NULL,role text NOT NULL,account_type text NOT NULL,status text NOT NULL,must_change_password boolean NOT NULL,password_hash text);'
  ].join('\n'));
  await client.query(migration);
  pass('OFFICIAL_ISSUE1968_SCHEMA_MIGRATION_APPLIED');

  const column = await client.query("SELECT format_type(a.atttypid,a.atttypmod) AS type FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ai_platform' AND c.relname='issue1968_openclaw_review_receipts' AND a.attname='review_run_id' AND NOT a.attisdropped");
  if (column.rows.length !== 1 || column.rows[0].type !== 'text') throw new Error('OPAQUE_RUN_ID_COLUMN_NOT_TEXT');
  pass('OPENCLAW_RUN_ID_COLUMN_TEXT');

  const rls = await client.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ai_platform' AND c.relname IN ('issue1968_openclaw_review_receipts','issue1968_review_receipt_revocations','issue1968_owner_otp_reservations','issue1968_signed_owner_decisions') AND c.relrowsecurity AND c.relforcerowsecurity");
  if (rls.rows[0].n !== 4) throw new Error('ISSUE1968_FORCE_RLS_MISMATCH');
  pass('FOUR_TABLES_FORCE_RLS');

  const loginRole = await client.query(
    "SELECT r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolinherit,has_database_privilege(r.rolname,current_database(),'CONNECT') AS can_connect,pg_has_role(r.rolname,'issue1968_signer_evidence_reader','SET') AS can_set_reader_role,has_schema_privilege(r.rolname,'ai_platform','USAGE') AS direct_schema_usage,has_table_privilege(r.rolname,'ai_platform.issue1968_openclaw_review_receipts','SELECT') AS direct_table_select FROM pg_roles r WHERE r.rolname='issue1968_evidence_reader_login'"
  );
  if (loginRole.rows.length !== 1 ||
      loginRole.rows[0].rolcanlogin !== true ||
      loginRole.rows[0].rolsuper !== false ||
      loginRole.rows[0].rolbypassrls !== false ||
      loginRole.rows[0].rolinherit !== false ||
      loginRole.rows[0].can_connect !== true ||
      loginRole.rows[0].can_set_reader_role !== true ||
      loginRole.rows[0].direct_schema_usage !== false ||
      loginRole.rows[0].direct_table_select !== false) {
    throw new Error('EVIDENCE_LOGIN_ROLE_LEAST_PRIVILEGE_MISMATCH');
  }
  pass('DEDICATED_LOGIN_ROLE_SET_ROLE_ONLY');

  const helper = await client.query(
    "SELECT pg_get_userbyid(p.proowner) AS owner,p.prosecdef,p.proconfig,has_function_privilege('issue1968_signer_evidence_reader',p.oid,'EXECUTE') AS reader_execute FROM pg_proc p WHERE p.oid='ai_platform.issue1968_read_owner_auth_binding(uuid,uuid,integer,text)'::regprocedure"
  );
  if (helper.rows.length !== 1 ||
      helper.rows[0].owner !== 'postgres' ||
      helper.rows[0].prosecdef !== true ||
      !helper.rows[0].proconfig?.includes('search_path=pg_catalog') ||
      helper.rows[0].reader_execute !== true) {
    throw new Error('AUTH_BINDING_DEFINER_FUNCTION_CONTRACT_MISMATCH');
  }
  const directAuth = await client.query(
    "SELECT has_schema_privilege('issue1968_signer_evidence_reader','auth','USAGE') AS auth_usage, has_table_privilege('issue1968_signer_evidence_reader','auth.sessions','SELECT') AS sessions_select, has_table_privilege('issue1968_signer_evidence_reader','auth.users','SELECT') AS users_select, has_table_privilege('issue1968_signer_evidence_reader','auth.identities','SELECT') AS identities_select, has_table_privilege('issue1968_signer_evidence_reader','ai_platform.internal_users','SELECT') AS internal_users_select"
  );
  if (Object.values(directAuth.rows[0]).some(Boolean)) {
    throw new Error('DIRECT_AUTH_OR_INTERNAL_PROFILE_SELECT_GRANT_PRESENT');
  }
  pass('AUTH_READ_ONLY_THROUGH_PINNED_DEFINER_FUNCTION');

  const ownerUid = '11111111-1111-4111-8111-111111111111';
  const sessionId = '22222222-2222-4222-8222-222222222222';
  const ownerEmail = 'owner@cst.example';
  const emailSha = (await client.query(
    "SELECT encode(extensions.digest(lower(btrim($1)), 'sha256'), 'hex') AS sha",
    [ownerEmail]
  )).rows[0].sha;
  await client.query(
    "INSERT INTO auth.users(id,email,email_confirmed_at,is_anonymous) VALUES ($1,$2,now(),false)",
    [ownerUid,ownerEmail]
  );
  await client.query(
    "INSERT INTO auth.sessions(id,user_id,created_at,not_after) VALUES ($1,$2,now(),now()+interval '1 hour')",
    [sessionId,ownerUid]
  );
  await client.query(
    "INSERT INTO auth.identities(user_id,provider,provider_id) VALUES ($1,'google','google-subject-qa')",
    [ownerUid]
  );
  await client.query(
    "INSERT INTO ai_platform.internal_users(id,email,role,account_type,status,must_change_password) VALUES (1,$1,'owner','internal','active',false)",
    [ownerEmail]
  );
  await client.query('SET SESSION AUTHORIZATION issue1968_evidence_reader_login');
  const loginDirect = await client.query(
    "SELECT has_schema_privilege(session_user,n.oid,'USAGE') AS schema_usage, has_table_privilege(session_user,c.oid,'SELECT') AS table_select FROM pg_catalog.pg_namespace n JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid WHERE n.nspname='ai_platform' AND c.relname='issue1968_openclaw_review_receipts'"
  );
  if (loginDirect.rows[0].schema_usage || loginDirect.rows[0].table_select) {
    throw new Error('LOGIN_PRINCIPAL_HAS_DIRECT_DATA_ACCESS');
  }
  await client.query('SET ROLE issue1968_signer_evidence_reader');
  const roleIdentity = await client.query('SELECT current_user AS current_role, session_user AS login_role');
  if (roleIdentity.rows[0].current_role !== 'issue1968_signer_evidence_reader' ||
      roleIdentity.rows[0].login_role !== 'issue1968_evidence_reader_login') {
    throw new Error('EVIDENCE_LOGIN_SESSION_ROLE_BINDING_MISMATCH');
  }
  let directAuthReadDenied = false;
  try {
    await client.query('SELECT id FROM auth.sessions LIMIT 1');
  } catch (error) {
    directAuthReadDenied = ['42501','42P01'].includes(error.code);
  }
  if (!directAuthReadDenied) throw new Error('DIRECT_AUTH_TABLE_READ_NOT_DENIED');
  const binding = await client.query(
    'SELECT * FROM ai_platform.issue1968_read_owner_auth_binding($1::uuid,$2::uuid,$3::integer,$4::text)',
    [sessionId,ownerUid,1,emailSha]
  );
  if (binding.rows.length !== 1 ||
      binding.rows[0].session_id !== sessionId ||
      binding.rows[0].user_id !== ownerUid ||
      binding.rows[0].internal_role !== 'owner' ||
      !binding.rows[0].google_provider_ids.includes('google-subject-qa')) {
    throw new Error('OWNER_AUTH_BINDING_FUNCTION_READBACK_MISMATCH');
  }
  const mismatch = await client.query(
    'SELECT * FROM ai_platform.issue1968_read_owner_auth_binding($1::uuid,$2::uuid,$3::integer,$4::text)',
    [sessionId,ownerUid,1,'0'.repeat(64)]
  );
  if (mismatch.rows.length !== 0) throw new Error('OWNER_EMAIL_DIGEST_MISMATCH_NOT_DENIED');
  await client.query('RESET ROLE');
  await client.query('RESET SESSION AUTHORIZATION');
  pass('AUTH_RLS_BYPASS_CONFINED_TO_PINNED_SECURITY_DEFINER_FUNCTION');

  const regex = await client.query("SELECT 'resp_issue1968_pg17_qa_0001' ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$' AS valid");
  if (regex.rows[0].valid !== true) throw new Error('RESP_RUN_ID_REGEX_REJECTED');
  pass('RESP_PREFIX_RUN_ID_ACCEPTED');
  const claims = {
    kind: 'ISSUE1968_OPENCLAW_REVIEW_CLAIMS_V1',
    issue: 1968,
    environment: 'CST-DEV',
    reviewerAgent: 'cst-engineering-reviewer',
    executorAgent: 'gpt02-dev',
    reviewedSignerSourceRepo: 'Travelintrips/AI-Task-Hub',
    reviewedSignerSourcePr: 360,
    reviewedSignerSourceSha: 'a'.repeat(40),
    reviewBundleSha256: 'b'.repeat(64),
    reviewedReleaseRepo: 'Travelintrips/Core-AI-Foundation',
    reviewedBaselineSha: 'bd179706aa2ee578f01d630145249db7e4c28549',
    reviewedCandidateSha: '823a17fcaa0edd047991dc327bfd39713ca8a649',
    reviewedArchiveSha256: '9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5',
    reviewedRollbackPlanSha256: 'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2',
    verdict: 'PASS_SCOPED_SOURCE_ONLY',
    reviewRunId: 'resp_issue1968_pg17_qa_0001',
    reviewExecutionId: '11111111-1111-4111-8111-111111111111',
    reviewContextId: '22222222-2222-4222-8222-222222222222',
    issuedAtMs: Date.now()
  };
  const receiptSha = 'c'.repeat(64);
  await client.query('BEGIN');
  await client.query(
    "INSERT INTO ai_platform.issue1968_openclaw_review_receipts (receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,receipt_claims_json,reviewer_spki_sha256,signature_base64url) VALUES ($1,1968,'CST-DEV',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)",
    [receiptSha, claims.reviewRunId, claims.reviewedSignerSourceSha, claims.reviewedCandidateSha,
      claims.reviewedBaselineSha, claims.reviewedArchiveSha256, claims.reviewedRollbackPlanSha256,
      claims.reviewerAgent, claims.executorAgent, claims.verdict, JSON.stringify(claims),
      'd'.repeat(64), 'A'.repeat(86)]
  );
  const stored = await client.query(
    'SELECT review_run_id FROM ai_platform.issue1968_openclaw_review_receipts WHERE receipt_sha256=$1',
    [receiptSha]
  );
  if (stored.rows.length !== 1 || stored.rows[0].review_run_id !== claims.reviewRunId) {
    throw new Error('RESP_RUN_ID_INSERT_READBACK_MISMATCH');
  }
  const invalidClaims = { ...claims, reviewExecutionId: 'x'.repeat(257) };
  let invalidExecutionRejected = false;
  try {
    await client.query(
      "INSERT INTO ai_platform.issue1968_openclaw_review_receipts (receipt_sha256,issue,environment,review_run_id,reviewed_signer_source_sha,reviewed_candidate_sha,reviewed_baseline_sha,reviewed_archive_sha256,reviewed_rollback_plan_sha256,reviewer_agent,executor_agent,verdict,receipt_claims_json,reviewer_spki_sha256,signature_base64url) VALUES ($1,1968,'CST-DEV',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)",
      ['e'.repeat(64), invalidClaims.reviewRunId + '_invalid', invalidClaims.reviewedSignerSourceSha,
        invalidClaims.reviewedCandidateSha, invalidClaims.reviewedBaselineSha, invalidClaims.reviewedArchiveSha256,
        invalidClaims.reviewedRollbackPlanSha256, invalidClaims.reviewerAgent, invalidClaims.executorAgent,
        invalidClaims.verdict, JSON.stringify(invalidClaims), 'd'.repeat(64), 'A'.repeat(86)]
    );
  } catch (error) {
    invalidExecutionRejected = error.code === '23514';
  }
  if (!invalidExecutionRejected) throw new Error('OVERSIZED_EXECUTION_ID_NOT_REJECTED');
  pass('OVERSIZED_EXECUTION_ID_REJECTED');

  await client.query('ROLLBACK');
  pass('RESP_PREFIX_RUN_ID_SYNTHETIC_INSERT_READBACK_ROLLBACK');

  process.stdout.write('ISSUE1968_PG17_SCHEMA_QA_PASS\n');
} finally {
  await client.end().catch(() => {});
}
