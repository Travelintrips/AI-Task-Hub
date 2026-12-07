import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import NotFound from "@/pages/not-found";

type ReleaseReview = {
  kind: string;
  issue: number;
  environment: string;
  baselineSha: string;
  candidateSha: string;
  archiveSha256: string;
  releaseDecision: "NO_GO";
  releaseAuthorized: false;
  ownerDecisionRecorded: false;
  readOnly: true;
};

export default function Issue1968ReleaseReviewPage() {
  const { user } = useAuth();
  const allowed = user?.role === "super_admin" &&
    window.location.hostname === "dev-ai-task.cstlogistic.co.id";
  const [packet, setPacket] = useState<ReleaseReview | null>(null);
  const [state, setState] = useState("Memeriksa kesiapan akses baca-saja...");

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const token = getStoredToken();
    fetch("/api/system/issue1968-release-readiness", {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
      cache: "no-store",
    }).then(async res => {
      if (!res.ok) throw new Error("UNAVAILABLE");
      const data: ReleaseReview = await res.json();
      if (data.kind !== "CST_DEV_ISSUE1968_OWNER_READINESS_READONLY_V1" ||
          data.issue !== 1968 || data.environment !== "CST-DEV" ||
          data.releaseDecision !== "NO_GO" ||
          data.releaseAuthorized !== false ||
          data.ownerDecisionRecorded !== false ||
          data.readOnly !== true) throw new Error("INVALID_READINESS_CONTRACT");
      setPacket(data);
      setState("Bukti sesi Google Super Admin memenuhi syarat untuk membaca paket.");
    }).catch(() => {
      if (!controller.signal.aborted) {
        setPacket(null);
        setState("Belum tersedia. Login Google Super Admin yang baru diverifikasi dan aktivasi fitur baca-saja diperlukan. Tidak ada persetujuan tercatat.");
      }
    });
    return () => controller.abort();
  }, [allowed]);

  if (!allowed) return <NotFound />;
  return <div className="space-y-5 p-6 text-foreground">
    <header>
      <h1 className="text-2xl font-semibold">Tinjauan Rilis DEV #1968</h1>
      <p className="text-muted-foreground text-sm">
        Pengaman OpenAI Default-OFF — hanya pemeriksaan kesiapan. Bukan tombol persetujuan atau deploy.
      </p>
    </header>
    <section className="rounded-lg border border-border p-4 space-y-2">
      <strong>Status rilis: NO_GO</strong>
      <p role="status" className="text-sm">{state}</p>
      {packet && <div className="space-y-2 text-sm break-all">
        <p>Lingkungan: <strong>{packet.environment}</strong></p>
        <p>Baseline: <code>{packet.baselineSha}</code></p>
        <p>Kandidat: <code>{packet.candidateSha}</code></p>
        <p>SHA-256 paket: <code>{packet.archiveSha256}</code></p>
        <p>Tanda tangan Owner dan review rilis independen belum diverifikasi.</p>
      </div>}
    </section>
    <p className="text-sm text-muted-foreground">
      Tidak ada tindakan persetujuan pada halaman ini. Aktivasi membutuhkan
      OTP Owner, bukti tanda tangan terikat digest, review independen, dan jalur rilis terpisah.
      Menampilkan paket tidak mengizinkan perubahan database atau worker.
    </p>
  </div>;
}
