import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('./',import.meta.url);
const sql=readFileSync(new URL('b00106-v2-custodian-event13-dormant-stage-dev.sql',root),'utf8');
const isolated=readFileSync(new URL('b00106-v2-custodian-event13-dormant-rls.isolated.sql',root),'utf8');
const normalized=s=>s.replace(/\r\n/g,'\n');
const policy=s=>{
 const m=normalized(s).match(/^CREATE POLICY b00106_v2_custodian_event13_insert_dev[\s\S]+?^ \);/m);
 assert.ok(m,'exact event13 policy must exist');
 return m[0];
};
test('actual hosted PG17.6 or exact isolated PG17 only, never PROD or unpinned versions',()=>{
 assert.match(sql,/current_user <> 'postgres'/);
 assert.match(sql,/current_database\(\)='postgres'[\s\S]*server_version_num'\)='170006'/);
 assert.match(sql,/current_database\(\)='b00106_event13_isolated_20261207'/);
 assert.match(sql,/current_setting\('cst\.b00106_isolated_admission',true\)='LOCAL_PG17_ONLY'/);
 assert.match(sql,/B00106_CST_DEV_POSTGRES_17_6_OR_EXACT_ISOLATED_QA_REQUIRED/);
 assert.doesNotMatch(sql,/DROP DATABASE|CREATE DATABASE|ALTER ROLE.*LOGIN|GRANT ALL PRIVILEGES/i);
});
test('dormant NOLOGIN role with zero connections, no password or inherited privileges',()=>{
 assert.match(sql,/CREATE ROLE ai_task_b00106_v2_custodian_event_writer_dev\s+NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE\s+NOREPLICATION CONNECTION LIMIT 0/);
 const executable=sql.split('\n').filter(line=>!line.trim().startsWith('--')).join('\n');
 assert.doesNotMatch(executable,/\bLOGIN\s+PASSWORD\b|VALID UNTIL|SET ROLE|SECURITY DEFINER/i);
 assert.match(sql,/B00106_WRITER_NOT_DORMANT/);
 assert.match(sql,/B00106_WRITER_MEMBER_OF_ANOTHER_ROLE/);
});
test('candidate policy payload is BYTE-FOR-BYTE identical to reviewed isolated PG17 policy',()=>{
 assert.equal(policy(sql),policy(isolated));
 assert.match(policy(sql),/B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED/);
 assert.match(policy(sql),/CST-DEV-B00106-POSTNATIVE-V2/);
 assert.match(policy(sql),/authProof,signature/);
});
test('exact five-column insert and schema USAGE; no read/alter/delete privileges',()=>{
 assert.match(sql,/GRANT INSERT \(job_id,event_id,kind,sender,payload\)[\s\S]*?ON ai_task_bridge\.job_events[\s\S]*?TO ai_task_b00106_v2_custodian_event_writer_dev/);
 assert.equal((sql.match(/GRANT INSERT \(/g)||[]).length,1);
 assert.doesNotMatch(sql,/GRANT SELECT|GRANT UPDATE|GRANT DELETE|GRANT ALL|BYPASSRLS\s*;/);
});
test('exact 12-event, pending batch, missing consent and unique event ID preflights',()=>{
 for(const text of ['EXACT_TWELVE_HISTORICAL_EVENTS_REQUIRED',
 'EXACT_PENDING_BATCH_JOB_REQUIRED','OWNER_CONSENT_ALREADY_RECORDED',
 'EXISTING_UNIQUE_EVENT_ID_REQUIRED','EXISTING_BRIDGE_STATE_CHANGED',
 'OLD_INSERT_POLICIES_CHANGED_OR_PUBLIC']){
 assert.ok(sql.includes(text),text);
 }
 assert.match(sql,/job_key='B001-06' AND status='PENDING'/);
 assert.match(sql,/B00106_WRITER_ROLE_ALREADY_EXISTS_NO_REUSE/);
});
test('existing ACK and failure policies cannot be weakened or removed',()=>{
 assert.match(sql,/b00106_ack_event_insert/);
 assert.match(sql,/b00106_failure_nonce_insert/);
 assert.match(sql,/0::oid=ANY\(polroles\)/);
 assert.doesNotMatch(sql,/DROP POLICY|ALTER POLICY|REVOKE|DISABLE ROW LEVEL SECURITY/);
});
test('postflight fails closed if technical role is active or policy is widened',()=>{
 assert.match(sql,/B00106_WRITER_NOT_EXACTLY_ONE_INSERT_POLICY/);
 assert.match(sql,/B00106_WRITER_UNEXPECTED_TABLE_PRIVILEGE/);
 assert.match(sql,/B00106_EVENT13_SCOPE_POLICY_INVALID/);
 assert.doesNotMatch(sql,/INSERT INTO ai_task_bridge\.job_events|UPDATE ai_task_bridge\.job_events|DELETE FROM ai_task_bridge\.job_events/);
});
