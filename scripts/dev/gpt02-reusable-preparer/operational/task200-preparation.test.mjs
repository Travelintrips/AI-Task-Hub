import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('./',import.meta.url);
const sql=readFileSync(new URL('./task200-preparation.sql.in',root),'utf8');
const rollback=readFileSync(new URL('./task200-preparation-rollback.sql.in',root),'utf8');
test('Task200 candidate is fixture-only and exact-task scoped',()=>{
 assert.match(sql,/current_database\(\)<>'gpt02_core_preparation_isolated'/);
 assert.match(sql,/prepare_core_task200/);
 assert.match(sql,/q\.task_id=200/);
 assert.match(sql,/t\.id=200/);
 assert.match(sql,/hub_task_id=200/);
 assert.match(sql,/e\.task_id=200/);
 assert.match(sql,/pg_advisory_xact_lock\(hashtextextended\('default:200'/);
 // SQL formatting deliberately spans the argument list across lines.
 assert.match(sql,/prepare_core_task_v1_internal\(\s*'default',\s*200/);
 assert.match(sql,/result\.dispatch_permitted IS DISTINCT FROM false/);
 assert.match(sql,/state='consumed'/);
 assert.match(sql,/REVOKE ALL ON FUNCTION gpt02_stage\.prepare_core_task200/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION gpt02_stage\.prepare_core_task200[^;]* TO gpt02_core_prep_login/);
 assert.doesNotMatch(sql,/CREATE ROLE|ALTER ROLE|CREATE USER|ALTER FUNCTION gpt02_stage\.prepare_core_task\(/);
});
test('Task200 rollback is fixture-only and refuses any live evidence',()=>{
 assert.match(rollback,/current_database\(\)<>'gpt02_core_preparation_isolated'/);
 assert.match(rollback,/pg_stat_activity/);
 assert.match(rollback,/preparation_grants WHERE task_id=200/);
 assert.match(rollback,/core_preparations WHERE company_id='default' AND hub_task_id=200/);
 assert.match(rollback,/ai_execution_jobs WHERE company_id='default' AND task_id=200/);
 assert.match(rollback,/DROP FUNCTION gpt02_stage\.prepare_core_task200/);
 assert.doesNotMatch(rollback,/DELETE FROM|TRUNCATE|DROP TABLE|DROP ROLE/);
});
