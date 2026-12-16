// Approval is limited to the plan. No credentials, OTP tickets or decision
// evidence are kept here. A status read cannot dispatch a write.
import { B00106_OTP_DEV_HOST } from "./b00106-owner-otp-flow.ts";

export const PLAN_API = "/api/auth/gpt02/b00106-recovery-plan";
export const PLAN_ACTION = "APPROVE_B00106_DEV_RECOVERY_PLAN_ONLY";
export const PLAN_VIEW = "recovery-plan";
export const PLAN_PATH = "/gpt02/b00106-owner-otp?action=recovery-plan";
const binding = {
  kind: "B00106_RECOVERY_PLAN_V1",
  environment: "CST-DEV",
  action: PLAN_ACTION,
  successorId: "279452c5-0ba9-4ddc-8666-b4bd6aa58819",
  scopeSha256: "0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae",
  decision: "HOLD",
  grantsExecution: false,
  grantsAck: false,
} as const;

export type PlanStatus = Readonly<{ requestId: string; recordedAt: string | null }>;

export function canViewPlan(origin: string, user?: { role: string; companyId: string | null } | null) {
  return origin === "https://" + B00106_OTP_DEV_HOST && user?.role === "super_admin" &&
    (user.companyId === null || user.companyId === "default");
}

export function isPlanView(search: string, saved: string | null) {
  const actions = new URLSearchParams(search).getAll("action");
  return actions.length === 0 ? saved === PLAN_VIEW : actions.includes(PLAN_VIEW);
}

export function requirePlanOrigin(): void {
  if (typeof window === "undefined" || window.location.origin !== "https://" + B00106_OTP_DEV_HOST)
    throw new Error("CST-DEV required");
  const actions = new URLSearchParams(window.location.search).getAll("action");
  if (actions.length !== 1 || actions[0] !== PLAN_VIEW) throw new Error("Plan action required");
}

export async function parsePlanResponse(response: Response, approvedId?: string): Promise<PlanStatus> {
  if (!response.ok || response.redirected ||
      response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    throw new Error("Plan status unavailable");
  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Plan response invalid");
  const record = data as Record<string, unknown>;
  const { requestId, recordedAt } = record;
  if (Object.keys(record).length !== Object.keys(binding).length + 2 ||
      Object.entries(binding).some(([k, v]) => !Object.hasOwn(record, k) || record[k] !== v) ||
      !Object.hasOwn(record, "requestId") || !Object.hasOwn(record, "recordedAt") ||
      typeof requestId !== "string" || !/^[a-f0-9]{64}$/.test(requestId) ||
      (recordedAt !== null && (typeof recordedAt !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(recordedAt) ||
        !Number.isFinite(Date.parse(recordedAt)) || new Date(recordedAt).toISOString() !== recordedAt)) ||
      (approvedId !== undefined && (approvedId !== requestId || !recordedAt)))
    throw new Error("Plan response mismatch");
  return Object.freeze({ requestId, recordedAt });
}

export async function readPlanStatus(appToken: string, signal?: AbortSignal): Promise<PlanStatus | null> {
  requirePlanOrigin();
  if (!appToken) throw new Error("Session required");
  try {
    const response = await fetch(PLAN_API + "/status", {
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { Authorization: "Bearer " + appToken, Accept: "application/json" },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    if (response.status === 404) return null;
    return await parsePlanResponse(response);
  } catch {
    throw new Error("Status rencana belum dapat diperiksa.");
  }
}
