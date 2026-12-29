// B001-06: reuse the EXISTING DEV Google login and Orval-generated OTP client.
// Provider access token and ticket live only in JS module memory, never URL,
// storage, analytics, logs or React props. Release/claim/worker/ACK unsupported.
import { PLAN_API, PLAN_ACTION, parsePlanResponse, requirePlanOrigin } from "./b00106-recovery-plan.ts";
import {
  B00106_OTP_ACTION, b00106MemoryGoogleProofUntil,
  assertB00106OwnerCsrf, assertB00106OtpIssued, assertB00106OtpConfirmed,
  B00106_IDENTITY_OTP_PURPOSE, assertB00106IdentityOtpStatus,
  assertB00106IdentityOtpIssued, assertB00106IdentityOtpConfirmed,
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
  ticketPurpose?: "identity" | "consent" | "recovery" | "successor";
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

function requestOptions(proof: LiveProof, identityOnly = false): RequestInit {
  const headers: Record<string, string> = {
    "Authorization": "Bearer " + proof.appToken,
    "Accept": "application/json",
  };
  if (proof.csrf) headers[identityOnly ? "x-b00106-identity-csrf" : "x-b00106-owner-csrf"] = proof.csrf;
  return {
    cache: "no-store", credentials: "same-origin",
    headers, signal: AbortSignal.timeout(15000),
  };
}

function sanitizedOtpError(cause: unknown, identityOnly = false): Error {
  const value = cause as { status?: unknown } | null;
  const status = value && typeof value.status === "number" ? value.status : 0;
  // Never include provider tokens, OTP, raw server body or ticket in a toast.
  if (identityOnly) return new Error(status === 404 || status === 503
    ? "OTP identitas DEV belum aktif atau transport email/database tidak tersedia."
    : status === 401 || status === 403
      ? "Identitas Google, sesi Owner atau kode OTP tidak valid. Login Google ulang."
      : status === 429 ? "Batas percobaan OTP tercapai." :
        "Verifikasi identitas OTP belum berhasil.");
  return new Error(status === 404 || status === 503
    ? "OTP B001-06 belum aktif atau bukti review DEV belum tersedia."
    : status === 401 || status === 403
      ? "Sesi Google/Owner, review, atau kode OTP ditolak. Ulangi verifikasi Google untuk percobaan baru."
      : status === 409
        ? "Persetujuan Owner historis sudah tercatat. Periksa status; jangan meminta OTP ulang."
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
    proof.ticketPurpose = "consent";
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
  if (proof.ticketPurpose !== "consent" || !proof.ticket || !proof.csrf || !proof.ticketExpiresAtMs ||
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


// This route is identity-only. Do not call the historical APPROVE_* OTP API.
type IdentityTransport = Pick<typeof import("@workspace/api-client-react"),
  "getB00106OwnerIdentityOtpStatus" | "issueB00106OwnerIdentityOtp" |
  "confirmB00106OwnerIdentityOtp">;
async function identityTransport(injected?: IdentityTransport): Promise<IdentityTransport> {
  if (injected) return injected;
  const generated = await import("@workspace/api-client-react");
  return {
    getB00106OwnerIdentityOtpStatus: generated.getB00106OwnerIdentityOtpStatus,
    issueB00106OwnerIdentityOtp: generated.issueB00106OwnerIdentityOtp,
    confirmB00106OwnerIdentityOtp: generated.confirmB00106OwnerIdentityOtp,
  };
}
export async function issueB00106IdentityOnlyOtpFromFreshGoogle({
  appToken, transport, nowMs = Date.now(), readNow = Date.now,
}: {
  appToken: string; transport?: IdentityTransport; nowMs?: number;
  readNow?: () => number;
}): Promise<number> {
  if (inFlight) throw new Error("Permintaan OTP sedang diproses.");
  const proof = activeProof(appToken, nowMs, 100000);
  if (proof.ticket) throw new Error("Tiket OTP sebelumnya masih berlaku.");
  inFlight = true;
  try {
    const ops = await identityTransport(transport);
    const status = assertB00106IdentityOtpStatus(
      await ops.getB00106OwnerIdentityOtpStatus(requestOptions(proof, true)));
    if (!status.configured || !status.csrf)
      throw new Error("OTP identitas DEV belum aktif.");
    proof.csrf = status.csrf;
    const issued = await ops.issueB00106OwnerIdentityOtp({
      csrf: status.csrf, googleAccessToken: proof.googleToken,
      purpose: B00106_IDENTITY_OTP_PURPOSE,
    }, requestOptions(proof, true));
    // Network latency and server/client clock skew must not invalidate an
    // otherwise legitimate email that was already delivered. Read the clock
    // AFTER issue returns; only the server authoritatively expires the ticket.
    const ticket = assertB00106IdentityOtpIssued(issued, readNow());
    proof.ticket = ticket.ticket;
    proof.ticketPurpose = "identity";
    proof.ticketExpiresAtMs = ticket.expiresAt;
    return ticket.expiresAt;
  } catch (cause) {
    clearB00106OwnerOtpMemory();
    throw sanitizedOtpError(cause, true);
  } finally { inFlight = false; }
}
export async function confirmB00106IdentityOnlyOtpFromFreshGoogle({
  appToken, otp, transport, nowMs = Date.now(),
}: {
  appToken: string; otp: string; transport?: IdentityTransport;
  nowMs?: number;
}): Promise<void> {
  if (inFlight) throw new Error("Konfirmasi OTP sedang diproses.");
  const proof = activeProof(appToken, nowMs);
  if (proof.ticketPurpose !== "identity" || !proof.ticket || !proof.csrf || !proof.ticketExpiresAtMs ||
      nowMs >= proof.ticketExpiresAtMs || !/^[0-9]{8}$/.test(otp))
    throw new Error("Masukkan kode OTP delapan digit yang masih berlaku.");
  inFlight = true;
  try {
    const ops = await identityTransport(transport);
    const status = assertB00106IdentityOtpStatus(
      await ops.getB00106OwnerIdentityOtpStatus(requestOptions(proof, true)));
    if (!status.configured || status.csrf !== proof.csrf)
      throw new Error("Sesi OTP identitas DEV tidak lagi siap.");
    const confirmed = await ops.confirmB00106OwnerIdentityOtp({
      csrf: proof.csrf, googleAccessToken: proof.googleToken,
      purpose: B00106_IDENTITY_OTP_PURPOSE, ticket: proof.ticket, otp,
    }, requestOptions(proof, true));
    assertB00106IdentityOtpConfirmed(confirmed);
  } catch (cause) {
    throw sanitizedOtpError(cause, true);
  } finally {
    // The server consumes a ticket exactly once. Never automatically retry
    // even if the client times out after a successful server response.
    clearB00106OwnerOtpMemory();
  }
}

// Separate recovery action. Reuse the same in-memory Google proof, not the
// historical consent endpoint. Only a server-confirmed readback is success.
const RECOVERY_ACTION = "APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1";
const RECOVERY_API = "/api/auth/gpt02/b00106-recovery-otp";
const SUCCESSOR_ACTION = "APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4";
const REPLACEMENT_ACTION = "APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1";
const SUCCESSOR_API = "/api/auth/gpt02/b00106-successor-otp";
type GenerationPurpose="recovery"|"successor";
const generation=(purpose:GenerationPurpose,replacement=false)=>purpose==="successor"?{api:SUCCESSOR_API,action:replacement?REPLACEMENT_ACTION:SUCCESSOR_ACTION,kind:replacement?"B00106_REPLACEMENT":"B00106_SUCCESSOR",csrf:"x-b00106-successor-csrf",prefix:replacement?"b00106-replacement-v1":"b00106-successor-v4"}:{api:RECOVERY_API,action:RECOVERY_ACTION,kind:"B00106_RECOVERY",csrf:"x-b00106-recovery-csrf",prefix:"b00106-recovery-v1"};
type RecoveryStatus = {configured:boolean;action?:string;csrf?:string;issueAlreadyReserved?:boolean;
  confirmationRecorded?:boolean;attemptConsumed?:boolean;successorReserved?:boolean;reservationPending?:boolean;activeExpiresAt?:string;retryAfterExpiry?:boolean;cooldownActive?:boolean;previousGenerations?:number};
function recoverySafety(v:Record<string,unknown>):boolean {
  return v.sourceOnly === false && v.grantsClaim === false && v.grantsWorker === false &&
    v.grantsAck === false && v.releaseDecision === "NO_GO_RECOVERY_EXECUTION_SEPARATELY_AUTHORIZED";
}
async function recoveryRequest(appToken:string,phase:"status"|"issue"|"confirm",
  body?:Record<string,unknown>,csrf?:string,signal?:AbortSignal,purpose:GenerationPurpose="recovery"):Promise<Record<string,unknown>> {
  const g=generation(purpose);
  // The reviewed successor mutation includes independent DB/GitHub and mail
  // readback. Match the DEV-only proxy budget (100 s) with a longer client
  // deadline; keep status and all legacy routes at 45 s. Never retry a POST.
  const timeoutMs=purpose==="successor"&&phase!=="status"?120000:45000;
  let res: Response;
  try { res=await fetch(g.api+"/"+phase,{
    method:phase==="status"?"GET":"POST",cache:"no-store",credentials:"same-origin",
    headers:{Authorization:"Bearer "+appToken,Accept:"application/json",
      ...(body?{"Content-Type":"application/json"}:{}),...(csrf?{[g.csrf]:csrf}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs),
  }); } catch { throw new Error("Koneksi OTP pemulihan tidak terverifikasi. Periksa status sebelum melanjutkan."); }
  if(!res.ok&&purpose==="successor"&&[502,504].includes(res.status))
    throw new Error(phase==="status"
      ?"Pemeriksaan kesiapan OTP belum mendapat respons server. Periksa status kembali."
      :"Respons server OTP belum diterima. Hasil tindakan belum diketahui; periksa status dan jangan mengirim ulang tiket.");
  if(res.status===503&&phase==="status"&&purpose==="successor"){
    const detail=await res.json().catch(()=>null);
    if(detail?.error==="B00106_OTP_READER_BUSY")throw new Error("Reader OTP sedang digunakan. Tunggu beberapa detik, kemudian periksa kesiapan satu kali.");
    throw new Error("Kesiapan backend DEV belum terverifikasi. Tidak ada OTP dikirim.");
  }
  if(!res.ok)throw new Error(res.status===409
    ?(purpose==="successor"?"Status tiket berubah. Periksa kesiapan server; tiket baru hanya tersedia setelah tiket sebelumnya kedaluwarsa dan belum ada konfirmasi.":"Tiket pemulihan sudah digunakan atau status berubah. Jangan meminta OTP ulang.")
    :"OTP pemulihan DEV belum siap. Periksa status sebelum melanjutkan.");
  let v: Record<string,unknown>;
  try { v=await res.json() as Record<string,unknown>; }
  catch { throw new Error("Bukti server pemulihan tidak valid."); }
  if(!v||typeof v!=="object"||Array.isArray(v)||!recoverySafety(v))throw new Error("Bukti server pemulihan tidak valid.");
  return v;
}
async function getGenerationStatus(appToken:string,signal:AbortSignal|undefined,purpose:GenerationPurpose):Promise<RecoveryStatus>{
  const v=await recoveryRequest(appToken,"status",undefined,undefined,signal,purpose);
  const g=generation(purpose,purpose==="successor"&&v.action===REPLACEMENT_ACTION);
  if(v.kind!==g.kind+"_OTP_STATUS"||v.action!==g.action||
    typeof v.configured!=="boolean"||v.ownerApprovalRecorded!==false||
    ["issueAlreadyReserved","confirmationRecorded","attemptConsumed","successorReserved","reservationPending","retryAfterExpiry","cooldownActive"].some(k=>v[k]!==undefined&&typeof v[k]!=="boolean")||
    (v.configured&&(v.confirmationRecorded===true||v.attemptConsumed===true||
      typeof v.csrf!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(v.csrf)))||
    (v.confirmationRecorded===true&&v.attemptConsumed!==true)||
    (v.retryAfterExpiry===true&&(v.issueAlreadyReserved!==true||v.confirmationRecorded===true||typeof v.activeExpiresAt!=="string"||!Number.isFinite(Date.parse(v.activeExpiresAt))))||
    (v.cooldownActive===true&&(v.configured!==false||v.issueAlreadyReserved!==true||v.confirmationRecorded===true||v.attemptConsumed===true))||
    (v.previousGenerations!==undefined&&(!Number.isSafeInteger(v.previousGenerations)||Number(v.previousGenerations)<0))||
    (purpose==="successor"&&((v.successorReserved===true&&(v.confirmationRecorded!==true||v.reservationPending!==false))||
     (v.reservationPending===true&&(v.confirmationRecorded!==true||v.successorReserved!==false)))))
    throw new Error("Status pemulihan DEV tidak valid.");
  return {configured:v.configured,...(v.action===REPLACEMENT_ACTION?{action:REPLACEMENT_ACTION}:{}),csrf:typeof v.csrf==="string"?v.csrf:undefined,
    issueAlreadyReserved:v.issueAlreadyReserved===true,confirmationRecorded:v.confirmationRecorded===true,
    attemptConsumed:v.attemptConsumed===true,successorReserved:v.successorReserved===true,reservationPending:v.reservationPending===true,
    activeExpiresAt:typeof v.activeExpiresAt==="string"?v.activeExpiresAt:undefined,retryAfterExpiry:v.retryAfterExpiry===true,cooldownActive:v.cooldownActive===true,previousGenerations:typeof v.previousGenerations==="number"?v.previousGenerations:undefined};
}
async function issueGenerationOtp(appToken:string,purpose:GenerationPurpose):Promise<number>{
  if(inFlight)throw new Error("Permintaan OTP sedang diproses.");
  const proof=activeProof(appToken,Date.now(),100000);
  if(proof.ticket)throw new Error("Tiket OTP sebelumnya masih aktif.");
  inFlight=true;
  try{
    const status=await getGenerationStatus(appToken,undefined,purpose);
    if(!status.configured||!status.csrf||status.issueAlreadyReserved||status.attemptConsumed||status.confirmationRecorded)
      throw new Error(purpose==="successor"?"OTP belum siap atau masih aktif. Periksa status server setelah masa berlaku berakhir; jangan ulangi tiket aktif.":"OTP pemulihan sudah diminta atau belum siap. Jangan mengulang.");
    const g=generation(purpose,status.action===REPLACEMENT_ACTION);
    proof.csrf=status.csrf;
    const v=await recoveryRequest(appToken,"issue",{csrf:proof.csrf,googleAccessToken:proof.googleToken,
      explicitAction:g.action},proof.csrf,undefined,purpose);
    const expires=typeof v.expiresAt==="string"?Date.parse(v.expiresAt):NaN;
    if(v.kind!==g.kind+"_OWNER_OTP_ISSUED_SOURCE_ONLY"||v.action!==g.action||
      v.ownerApprovalRecorded!==false||typeof v.ticket!=="string"||
      !v.ticket.startsWith(g.prefix+".")||!/^b00106-(?:recovery-v1|successor-v4|replacement-v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(v.ticket)||
      v.ticket.length>4096||!Number.isFinite(expires)||expires<=Date.now()||expires>Date.now()+305000)
      throw new Error("Tiket pemulihan tidak valid. Jangan mengulang.");
    proof.ticket=v.ticket;
    proof.ticketPurpose=purpose;
    proof.ticketExpiresAtMs=Math.min(expires,proof.proofUntilMs);
    return proof.ticketExpiresAtMs;
  }catch(e){clearB00106OwnerOtpMemory();throw e}finally{inFlight=false}
}
async function confirmGenerationOtp(appToken:string,otp:string,purpose:GenerationPurpose):Promise<void>{
  if(inFlight)throw new Error("Konfirmasi sedang diproses.");
  const proof=activeProof(appToken,Date.now());
  if(proof.ticketPurpose!==purpose||!proof.ticket||!proof.csrf||!proof.ticketExpiresAtMs||Date.now()>=proof.ticketExpiresAtMs||
    !/^[0-9]{8}$/.test(otp))throw new Error("Masukkan OTP pemulihan yang masih berlaku.");
  const g=generation(purpose,purpose==="successor"&&proof.ticket.startsWith("b00106-replacement-v1."));
  inFlight=true;
  try{
    const v=await recoveryRequest(appToken,"confirm",{csrf:proof.csrf,googleAccessToken:proof.googleToken,
      explicitAction:g.action,ticket:proof.ticket,otp},proof.csrf,undefined,purpose);
    if(v.kind!==g.kind+"_OWNER_OTP_CONFIRMED_SOURCE_ONLY"||
      v.ownerOtpCodeMatched!==true||v.ownerApprovalRecorded!==true||v.successfulConsentPersisted!==true||
      v.ledgerIndependentlyVerified!==true||
      typeof v.consentSha256!=="string"||!/^[a-f0-9]{64}$/.test(v.consentSha256)||
      typeof v.issueNonceSha256!=="string"||!/^[a-f0-9]{64}$/.test(v.issueNonceSha256))
      throw new Error("Konfirmasi belum terverifikasi. Jangan mengulang tiket.");
    if(purpose==="successor"&&(v.successorReserved!==true||v.reservationPending!==false))
      throw new Error("OTP sudah dikonfirmasi. Reservasi successor belum terverifikasi; jangan meminta OTP ulang. Periksa status server.");
  }finally{clearB00106OwnerOtpMemory()}
}

export const getB00106RecoveryOtpStatus=(token:string,signal?:AbortSignal)=>getGenerationStatus(token,signal,"recovery");
export const issueB00106RecoveryOtpFromFreshGoogle=(token:string)=>issueGenerationOtp(token,"recovery");
export const confirmB00106RecoveryOtpFromFreshGoogle=(token:string,otp:string)=>confirmGenerationOtp(token,otp,"recovery");
export const getB00106SuccessorOtpStatus=(token:string,signal?:AbortSignal)=>getGenerationStatus(token,signal,"successor");
export const issueB00106SuccessorOtpFromFreshGoogle=(token:string)=>issueGenerationOtp(token,"successor");
export const confirmB00106SuccessorOtpFromFreshGoogle=(token:string,otp:string)=>confirmGenerationOtp(token,otp,"successor");

// The plan has a single, fixed destination. Never expose the Google proof
// to the view, a caller-supplied transport, a URL, or any OTP operation.
let planPending = false;
export async function approveRecoveryPlanFromFreshGoogle(appToken: string, requestId: string) {
  requirePlanOrigin();
  if (planPending || inFlight || !/^[0-9a-f]{64}$/.test(requestId))
    throw new Error("Permintaan tidak tersedia.");
  const proof = activeProof(appToken, Date.now());
  if (proof.ticket) throw new Error("Selesaikan tindakan OTP yang masih aktif.");
  planPending = true;
  clearB00106OwnerOtpMemory();
  try {
    const response = await fetch(PLAN_API + "/approve", {
      method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { Authorization: "Bearer " + appToken, Accept: "application/json",
        "Content-Type": "application/json", "X-B00106-Plan": requestId },
      body: JSON.stringify({ action: PLAN_ACTION, requestId, googleAccessToken: proof.googleToken }),
      signal: AbortSignal.timeout(20000),
    });
    return await parsePlanResponse(response, requestId);
  } catch {
    throw new Error("Pencatatan belum terkonfirmasi. Periksa status tanpa mengirim ulang.");
  } finally {
    planPending = false;
  }
}

