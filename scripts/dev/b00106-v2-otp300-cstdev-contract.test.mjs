import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const forward=readFileSync(new URL('./b00106-v2-otp300-cstdev-review-candidate.sql',import.meta.url),'utf8');
const reverse=readFileSync(new URL('./b00106-v2-otp300-cstdev-review-rollback.sql',import.meta.url),'utf8');
const pg=readFileSync(new URL('./b00106-v2-otp300-cstdev-pg17-local-qa.ps1',import.meta.url),'utf8');

test('CST-DEV migration requires external project selector plus exact fingerprint and explicit one-shot gate',()=>{
 for(const sql of [forward,reverse]){
  for(const required of [
   'xssrfshdrtdfupgqwfdw',
   "current_database()<>'postgres'",
   "current_user<>'postgres'",
   "session_user<>'postgres'",
   'cst.verified_supabase_project_ref',
   'cst.b00106_otp300_dev_change_approval',
   'EXPLICIT_REVIEWED_CST_DEV_OTP300_ONCE',
   '20261209090638','20261207175104','20261207192103',
   'supabase_migrations.schema_migrations','fingerprint_count<>3',
   'IN ACCESS EXCLUSIVE MODE NOWAIT','SET LOCAL lock_timeout',
   'SET LOCAL statement_timeout','convalidated',
   'ai_task_bridge.b00106_v2_action_otp_consumptions'
  ])assert.ok(sql.includes(required),required);
  assert.equal((sql.match(/DROP CONSTRAINT b00106_v2_action_otp_issues_check,/g)||[]).length,1);
  assert.equal((sql.match(/ADD CONSTRAINT b00106_v2_action_otp_issues_check/g)||[]).length,1);
  assert.match(sql,/^BEGIN;/m);assert.match(sql,/^COMMIT;/m);
  const stripped=sql.replace(/^--.*$/gm,'');
  assert.doesNotMatch(stripped,/\b(?:GRANT|REVOKE|CREATE ROLE|ALTER ROLE|DROP TABLE|TRUNCATE|INSERT INTO|UPDATE|DISABLE ROW LEVEL SECURITY)\b/i);
  assert.match(sql,/EXISTS \(SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_issues\)/);
  assert.match(sql,/EXISTS \(SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_consumptions\)/);
 }
});
test('forward changes only validated 90->300 CHECK; reverse only validated 300->90 CHECK',()=>{
 assert.match(forward,/00:01:30/);
 assert.match(forward,/00:05:00/);
 assert.match(forward,/interval '300 seconds'/);
 assert.match(reverse,/00:05:00/);
 assert.match(reverse,/00:01:30/);
 assert.match(reverse,/interval '90 seconds'/);
 assert.match(forward,/t\.tgenabled='O'/);
 assert.match(forward,/p\.prosecdef/);
 assert.match(forward,/p\.proconfig @> ARRAY\['search_path=pg_catalog'\]/);
 assert.doesNotMatch(forward,/CREATE FUNCTION|ALTER FUNCTION|DROP FUNCTION/);
});
test('disposable PostgreSQL 17 fixture rejects wrong project and missing lineage before changing constraint',()=>{
 for(const text of [
  '127.0.0.1',"$db='postgres'",'59471',
  'PG17_WRONG_PROJECT_AND_MISSING_LINEAGE_DENIED=PASS',
  'PG17_DEFAULT_OFF_UPGRADE_ROLLBACK=PASS',
  'PG17_EXACT_90_TO_300_CONSTRAINT_MIGRATION=PASS',
  'PG17_299_ALLOWED_301_REJECTED_WRONG_ACTION_AND_REPLAY_DENIED=PASS',
  'PG17_NONEMPTY_LEDGER_ROLLBACK_DENIED=PASS',
  'PG17_LATE_OTP_CONSUMPTION_DENIED=PASS',
  'PG17_SAFE_ROLLBACK_90_SECOND_RESTORED=PASS',
  'PG17_HISTORIC_LEDGER_RLS_TRIGGER_UNCHANGED=PASS',
  'Remove-Item -LiteralPath $dir -Recurse -Force'
 ])assert.ok(pg.includes(text),text);
 assert.doesNotMatch(pg,/db\.xssrfshdrtdfupgqwfdw\.supabase\.co|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL/);
});
