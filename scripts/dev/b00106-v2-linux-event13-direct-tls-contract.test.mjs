import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('./b00106-v2-linux-event13-direct-tls-pg17-local.py',import.meta.url),'utf8');

test('B001-06 Linux direct writer is strictly a disposable PostgreSQL 17 source fixture',()=>{
 for(const part of [
  'LOCAL FIRST ONLY','CST-DEV-B00106-POSTNATIVE-V2',
  'b00106_linux_direct_writer_qa','b00106_independent_reader_qa',
  'ai_task_b00106_v2_custodian_event_writer_dev',
  'NOLOGIN NOINHERIT NOBYPASSRLS',
  'LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER',
  '127.0.0.1','C:\\Program Files\\PostgreSQL\\17\\bin',
  'tempfile.mkdtemp','shutil.rmtree(tmp,ignore_errors=True)',
  'DISPOSABLE_B00106_DIRECT_TLS_EVENT13_FINAL=PASS'
 ]) assert.ok(source.includes(part),part);
 assert.doesNotMatch(source,/db\\.xssrfshdrtdfupgqwfdw\\.supabase\\.co|db\\.nzdweipzckfszczzqtuw\\.supabase\\.co|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL/);
});
test('direct authenticated TLS and SCRAM with isolated session, no privilege impersonation',()=>{
 for(const required of [
  'hostssl all all 127.0.0.1/32 scram-sha-256',
  'host all all 127.0.0.1/32 reject',
  'PGSSLMODE','verify-full',
  'ssl_min_protocol_version=TLSv1.2',
  'password_encryption=scram-sha-256',
  'SELECT current_user::text,session_user::text',
  'pg_stat_ssl WHERE pid=pg_backend_pid()',
  'deny("SELECT 1",WRITER,password="invalid-qa-password")',
  'deny("SELECT 1",WRITER,sslmode="disable")',
  'deny(f"SET ROLE {WRITER}",READER)',
  'has_table_privilege',
  'has_column_privilege',
  'session_user',
  'GRANT INSERT(job_id,event_id,kind,sender,payload)',
  'GRANT SELECT ON {TABLE} TO {READER}',
  'FORCE ROW LEVEL SECURITY'
 ]) assert.ok(source.includes(required),required);
 assert.doesNotMatch(source,/SET SESSION AUTHORIZATION|ALTER ROLE.+BYPASSRLS/i);
 assert.match(source,/stdin=statement\+"\\n"/);
});
test('Ed25519 and RLS event13 test rejects forgery and has one winner plus independent readback',()=>{
 for(const required of [
  'ed25519.Ed25519PrivateKey.generate()',
  'custodian.sign(signed_bytes)',
  'custodian.public_key().verify(signature,signed_bytes)',
  'UNPINNED_VERIFIER_ACCEPTED',
  'FORGED_CUSTODIAN_SIGNATURE_ACCEPTED',
  'WRONG_JOB_EVENT_SENDER_SIGNATURE_SCOPE=DENIED',
  'ThreadPoolExecutor(max_workers=2)',
  'len(winners)==1',
  'len(failures)==1',
  '23505',
  'COUNT(DISTINCT event_id)',
  'assert observed=="13|13|0"',
  'INDEPENDENT_SCOPED_READER_POST_COMMIT_13_OF_13=PASS',
  'LIVE_OS_CUSTODY_OR_REAL_DATABASE_WRITER=NOT_PROVEN',
  'LIVE_EVENT13_OWNER_OTP_WORKER_PROD=NO_GO'
 ]) assert.ok(source.includes(required),required);
 assert.doesNotMatch(source,/CREATE (?:POLICY|TRIGGER).*\bTO\s+PUBLIC/i);
});
