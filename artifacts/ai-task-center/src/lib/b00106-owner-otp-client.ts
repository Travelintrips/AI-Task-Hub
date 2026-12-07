// B001-06: reuse the EXISTING DEV Google login and Owner OTP backend.
// The provider access token and issued ticket live only in this JS module's
// memory (never URL, storage, analytics, logs, or React props). Closing/reloading
// the page discards them. No release, claim, worker or ACK function exists here.
import {
  B00106_OTP_ACTION, b00106MemoryGoogleProofUntil,
  assertB00106OwnerCsrf, assertB00106OtpIssued, assertB00106OtpConfirmed,
} from "./b00106-owner-otp-flow.ts";

const ROOT = "/api/auth/gpt02";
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
  // Clear the sole in-memory provider token even if the user never presses a button.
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

async function postJson(path: string, body: unknown, proof: LiveProof,
  fetcher: typeof fetch): Promise<unknown> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + proof.appToken,
    "Accept": "application/json",
  };
  if (proof.csrf) headers["x-b00106-owner-csrf"] = proof.csrf;
  const response = await fetcher(ROOT + path, {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    // No OTP, token or raw HTTP body is ever included in the error message.
    throw new Error(response.status === 404 || response.status === 503
      ? "OTP B001-06 belum aktif atau bukti review DEV belum tersedia."
      : response.status === 401 || response.status === 403
        ? "Sesi Google/Owner, review, atau kode OTP ditolak. Ulangi verifikasi Google untuk percobaan baru."
        : response.status === 429
          ? "Batas percobaan OTP tercapai. Jangan mengulang permintaan."
          : "Layanan OTP B001-06 belum berhasil (HTTP " + response.status + ").");
  }
  return data;
}

function activeProof(appToken: string, nowMs: number, minRemainingMs = 0): LiveProof {
  if (!live || live.appToken !== appToken ||
      nowMs >= live.proofUntilMs - minRemainingMs) {
    clearB00106OwnerOtpMemory();
    throw new Error("Bukti Google sementara telah berakhir. Login ulang dengan Google.");
  }
  return live;
}

export async function issueB00106OwnerOtpFromFreshGoogle({
  appToken, fetcher = fetch, nowMs = Date.now(),
}: { appToken: string; fetcher?: typeof fetch; nowMs?: number }): Promise<number> {
  if (inFlight) throw new Error("Permintaan OTP sebelumnya belum selesai.");
  const proof = activeProof(appToken, nowMs, 100000);
  if (proof.ticket) throw new Error("OTP sudah diminta. Masukkan kode yang diterima.");
  inFlight = true;
  try {
    const preflight = await postJson("/operator-identity-preflight", {
      accessToken: proof.googleToken,
    }, proof, fetcher);
    const csrf = assertB00106OwnerCsrf(preflight);
    proof.csrf = csrf;
    const issued = await postJson("/b00106-owner-otp/issue", {
      csrf, googleAccessToken: proof.googleToken, consent: B00106_OTP_ACTION,
    }, proof, fetcher);
    const checked = assertB00106OtpIssued(issued);
    proof.ticket = checked.ticket;
    proof.ticketExpiresAtMs = checked.expiresAt;
    return checked.expiresAt;
  } catch (error) {
    // After a network error, an OTP might already have been issued. Do not
    // auto-retry the same request or expose a stale ticket.
    clearB00106OwnerOtpMemory();
    throw error;
  } finally { inFlight = false; }
}

export async function confirmB00106OwnerOtpFromFreshGoogle({
  appToken, otp, fetcher = fetch, nowMs = Date.now(),
}: {
  appToken: string; otp: string; fetcher?: typeof fetch; nowMs?: number;
}): Promise<void> {
  if (inFlight) throw new Error("Konfirmasi sebelumnya belum selesai.");
  const proof = activeProof(appToken, nowMs);
  if (!proof.ticket || !proof.csrf || !proof.ticketExpiresAtMs ||
      nowMs >= proof.ticketExpiresAtMs ||
      typeof otp !== "string" || !/^[0-9]{8}$/.test(otp))
    throw new Error("Masukkan delapan digit OTP yang masih berlaku.");
  inFlight = true;
  try {
    const response = await postJson("/b00106-owner-otp/confirm", {
      csrf: proof.csrf, googleAccessToken: proof.googleToken,
      consent: B00106_OTP_ACTION, ticket: proof.ticket, otp,
    }, proof, fetcher);
    assertB00106OtpConfirmed(response);
  } finally {
    // Correct, wrong, timed out, or unknown outcome: no second consumption
    // attempt with the same ticket. OTP is a one-shot proof, not release.
    clearB00106OwnerOtpMemory();
  }
}
