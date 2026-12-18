import { createHash, timingSafeEqual } from "node:crypto";

export const bridgeSources = ["AI_CORE", "CHATGPT", "OPENCLAW", "WHATSAPP", "WORKER"] as const;
export const sessionStates = ["IDLE", "RUNNING", "SUSPECTED_STALL", "DISCONNECTED", "AUTH_REQUIRED"] as const;
export const terminalStates = ["COMPLETED", "FAILED"] as const;

export function requiredString(value: unknown, limit = 128): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned.length > 0 && cleaned.length <= limit ? cleaned : null;
}

export function inList<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.some((item) => item === value);
}

export type AiCoreSourceReconciliationPlan = {
  sourceStatus: "COMPLETED" | "FAILED" | "REVIEW_REQUIRED";
  eventKind: "RESULT_RECORDED" | "WORKER_FAILED" | "SOURCE_PROGRESS";
  ledgerStatus: "WAITING_FOR_ACK" | "FAILED" | "REVIEW_REQUIRED";
  requiresAck: boolean;
};

/** Map a canonical AI Core source status to a passive ledger transition. */
export function aiCoreSourceReconciliationPlan(
  status: unknown,
): AiCoreSourceReconciliationPlan | null {
  if (status === "COMPLETED") {
    return {
      sourceStatus: status,
      eventKind: "RESULT_RECORDED",
      ledgerStatus: "WAITING_FOR_ACK",
      requiresAck: true,
    };
  }
  if (status === "FAILED") {
    return {
      sourceStatus: status,
      eventKind: "WORKER_FAILED",
      ledgerStatus: "FAILED",
      requiresAck: false,
    };
  }
  if (status === "REVIEW_REQUIRED") {
    return {
      sourceStatus: status,
      eventKind: "SOURCE_PROGRESS",
      ledgerStatus: "REVIEW_REQUIRED",
      requiresAck: false,
    };
  }
  return null;
}

const activeAiCoreSourceStatuses = [
  "CLAIMED", "RUNNING", "ANALYZING", "CODING", "TESTING", "COMMITTING", "PR_CREATED",
] as const;

/** Preserve source-owned review state without granting AI Task execution authority. */
export function projectAiCoreObservedStatus(
  claimedStatus: string,
  currentStatus: string,
): string {
  if (inList(claimedStatus, activeAiCoreSourceStatuses)) return "RUNNING";
  if (claimedStatus === "REVIEW_REQUIRED") return "REVIEW_REQUIRED";
  return currentStatus;
}

export function safeUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isTerminal(status: unknown): boolean {
  return inList(status, terminalStates);
}

// Constant-time equality even when lengths differ. Compare digests, not raw secrets.
export function matchServiceSecret(expected: string | undefined, candidate: string | undefined): boolean {
  if (!expected || expected.length < 32 || !candidate) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(candidate).digest();
  return timingSafeEqual(a, b);
}

export function validLeaseSeconds(input: unknown): number | null {
  const value = input === undefined ? 180 : input;
  return typeof value === "number" && Number.isInteger(value) && value >= 30 && value <= 900
    ? value : null;
}

// Reserved for the reviewed B001-06 successor lifecycle; no generic write
// endpoint may create or operate on this namespace. The canonical legacy
// identifier continues through its existing dedicated guards.
const b00106CanonicalExternalId = "batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06";
export function isReservedB00106SuccessorIdentifier(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "b00106-successor" || normalized.startsWith("b00106-successor:") ||
    normalized === "b00106-successor-replacement-v1" || normalized.startsWith("b00106-successor-replacement-v1:") ||
    normalized === "6e65c1b6-1881-4d1d-9804-ad9a188bfe0a" ||
    (normalized.startsWith("batch:") && normalized.endsWith(":job:b001-06") &&
      value !== b00106CanonicalExternalId);
}
export function isReservedB00106SuccessorBridge(row: {external_id?: unknown; idempotency_key?: unknown} | null | undefined): boolean {
  return !!row && (isReservedB00106SuccessorIdentifier(row.external_id) ||
    isReservedB00106SuccessorIdentifier(row.idempotency_key));
}
// Fixed trusted columns only; used inside the same SQL statement that changes
// a lease, not solely in a separate, potentially stale identity lookup.
export function b00106SuccessorGenericWriteDeniedSql(alias: "" | "b" = ""): string {
  if (alias !== "" && alias !== "b") throw Error("B00106_SUCCESSOR_SQL_ALIAS_INVALID");
  const prefix = alias ? alias + "." : "";
  return ["external_id", "idempotency_key"].map(name => {
    const column = prefix + name;
    const norm = "lower(regexp_replace(" + column + ", '^[[:space:]]+|[[:space:]]+$', '', 'g'))";
    return "(" + norm + " = 'b00106-successor' OR " + norm + " LIKE 'b00106-successor:%' OR " +
      norm + " = 'b00106-successor-replacement-v1' OR " + norm + " LIKE 'b00106-successor-replacement-v1:%' OR " +
      norm + " = '6e65c1b6-1881-4d1d-9804-ad9a188bfe0a' OR (" + norm + " LIKE 'batch:%:job:b001-06' AND " + column + " <> '" + b00106CanonicalExternalId + "'))";
  }).join(" OR ");
}

