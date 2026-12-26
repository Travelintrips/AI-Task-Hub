import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('./gpt02-task200-exact-preparer-wrapper.sql',import.meta.url),'utf8');
const body=sql.split('\n').filter(x=>!x.trimStart().startsWith('--')).join('\n');
test('Task200 wrapper is exact task and exact instruction digest only',()=>{
 assert.match(body,/p_task IS DISTINCT FROM 200/);
 assert.match(body,/length\(p_instruction\) <> 1000/);
 assert.match(body,/e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218/);
 assert.match(body,/GPT02 DEV prepare-only task 200 instruction sha256/);
 assert.match(body,/COMMENT ON FUNCTION gpt02_stage\\.prepare_core_task/);
 assert.ok(body.indexOf('COMMENT ON FUNCTION')>body.indexOf('$task200_prepare_only$;'));
 assert.doesNotMatch(body,/p_task\s*>\s*139/);
});
test('preparer lease is bounded, isolated and default dormant',()=>{
 assert.match(body,/r\.rolcanlogin AND NOT r\.rolinherit/);
 assert.match(body,/r\.rolconnlimit=1/);
 assert.match(body,/r\.rolvaliduntil<=pg_catalog\.clock_timestamp\(\)\+interval '180 seconds'/);
 assert.match(body,/NOT EXISTS \(SELECT 1 FROM pg_catalog\.pg_auth_members/);
 for(const x of ['rolsuper','rolcreaterole','rolcreatedb','rolreplication','rolbypassrls'])assert.ok(body.includes('r.'+x));
});
test('preparation only: no role, ACL, DML, dispatch or ACK side effects',()=>{
 assert.equal((body.match(/CREATE\s+OR\s+REPLACE\s+FUNCTION/gi)||[]).length,1);
 for(const forbidden of [/\b(ALTER|CREATE)\s+ROLE\b/i,/\b(GRANT|REVOKE)\b/i,/\b(INSERT|UPDATE|DELETE|TRUNCATE|MERGE|COPY)\b/i,/\b(dispatch|issue_lease|consume_nonce|final_ack)\s*\(/i])assert.doesNotMatch(body,forbidden);
 assert.match(body,/gpt02_stage\.prepare_core_task_v1_internal/);
});
test('source keeps exact task binding before internal call',()=>{
 assert.ok(body.indexOf('obj_description')<body.indexOf('prepare_core_task_v1_internal'));
 assert.ok(body.indexOf('pg_advisory_xact_lock')<body.indexOf('prepare_core_task_v1_internal'));
 assert.match(body,/TASK200_INSTRUCTION_NOT_BOUND/);
});
