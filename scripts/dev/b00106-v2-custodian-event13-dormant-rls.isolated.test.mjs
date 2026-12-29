// LOCAL FIRST contract test: only a dormant, B001-06-scoped event13 writer.
// Does not run SQL against any live database; use separate disposable PG17 QA.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('./b00106-v2-custodian-event13-dormant-rls.isolated.sql',import.meta.url),'utf8');
const role='ai_task_b00106_v2_custodian_event_writer_dev';
test('never applies outside exact isolated PG17 database',()=>{
 assert.match(sql,/current_database\(\) <> 'b00106_event13_isolated_20261207'/);
 assert.match(sql,/current_setting\('cst\.b00106_isolated_admission',true\) IS DISTINCT FROM 'LOCAL_PG17_ONLY'/);
 assert.match(sql,/B00106_ONLY_DISPOSABLE_PG17_ALLOWED/);
 assert.doesNotMatch(sql,/ALTER DATABASE\s+postgres\b/i);
});
test('new technical role is explicitly dormant and has no OS or Owner identity',()=>{
 assert.match(sql,/CREATE ROLE ai_task_b00106_v2_custodian_event_writer_dev\s+NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE\s+NOREPLICATION CONNECTION LIMIT 0;/);
 assert.equal((sql.match(/CREATE ROLE /g)||[]).length,1);
 assert.match(sql,/B00106_EXISTING_WRITER_ROLE_CANNOT_BE_REUSED_IMPLICITLY/);
 assert.doesNotMatch(sql,/\bLOGIN\s+PASSWORD\b|ALTER ROLE\s+.+\s+LOGIN\b/i);
});
test('only event13-scoped insert columns are granted',()=>{
 assert.match(sql,/GRANT USAGE ON SCHEMA ai_task_bridge\s+TO ai_task_b00106_v2_custodian_event_writer_dev;/);
 assert.match(sql,/GRANT INSERT \(job_id,event_id,kind,sender,payload\)\s+ON ai_task_bridge\.job_events\s+TO ai_task_b00106_v2_custodian_event_writer_dev;/);
 assert.equal((sql.match(/GRANT INSERT \(/g)||[]).length,1);
 assert.doesNotMatch(sql,/\bGRANT (SELECT|UPDATE|DELETE|TRUNCATE|ALL|EXECUTE)\b/i);
 assert.doesNotMatch(sql,/GRANT INSERT\s+ON\s+ai_task_bridge\.job_events/i);
});
test('event13 RLS is pinned to exact job, kind, sender, event_id and scope',()=>{
 assert.equal((sql.match(/CREATE POLICY /g)||[]).length,1);
 assert.match(sql,/CREATE POLICY b00106_v2_custodian_event13_insert_dev\s+ON ai_task_bridge\.job_events\s+AS PERMISSIVE FOR INSERT\s+TO ai_task_b00106_v2_custodian_event_writer_dev\s+WITH CHECK/);
 assert.match(sql,/job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid/);
 assert.match(sql,/event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'/);
 assert.match(sql,/kind='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'/);
 assert.match(sql,/sender='cst-dev-independent-source-verifier'/);
 assert.match(sql,/payload->>'scope'='CST-DEV-B00106-POSTNATIVE-V2'/);
 assert.match(sql,/authProof,signature/);
});
test('RLS and historical policies are not weakened or replaced',()=>{
 assert.match(sql,/B00106_EXISTING_RLS_MUST_REMAIN_ENABLED/);
 assert.match(sql,/b00106_ack_event_insert/);
 assert.match(sql,/b00106_failure_nonce_insert/);
 assert.match(sql,/B00106_EXISTING_UNIQUE_EVENT_ID_REQUIRED/);
 assert.doesNotMatch(sql,/DISABLE ROW LEVEL SECURITY|DROP POLICY|ALTER POLICY|REVOKE|BYPASSRLS\s*;/i);
});
test('source makes no claim of cryptographic authorization or operational release',()=>{
 assert.match(sql,/SQL rule CANNOT verify cryptographic signatures/);
 assert.match(sql,/SEPARATE read-only DB principal/);
 assert.match(sql,/never enables LOGIN, issues event13, or permits Owner\/worker\/ACK/);
 assert.doesNotMatch(sql,/\bSECURITY DEFINER\b|CREATE FUNCTION|INSERT INTO ai_task_bridge\.job_events\b/i);
});
