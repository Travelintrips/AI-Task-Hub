import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HUB_ORIGIN, CORE_PAGE, PURPOSE, safeOwnerView, canOpenCore, type OwnerView } from "@/lib/job08-owner-view.mjs";

const API = "/api/job08/dev/onejob";
const query = "?companyId=default";
async function ownerRequest(register = false): Promise<unknown> {
  const token = getStoredToken(); // Existing Hub Google API exchange; never sent to Core.
  if (!token || window.location.origin !== HUB_ORIGIN) throw Error("owner");
  const r = await fetch(API + (register ? "/register" : "") + query, {
    method: register ? "POST" : "GET", cache: "no-store", credentials: "same-origin", redirect: "error",
    headers: { Authorization: "Bearer " + token, Accept: "application/json",
      ...(register ? { "Content-Type": "application/json" } : {}) },
    ...(register ? { body: JSON.stringify({ purpose: PURPOSE, approve: true }) } : {}),
  });
  if (!r.ok) throw Error(r.status === 401 || r.status === 403 ? "owner" : r.status === 404 ? "off" : "unconfirmed");
  const body = await r.json();
  if (!body || typeof body !== "object" || !Object.hasOwn(body, "registration")) throw Error("unconfirmed");
  return body.registration;
}
const labels: Record<string, string> = {
  RESERVED: "Menunggu persetujuan Core", ADMITTED: "Penugasan diterima", A_RUNNING: "Runner A berjalan",
  A_CHECKPOINTED: "Checkpoint tersimpan", B_RUNNING: "Runner B memulihkan", COMPLETED: "Hasil tersimpan",
};

export default function Job08OwnerApproval() {
  const { user } = useAuth();
  const owner = window.location.origin === HUB_ORIGIN && user?.role === "super_admin" &&
    user.companyId === "default" && user.isActive === true;
  const [view, setView] = useState<OwnerView | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Memeriksa sesi dan kesiapan DEV…");
  const [checked, setChecked] = useState(false);
  const busyRef = useRef(false);
  const life = useRef(0);
  const liveAuth = useRef(false);

  const read = useCallback(async (register = false) => {
    if (!liveAuth.current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setReady(false);
    const epoch = life.current;
    try {
      const r = await ownerRequest(register);
      if (life.current !== epoch || !liveAuth.current) return;
      const projected = r === null ? null : safeOwnerView(r);
      if ((r !== null && !projected) || (register && !projected)) throw Error("unconfirmed");
      setView(projected); setChecked(false); setReady(true);
      setMessage(projected ? "Status telah dibaca dari AI Task DEV." : "Belum ada penugasan. Persetujuan mencatat tepat satu task baru.");
    } catch (error) {
      if (life.current !== epoch || !liveAuth.current) return;
      setView(null); setChecked(false);
      const code = error instanceof Error ? error.message : "";
      setMessage(code === "owner" ? "Sesi Google Owner baru diperlukan. Masuk kembali lewat menu akun, lalu periksa status." :
        code === "off" ? "Jalur JOB-08 DEV belum diaktifkan. Jangan lanjutkan." :
        "Status belum terverifikasi. Periksa status terlebih dahulu. Jangan kirim persetujuan lagi sebelum status terbukti.");
    } finally {
      if (life.current === epoch) { busyRef.current = false; setBusy(false); }
    }
  }, []);

  useEffect(() => {
    life.current++;
    busyRef.current = false;
    liveAuth.current = owner;
    setView(null); setReady(false); setBusy(false); setChecked(false);
    if (owner) void read();
    return () => {
      life.current++; liveAuth.current = false;
    };
  }, [owner, user?.id, read]);

  if (window.location.origin !== HUB_ORIGIN || !owner) return <p className="p-6">Halaman ini hanya tersedia untuk Super Admin aktif di AI Task DEV.</p>;
  const expired = view !== null && Date.parse(view.approvalDeadline) <= Date.now();
  return (
    <section aria-label="Persetujuan JOB-08 DEV" className="mx-auto w-full max-w-lg px-4 py-6" data-testid="page-job08-owner">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">JOB-08 · Persetujuan DEV</CardTitle>
          <CardDescription>Master Checklist #483 — satu task sintetis untuk checkpoint, restart dan final ACK.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt>Task baru</dt><dd>{view ? "#" + view.hubTaskId : "Maksimal 1"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Model AI / worker global</dt><dd>0 / OFF</dd></div>
            <div className="flex justify-between gap-3"><dt>B001-06 / PROD</dt><dd>HOLD / tidak diubah</dd></div>
            <div className="flex justify-between gap-3"><dt>Status aktual</dt><dd>{view ? labels[view.sourceState] : "Belum terverifikasi"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Final ACK</dt><dd>{view?.finalAck ? "PASS terverifikasi" : "Belum PASS"}</dd></div>
          </dl>
          {view?.receiptId && <p className="break-all text-xs">Receipt: {view.receiptId}</p>}
          {view && <p className="text-sm">Batas persetujuan: {new Date(view.approvalDeadline).toLocaleString("id-ID")}{expired ? " (berakhir)" : ""}</p>}
          <p role="status" aria-live="polite" className="text-sm">{message}</p>
          {ready && !view && <label className="flex min-h-12 items-center gap-3 text-sm">
            <input className="h-5 w-5" type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} disabled={busy} />
            Saya menyetujui pendaftaran satu task baru khusus DEV, tanpa model atau worker global.
          </label>}
          {ready && !view && <Button className="min-h-12 w-full" disabled={!checked || busy} onClick={() => void read(true)}>
            Daftarkan satu task DEV
          </Button>}
          {ready && canOpenCore(view) && !busy &&
            <Button asChild className="min-h-12 w-full">
              <a href={CORE_PAGE} target="_blank" rel="noopener noreferrer">Lanjutkan persetujuan Core</a>
            </Button>}
          {ready && canOpenCore(view) && <p className="text-sm text-muted-foreground">
            Masuk di tab Core sebagai Owner, konfirmasi penugasan di sana, lalu kembali ke halaman ini untuk memeriksa status.
          </p>}
          <Button variant="outline" className="min-h-12 w-full" disabled={busy} onClick={() => void read()}>
            {busy ? "Memeriksa…" : "Periksa status"}
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
