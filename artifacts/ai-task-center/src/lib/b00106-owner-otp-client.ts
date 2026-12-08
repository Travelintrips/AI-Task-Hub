// B001-06: reuse the EXISTING DEV Google login and Orval-generated OTP client.
// Provider access token and ticket live only in JS module memory, never URL,
// storage, analytics, logs or React props. Release/claim/worker/ACK unsupported.
import {
  B00106_OTP_ACTION, b00106MemoryGoogleProofUntil,
  assertB00106OwnerCsrf, assertB00106OtpIssued, assertB00106OtpConfirmed,
} from "./b00106-owner-otp-flow.ts";

// The OpenAPI codegen clients are loaded only when a real request is made.
// Synthetic tests inject a fake transport and never invoke the real provider.
type GeneratedTransport = Pick<typeof import("@workspace/api-client-react"),
  "postB00106OwnerIdentityPreflight" | "issueB00106OwnerOtp" |
  "confirmB00106OwnerOtp">;

type LiveProof = {
  googleToken: string;
  appToken: string;
  ownerEmail: string;
  proofUntilMs: number;
  ticket?: string;
  ticketExpiresAtMs?: number;
  csrf?: string;
};
let live: LiveProof | null = null;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight = false;

export function clearB00106OwnerOtpMemory(): void {
  live = null;
  inFlight = false;
  if (clearTimer !== null) clearTimeout(clearTimer);
  clearTimer = null;
}

export function bindB00106FreshGoogleMemory({
  providerToken, signedAppToken, ownerEmail, ownerRole, nowMs = Date.now(),
}: {
  providerToken: string; signedAppToken: string; ownerEmail: string;
  ownerRole: string; nowMs?: number;
}): boolean {
  clearB00106OwnerOtpMemory();
  if (ownerRole !== "super_admin" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) ||
      ownerEmail !== ownerEmail.trim().toLowerCase() ||
      typeof providerToken !== "string" || providerToken.length < 20 ||
      providerToken.length > 8192 ||
      typeof signedAppToken !== "string" || signedAppToken.length < 48 ||
      !Number.isSafeInteger(nowMs) || nowMs <= 0) return false;
  const proofUntilMs = b00106MemoryGoogleProofUntil(nowMs);
  live = { googleToken: providerToken, appToken: signedAppToken,
    ownerEmail, proofUntilMs };
  clearTimer = setTimeout(clearB00106OwnerOtpMemory,
    Math.max(0, proofUntilMs - Date.now()));
  return true;
}

export function getB00106OwnerOtpMemoryState(nowMs = Date.now()): {
  phase: "idle" | "google_ready" | "issued";
  expiresAtMs: number | null;
} {
  if (!live) return { phase: "idle", expiresAtMs: null };
  if (nowMs >= live.proofUntilMs ||
      (live.ticketExpiresAtMs !== undefined && nowMs >= live.ticketExpiresAtMs)) {
    clearB00106OwnerOtpMemory();
    return { phase: "idle", expiresAtMs: null };
  }
  if (live.ticket) return { phase: "issued", expiresAtMs: live.ticketExpiresAtMs ?? null };
  return { phase: "google_ready", expiresAtMs: live.proofUntilMs };
}

function activeProof(appToken: string, nowMs: number, minRemainingMs = 0): LiveProof {
  if (!live || live.appToken !== appToken ||
      nowMs >= live.proofUntilMs - minRemainingMs) {
    clearB00106OwnerOtpMemory();
    throw new Error("Bukti Google sementara telah berakhir. Login ulang dengan Google.");
  }
  return live;
}

function requestOptions(proof: LiveProof): RequestInit {
  const headers: Record<string, string> = {
    "Authorization": "Bearer " + proof.appToken,
    "Accept": "application/json",
  };
  if (proof.csrf) headers["x-b00106-owner-csrf"] = proof.csrf;
  return {
    cache: "no-store", credentials: "same-origin",
    headers, signal: AbortSignal.timeout(15000),
  };
}

function sanitizedOtpError(cause: unknown): Error {
  const value = cause as { status?: unknown } | null;
  const status = value && typeof value.status === "number" ? value.status : 0;
  // Never include provider tokens, OTP, raw server body or ticket in a toast.
  return new Error(status === 404 || status === 503
    ? "OTP B001-06 belum aktif atau bukti review DEV belum tersedia."
    : status === 401 || status === 403
      ? "Sesi Google/Owner, review, atau kode OTP ditolak. Ulangi verifikasi Google untuk percobaan baru."
      : status === 429
        ? "Batas percobaan OTP tercapai. Jangan mengulang permintaan."
        : "Layanan OTP B001-06 belum berhasil" +
            (status ? " (HTTP " + status + ")" : "") + ".");
}

async function resolveTransport(injected?: GeneratedTransport):
  Promise<GeneratedTransport> {
  if (injected) return injected;
  const generated = await import("@workspace/api-client-react");
  return {
    postB00106OwnerIdentityPreflight: generated.postB00106OwnerIdentityPreflight,
    issueB00106OwnerOtp: generated.issueB00106OwnerOtp,
    confirmB00106OwnerOtp: generated.confirmB00106OwnerOtp,
  };
}

export async function issueB00106OwnerOtpFromFreshGoogle({
  appToken, transport, nowMs = Date.now(),
}: {
  appToken: string; transport?: GeneratedTransport; nowMs?: number;
}): Promise<number> {
  if (inFlight) throw new Error("Permintaan OTP sebelumnya belum selesai.");
  const proof = activeProof(appToken, nowMs, 100000);
  if (proof.ticket) throw new Error("OTP sudah diminta. Masukkan kode yang diterima.");
  inFlight = true;
  try {
    const ops = await resolveTransport(transport);
    const preflight = await ops.postB00106OwnerIdentityPreflight({
      accessToken: proof.googleToken,
    }, requestOptions(proof));
    proof.csrf = assertB00106OwnerCsrf(preflight);
    const issued = await ops.issueB00106OwnerOtp({
      csrf: proof.csrf, googleAccessToken: proof.googleToken,
      consent: B00106_OTP_ACTION,
    }, requestOptions(proof));
    const checked = assertB00106OtpIssued(issued);
    proof.ticket = checked.ticket;
    proof.ticketExpiresAtMs = checked.expiresAt;
    return checked.expiresAt;
  } catch (cause) {
    // The server might have issued the ticket before a network timeout.
    // Discard the entire proof; never retry the same issue automatically.
    clearB00106OwnerOtpMemory();
    throw sanitizedOtpError(cause);
  } finally { inFlight = false; }
}

export async function confirmB00106OwnerOtpFromFreshGoogle({
  appToken, otp, transport, nowMs = Date.now(),
}: {
  appToken: string; otp: string; transport?: GeneratedTransport;
  nowMs?: number;
}): Promise<boolean> {
  if (inFlight) throw new Error("Konfirmasi sebelumnya belum selesai.");
  const proof = activeProof(appToken, nowMs);
  if (!proof.ticket || !proof.csrf || !proof.ticketExpiresAtMs ||
      nowMs >= proof.ticketExpiresAtMs ||
      typeof otp !== "string" || !/^[0-9]{8}$/.test(otp))
    throw new Error("Masukkan delapan digit OTP yang masih berlaku.");
  inFlight = true;
  try {
    const ops = await resolveTransport(transport);
    const confirmed = await ops.confirmB00106OwnerOtp({
      csrf: proof.csrf, googleAccessToken: proof.googleToken,
      consent: B00106_OTP_ACTION, ticket: proof.ticket, otp,
    }, requestOptions(proof));
    return assertB00106OtpConfirmed(confirmed).ownerApprovalRecorded;
  } catch (cause) {
    throw sanitizedOtpError(cause);
  } finally {
    // Correct, wrong, timed-out, or unknown outcome: no second consumption.
    clearB00106OwnerOtpMemory();
  }
}
