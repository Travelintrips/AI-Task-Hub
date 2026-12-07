import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, KeyRound, LockKeyhole, Mail, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import {
  B00106_OTP_DEV_HOST, stageB00106OtpStepup, assertB00106OtpStatus,
} from "@/lib/b00106-owner-otp-flow";
import {
  clearB00106OwnerOtpMemory, getB00106OwnerOtpMemoryState,
  issueB00106OwnerOtpFromFreshGoogle, confirmB00106OwnerOtpFromFreshGoogle,
} from "@/lib/b00106-owner-otp-client";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type Status = "checking" | "disabled" | "configured" | "denied";
export default function B00106OwnerOtpPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [clock, setClock] = useState(Date.now());

  const devHost = typeof window !== "undefined" &&
    window.location.hostname === B00106_OTP_DEV_HOST;
  const owner = isAuthenticated && user?.role === "super_admin" &&
    user.companyId === "default";
  const flow = useMemo(() => getB00106OwnerOtpMemoryState(clock), [clock]);
  const secondsRemaining = flow.expiresAtMs
    ? Math.max(0, Math.ceil((flow.expiresAtMs - clock) / 1000)) : 0;

  useEffect(() => {
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isLoading) return;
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
    void fetch("/api/auth/gpt02/b00106-owner-otp/status", {
      method: "GET", cache: "no-store", credentials: "same-origin",
      headers: { Authorization: "Bearer " + session, Accept: "application/json" },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("OTP readiness HTTP " + response.status);
      return assertB00106OtpStatus(await response.json());
    }).then((result) => {
      if (!cancelled) {
        if (!result.configured) clearB00106OwnerOtpMemory();
        setStatus(result.configured ? "configured" : "disabled");
      }
    }).catch(() => {
      if (!cancelled) {
        clearB00106OwnerOtpMemory();
        setStatus("denied");
      }
    });
    return () => { cancelled = true; controller.abort(); };
  }, [isLoading, owner, devHost, user?.id]);

  const beginGoogleStepup = () => {
    if (!devHost || !owner || status !== "configured" || busy) return;
    setError(null);
    setOtp("");
    setVerified(false);
    clearB00106OwnerOtpMemory();
    try {
      stageB00106OtpStepup({ host: window.location.hostname,
        storage: window.sessionStorage });
      // Reuse the exact same, already-deployed Supabase Google OAuth login.
      // No app or provider tokens are placed in the URL by this component.
      window.location.assign("/api/auth/google/start");
    } catch {
      setError("Penyimpanan intent sementara browser tidak tersedia. Tidak ada OTP dikirim.");
    }
  };

  const issueEmail = async () => {
    if (busy || flow.phase !== "google_ready" || status !== "configured") return;
    const token = getStoredToken();
    if (!token) { setError("Sesi Owner berakhir. Silakan login Google ulang."); return; }
    setBusy(true); setError(null); setVerified(false);
    try {
      await issueB00106OwnerOtpFromFreshGoogle({ appToken: token });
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
      await confirmB00106OwnerOtpFromFreshGoogle({ appToken: token, otp });
      setVerified(true);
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
      <h1 className="text-2xl font-semibold flex items-center gap-2"><KeyRound className="h-6 w-6" />OTP email Owner</h1>
      <p className="text-sm text-muted-foreground">
        Satu akun Super Admin. Verifikasi Google terlebih dahulu, lalu kirim dan konfirmasi OTP ke email Owner yang sudah diverifikasi server.
      </p>
    </header>
    <Alert>
      <LockKeyhole className="h-4 w-4" />
      <AlertTitle>OTP bukan izin menjalankan pekerjaan</AlertTitle>
      <AlertDescription>
        Seluruh tahap ini hanya membuktikan identitas Owner dan OTP untuk CST-DEV.
        Claim, worker, ACK, event13, dan rilis PROD tetap NO_GO.
      </AlertDescription>
    </Alert>
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Status OTP B001-06</CardTitle>
        <CardDescription>Akun aktif: {user?.email}. Tidak membuat email, tiket, atau persetujuan saat halaman dibuka.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {status === "checking" && <p className="text-sm">Memeriksa konfigurasi DEV…</p>}
        {status === "disabled" && <Alert><ShieldAlert className="h-4 w-4" /><AlertTitle>Belum diaktifkan</AlertTitle><AlertDescription>Pengaman OTP di runtime DEV masih OFF. Tidak perlu login Google lagi sebelum aktivasi selesai.</AlertDescription></Alert>}
        {status === "denied" && <Alert variant="destructive"><ShieldAlert className="h-4 w-4" /><AlertTitle>Kesiapan belum dapat diverifikasi</AlertTitle><AlertDescription>Periksa sesi Super Admin dan backend DEV. Tidak ada OTP dikirim.</AlertDescription></Alert>}
        {status === "configured" && !verified && <>
          <Button type="button" onClick={beginGoogleStepup} disabled={busy || flow.phase !== "idle"} variant="outline">
            <KeyRound className="h-4 w-4" />Verifikasi Google untuk OTP
          </Button>
          {flow.phase === "google_ready" && (
            <div className="space-y-2">
              <p className="text-sm">Bukti Google berhasil diterima. Klik sekali untuk mengirim OTP ke email Owner yang terdaftar.</p>
              <Button type="button" onClick={issueEmail} disabled={busy || secondsRemaining < 100}>
                <Mail className="h-4 w-4" />{busy ? "Memeriksa Owner dan mengirim…" : "Kirim OTP Owner"}
              </Button>
            </div>
          )}
          {flow.phase === "issued" && (
            <div className="space-y-3">
              <p className="text-sm">Periksa email Owner. Kode berlaku singkat dan hanya boleh digunakan sekali.</p>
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
          <AlertTitle>OTP terverifikasi</AlertTitle>
          <AlertDescription>Bukti OTP dan pembacaan database independen lulus. Ini bukan persetujuan rilis; claim, worker, dan ACK tetap tidak diizinkan.</AlertDescription>
        </Alert>}
        {error && <Alert variant="destructive" role="alert">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle>Permintaan tidak berhasil</AlertTitle>
          <AlertDescription>{error} Jangan klik ulang tiket yang sama; lakukan verifikasi Google baru apabila diperlukan.</AlertDescription>
        </Alert>}
      </CardContent>
    </Card>
  </div>;
}
