import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20261225132118_task200_hosted_cst_dev_runtime.sql", "utf8");
const rollback = fs.readFileSync("deploy/hostinger/task200-cst-dev-hosted-rollback.sql.candidate", "utf8");

test("hosted migration has bounded transaction and exact CST-DEV task admission", () => {
  assert.match(migration, /current_database\(\)<>'postgres'/);
  assert.match(migration, /current_user<>'postgres'/);
  assert.match(migration, /server_version_num/);
  assert.match(migration, /lock_timeout = '5s'/);
  assert.match(migration, /statement_timeout = '60s'/);
  assert.match(migration, /TASK200_HOSTED_PERSISTED_FACTS_NOT_ELIGIBLE/);
  assert.match(migration, /existingExecutionCount/);
  assert.match(migration, /TASK200_HOSTED_FUNCTION_POSTFLIGHT_FAILED/);
});

test("hosted migration creates only NOLOGIN roles and forces RLS on new ledgers", () => {
  assert.equal((migration.match(/CREATE ROLE /g) || []).length, 6);
  assert.equal((migration.match(/NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 0/g) || []).length, 6);
  assert.match(migration, /ALTER TABLE gpt02_stage\.preparation_grants FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /ALTER TABLE gpt02_stage\.prepare_owner_decisions FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /dispatch_permitted IS DISTINCT FROM false/);
  assert.match(migration, /REVOKE gpt02_core_prep_owner FROM postgres/);
});

test("hosted rollback refuses evidence, live sessions and non-closed roles", () => {
  assert.match(rollback, /TASK200_ROLLBACK_EVIDENCE_OR_SESSION_PRESENT/);
  assert.match(rollback, /pg_stat_activity/);
  assert.match(rollback, /rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls/);
  assert.match(rollback, /TASK200_ROLLBACK_ROLE_NOT_CLOSED/);
  assert.match(rollback, /TASK200_ROLLBACK_EVIDENCE_OR_SESSION_PRESENT/);
});
