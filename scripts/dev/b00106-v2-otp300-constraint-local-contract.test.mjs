import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const candidate=readFileSync(new URL('./b00106-v2-otp300-constraint-local-candidate.sql',import.meta.url),'utf8');
const rollback=readFileSync(new URL('./b00106-v2-otp300-constraint-local-rollback.sql',import.meta.url),'utf8');
const harness=readFileSync(new URL('./b00106-v2-otp300-constraint-pg17-local-qa.ps1',import.meta.url),'utf8');
const withoutComments=s=>s.replace(/^--.*$/gm,'');
test('both migration paths reject hosted Supabase even with local flags',()=>{
 for(const sql of [candidate,rollback]){
  assert.match(sql,/current_database\(\) IS DISTINCT FROM 'b00106_v2_action_qa'/);
  assert.match(sql,/cst\.b00106_otp300_local_review/);
  assert.match(sql,/EXPLICIT_DISPOSABLE_PG17_ONLY/);
  assert.match(sql,/^BEGIN;/m);
  assert.match(sql,/^COMMIT;/m);
  assert.match(sql,/SET LOCAL lock_timeout/);
  assert.match(sql,/SET LOCAL statement_timeout/);
  assert.match(sql,/LOCK TABLE ai_task_bridge\.b00106_v2_action_otp_issues,[\s\S]*?IN ACCESS EXCLUSIVE MODE NOWAIT/);
  assert.match(sql,/b00106_v2_action_otp_consumptions/);
  assert.match(sql,/pg_get_constraintdef\(c\.oid\)/);
  assert.match(sql,/convalidated/);
  assert.match(sql,/relrowsecurity AND c\.relforcerowsecurity/);
  assert.match(sql,/EXISTS \(SELECT 1 FROM ai_task_bridge\.b00106_v2_action_otp_issues\)/);
  assert.match(sql,/EXISTS \(SELECT 1 FROM ai_task_bridge\.b00106_v2_action_otp_consumptions\)/);
  assert.equal((sql.match(/DROP CONSTRAINT b00106_v2_action_otp_issues_check,/g)||[]).length,1);
  assert.equal((sql.match(/ADD CONSTRAINT b00106_v2_action_otp_issues_check/g)||[]).length,1);
  assert.doesNotMatch(withoutComments(sql),/\b(?:GRANT|REVOKE|CREATE ROLE|ALTER ROLE|SET ROLE|DROP TABLE|TRUNCATE|DELETE FROM|INSERT INTO|UPDATE|DISABLE ROW LEVEL SECURITY|ALTER POLICY)\b/i);
 }
});
test('candidate has an exact validated 90-to-300 second check; rollback reverses only that check',()=>{
 assert.match(candidate,/00:01:30/);
 assert.match(candidate,/00:05:00/);
 assert.match(candidate,/interval '300 seconds'/);
 assert.match(rollback,/00:05:00/);
 assert.match(rollback,/00:01:30/);
 assert.match(rollback,/interval '90 seconds'/);
 assert.match(candidate,/b00106_v2_consumption_freshness_before_insert/);
 assert.doesNotMatch(withoutComments(candidate),/CREATE FUNCTION|ALTER FUNCTION|DROP FUNCTION|CREATE TRIGGER|DROP TRIGGER/);
});
test('PG17 QA exercises default-off, 299/301, replay, expired consumption, rollback refusal, historical tables and cleanup',()=>{
 for(const marker of [
  'PG17_90_SECOND_LIVE_SCHEMA_REPLICA=PASS',
  'PG17_DEFAULT_OFF_UPGRADE_ROLLBACK=PASS',
  'PG17_EXACT_90_TO_300_CONSTRAINT_MIGRATION=PASS',
  'PG17_299_ALLOWED_301_REJECTED_WRONG_ACTION_AND_REPLAY_DENIED=PASS',
  'PG17_NONEMPTY_LEDGER_ROLLBACK_DENIED=PASS',
  'PG17_LATE_OTP_CONSUMPTION_DENIED=PASS',
  'PG17_SAFE_ROLLBACK_90_SECOND_RESTORED=PASS',
  'PG17_HISTORIC_LEDGER_RLS_TRIGGER_UNCHANGED=PASS',
  'PG17_OTP300_LOCAL_QA_FINAL=PASS'
 ]) assert.ok(harness.includes(marker),marker);
 assert.match(harness,/127\.0\.0\.1/);
 assert.match(harness,/b00106_v2_action_qa/);
 assert.match(harness,/SqlFile \$upgrade '' \$true/);
 assert.match(harness,/SqlFile \$rollback '' \$true/);
 assert.match(harness,/Remove-Item -LiteralPath \$dir -Recurse -Force/);
 assert.doesNotMatch(harness,/db\.xssrfshdrtdfupgqwfdw\.supabase\.co|DATABASE_URL|PGPASSWORD|SUPABASE_SERVICE_ROLE_KEY/);
});
