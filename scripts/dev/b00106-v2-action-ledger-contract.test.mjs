import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('./b00106-v2-action-ledger-review-candidate.sql',import.meta.url),'utf8');
test('exact action-only ledger never aliases historical OTP issue or nonce',()=>{
 assert.match(sql,/CREATE TABLE ai_task_bridge\.b00106_v2_action_otp_issues/);
 assert.match(sql,/CREATE TABLE ai_task_bridge\.b00106_v2_action_otp_consumptions/);
 assert.doesNotMatch(sql,/\b(?:DELETE|UPDATE|TRUNCATE|DROP|ALTER TABLE)\s+ai_task_bridge\.(?:b00106_owner_otp_issue_reservations|v2_owner_nonce_intents)\b/i);
 assert.match(sql,/APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT/);
});
test('migration fails closed before DDL without explicit project and review gate',()=>{
 const pre=sql.split('CREATE TABLE ai_task_bridge.b00106_v2_action_otp_issues')[0];
 for(const marker of ['cst.b00106_v2_exact_action_review','cst.verified_supabase_project_ref',
 'xssrfshdrtdfupgqwfdw','ai_task_b00106_v2_owner_issuer_dev',
 'ai_task_b00106_owner_approval_reader_dev','ONE_TIME_MIGRATION_ALREADY_APPLIED'])
  assert.ok(pre.includes(marker),marker);
});
test('disposable PostgreSQL fixture enforces 299-second acceptance and 301-second refusal',()=>{
 const qa=readFileSync(new URL('./b00106-v2-action-ledger-pg17-local-qa.ps1',import.meta.url),'utf8');
 assert.match(qa,/statement_timestamp\(\),statement_timestamp\(\)\+interval '299 seconds'/);
 assert.doesNotMatch(qa,/clock_timestamp\(\),clock_timestamp\(\)\+interval '300 seconds'/);
});
test('issues and consumptions use distinct once-only keys with linked nonce and custody',()=>{
 assert.equal((sql.match(/PRIMARY KEY\(job_id,action\)/g)||[]).length,2);
 assert.match(sql,/UNIQUE\(job_id,action,issue_nonce_sha256,custodian_receipt_sha256\)/);
 assert.match(sql,/FOREIGN KEY\(job_id,action,issue_nonce_sha256,custodian_receipt_sha256\)/);
 assert.match(sql,/expires_at<=issued_at\+interval '300 seconds'/);
});
test('both ledgers enforce FORCE RLS with existing scoped role only',()=>{
 for(const table of ['b00106_v2_action_otp_issues','b00106_v2_action_otp_consumptions']){
  assert.match(sql,new RegExp('ALTER TABLE ai_task_bridge\\.'+table+' FORCE ROW LEVEL SECURITY'));
  assert.match(sql,new RegExp('REVOKE ALL ON ai_task_bridge\\.'+table+' FROM PUBLIC'));
 }
 assert.equal((sql.match(/CREATE POLICY b00106_v2_action_/g)||[]).length,4);
 assert.doesNotMatch(sql,/\bCREATE ROLE\b|\bCREATE USER\b/i);
 assert.match(sql,/RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER\s+SET search_path=pg_catalog/);
 assert.match(sql,/REVOKE ALL ON FUNCTION ai_task_bridge\.b00106_v2_consumption_freshness_guard\(\)\s+FROM PUBLIC;/);
 assert.match(sql,/CREATE TRIGGER b00106_v2_consumption_freshness_before_insert[\s\S]*?BEFORE INSERT ON ai_task_bridge\.b00106_v2_action_otp_consumptions/);
 assert.match(sql,/IF NOT FOUND OR expiry<=clock_timestamp\(\) THEN/);
});
test('runtime grants insert to issuer but not update/delete and read to existing reader',()=>{
 assert.match(sql,/TO ai_task_b00106_v2_owner_issuer_dev;/);
 assert.match(sql,/TO ai_task_b00106_owner_approval_reader_dev;/);
 assert.doesNotMatch(sql,/\bGRANT\s+(?:ALL|UPDATE|DELETE|TRUNCATE|EXECUTE)\b/i);
});
test('no live approval, OTP send, worker, ack, or PROD operation is included',()=>{
 assert.doesNotMatch(sql,/\bINSERT\s+INTO\s+ai_task_bridge\.job_events\b/i);
 assert.doesNotMatch(sql,/\bGRANT\s+.*\bTO\s+(?:anon|authenticated|service_role|aicore_dev_runtime)\b/i);
 assert.doesNotMatch(sql,/\bDOCKER\b|\bHOSTINGER\b|\bSMTP\b/i);
});
