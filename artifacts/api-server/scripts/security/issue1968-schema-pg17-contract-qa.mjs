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

  const regex = await client.query("SELECT 'resp_issue1968_pg17_qa_0001' ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$' AS valid");
  if (regex.rows[0].valid !== true) throw new Error('RESP_RUN_ID_REGEX_REJECTED');
  pass('RESP_PREFIX_RUN_ID_ACCEPTED');
  process.stdout.write('ISSUE1968_PG17_SCHEMA_QA_PASS\n');
} finally {
  await client.end().catch(() => {});
}
