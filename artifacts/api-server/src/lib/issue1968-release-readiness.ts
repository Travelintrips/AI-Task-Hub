/**
 * Issue #1968 — security contract for READ-ONLY Owner review in CST-DEV.
 * No approval, OTP issuance, signature, release or dispatch is implemented here.
 * This is a source-only candidate, disabled by default, for independent review.
 */
import type { AuthUser } from "../middleware/auth";

export const ISSUE_1968_RELEASE = Object.freeze({
  issue: 1968,
  environment: "CST-DEV",
  baselineSha: "387c802f8b2d6e92d6653b88ccb72496fec16510",
  candidateSha: "bd179706aa2ee578f01d630145249db7e4c28549",
  archiveSha256: "640ea0e7e1af6ca1ff10cd63c77ec3b1235c16521c439e14ba311ae60860673c",
  scope: "OPENAI_DEFAULT_OFF_7_FILE_BASELINE_ONLY",
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_GOOGLE_AGE_MS = 10 * 60_000;

/** The app JWT alone is NOT enough; it must carry a recent server-verified
 * Supabase Google OAuth assertion from the existing /auth/google flow, mapped
 * to a narrowly configured, immutable, server-owned subject allowlist.
 * Never grant release authorization from this predicate.
 */
export function canReadIssue1968Release(
  user: AuthUser | undefined,
  env: NodeJS.ProcessEnv,
  nowMs: number = Date.now(),
): boolean {
  if (env.APP_ENV !== "development" ||
      env.CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED !== "true" ||
      typeof env.SESSION_SECRET !== "string" ||
      env.SESSION_SECRET.length < 32 ||
      env.SESSION_SECRET === "fallback-secret-change-in-production") return false;

  if (user?.role !== "super_admin" ||
      user.authSource !== "supabase_google_identity") return false;
  const subject = user.authSupabaseId?.trim().toLowerCase();
  if (!subject || !UUID.test(subject)) return false;
  const verifiedAt = user.authVerifiedAt;
  if (typeof verifiedAt !== "number" || !Number.isSafeInteger(verifiedAt) ||
      verifiedAt < nowMs - MAX_GOOGLE_AGE_MS || verifiedAt > nowMs + 30_000) return false;

  const raw = env.CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS;
  if (typeof raw !== "string" || raw.length > 512 || !raw.trim()) return false;
  const ids = raw.split(",").map(s => s.trim().toLowerCase());
  if (ids.length === 0 || ids.length > 4 ||
      ids.some(id => !UUID.test(id)) || new Set(ids).size !== ids.length) return false;
  return ids.includes(subject);
}

export function issue1968ReadOnlyPacket() {
  return {
    kind: "CST_DEV_ISSUE1968_OWNER_READINESS_READONLY_V1",
    ...ISSUE_1968_RELEASE,
    readOnly: true as const,
    ownerDecisionRecorded: false as const,
    ownerOtpIssued: false as const,
    signatureVerified: false as const,
    independentReleaseReviewVerified: false as const,
    releaseAuthorized: false as const,
    workerDispatchAuthorized: false as const,
    canApprove: false as const,
    releaseDecision: "NO_GO" as const,
    reason: "OWNER_RELEASE_APPROVAL_CHANNEL_NOT_ACTIVATED",
  };
}
