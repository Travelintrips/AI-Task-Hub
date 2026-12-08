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

export function assertB00106OtpStatus(input: unknown): { configured: boolean } {
  const v = input as Record<string, unknown> | null;
  if (!v || Array.isArray(v) ||
      v.kind !== "B00106_DEV_OWNER_OTP_HTTP_STATUS_V1" ||
      typeof v.configured !== "boolean" ||
      v.requiresFreshGoogleLogin !== true ||
      v.ownerApprovalRecorded !== false ||
      v.grantsClaim !== false || v.grantsAck !== false ||
      v.releaseDecision !== "NO_GO")
    throw new Error("B00106_OWNER_OTP_STATUS_INVALID");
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
      v.expiresAt - nowMs > 90000 ||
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
