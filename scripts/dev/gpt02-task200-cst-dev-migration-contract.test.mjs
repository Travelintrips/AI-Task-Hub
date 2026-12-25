import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
const migration=readFileSync("supabase/migrations/20261225104435_task200_cst_dev_runtime_foundation.sql","utf8");
const rollback=readFileSync("deploy/hostinger/task200-cst-dev-rollback.sql.candidate","utf8");
test("CST-DEV migration is exact-target guarded and preserves existing Core preparer",()=>{
 assert.match(migration,/current_database\(\)<>'postgres' OR current_user<>'postgres'/);
 assert.match(migration,/TASK200_INTERNAL_PREPARER_PIN_MISMATCH/);
 assert.match(migration,/TASK200_CORE_LOGIN_NOT_RELOCKED/);
 assert.match(migration,/CREATE TABLE gpt02_stage\.preparation_grants/);
 assert.match(migration,/CREATE TABLE gpt02_stage\.prepare_owner_decisions/);
 assert.match(migration,/CREATE FUNCTION gpt02_stage\.prepare_core_task200/);
 assert.match(migration,/prepare_core_task_v1_internal/);
 assert.doesNotMatch(migration,/CREATE OR REPLACE FUNCTION gpt02_stage\.prepare_core_task\(/);
 assert.doesNotMatch(migration,/ALTER FUNCTION gpt02_stage\.prepare_core_task_v1_internal/);
 assert.doesNotMatch(migration,/ALTER ROLE gpt02_core_prep_login LOGIN|PASSWORD/i);
 assert.match(migration,/GRANT gpt02_core_prep_owner TO postgres WITH SET TRUE/);
 assert.match(migration,/REVOKE gpt02_core_prep_owner FROM postgres/);
 assert.match(migration,/REVOKE gpt02_decision_function_owner,gpt02_prepare_issuer_owner FROM gpt02_core_prep_owner/);
 assert.match(migration,/gpt02_one_owner_approval_per_task/);
});
test("runtime activation uses immutable host source and exact pg driver path",()=>{
 const runbook=readFileSync("deploy/hostinger/task200-cst-dev-runtime-activation.md","utf8");
 assert.match(runbook,/\/opt\/ai-task-hub/);
 assert.match(runbook,/\/opt\/gpt02-reader-runtime\/node_modules\/pg/);
 assert.match(runbook,/merged commit/);
 assert.match(runbook,/TPM2 credential encryption unsupported/);
 assert.match(runbook,/NOT sufficient for real signer\/database secrets/);
 assert.match(runbook,/9\\. Keep existing/);
 assert.match(runbook,/10\\. Only after that separate preparation authorization/);
});
test("rollback preserves evidence and refuses if any decision/grant exists",()=>{
 assert.match(rollback,/TASK200_ROLLBACK_EVIDENCE_OR_SESSION_PRESENT/);
 assert.match(rollback,/DROP TABLE gpt02_stage\.prepare_owner_decisions/);
 assert.match(rollback,/DROP TABLE gpt02_stage\.preparation_grants/);
 assert.doesNotMatch(rollback,/DROP FUNCTION gpt02_stage\.prepare_core_task_v1_internal/);
 assert.doesNotMatch(rollback,/DROP OWNED/);
});
