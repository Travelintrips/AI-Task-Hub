import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import pg from "pg";
import type { AuthUser } from "../middleware/auth";
import { readVpsCredential, VPS_DSN_FILE, VPS_CA_FILE } from "./vps-storage-credentials.ts";

const { Pool } = pg;
const EXPECTED_DEV_PROJECT = "xssrfshdrtdfupgqwfdw";
const EXPECTED_POOLER_HOST = "aws-1-ap-southeast-2.pooler.supabase.com";
const READER_ROLE = "ai_task_vps_identity_reader_dev";
const NULL_COMPANY_MARKER = "@NULL@";

export type ReaderConfig = {
  connectionString: string;
  caFile: string;
};

/** Never fall back to the shared application DB or the broad postgres role. */
export function getVpsIdentityReaderConfig(
  env: NodeJS.ProcessEnv = process.env,
  readCredential: (path: string) => string | null = readVpsCredential,
): ReaderConfig | null {
  if (env.NODE_ENV !== "development" || env.APP_ENV !== "development" ||
      env.VPS_STORAGE_INVENTORY_READONLY_ENABLED !== "true") return null;

  const fileMode = env.VPS_STORAGE_CREDENTIAL_MODE === "files";
  if (env.VPS_STORAGE_CREDENTIAL_MODE !== undefined && !fileMode) return null;
  if (fileMode ? (env.VPS_STORAGE_EXPECTED_PROJECT_ID !== EXPECTED_DEV_PROJECT ||
      env.SUPABASE_URL_DEV?.replace(/\/+$/, "") !== "https://" + EXPECTED_DEV_PROJECT + ".supabase.co" ||
      (env.AI_TASK_DEV_EXPECTED_PROJECT_ID !== undefined &&
       env.AI_TASK_DEV_EXPECTED_PROJECT_ID !== EXPECTED_DEV_PROJECT) ||
      env.VPS_STORAGE_IDENTITY_READER_URL_DEV !== undefined ||
      env.VPS_STORAGE_IDENTITY_READER_URL_DEV_FILE !== VPS_DSN_FILE ||
      env.VPS_STORAGE_IDENTITY_READER_CA_FILE !== VPS_CA_FILE)
    : (env.AI_TASK_DEV_EXPECTED_PROJECT_ID !== EXPECTED_DEV_PROJECT ||
      env.VPS_STORAGE_IDENTITY_READER_URL_DEV_FILE !== undefined)) return null;
  const raw = (fileMode ? readCredential(VPS_DSN_FILE) : env.VPS_STORAGE_IDENTITY_READER_URL_DEV)?.trim();
  const caFile = env.VPS_STORAGE_IDENTITY_READER_CA_FILE?.trim();
  if (!raw || !caFile || !isAbsolute(caFile)) return null;
  try {
    const url = new URL(raw);
    // URL.password is percent-encoded; require 24 actual decoded characters.
    if (!["postgres:", "postgresql:"].includes(url.protocol) ||
        url.hostname !== EXPECTED_POOLER_HOST || url.port !== "5432" ||
        url.username !== READER_ROLE + "." + EXPECTED_DEV_PROJECT ||
        Array.from(decodeURIComponent(url.password)).length < 24 ||
        url.pathname !== "/postgres" ||
        url.search !== "" || url.hash !== "") return null;
    return { connectionString: url.toString(), caFile };
  } catch {
    return null;
  }
}

export function normalizedVpsIdentityScope(
  user: AuthUser | undefined,
): { id: string; email: string; company: string } | null {
  if (!user) return null;
  // The CST-DEV users table stores TEXT IDs and INTEGER/NULL company IDs.
  const id = String(user.id ?? "").trim();
  const email = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  const company = user.companyId == null ? NULL_COMPANY_MARKER
    : String(user.companyId).trim();
  if (id.length < 1 || id.length > 128 ||
      email.length < 3 || email.length > 320 || !email.includes("@") ||
      (company !== NULL_COMPANY_MARKER && !/^[0-9]+$/.test(company))) return null;
  return { id, email, company };
}

/**
 * Dedicated single-connection readback. NEVER uses @workspace/db's existing
 * DEV pool (which currently connects as postgres with BYPASSRLS).
 * Missing role/credential/CA -> unavailable, with no legacy fallback.
 */
let readerBusy = false;

export async function readActiveVpsSuperAdmin(
  user: AuthUser | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<"match" | "denied" | "unavailable"> {
  if (readerBusy) return "unavailable";
  readerBusy = true;
  try {
    return await readActiveVpsSuperAdminOnce(user, env);
  } finally {
    readerBusy = false;
  }
}

async function readActiveVpsSuperAdminOnce(
  user: AuthUser | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<"match" | "denied" | "unavailable"> {
  const cfg = getVpsIdentityReaderConfig(env);
  const scope = normalizedVpsIdentityScope(user);
  if (!cfg || !scope) return "unavailable";

  let ca: string;
  try {
    ca = env.VPS_STORAGE_CREDENTIAL_MODE === "files" ? (readVpsCredential(VPS_CA_FILE) ?? "") : readFileSync(cfg.caFile, "utf8");
    if (ca.length > 65536 || !ca.includes("BEGIN CERTIFICATE")) return "unavailable";
  } catch {
    return "unavailable";
  }

  const pool = new Pool({
    connectionString: cfg.connectionString,
    ssl: { ca, rejectUnauthorized: true },
    max: 1,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 1000,
    statement_timeout: 2000,
    query_timeout: 4000,
    application_name: "ai-task-vps-readonly-dev",
    allowExitOnIdle: true,
  });
  let client: pg.PoolClient | null = null;
  try {
    client = await pool.connect();
    await client.query("BEGIN READ ONLY");
    if (env.VPS_STORAGE_CREDENTIAL_MODE === "files") {
      // Permanent credentials must remain least-privilege and finite-lived.
      // Catalog read only; a role with infinite/expired/overlong validity or
      // broad grants must not serve an inventory request, even with valid OAuth.
      const profile = await client.query<{ allowed: boolean }>(
        "SELECT (current_user::text = $1 AND rolcanlogin AND NOT rolsuper " +
        "AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit " +
        "AND rolconnlimit = 1 AND rolvaliduntil IS NOT NULL AND isfinite(rolvaliduntil) " +
        "AND rolvaliduntil > statement_timestamp() " +
        "AND rolvaliduntil <= statement_timestamp() + interval '90 days' " +
        "AND NOT has_table_privilege(current_user, 'public.users', 'SELECT') " +
        "AND NOT has_table_privilege(current_user, 'public.users', 'INSERT,UPDATE,DELETE,TRUNCATE') " +
        "AND NOT has_column_privilege(current_user, 'public.users', 'password_hash', 'SELECT') " +
        "AND row_security_active('public.users') " +
        "AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid) " +
        "AND (SELECT bool_and(has_column_privilege(current_user, 'public.users', c, 'SELECT')) " +
        "FROM unnest(ARRAY['id','email','company_id','role','is_active','status']) AS c)) AS allowed " +
        "FROM pg_roles WHERE rolname = current_user",
        [READER_ROLE],
      );
      if (profile.rows.length !== 1 || profile.rows[0].allowed !== true) return "unavailable";
    }
    await client.query(
      "SELECT set_config('ai_task_vps.identity_id', $1::text, true), " +
      "set_config('ai_task_vps.identity_email', $2::text, true), " +
      "set_config('ai_task_vps.identity_company', $3::text, true)",
      [scope.id, scope.email, scope.company],
    );
    const { rows } = await client.query<{
      id: string; email: string | null; company_id: string | null;
      role: string; is_active: boolean | null; status: string;
    }>(
      "SELECT id, email, company_id::text AS company_id, role, is_active, status " +
      "FROM public.users " +
      "WHERE id = $1::text AND lower(btrim(email)) = $2::text " +
      "AND COALESCE(company_id::text, '@NULL@') = $3::text " +
      "AND role = 'super_admin' AND is_active IS TRUE AND status = 'active' " +
      "LIMIT 1",
      [scope.id, scope.email, scope.company],
    );
    return rows.length === 1 ? "match" : "denied";
  } catch {
    // Never disclose connection strings, usernames, SQL inputs or raw errors.
    return "unavailable";
  } finally {
    if (client) {
      try { await client.query("ROLLBACK"); } catch { /* connection reset */ }
      client.release(true);
    }
    await pool.end().catch(() => {});
  }
}
