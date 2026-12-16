import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FileCheck2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { B00106_BATCH_ID } from "@/lib/b00106-owner-solution";
import { stageB00106OtpStepup } from "@/lib/b00106-owner-otp-flow";
import {
  approveRecoveryPlanFromFreshGoogle, getB00106OwnerOtpMemoryState,
} from "@/lib/b00106-owner-otp-client";
import {
  canViewPlan, PLAN_PATH, PLAN_VIEW, readPlanStatus, type PlanStatus,
} from "@/lib/b00106-recovery-plan";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type State = "checking" | "disabled" | "ready" | "saving" | "saved" | "uncertain" | "error";

export function B00106RecoveryPlanPage({ modeKey }: { modeKey: string }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <p className="p-8">Memeriksa sesi Owner…</p>;
  if (!isAuthenticated || !user || !canViewPlan(window.location.origin, user))
    return <p className="p-8" role="alert">Halaman ini khusus Owner global yang masuk ke AI Task DEV.</p>;
  return <PlanDecision key={user.id} modeKey={modeKey} />;
}

function PlanDecision({ modeKey }: { modeKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [google, setGoogle] = useState(() => getB00106OwnerOtpMemoryState());
  const [loginError, setLoginError] = useState(false);
  const submitted = useRef<string | null>(null);

  // The existing OAuth callback returns to the base page. Restore only
  // the page choice. Returning from Google never submits the decision.
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(modeKey) === PLAN_VIEW) {
        window.history.replaceState(window.history.state, "", PLAN_PATH);
        window.sessionStorage.removeItem(modeKey);
      }
    } catch { setLoginError(true); }
  }, [modeKey]);

  useEffect(() => {
    if (!google.expiresAtMs) return;
    const timer = window.setTimeout(() => setGoogle(getB00106OwnerOtpMemoryState()),
      Math.max(1, google.expiresAtMs - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [google]);

  useEffect(() => {
    const controller = new AbortController();
    const session = getStoredToken();
    if (!session) { setState("error"); return; }
    setState("checking");
    setStatus(null);
    void readPlanStatus(session, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (getStoredToken() !== session) { setState("error"); return; }
      if (submitted.current && (!result?.recordedAt || result.requestId !== submitted.current)) {
        setState("uncertain");
        return;
      }
      setStatus(result);
      setState(!result ? "disabled" : result.recordedAt ? "saved" : "ready");
      setGoogle(getB00106OwnerOtpMemoryState());
    }).catch(() => {
      if (!controller.signal.aborted) setState(submitted.current ? "uncertain" : "error");
    });
    return () => controller.abort();
  }, [refresh]);

  function verifyGoogle() {
    if (state !== "ready" || submitted.current || getB00106OwnerOtpMemoryState().phase !== "idle") return;
    try {
      setLoginError(false);
      window.sessionStorage.setItem(modeKey, PLAN_VIEW);
      stageB00106OtpStepup({ host: window.location.hostname, storage: window.sessionStorage });
      window.location.assign("/api/auth/google/start");
    } catch { setLoginError(true); }
  }

  async function approve() {
    if (state !== "ready" || !status || status.recordedAt || submitted.current) return;
    const session = getStoredToken();
    const current = getB00106OwnerOtpMemoryState();
    if (!session) { setState("error"); return; }
    if (current.phase !== "google_ready") { setGoogle(current); return; }
    submitted.current = status.requestId;
    setState("saving");
    try {
      const result = await approveRecoveryPlanFromFreshGoogle(session, status.requestId);
      if (getStoredToken() !== session) { setState("uncertain"); return; }
      setStatus(result);
      setState("saved");
    } catch {
      // A failed response may follow a durable write. Read once in the same
      // session, then offer only manual status checks. Never retry the POST.
      if (getStoredToken() === session) {
        setState("checking");
        setRefresh(n => n + 1);
      } else {
        setState("uncertain");
      }
    }
  }

  return <div className="max-w-xl mx-auto space-y-5 px-4 py-8 sm:py-12">
    <header className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">CST-DEV · B001-06</span>
        <span className="rounded-full bg-amber-100 text-amber-900 px-3 py-1 text-xs font-semibold">HOLD</span>
      </div>
      <h1 className="text-2xl font-semibold">Rencana pemulihan B001-06</h1>
      <p className="text-sm text-muted-foreground">Gunakan pemeriksaan otomatis untuk mencocokkan delapan berkas arsip VPS DEV dengan catatan ledger.</p>
    </header>
    <Card>
      <CardHeader>
        <CardTitle className="flex gap-2 items-center text-base"><FileCheck2 className="size-5" />Persetujuan Owner</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>Keputusan Anda dicatat satu kali di riwayat audit DEV. Pekerjaan tetap ditahan. Persetujuan ini tidak menjalankan pemulihan, mengubah ledger, atau menyentuh PROD.</p>
        <div aria-live="polite" role="status" className="space-y-3">
          {state === "checking" && <p>Memeriksa status persetujuan…</p>}
          {state === "disabled" && <p>Persetujuan rencana belum diaktifkan di DEV.</p>}
          {state === "error" && <p>Status belum tersedia. Periksa koneksi dan sesi Owner.</p>}
          {state === "saving" && <p>Mencatat keputusan di DEV…</p>}
          {state === "uncertain" && <p>Hasil belum terkonfirmasi. Periksa status saja. Permintaan tidak akan dikirim ulang.</p>}
          {state === "saved" && status?.recordedAt && <div className="rounded-md bg-emerald-50 p-4 text-emerald-900">
            <strong className="flex gap-2 items-center"><CheckCircle2 className="size-4" />Rencana disetujui</strong>
            <time dateTime={status.recordedAt}>{new Date(status.recordedAt).toLocaleString("id-ID", {
              timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "medium",
            })} WIB</time>
          </div>}
          {state === "ready" && google.phase === "issued" && <p>Ada tindakan OTP lain yang masih aktif. Selesaikan tindakan itu terlebih dahulu.</p>}
          {state === "ready" && google.phase === "idle" && <>
            <p>Verifikasi akun Google Owner untuk menampilkan tombol persetujuan. Halaman ini tidak meminta OTP baru.</p>
            <Button className="w-full" type="button" onClick={verifyGoogle}><ShieldCheck className="size-4" />Verifikasi akun Google</Button>
          </>}
          {loginError && <p role="alert">Browser belum dapat memulihkan pilihan halaman. Periksa izin penyimpanan sesi.</p>}
        </div>
        {state === "ready" && google.phase === "google_ready" &&
          <Button className="w-full h-auto min-h-11 whitespace-normal" type="button" onClick={approve}>
            Setujui rencana pemulihan B001-06
          </Button>}
        {(state === "uncertain" || state === "disabled" || state === "error") &&
          <Button type="button" className="w-full" variant="outline" onClick={() => setRefresh(n => n + 1)}>Periksa status</Button>}
      </CardContent>
    </Card>
    <a href={`/autonomous-batches/${B00106_BATCH_ID}`} className="inline-block text-sm text-primary underline underline-offset-4">Kembali ke rincian pekerjaan</a>
  </div>;
}
