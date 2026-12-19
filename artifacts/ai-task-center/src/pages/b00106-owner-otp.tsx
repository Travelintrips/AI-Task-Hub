import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, KeyRound, LockKeyhole, Mail, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { getB00106OwnerIdentityOtpStatus, getB00106OwnerOtpStatus } from "@workspace/api-client-react";
import { B00106_BATCH_ID } from "@/lib/b00106-owner-solution";
import { isPlanView } from "@/lib/b00106-recovery-plan";
import { B00106RecoveryPlanPage } from "./b00106-recovery-plan";
import {
  B00106_OTP_DEV_HOST, stageB00106OtpStepup, assertB00106IdentityOtpStatus, assertB00106OtpStatus,
} from "@/lib/b00106-owner-otp-flow";
import {
  clearB00106OwnerOtpMemory, getB00106OwnerOtpMemoryState,
  issueB00106IdentityOnlyOtpFromFreshGoogle, confirmB00106IdentityOnlyOtpFromFreshGoogle,
  issueB00106OwnerOtpFromFreshGoogle, confirmB00106OwnerOtpFromFreshGoogle,
  getB00106RecoveryOtpStatus,issueB00106RecoveryOtpFromFreshGoogle,confirmB00106RecoveryOtpFromFreshGoogle,
  getB00106SuccessorOtpStatus,issueB00106SuccessorOtpFromFreshGoogle,confirmB00106SuccessorOtpFromFreshGoogle,
} from "@/lib/b00106-owner-otp-client";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type Status = "checking" | "disabled" | "configured" | "denied";
const MODE_KEY = "cst_dev_b00106_owner_explicit_action_v1";
type Mode = "identity" | "consent" | "recovery" | "successor";
function initialMode(): Mode {
  if (typeof window === "undefined") return "identity";
  // Only a non-secret UI choice survives OAuth. No OTP or Google token is stored.
  const action=new URLSearchParams(window.location.search).get("action");
  if(action==="identity"||action==="consent"||action==="recovery"||action==="successor")window.sessionStorage.setItem(MODE_KEY,action);
  const saved=window.sessionStorage.getItem(MODE_KEY);
  return saved==="consent"||saved==="recovery"||saved==="successor"?saved:"identity";
}
export default function B00106OwnerOtpPage() {
  // Keep the plan separate so rendering it cannot start any OTP flow.
  let saved: string | null = null;
  if (typeof window !== "undefined") {
    try { saved = window.sessionStorage.getItem(MODE_KEY); } catch { /* no saved action */ }
    if (isPlanView(window.location.search, saved)) return <B00106RecoveryPlanPage modeKey={MODE_KEY} />;
  }
  return <OwnerOtpActions />;
}

function OwnerOtpActions() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [status, setStatus] = useState<Status>("checking");
  const [priorConsent, setPriorConsent] = useState<{ status: string; confirmedAt: string } | null>(null);
  const [recoveryReserved,setRecoveryReserved]=useState(false);
  const [successorPending,setSuccessorPending]=useState(false);
  const [activeOtpExpiry,setActiveOtpExpiry]=useState<string|null>(null);
  const [cooldownActive,setCooldownActive]=useState(false);
  const [readinessError,setReadinessError]=useState<string|null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [clock, setClock] = useState(Date.now());

  const devHost = typeof window !== "undefined" &&
    window.location.hostname === B00106_OTP_DEV_HOST;
  // CST-DEV global Super Admin is stored with company_id NULL.
  // Do not treat a numeric company/tenant administrator as global Owner.
  const owner = isAuthenticated && user?.role === "super_admin" &&
    (user.companyId === "default" || user.companyId === null);
  const flow = useMemo(() => getB00106OwnerOtpMemoryState(clock), [clock]);
  const secondsRemaining = flow.expiresAtMs
    ? Math.max(0, Math.ceil((flow.expiresAtMs - clock) / 1000)) : 0;

  useEffect(() => {
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isLoading) return;
    setVerified(false); setPriorConsent(null); setRecoveryReserved(false);setSuccessorPending(false);setActiveOtpExpiry(null);setCooldownActive(false);setReadinessError(null);
    if (!owner || !devHost) {
      clearB00106OwnerOtpMemory();
      setStatus("denied");
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const session = getStoredToken();
    if (!session) {
      clearB00106OwnerOtpMemory();
      setStatus("denied");
      return;
    }
    setStatus("checking");
    if(mode==="recovery"||mode==="successor"){
      void (mode==="successor"?getB00106SuccessorOtpStatus:getB00106RecoveryOtpStatus)(session,controller.signal).then(r=>{
        if(cancelled)return;
        setVerified(mode==='successor'?r.successorReserved===true:r.confirmationRecorded===true);
        setSuccessorPending(mode==='successor'&&r.confirmationRecorded===true&&r.successorReserved!==true);
        setRecoveryReserved(r.issueAlreadyReserved===true||r.attemptConsumed===true);
        setCooldownActive(r.cooldownActive===true);
        setActiveOtpExpiry(mode==="successor"&&r.retryAfterExpiry===true?r.activeExpiresAt??null:null);
        setStatus(r.configured?"configured":"disabled");
      }).catch((e:unknown)=>{if(!cancelled){setStatus("denied");setReadinessError(e instanceof Error&&e.message.startsWith("Reader OTP sedang digunakan.")?e.message:null)}});
      return ()=>{cancelled=true;controller.abort()};
    }
    void (mode === "identity" ? getB00106OwnerIdentityOtpStatus : getB00106OwnerOtpStatus)({
      cache: "no-store", credentials: "same-origin",
      headers: { Authorization: "Bearer " + session, Accept: "application/json" },
      signal: controller.signal,
    }).then((v: unknown) => mode === "identity"
      ? assertB00106IdentityOtpStatus(v) : assertB00106OtpStatus(v)).then((result) => {
      if (!cancelled) {
        if (!result.configured && mode === "identity") clearB00106OwnerOtpMemory();
        if ("priorConsentStatus" in result && result.priorConsentStatus && result.priorConsentConfirmedAt) {
          clearB00106OwnerOtpMemory();
          setPriorConsent({ status: result.priorConsentStatus, confirmedAt: result.priorConsentConfirmedAt });
          setError(null);
        }
        setStatus(result.configured ? "configured" : "disabled");
      }
    }).catch(() => {
      if (!cancelled) {
        clearB00106OwnerOtpMemory();
        setStatus("denied");
      }
    });
    return () => { cancelled = true; controller.abort(); };
  }, [isLoading, owner, devHost, user?.id, mode, refreshKey]);

  const beginGoogleStepup = () => {
    if (!devHost || !owner || busy || priorConsent ||
        ((mode === "identity" || mode === "recovery" || mode === "successor") && status !== "configured") ||
        ((mode==="recovery"||mode==="successor")&&recoveryReserved)) return;
    setError(null);
    setOtp("");
    setVerified(false);
    clearB00106OwnerOtpMemory();
    try {
      // Preserve the explicitly selected action across the Google redirect, including identity-only.
      window.sessionStorage.setItem(MODE_KEY, mode);
      stageB00106OtpStepup({ host: window.location.hostname,
        storage: window.sessionStorage });
      // Reuse the exact same, already-deployed Supabase Google OAuth login.
      // No app or provider tokens are placed in the URL by this component.
      window.location.assign("/api/auth/google/start");
    } catch {
      setError("Penyimpanan intent sementara browser tidak tersedia. Tidak ada OTP dikirim.");
    }
  };

  const assertIdentityReadyNow = async (session: string): Promise<void> => {
    // Recheck the selected action against the live server; never infer readiness from UI mode.
    const reply = await (mode === "identity" ? getB00106OwnerIdentityOtpStatus : getB00106OwnerOtpStatus)({
      cache: "no-store", credentials: "same-origin",
      headers: { Authorization: "Bearer " + session, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    const result = mode === "identity"
      ? assertB00106IdentityOtpStatus(reply)
      : assertB00106OtpStatus(reply);
    const ready = result.configured;
    if ("priorConsentStatus" in result && result.priorConsentStatus && result.priorConsentConfirmedAt) {
      clearB00106OwnerOtpMemory();
      setPriorConsent({ status: result.priorConsentStatus, confirmedAt: result.priorConsentConfirmedAt });
      setStatus("disabled");
      throw new Error("Persetujuan historis sudah tercatat. Jangan meminta OTP ulang.");
    }
    if (!ready) {
      if (mode === "identity") clearB00106OwnerOtpMemory();
      setStatus("disabled");
      throw new Error(mode === "identity"
        ? "OTP identitas DEV belum aktif. Tidak ada permintaan OTP yang dikirim."
        : "Persetujuan B001-06 belum siap: pemeriksaan receipt review atau peran database belum PASS. Tidak ada OTP dikirim.");
    }
  };

  const issueEmail = async () => {
    if (busy || flow.phase !== "google_ready" || status !== "configured") return;
    const token = getStoredToken();
    if (!token) { setError("Sesi Owner berakhir. Silakan login Google ulang."); return; }
    setBusy(true); setError(null); setVerified(false);
    try {
      if(mode==="successor")await issueB00106SuccessorOtpFromFreshGoogle(token);
      else if(mode==="recovery")await issueB00106RecoveryOtpFromFreshGoogle(token);
      else {await assertIdentityReadyNow(token);
      if (mode === "identity")
        await issueB00106IdentityOnlyOtpFromFreshGoogle({ appToken: token });
      else
        await issueB00106OwnerOtpFromFreshGoogle({ appToken: token });}
      setClock(Date.now());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "OTP belum dapat dikirim.");
    } finally { setBusy(false); }
  };

  const confirmEmail = async () => {
    if (busy || flow.phase !== "issued") return;
    const token = getStoredToken();
    if (!token || !/^[0-9]{8}$/.test(otp)) {
      setError("Masukkan kode OTP delapan digit.");
      return;
    }
    setBusy(true); setError(null);
    try {
      if(mode==="successor")await confirmB00106SuccessorOtpFromFreshGoogle(token,otp);
      else if(mode==="recovery")await confirmB00106RecoveryOtpFromFreshGoogle(token,otp);
      else {await assertIdentityReadyNow(token);
      if (mode === "identity") {
        await confirmB00106IdentityOnlyOtpFromFreshGoogle({ appToken: token, otp });
      } else {
        const approval = await confirmB00106OwnerOtpFromFreshGoogle({ appToken: token, otp });
        if (!approval) throw new Error("OTP diperiksa, tetapi persetujuan pekerjaan belum tercatat. Periksa status server; jangan mengulang tiket ini.");
      }
      }
      setVerified(true);
      if (mode !== "identity") window.sessionStorage.removeItem(MODE_KEY);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Konfirmasi OTP ditolak.");
    } finally {
      // The server's OTP is one-shot; never allow an uncertain result to be
      // re-submitted, even if the request timed out after database recording.
      setOtp("");
      setClock(Date.now());
      setBusy(false);
    }
  };

  if (isLoading) return <p className="p-8">Memeriksa sesi Google…</p>;
  if (!devHost || !owner) return (
    <Alert variant="destructive" className="m-6 max-w-xl">
      <ShieldAlert className="h-4 w-4" />
      <AlertTitle>Akses ditolak</AlertTitle>
      <AlertDescription>B001-06 hanya tersedia bagi Super Admin yang login melalui AI Task DEV.</AlertDescription>
    </Alert>
  );

  return <div className="p-5 md:p-8 max-w-3xl mx-auto space-y-5">
    <header className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-muted-foreground">CST-DEV · Batch 001 · B001-06</p>
      <h1 className="text-2xl font-semibold flex items-center gap-2"><KeyRound className="h-6 w-6" />{mode === "identity" ? "OTP identitas Owner" : mode==="successor"?"Persetujuan Owner B001-06":mode==="recovery"?"Persetujuan pemulihan B001-06":"Persetujuan Owner B001-06"}</h1>
      <p className="text-sm text-muted-foreground">
        Satu akun Super Admin. {mode === "identity"
          ? "Verifikasi Google dan OTP email hanya membuktikan identitas."
          : "Persetujuan terbatas untuk B001-06 DEV menggunakan Google baru dan OTP khusus pekerjaan; bukan izin worker atau PROD."}
      </p>
    </header>
    <Alert>
      <LockKeyhole className="h-4 w-4" />
      <AlertTitle>{mode === "identity" ? "OTP identitas bukan persetujuan pekerjaan" : "Persetujuan terbatas B001-06 DEV"}</AlertTitle>
      <AlertDescription>
        {mode === "identity"
          ? "Tahap ini hanya membuktikan identitas Owner. Tidak ada persetujuan eksekusi."
          : (mode==="recovery"||mode==="successor")?"Review GitHub commit aktif, snapshot DEV dan OTP email. Belum memberi izin worker, ACK, atau PROD.":"Server wajib memverifikasi review OpenClaw, OTP sekali pakai, dan bukti database. Claim, worker, ACK, event13 dan PROD tetap NO_GO."}
      </AlertDescription>
    </Alert>
    <section aria-label="Persetujuan utama B001-06" className="space-y-3">
      <ol className="space-y-1 text-sm" aria-label="Tiga tahap persetujuan B001-06">
        <li><strong>1. Review teknis OpenClaw</strong> — kesiapan diverifikasi server.</li>
        <li><strong>2. Persetujuan Owner</strong> — satu OTP email untuk tindakan yang terverifikasi.</li>
        <li><strong>3. AI Core Executor</strong> — eksekusi dan FINAL ACK setelah gerbang server lulus.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
      <Button type="button" variant={mode==="successor"?"default":"outline"}
        disabled={busy||flow.phase!=="idle"||mode==="successor"} onClick={()=>{
          clearB00106OwnerOtpMemory();setMode("successor");window.sessionStorage.setItem(MODE_KEY,"successor");
          setVerified(false);setError(null);setStatus("checking");
        }}>Persetujuan Owner B001-06</Button>
      </div>
      <details className="border-t pt-3 text-sm">
        <summary className="cursor-pointer font-medium">Identitas dan tindakan historis (opsional)</summary>
        <p className="my-2 text-muted-foreground">Bukan langkah tambahan yang wajib. Gunakan hanya untuk tindakan lama yang secara eksplisit diminta; persetujuan berbeda tidak saling menggantikan.</p>
        <div className="flex flex-wrap gap-2">
      <Button type="button" variant={mode === "identity" ? "default" : "outline"}
        disabled={busy || flow.phase !== "idle" || mode === "identity"} onClick={() => {
          clearB00106OwnerOtpMemory(); setMode("identity");
          window.sessionStorage.setItem(MODE_KEY, "identity");
          setVerified(false); setError(null); setStatus("checking");
        }}>Verifikasi identitas saja</Button>
      <Button type="button" variant={mode === "consent" ? "default" : "outline"}
        disabled={busy || flow.phase !== "idle" || mode === "consent"} onClick={() => {
          clearB00106OwnerOtpMemory(); setMode("consent");
          window.sessionStorage.setItem(MODE_KEY, "consent");
          setVerified(false); setError(null); setStatus("checking");
        }}>Persetujuan pekerjaan B001-06</Button>
      <Button type="button" variant={mode==="recovery"?"default":"outline"}
        disabled={busy||flow.phase!=="idle"||mode==="recovery"} onClick={()=>{
          clearB00106OwnerOtpMemory();setMode("recovery");window.sessionStorage.setItem(MODE_KEY,"recovery");
          setVerified(false);setError(null);setStatus("checking");
        }}>Pemulihan B001-06</Button>
        </div>
      </details>
    </section>
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{mode === "identity" ? "Status OTP identitas" : "Status OTP persetujuan khusus B001-06"}</CardTitle>
        <CardDescription>Akun aktif: {user?.email}. Tidak membuat email, tiket, atau persetujuan saat halaman dibuka.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status === "checking" && <p className="text-sm">Memeriksa konfigurasi DEV…</p>}
        {mode !== "identity" && (status === "disabled" || status === "denied" || recoveryReserved || error || (flow.phase === "google_ready" && status === "configured")) &&
          <Button type="button" variant="outline" disabled={busy || status === "checking"} onClick={() => setRefreshKey(v => v + 1)}>
            Periksa kesiapan persetujuan lagi
          </Button>}
        {mode === "consent" && priorConsent && <Alert><ShieldAlert className="h-4 w-4" /><AlertTitle>Persetujuan Owner historis tercatat</AlertTitle><AlertDescription>Konfirmasi: {new Date(priorConsent.confirmedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB. {priorConsent.status === "RECORDED_SAME_REVIEW" ? "Bukti cocok dengan review aktif." : "Bukti tidak terverifikasi untuk review aktif; perlu penyelarasan."} Tidak perlu meminta OTP ulang. Claim, worker, ACK dan PROD tetap tidak diizinkan.</AlertDescription></Alert>}
        {successorPending&&<Alert><AlertTitle>OTP sudah dikonfirmasi</AlertTitle><AlertDescription>Persetujuan tersimpan. Reservasi successor belum terverifikasi. Jangan meminta kode baru; server dapat memulihkan reservasi yang sama tanpa mengulang OTP.</AlertDescription></Alert>}
        {cooldownActive&&<Alert><AlertTitle>Jeda penerbitan OTP</AlertTitle><AlertDescription>Dua tiket diterbitkan dalam 15 menit terakhir. Setelah jeda selesai, periksa kesiapan kembali dan lakukan verifikasi Google baru. Riwayat tidak dihapus.</AlertDescription></Alert>}
        {(mode==="recovery"||mode==="successor")&&recoveryReserved&&!cooldownActive&&!verified&&!successorPending&&flow.phase!=="issued"&&<Alert><AlertTitle>OTP sudah direservasi</AlertTitle><AlertDescription>{mode==="successor"&&activeOtpExpiry?("Tiket masih berlaku sampai "+new Date(activeOtpExpiry).toLocaleString("id-ID",{timeZone:"Asia/Jakarta"})+" WIB. Jika kode atau tiket tidak tersedia, periksa kesiapan setelah waktu tersebut; server hanya mengizinkan tiket baru apabila tidak ada konfirmasi sah."):"Jangan meminta OTP ulang. Jika tiket tidak tersedia, periksa bukti server."}</AlertDescription></Alert>}
        {status === "disabled" && !cooldownActive && !priorConsent && !verified && <Alert><ShieldAlert className="h-4 w-4" /><AlertTitle>OTP belum siap</AlertTitle><AlertDescription>{mode === "identity"
          ? "OTP identitas DEV belum siap. Tidak ada OTP dikirim."
          : (mode==="recovery"||mode==="successor")?"Kesiapan tindakan belum terverifikasi atau tiket sudah dikonsumsi. Periksa status; jangan meminta OTP ulang untuk persetujuan yang sudah tercatat.":"Persetujuan terkunci sampai bukti review OpenClaw untuk commit aktif dan kesiapan server PASS. Review tidak perlu diulang hanya karena menunggu OTP."}</AlertDescription></Alert>}
        {status === "denied" && <Alert variant="destructive"><ShieldAlert className="h-4 w-4" /><AlertTitle>Kesiapan belum dapat diverifikasi</AlertTitle><AlertDescription>{readinessError??"Periksa sesi Super Admin dan backend DEV. Tidak ada OTP dikirim."}</AlertDescription></Alert>}
        {(status === "configured" || (mode === "consent" && status === "disabled")) && !verified && !priorConsent && !((mode==="recovery"||mode==="successor")&&recoveryReserved&&flow.phase!=="issued") && <>
          <Button type="button" onClick={beginGoogleStepup} disabled={busy || flow.phase !== "idle"} variant="outline">
            <KeyRound className="h-4 w-4" />Verifikasi Google untuk OTP
          </Button>
          {flow.phase === "google_ready" && (
            <div className="space-y-2">
              <p className="text-sm">Bukti Google diterima. {mode === "consent" && status !== "configured"
                ? "OTP persetujuan masih terkunci; pemeriksaan review harus PASS dahulu."
                : "Klik sekali untuk mengirim OTP yang sesuai tindakan terpilih."}</p>
              <Button type="button" onClick={issueEmail} disabled={busy || status !== "configured" || secondsRemaining < 100}>
                <Mail className="h-4 w-4" />{busy ? "Memeriksa Owner dan mengirim…" : mode === "identity" ? "Kirim OTP identitas" : mode==="successor"?"Kirim OTP persetujuan Owner":mode==="recovery"?"Kirim OTP pemulihan":"Kirim OTP persetujuan B001-06"}
              </Button>
            </div>
          )}
          {flow.phase === "issued" && (
            <div className="space-y-3">
              <p className="text-sm">Periksa email Owner. OTP persetujuan berlaku 5 menit dan hanya boleh digunakan sekali; OTP identitas memiliki masa berlaku terpisah.</p>
              <p className="text-sm flex gap-2 items-center"><Clock3 className="h-4 w-4" />Sisa {secondsRemaining} detik</p>
              <Input type="text" inputMode="numeric" autoComplete="one-time-code"
                pattern="[0-9]{8}" maxLength={8} placeholder="8 digit OTP"
                value={otp} onChange={(ev) => setOtp(ev.target.value.replace(/[^0-9]/g, "").slice(0, 8))}
                aria-label="Kode OTP Owner B001-06" />
              <Button type="button" disabled={busy || otp.length !== 8 || secondsRemaining <= 0}
                onClick={confirmEmail}>Konfirmasi OTP</Button>
            </div>
          )}
        </>}
        {verified && <Alert>
          <CheckCircle2 className="h-4 w-4" />
          <AlertTitle>{mode === "identity" ? "Identitas OTP terverifikasi" : mode==="successor"?"Persetujuan Owner tercatat":"Persetujuan Owner tercatat"}</AlertTitle>
          <AlertDescription>{mode === "identity"
            ? "Kode email telah memverifikasi identitas saja; tidak ada persetujuan operasional. claim, worker, dan ACK tetap tidak diizinkan."
            : "Server mengonfirmasi persetujuan khusus B001-06 telah tercatat. Claim, worker, ACK, dan PROD memerlukan izin terpisah."}</AlertDescription>
        </Alert>}
        {verified && <a href={`/autonomous-batches/${B00106_BATCH_ID}`} className="inline-block text-sm text-primary underline underline-offset-2">
          Lihat status pekerjaan B001-06
        </a>}
        {error && <Alert variant="destructive" role="alert">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>Permintaan tidak berhasil</AlertTitle>
          <AlertDescription>{error} Jangan klik ulang tiket yang sama; lakukan verifikasi Google baru apabila diperlukan.</AlertDescription>
        </Alert>}
      </CardContent>
    </Card>
  </div>;
}
