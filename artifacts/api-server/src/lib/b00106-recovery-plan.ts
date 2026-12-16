// A project decision only. This record must never be consumed as a runtime
// approval, native origin receipt, ledger observation or claim authority.
import { createHash } from "node:crypto";

export const ORIGIN = "https://dev-ai-task.cstlogistic.co.id";
const PROJECT = "xssrfshdrtdfupgqwfdw";
export const ACTION = "APPROVE_B00106_DEV_RECOVERY_PLAN_ONLY";
export const BATCH = "cca69bba-0582-474b-aec8-1c478afbf09e";
export const PARENT = "978fd789-c82f-487a-8a6c-ba5039f0bf5c";
export const PLAN = Object.freeze({
  kind: "B00106_RECOVERY_PLAN_V1",
  environment: "CST-DEV",
  action: ACTION,
  successorId: "279452c5-0ba9-4ddc-8666-b4bd6aa58819",
  scopeSha256: "0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae",
  decision: "HOLD", grantsExecution: false, grantsAck: false
});
const policy = "d97db1369a29222ab28c1adbf9ffcdbece9589bb128992e93ab176579b52a1ae";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const stopped = [
  "AI_TASK_DEV_B00106_WORKER_EXECUTE", "AI_TASK_DEV_B00106_EXECUTE",
  "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED", "B00106_SUCCESSOR_COORDINATOR_ENABLED",
  "B00106_SUCCESSOR_RECEIVER_EXECUTE", "AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED",
];
const admin = ["B00106_EXPIRED_INITIAL_ADMIN_ENABLED","B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED",
  "B00106_ARCHIVAL_ADMIN_ENABLED","B00106_ARCHIVAL_ADMIN_APPLY_ENABLED"];
export function planConfigured(env: NodeJS.ProcessEnv): boolean {
  if (env.B00106_RECOVERY_PLAN_ENABLED !== "true" || env.NODE_ENV !== "development" ||
      env.APP_ENV !== "development" || env.PUBLIC_APP_BASE_URL !== ORIGIN ||
      env.SUPABASE_URL_DEV?.replace(/\/$/,"") !== "https://" + PROJECT + ".supabase.co" ||
      env.NODE_TEST_CONTEXT !== undefined || env.CI !== undefined ||
      stopped.some(k => env[k] !== "false") ||
      admin.some(k => env[k] !== undefined && env[k] !== "false") ||
      env.DB_SSL === "false") return false;
  // Check the actual Drizzle target, never log or copy connection values.
  try {
    const u = new URL(env.SUPABASE_DATABASE_URL_DEV ?? "");
    const direct = u.hostname === "db." + PROJECT + ".supabase.co";
    const pool = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(u.hostname) &&
      decodeURIComponent(u.username).endsWith("." + PROJECT);
    return (u.protocol === "postgres:" || u.protocol === "postgresql:") &&
      (direct || pool) && u.pathname === "/postgres" && (!u.port || u.port === "5432") &&
      !u.hash && [...u.searchParams].every(([k,v]) => k === "sslmode" && ["require","verify-ca","verify-full"].includes(v));
  } catch { return false; }
}

export type PlanUser = {id: string | number; companyId: string | null; role: string};
export function planFor(user: PlanUser) {
  if (user?.role !== "super_admin" || (user.companyId !== "default" && user.companyId !== null) ||
      !["number","string"].includes(typeof user.id) || !String(user.id).trim()) throw Error("OWNER_REQUIRED");
  const ownerBinding = digest(JSON.stringify([PLAN.environment, String(user.id), user.companyId]));
  const requestId = digest(JSON.stringify([PLAN, BATCH, PARENT, policy, ownerBinding]));
  // This is a fingerprint for deduplication, never a secret or bearer token.
  const after = JSON.stringify({ ...PLAN, requestId, ownerBinding, policy, batchId: BATCH,
    jobKey:"B001-06", grantsClaim:false, grantsResult:false, grantsLedgerWrite:false,
    nativeOriginAuthenticated:false, liveApplyAuthorized:false });
  return {requestId,after};
}

type ApprovalInput = {action:string;requestId:string;googleAccessToken:string};
export function validPlanInput(body: unknown, requestId: string, header?: string): body is ApprovalInput {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).sort().join() !== "action,googleAccessToken,requestId") return false;
  const input = body as ApprovalInput;
  return header === requestId && input.requestId === requestId && input.action === ACTION &&
    typeof input.googleAccessToken === "string" && input.googleAccessToken.length >= 20 &&
    input.googleAccessToken.length <= 8192;
}

export type PlanRow = {id:number; after:string|null; createdAt:Date};
export function readPlan(rows:PlanRow[], expected:string):PlanRow|null {
  if (rows.length === 0) return null;
  if (rows.length !== 1 || rows[0].after !== expected || !Number.isSafeInteger(rows[0].id) ||
      rows[0].id < 1 || !Number.isFinite(rows[0].createdAt.getTime())) throw Error("AMBIGUOUS_PLAN");
  return rows[0];
}

export async function recordPlanOnce(expected:string, ports:{
  commitOnce: (expected:string) => Promise<PlanRow>;
  readCommitted: () => Promise<PlanRow[]>;
}) {
  // A failed COMMIT response or readback is unresolved. Never retry POST here.
  const row = await ports.commitOnce(expected);
  const confirmed = readPlan(await ports.readCommitted(), expected);
  if (!confirmed || row.id !== confirmed.id || row.after !== expected ||
      row.createdAt.getTime() !== confirmed.createdAt.getTime()) throw Error("READBACK_REQUIRED");
  return confirmed.createdAt.toISOString();
}
