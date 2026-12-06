import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('./b00106-three-runtime-roles-nologin-dev.sql',import.meta.url),'utf8')
 .replace(/^--.*$/gm,'');
const qa=readFileSync(new URL('./b00106-three-runtime-roles-nologin-pg17-isolated.py',import.meta.url),'utf8');
const roles=[
 'ai_task_b00106_owner_rate_dev',
 'ai_task_b00106_owner_approval_reader_dev',
 'ai_task_b00106_owner_approval_writer_dev'
];
test('three inert NOLOGIN identities, no credentials, no PROD/worker activation',()=>{
 const rows=[...sql.matchAll(/CREATE ROLE\s+([a-z0-9_]+)\s+NOLOGIN\s+NOINHERIT\s+NOBYPASSRLS\s+CONNECTION LIMIT 1\s*;/g)];
 assert.deepEqual(rows.map(x=>x[1]).sort(),roles.slice().sort());
 assert.equal(rows.length,3);
 assert.doesNotMatch(sql,/\bPASSWORD\b|\bALTER ROLE\b|\bCREATE USER\b/i);
 assert.doesNotMatch(sql,/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bGRANT\s+ALL\b/i);
 assert.doesNotMatch(sql,/\bjob_events\b|\bworker\b|\bACK\b|\bPROD\b/i);
 assert.match(sql,/BEGIN;[\s\S]*COMMIT;\s*$/);
});
test('only B001-06 tables gain six fixed role-scoped RLS policies',()=>{
 const found=[...sql.matchAll(/CREATE POLICY\s+([a-z0-9_]+)/g)].map(x=>x[1]);
 assert.deepEqual(found.sort(),[
  'b00106_rate_insert_inert_dev','b00106_rate_select_inert_dev',
  'b00106_rate_update_inert_dev','b00106_otp_attempt_reader_inert_dev',
  'b00106_owner_audit_writer_inert_dev','b00106_owner_audit_reader_inert_dev'
 ].sort());
 const used=[...sql.matchAll(/\bON ai_task_bridge\.([a-z0-9_]+)/g)].map(x=>x[1]);
 const allowed=new Set(['b00106_owner_otp_http_rate','b00106_owner_approval_evidence','v2_owner_nonce_intents']);
 assert.ok(used.length>=7);
 assert.ok(used.every(t=>allowed.has(t)),JSON.stringify(used));
 assert.match(sql,/GRANT SELECT\(job_id,nonce_sha256,otp_subject_sha256,\s*explicit_consent_sha256,ticket_jti_sha256\)/);
 assert.doesNotMatch(sql,/GRANT SELECT ON ai_task_bridge\.v2_owner_nonce_intents/);
 assert.doesNotMatch(sql,/GRANT UPDATE\(owner_sha256|GRANT UPDATE\(phase|GRANT UPDATE\(bucket_start/);
});
test('preflight rejects unexpected current roles, RLS drift and existing policies',()=>{
 for(const token of [
 'B00106_STAGING_ROLE_ALREADY_EXISTS',
 'B00106_STAGING_FORCE_RLS_NOT_PROVEN',
 'B00106_STAGING_TARGET_POLICIES_ALREADY_EXIST',
 'B00106_STAGING_EXISTING_ISSUER_POLICIES_CHANGED',
 'B00106_STAGING_UNEXPECTED_BASELINE_POLICY'
 ])assert.ok(sql.includes(token),token);
 assert.match(sql,/lock_timeout = '4s'/);
 assert.match(sql,/statement_timeout = '15s'/);
 for(const token of ['RLS_OFF','POLICY_DRIFT','SECOND_APPLY_MUST_DENY',
 'B00106_RELEASE=NO_GO','DEV_PROD_UNCHANGED=TRUE'])
  assert.ok(qa.includes(token),token);
});
