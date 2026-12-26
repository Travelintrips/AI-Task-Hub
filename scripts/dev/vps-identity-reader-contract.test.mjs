import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getVpsIdentityReaderConfig,
  normalizedVpsIdentityScope,
  readActiveVpsSuperAdmin,
} from "../../artifacts/api-server/src/lib/vps-storage-readonly-db.ts";

const project = "xssrfshdrtdfupgqwfdw";
const validEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  AI_TASK_DEV_EXPECTED_PROJECT_ID: project,
  VPS_STORAGE_INVENTORY_READONLY_ENABLED: "true",
  VPS_STORAGE_IDENTITY_READER_URL_DEV: "postgresql://ai_task_vps_identity_reader_dev." +
    project + ":SYNTHETIC_NEVER_USE_THIS_LONG_PASSWORD@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
  VPS_STORAGE_IDENTITY_READER_CA_FILE: "/etc/ai-task/dev-reader-ca.pem",
};

test("dedicated DEV role, exact project, session pooler and CA required", () => {
  const cfg = getVpsIdentityReaderConfig(validEnv);
  assert.ok(cfg);
  assert.equal(cfg.caFile, validEnv.VPS_STORAGE_IDENTITY_READER_CA_FILE);
  assert.ok(cfg.connectionString.startsWith("postgresql://ai_task_vps_identity_reader_dev."));
  for (const patch of [
    { NODE_ENV: "production" },
    { APP_ENV: "production" },
    { VPS_STORAGE_INVENTORY_READONLY_ENABLED: "false" },
    { AI_TASK_DEV_EXPECTED_PROJECT_ID: "nzdweipzckfszczzqtuw" },
    { VPS_STORAGE_IDENTITY_READER_URL_DEV: undefined },
    { VPS_STORAGE_IDENTITY_READER_URL_DEV: "postgresql://postgres." +
      project + ":SYNTHETIC_NEVER_USE_THIS_LONG_PASSWORD@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres" },
    { VPS_STORAGE_IDENTITY_READER_URL_DEV: validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV.replace(":5432/", ":6543/") },
    { VPS_STORAGE_IDENTITY_READER_URL_DEV: validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV.replace(project, "nzdweipzckfszczzqtuw") },
    { VPS_STORAGE_IDENTITY_READER_URL_DEV: validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV.replace("pooler.supabase.com","evil.invalid") },
    { VPS_STORAGE_IDENTITY_READER_CA_FILE: "" },
    { VPS_STORAGE_IDENTITY_READER_CA_FILE: "relative.pem" },
  ]) {
    assert.equal(getVpsIdentityReaderConfig({ ...validEnv, ...patch }), null);
  }
});

test("reader requires 24 decoded password characters, not URL escape length", () => {
  const withPassword = (password) => {
    const url = new URL(validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV);
    url.password = password;
    return { ...validEnv, VPS_STORAGE_IDENTITY_READER_URL_DEV: url.href };
  };
  assert.equal(getVpsIdentityReaderConfig(withPassword("A".repeat(23))), null);
  assert.equal(getVpsIdentityReaderConfig(withPassword("%40".repeat(8))), null);
  assert.equal(getVpsIdentityReaderConfig(withPassword("%40".repeat(23))), null);
  assert.equal(getVpsIdentityReaderConfig(withPassword("%ZZ".repeat(8))), null);
  assert.ok(getVpsIdentityReaderConfig(withPassword("A".repeat(24))));
  assert.ok(getVpsIdentityReaderConfig(withPassword("A".repeat(23) + "%40")));
});

test("real CST-DEV TEXT user IDs and INTEGER or null company scope", () => {
  const base = { id:"google_123", companyId:2, email:" Admin@Example.INVALID ", role:"super_admin", name:"Synthetic" };
  assert.deepEqual(normalizedVpsIdentityScope(base), { id:"google_123", email:"admin@example.invalid", company:"2" });
  assert.deepEqual(normalizedVpsIdentityScope({ ...base, companyId: null }), { id:"google_123", email:"admin@example.invalid", company:"@NULL@" });
  for (const patch of [
    { id:"" }, { email:"" }, { companyId:"default" },
    { companyId:"1; DROP TABLE users" }, { email:"nonsense" },
  ]) assert.equal(normalizedVpsIdentityScope({ ...base, ...patch }), null);
});

test("missing isolated reader credentials fail closed without touching DB", async () => {
  const user = { id:"google_123", companyId:null, email:"admin@example.invalid", role:"super_admin", name:"Synthetic" };
  assert.equal(await readActiveVpsSuperAdmin(user, { ...validEnv, VPS_STORAGE_IDENTITY_READER_URL_DEV:undefined }), "unavailable");
  assert.equal(await readActiveVpsSuperAdmin(user, validEnv), "unavailable");
});

test("route forbids shared postgres/BYPASSRLS database fallback", () => {
  const route = readFileSync("artifacts/api-server/src/routes/vps-storage.ts", "utf8");
  const helper = readFileSync("artifacts/api-server/src/lib/vps-storage-readonly-db.ts", "utf8");
  assert.ok(route.includes("await readActiveVpsSuperAdmin(req.user)"));
  assert.ok(!route.includes('from "@workspace/db"'));
  assert.ok(!route.includes("db.select("));
  assert.ok(helper.includes("BEGIN READ ONLY"));
  assert.ok(helper.includes("ROLLBACK"));
  assert.ok(helper.includes("rejectUnauthorized: true"));
  assert.ok(helper.includes("max: 1"));
  assert.ok(!helper.includes("process.env.SUPABASE_DATABASE_URL_DEV"));
  assert.ok(!helper.includes("process.env.SUPABASE_DATABASE_URL"));
  // Permit only a catalog privilege-denial predicate, never selecting the column.
  const withoutPrivilegeCheck = helper.replace(
    "NOT has_column_privilege(current_user, 'public.users', 'password_hash', 'SELECT')", "");
  assert.ok(!withoutPrivilegeCheck.includes("password_hash"));
});

test("manual SQL grants only row-scoped column-level SELECT, never LOGIN or DML", () => {
  const source = readFileSync("scripts/dev/vps-identity-reader-prepare.sql","utf8");
  assert.ok(source.includes("NOLOGIN NOINHERIT NOSUPERUSER"));
  assert.ok(source.includes("NOBYPASSRLS"));
  assert.ok(source.includes("GRANT SELECT (id, email, company_id, role, is_active, status)"));
  assert.ok(!source.includes("GRANT SELECT ON TABLE"));
  assert.ok(source.includes("current_setting('ai_task_vps.identity_id', true)"));
  assert.ok(source.includes("current_setting('ai_task_vps.identity_email', true)"));
  assert.ok(source.includes("current_setting('ai_task_vps.identity_company', true)"));
});

test("permanent file mode requires exactly mounted reader credential and no legacy fallback", () => {
  const root = "/run/cst-dev-vps-storage-credentials";
  const fileEnv = {
    NODE_ENV: "development", APP_ENV: "development",
    VPS_STORAGE_INVENTORY_READONLY_ENABLED: "true",
    VPS_STORAGE_CREDENTIAL_MODE: "files",
    VPS_STORAGE_EXPECTED_PROJECT_ID: project,
    SUPABASE_URL_DEV: "https://" + project + ".supabase.co",
    VPS_STORAGE_IDENTITY_READER_URL_DEV_FILE: root + "/reader.dsn",
    VPS_STORAGE_IDENTITY_READER_CA_FILE: root + "/reader-ca.pem",
  };
  const calls = [];
  const read = path => { calls.push(path); return validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV; };
  assert.ok(getVpsIdentityReaderConfig(fileEnv, read));
  assert.deepEqual(calls, [root + "/reader.dsn"]);
  for (const patch of [
    {VPS_STORAGE_IDENTITY_READER_URL_DEV: validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV},
    {VPS_STORAGE_IDENTITY_READER_URL_DEV_FILE: "/etc/passwd"},
    {VPS_STORAGE_IDENTITY_READER_CA_FILE: "/etc/passwd"},
    {VPS_STORAGE_EXPECTED_PROJECT_ID: "wrong"},
    {SUPABASE_URL_DEV: "https://wrong.invalid"},
    {AI_TASK_DEV_EXPECTED_PROJECT_ID: "wrong"},
    {VPS_STORAGE_CREDENTIAL_MODE: "wrong"},
    {VPS_STORAGE_CREDENTIAL_MODE: undefined, AI_TASK_DEV_EXPECTED_PROJECT_ID: project},
    {NODE_ENV: "production"},
  ]) assert.equal(getVpsIdentityReaderConfig({...fileEnv,...patch}, read), null);
  assert.equal(getVpsIdentityReaderConfig(fileEnv, () => null), null);
  assert.equal(getVpsIdentityReaderConfig(fileEnv, () => validEnv.VPS_STORAGE_IDENTITY_READER_URL_DEV.replace("ai_task_vps_identity_reader_dev.", "postgres.")), null);
  assert.equal(calls.length, 1);
});


test("permanent reader accepts unlimited or unexpired login and rechecks least privilege", () => {
  const helper = readFileSync("artifacts/api-server/src/lib/vps-storage-readonly-db.ts", "utf8");
  const guard = helper.indexOf("const profile = await client.query");
  assert.ok(guard > helper.indexOf('await client.query("BEGIN READ ONLY")'));
  assert.ok(guard < helper.indexOf("SELECT set_config"));
  for (const check of ["NOT rolbypassrls","NOT rolinherit","rolconnlimit = 1",
    "(rolvaliduntil IS NULL OR rolvaliduntil > statement_timestamp())",
    "NOT has_table_privilege","NOT has_column_privilege",
    "row_security_active","NOT EXISTS (SELECT 1 FROM pg_auth_members",
    'profile.rows[0].allowed !== true) return "unavailable"'])
    assert.ok(helper.includes(check), check);
  assert.ok(!helper.includes("isfinite(rolvaliduntil)"));
  assert.ok(!helper.includes("rolvaliduntil <="));
});
