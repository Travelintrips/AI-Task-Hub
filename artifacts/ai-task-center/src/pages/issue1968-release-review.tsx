import { getGetIssue1968ReleaseReadinessQueryKey, useGetIssue1968ReleaseReadiness } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/auth-context";
import { isVpsStorageDevHost } from "@/lib/vps-storage-dev-host";
import NotFound from "@/pages/not-found";

/** Contract-first, read-only. No caller may approve or release via this page. */
export default function Issue1968ReleaseReviewPage() {
  const { user } = useAuth();
  const allowed = user?.role === "super_admin" && isVpsStorageDevHost();
  // Generated client uses the existing AuthProvider's trusted token getter.
  const { data, error, isFetching } = useGetIssue1968ReleaseReadiness({
    query: { queryKey: getGetIssue1968ReleaseReadinessQueryKey(), enabled: allowed, retry: false, staleTime: 0, refetchOnWindowFocus: false },
    request: { cache: "no-store" },
  });

  // Even when server returns 200, a change in the no-release contract must
  // fail closed in the UI rather than making the readiness page look approved.
  const valid = data?.kind === "CST_DEV_ISSUE1968_OWNER_READINESS_READONLY_V1" &&
    data.issue === 1968 &&
    data.environment === "CST-DEV" &&
    data.releaseDecision === "NO_GO" &&
    data.releaseAuthorized === false &&
    data.ownerDecisionRecorded === false &&
    data.ownerOtpIssued === false &&
    data.signatureVerified === false &&
    data.independentReleaseReviewVerified === false &&
    data.workerDispatchAuthorized === false &&
    data.canApprove === false &&
    data.readOnly === true;
  const packet = valid ? data : null;
  const statusText = isFetching
    ? "Memeriksa kesiapan akses baca-saja..."
    : packet
      ? "Bukti sesi Google Super Admin memenuhi syarat untuk membaca paket."
      : error
        ? "Belum tersedia. Login Google Super Admin yang baru diverifikasi dan aktivasi fitur baca-saja diperlukan. Tidak ada persetujuan tercatat."
        : "Paket belum tersedia atau respons tidak memenuhi kontrak NO_GO. Tidak ada persetujuan tercatat.";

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
      <p role="status" className="text-sm">{statusText}</p>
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
