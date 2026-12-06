import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./b00106-otp-attempt-reader-grant-dev.sql',import.meta.url),'utf8');
const sql=source.replace(/^--.*$/gm,'');
const qa=readFileSync(new URL('./b00106-otp-attempt-reader-grant-pg17-isolated.py',import.meta.url),'utf8');
const READER='ai_task_b00106_owner_approval_reader_dev';
test('one additive reader-column grant and one fixed-job policy; no role creation',()=>{
 assert.equal([...sql.matchAll(/\bCREATE POLICY\b/g)].length,1);
 assert.equal([...sql.matchAll(/\bGRANT SELECT\(/g)].length,1);
 assert.match(sql,/GRANT SELECT\(job_id,nonce_sha256,otp_subject_sha256,\s*explicit_consent_sha256,ticket_jti_sha256\)/);
 assert.match(sql,/CREATE POLICY b00106_attempt_reader_select_dev[\s\S]*FOR SELECT TO ai_task_b00106_owner_approval_reader_dev[\s\S]*978fd789-c82f-487a-8a6c-ba5039f0bf5c/);
 assert.doesNotMatch(sql,/\bCREATE ROLE\b|\bALTER ROLE\b|\bPASSWORD\b|\bCREATE USER\b|\bGRANT ALL\b/i);
 assert.doesNotMatch(sql,/\bGRANT SELECT ON\b|\bDROP\b|\bTRUNCATE\b|\bDELETE\b/i);
 assert.doesNotMatch(sql,/\bjob_events\b|\bworker_dispatch\b|\bprod_authorized\b/i);
 assert.ok(sql.includes(READER));
});
test('catalog preflight refuses missing role, RLS and policy drift, repeat apply',()=>{
 for(const token of [
  'B00106_DELTA_EXISTING_NOLOGIN_ROLES_NOT_PROVEN',
  'B00106_DELTA_FORCE_RLS_NOT_PROVEN',
  'B00106_DELTA_POLICY_COUNTS_CHANGED',
  'B00106_DELTA_EXISTING_POLICY_ROLE_MISMATCH',
  'B00106_DELTA_ISSUER_SCOPE_CHANGED',
  'B00106_DELTA_PREEXISTING_READER_ACCESS'
 ])assert.ok(sql.includes(token),token);
 assert.match(sql,/BEGIN;[\s\S]*COMMIT;\s*$/);
 assert.match(sql,/lock_timeout='4s'/);
 assert.match(sql,/statement_timeout='15s'/);
});
test('isolated test checks actual privilege boundaries, drift and zero rows',()=>{
 for(const token of ['PREEXISTING_COLUMN','UNEXPECTED_POLICY','MISBOUND_RATE_POLICY','RLS_DISABLED',
  'DUPLICATE_APPLY','B00106_READER_FIVE_DIGEST_COLUMNS=PASS',
  'B00106_NOLOGIN_UNCHANGED=PASS','DEV_PROD_UNCHANGED=TRUE',
  'B00106_RELEASE=NO_GO'])
  assert.ok(qa.includes(token),token);
});
