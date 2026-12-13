// B001-06 CST-DEV: single-use Google step-up intent, with NO OAuth tokens in storage.
// This is presentation/response validation only. Server still owns Google, CSRF,
// OTP HMAC, PostgreSQL, review, Owner consent and all release decisions.
export const B00106_OTP_DEV_HOST = "dev-ai-task.cstlogistic.co.id";
export const B00106_OTP_STEPUP_INTENT_KEY = "cst_dev_b00106_owner_otp_stepup_v1";
export const B00106_OTP_PAGE = "/gpt02/b00106-owner-otp";
export const B00106_OTP_ACTION = "APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1";
const LOGIN_INTENT_MAX_MS = 10 * 60 * 1000;
const GOOGLE_TOKEN_MEMORY_MAX_MS = 5 * 60 * 1000;

export interface B00106Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function stageB00106OtpStepup({
  host, storage, nowMs = Date.now(),
}: { host: string; storage: B00106Storage; nowMs?: number }): void {
  if (host !== B00106_OTP_DEV_HOST || !Number.isSafeInteger(nowMs) || nowMs <= 0)
    throw new Error("B00106_DEV_GOOGLE_STEPUP_NOT_ALLOWED");
  // Only a non-secret intent timestamp is stored. The existing Google OAuth
  // callback is still strictly responsible for authenticating the provider.
  storage.setItem(B00106_OTP_STEPUP_INTENT_KEY, String(nowMs));
}

export function consumeB00106OtpStepup({
  host, storage, nowMs = Date.now(),
}: { host: string; storage: B00106Storage; nowMs?: number }): boolean {
  const saved = storage.getItem(B00106_OTP_STEPUP_INTENT_KEY);
  storage.removeItem(B00106_OTP_STEPUP_INTENT_KEY);
  if (host !== B00106_OTP_DEV_HOST || !saved || !/^[0-9]{13}$/.test(saved) ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0) return false;
  const t = Number(saved);
  return nowMs >= t && nowMs - t <= LOGIN_INTENT_MAX_MS;
}

export function b00106MemoryGoogleProofUntil(nowMs = Date.now()): number {
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0) throw new Error("B00106_CLOCK_REQUIRED");
  return nowMs + GOOGLE_TOKEN_MEMORY_MAX_MS;
}

export type B00106PriorConsentStatus = "RECORDED_SAME_REVIEW" | "RECORDED_DIFFERENT_REVIEW" |
  "RECORDED_DIFFERENT_SOURCE" | "RECORDED_REVIEW_UNVERIFIED";
export function assertB00106OtpStatus(input: unknown): {
  configured: boolean; priorConsentStatus?: B00106PriorConsentStatus; priorConsentConfirmedAt?: string;
} {
  const v = input as Record<string, unknown> | null;
  if (!v || Array.isArray(v) ||
      v.kind !== "B00106_DEV_OWNER_OTP_HTTP_STATUS_V1" ||
      typeof v.configured !== "boolean" ||
      v.requiresFreshGoogleLogin !== true ||
      v.ownerApprovalRecorded !== false ||
      v.grantsClaim !== false || v.grantsAck !== false ||
      v.releaseDecision !== "NO_GO")
    throw new Error("B00106_OWNER_OTP_STATUS_INVALID");
  if (v.priorConsentStatus !== undefined || v.priorConsentConfirmedAt !== undefined) {
    if (v.configured !== false || typeof v.priorConsentStatus !== "string" ||
        !["RECORDED_SAME_REVIEW", "RECORDED_DIFFERENT_REVIEW", "RECORDED_DIFFERENT_SOURCE",
          "RECORDED_REVIEW_UNVERIFIED"].includes(v.priorConsentStatus) ||
        typeof v.priorConsentConfirmedAt !== "string" ||
        !Number.isFinite(Date.parse(v.priorConsentConfirmedAt)))
      throw new Error("B00106_OWNER_OTP_STATUS_INVALID");
    return { configured: false, priorConsentStatus: v.priorConsentStatus as B00106PriorConsentStatus,
      priorConsentConfirmedAt: v.priorConsentConfirmedAt };
  }
  return { configured: v.configured };
}

export function assertB00106OwnerCsrf(input: unknown): string {
  const v = input as Record<string, unknown> | null;
  const cs = (v?.b00106SingleOwner as Record<string, unknown> | null | undefined)?.httpCsrfChallenge;
  if (v?.identityMatched !== true || v.environment !== "DEV" ||
      (v.b00106SingleOwner as Record<string, unknown> | null | undefined)?.providerAndActiveOwnerMatched !== true ||
      typeof cs !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(cs))
    throw new Error("B00106_FRESH_OWNER_OR_CSRF_NOT_READY");
  return cs;
}

export function assertB00106OtpIssued(input: unknown, nowMs = Date.now()): {
  ticket: string; expiresAt: number;
} {
  const v = input as Record<string, unknown> | null;
  if (!v || Array.isArray(v) ||
      v.kind !== "B00106_SINGLE_OWNER_OTP_ISSUED" ||
      typeof v.ticket !== "string" ||
      !/^b00106-one-owner-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(v.ticket) ||
      v.ticket.length > 4096 || typeof v.expiresAt !== "number" ||
      !Number.isSafeInteger(nowMs) ||
      !Number.isSafeInteger(v.expiresAt) || v.expiresAt <= nowMs ||
      v.expiresAt - nowMs > 5 * 60 * 1000 + 60000 ||
      v.ownerApprovalRecorded !== false || v.grantsClaim !== false ||
      v.grantsAck !== false || v.releaseDecision !== "NO_GO_OWNER_OTP_SOURCE_ONLY")
    throw new Error("B00106_OWNER_OTP_ISSUE_RESPONSE_INVALID");
  return { ticket: v.ticket, expiresAt: v.expiresAt };
}

export function assertB00106OtpConfirmed(input: unknown): {
  ownerApprovalRecorded: boolean;
  consentEvidenceStored: boolean;
} {
  const v = input as Record<string, unknown> | null;
  const sourceOnly = v?.ownerApprovalRecorded === false &&
    v?.consentEvidenceStored === false &&
    v?.releaseDecision === "NO_GO_INDEPENDENT_APPROVAL_EVENT_NOT_RECORDED";
  const durableConsent = v?.ownerApprovalRecorded === true &&
    v?.consentEvidenceStored === true &&
    v?.releaseDecision === "NO_GO_RELEASE_SEPARATELY_AUTHORIZED";
  if (!v || Array.isArray(v) ||
      v.kind !== "B00106_SINGLE_OWNER_OTP_SOURCE_PRECHECK" ||
      v.otpPortReportedConsumed !== true ||
      v.otpIndependentlyDbVerified !== true ||
      v.approvalEvidenceStored !== true ||
      v.grantsClaim !== false || v.grantsAck !== false ||
      (!sourceOnly && !durableConsent))
    throw new Error("B00106_OWNER_OTP_CONFIRM_RESPONSE_INVALID");
  // Only a genuine backend-confirmed durable consent may be shown as
  // Owner approval. Successful OTP alone never grants that status.
  return { ownerApprovalRecorded: durableConsent,
    consentEvidenceStored: durableConsent };
}


// Separate identity-only OTP contract; never accepts command approval artifacts.
export const B00106_IDENTITY_OTP_PURPOSE = "VERIFY_OWNER_IDENTITY_B00106_DEV_V1";

function identityOnlyNoGrant(v: Record<string, unknown>): boolean {
  return v.ownerApprovalRecorded === false &&
    v.consentEvidenceStored === false && v.grantsClaim === false &&
    v.grantsWorker === false && v.grantsAck === false &&
    v.releaseDecision === "NO_GO";
}
export function assertB00106IdentityOtpStatus(input: unknown): {
  configured: boolean; csrf: string | null;
} {
  const v = input as Record<string, unknown> | null;
  if (!v || Array.isArray(v) ||
    v.kind !== "B00106_DEV_IDENTITY_OTP_STATUS_V1" ||
    typeof v.configured !== "boolean" || v.identityOnly !== true ||
    v.requiresFreshGoogleLogin !== true || !identityOnlyNoGrant(v) ||
    (v.configured
      ? (typeof v.csrf !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(v.csrf))
      : v.csrf !== null))
    throw new Error("B00106_IDENTITY_OTP_STATUS_INVALID");
  return { configured: v.configured, csrf: v.csrf as string | null };
}
export function assertB00106IdentityOtpIssued(input: unknown, nowMs = Date.now()): {
  ticket: string; expiresAt: number;
} {
  const v = input as Record<string, unknown> | null;
  const ttlMs = 240000;
  const maxServerClockLeadMs = 60000;
  if (!Number.isSafeInteger(nowMs) || nowMs <= 0)
    throw new Error("B00106_IDENTITY_OTP_ISSUE_RESPONSE_INVALID");
  if (!v || Array.isArray(v) ||
    v.kind !== "B00106_DEV_IDENTITY_OTP_ISSUED" ||
    v.identityOnly !== true || !identityOnlyNoGrant(v) ||
    typeof v.ticket !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(v.ticket) ||
    !Number.isSafeInteger(v.expiresAt) ||
    (v.expiresAt as number) <= nowMs ||
    (v.expiresAt as number) - nowMs > ttlMs + maxServerClockLeadMs)
    throw new Error("B00106_IDENTITY_OTP_ISSUE_RESPONSE_INVALID");
  // The API server controls the real TTL. A modest clock skew can make the
  // absolute expiry appear longer than four minutes on the browser; never
  // allow the UI to treat a ticket as valid beyond a local four-minute cap.
  return { ticket: v.ticket as string,
    expiresAt: Math.min(v.expiresAt as number, nowMs + ttlMs) };
}
export function assertB00106IdentityOtpConfirmed(input: unknown): void {
  const v = input as Record<string, unknown> | null;
  if (!v || Array.isArray(v) ||
    v.kind !== "B00106_DEV_OWNER_IDENTITY_VERIFIED" ||
    v.identityOnly !== true || v.identityVerified !== true ||
    v.approvalEvidenceStored !== false || !identityOnlyNoGrant(v))
    throw new Error("B00106_IDENTITY_OTP_CONFIRM_RESPONSE_INVALID");
}
