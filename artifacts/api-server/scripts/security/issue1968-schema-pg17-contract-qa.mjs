import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';

const url = process.env.ISSUE1968_PG17_QA_URL;
if (!url) throw new Error('ISSUE1968_PG17_QA_URL_REQUIRED');
const target = new URL(url);
if (target.hostname !== '127.0.0.1' || target.port !== '5432' || target.pathname !== '/postgres' || target.username !== 'postgres') {
  throw new Error('ISSUE1968_PG17_QA_REQUIRES_LOOPBACK_DISPOSABLE_DATABASE');
}
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
const ddl = await readFile(new URL('./issue1968-cstdev-schema-candidate-v2.sql', import.meta.url), 'utf8');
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
    'CREATE TABLE ai_platform.internal_users(id integer PRIMARY KEY,email text NOT NULL,role text NOT NULL,account_type text NOT NULL,status text NOT NULL,must_change_password boolean NOT NULL,password_hash text);'
  ].join('\n'));
  await client.query(ddl);
  pass('EXACT_ISSUE1968_SCHEMA_DDL_APPLIED');

  const column = await client.query("SELECT format_type(a.atttypid,a.atttypmod) AS type FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ai_platform' AND c.relname='issue1968_openclaw_review_receipts' AND a.attname='review_run_id' AND NOT a.attisdropped");
  if (column.rows.length !== 1 || column.rows[0].type !== 'text') throw new Error('OPAQUE_RUN_ID_COLUMN_NOT_TEXT');
  pass('OPENCLAW_RUN_ID_COLUMN_TEXT');

  const rls = await client.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ai_platform' AND c.relname IN ('issue1968_openclaw_review_receipts','issue1968_review_receipt_revocations','issue1968_owner_otp_reservations','issue1968_signed_owner_decisions') AND c.relrowsecurity AND c.relforcerowsecurity");
  if (rls.rows[0].n !== 4) throw new Error('ISSUE1968_FORCE_RLS_MISMATCH');
  pass('FOUR_TABLES_FORCE_RLS');

  const roles = await client.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('issue1968_schema_owner','issue1968_owner_otp_issuer','issue1968_openclaw_review_receipt_writer','issue1968_review_receipt_revoker','issue1968_signer_evidence_reader','issue1968_evidence_reader_login','issue1968_owner_decision_writer','issue1968_owner_decision_reader') AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolinherit");
  if (roles.rows[0].n !== 8) throw new Error('ISSUE1968_ROLE_FLAGS_MISMATCH');
  pass('EIGHT_NOLOGIN_NOINHERIT_SERVICE_ROLES');

  const membership = await client.query("SELECT count(*)::int AS n FROM pg_auth_members m JOIN pg_roles member_role ON member_role.oid=m.member JOIN pg_roles granted_role ON granted_role.oid=m.roleid WHERE member_role.rolname='issue1968_evidence_reader_login' AND granted_role.rolname='issue1968_signer_evidence_reader' AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option");
  const membershipTotal = await client.query("SELECT count(*)::int AS n FROM pg_auth_members m WHERE m.member IN (SELECT oid FROM pg_roles WHERE rolname IN ('issue1968_evidence_reader_login','issue1968_signer_evidence_reader')) OR m.roleid IN (SELECT oid FROM pg_roles WHERE rolname IN ('issue1968_evidence_reader_login','issue1968_signer_evidence_reader'))");
  if (membership.rows[0].n !== 1 || membershipTotal.rows[0].n !== 1) throw new Error('ISSUE1968_ROLE_MEMBERSHIP_NOT_EXACT');
  pass('EXACT_SINGLE_LOGIN_TO_NOLOGIN_SET_ROLE_MEMBERSHIP');

  const authHelper = await client.query("SELECT p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog, ai_platform, auth'] AND has_function_privilege('issue1968_signer_evidence_reader',p.oid,'EXECUTE') AS valid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='ai_platform' AND p.proname='issue1968_read_owner_auth_binding'");
  if (authHelper.rows.length !== 1 || authHelper.rows[0].valid !== true) throw new Error('OWNER_AUTH_SECURITY_DEFINER_HELPER_INVALID');
  pass('OWNER_AUTH_SECURITY_DEFINER_HELPER_PINNED');

  const ownerUid = '11111111-1111-4111-8111-111111111111';
  const sessionId = '44444444-4444-4444-8444-444444444444';
  const ownerEmail = 'owner@invalid.example';
  await client.query("INSERT INTO auth.users(id,email,email_confirmed_at,is_anonymous) VALUES ($1,$2,clock_timestamp(),false)", [ownerUid,ownerEmail]);
  await client.query("INSERT INTO auth.sessions(id,user_id,created_at,not_after) VALUES ($1,$2,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour')", [sessionId,ownerUid]);
  await client.query("INSERT INTO auth.identities(user_id,provider,provider_id) VALUES ($1,'google','synthetic-google-provider-subject')", [ownerUid]);
  await client.query("INSERT INTO ai_platform.internal_users(id,email,role,account_type,status,must_change_password,password_hash) VALUES (7,$1,'owner','internal','active',false,'SYNTHETIC_HASH')", [ownerEmail]);
  await client.query("ALTER ROLE issue1968_evidence_reader_login LOGIN PASSWORD 'qa-issue1968-login-only'");
  await client.query("SET SESSION AUTHORIZATION issue1968_evidence_reader_login");
  await client.query("SET ROLE issue1968_signer_evidence_reader");
  const principal = await client.query("SELECT current_user AS actor,session_user AS login,(SELECT rolcanlogin FROM pg_roles WHERE rolname=current_user) AS actor_can_login,(SELECT rolcanlogin FROM pg_roles WHERE rolname=session_user) AS login_can_login,has_schema_privilege(current_user,'auth','USAGE') AS auth_usage,has_table_privilege(current_user,'auth.users','SELECT') AS auth_select,has_function_privilege(current_user,'ai_platform.issue1968_read_owner_auth_binding(uuid,uuid,integer,text)','EXECUTE') AS helper_execute,has_column_privilege(current_user,'ai_platform.issue1968_owner_otp_reservations','ticket_id','SELECT') AS allowed_column_select,has_table_privilege(current_user,'ai_platform.issue1968_owner_otp_reservations','SELECT') AS table_select,has_any_column_privilege(current_user,'ai_platform.issue1968_signed_owner_decisions','SELECT') AS decision_table_select");
  const principalRow = principal.rows[0];
  if (principalRow.actor !== 'issue1968_signer_evidence_reader' ||
      principalRow.login !== 'issue1968_evidence_reader_login' ||
      principalRow.actor_can_login !== false || principalRow.login_can_login !== true ||
      principalRow.auth_usage !== false || principalRow.auth_select !== false ||
      principalRow.helper_execute !== true || principalRow.allowed_column_select !== true ||
      principalRow.table_select !== false || principalRow.decision_table_select !== false) {
    throw new Error('ISSUE1968_READER_LOGIN_ROLE_SWITCH_OR_AUTH_ISOLATION_FAILED');
  }
  pass('LOGIN_TO_NOLOGIN_SET_ROLE_EXACT_COLUMN_GRANTS_AND_NO_DIRECT_AUTH_ACCESS');

  const emailSha = createHash('sha256').update(ownerEmail.toLowerCase()).digest('hex');
  const binding = await client.query(
    "SELECT session_id::text AS session_id,user_id::text AS user_id,internal_user_id,session_not_after IS NOT NULL AND session_not_after>clock_timestamp() AS session_current,jsonb_array_length(google_identities)::int AS google_count,google_identities->0->>'userId' AS google_user_id,google_identities->0->>'provider' AS google_provider,google_identities->0->>'providerId' AS google_provider_id FROM ai_platform.issue1968_read_owner_auth_binding($1::uuid,$2::uuid,$3::integer,$4::text)",
    [sessionId,ownerUid,7,emailSha]
  );
  const row = binding.rows[0];
  if (!row || row.session_id !== sessionId || row.user_id !== ownerUid ||
      row.internal_user_id !== 7 || row.session_current !== true ||
      row.google_count !== 1 || row.google_user_id !== ownerUid ||
      row.google_provider !== 'google' ||
      row.google_provider_id !== 'synthetic-google-provider-subject') {
    throw new Error('ISSUE1968_EXACT_GOOGLE_OWNER_SESSION_BINDING_FAILED');
  }
  pass('SECURITY_DEFINER_RETURNS_EXACT_CURRENT_GOOGLE_OWNER_BINDING');
  await client.query("RESET ROLE");
  await client.query("RESET SESSION AUTHORIZATION");

  const regex = await client.query("SELECT 'resp_issue1968_pg17_qa_0001' ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}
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
 AS valid");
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
 AS valid");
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
 AS valid");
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
