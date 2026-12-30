import { useState } from "react";
import { ChevronDown, ChevronRight, HardDrive, RefreshCw, ShieldAlert } from "lucide-react";
import { useGetVpsStorageInventory, getGetVpsStorageInventoryQueryKey } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/auth-context";
import { isVpsStorageDevHost } from "@/lib/vps-storage-dev-host";
import NotFound from "@/pages/not-found";

function summarizeSizes(sizes: string[]): string {
  const units: Record<string, number> = { B: 1, KB: 1000, MB: 1000 ** 2, GB: 1000 ** 3, TB: 1000 ** 4, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 };
  let total = 0, unknown = 0;
  for (const size of sizes) {
    const match = /^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB|KiB|MiB|GiB|TiB)$/.exec(size.trim());
    if (!match) { unknown++; continue; }
    const bytes = Number(match[1]) * units[match[2]];
    if (!Number.isFinite(bytes) || !Number.isFinite(total + bytes)) { unknown++; continue; }
    total += bytes;
  }
  return `≈ ${(total / 1024 ** 3).toFixed(2)} GiB${unknown ? ` · ${unknown} belum terukur` : ""} (jumlah item, bukan ruang yang dapat dibebaskan)`;
}

export default function VpsStoragePage() {
  const { user, token } = useAuth();
  const allowed = isVpsStorageDevHost() && user?.role === "super_admin";
  // The generated client reuses the AuthProvider's trusted token getter.
  const { data, error, isFetching, refetch } = useGetVpsStorageInventory({
    query: { queryKey: getGetVpsStorageInventoryQueryKey(), enabled: allowed, retry: false, staleTime: 30_000 },
  });
  const [expanded, setExpanded] = useState<string[]>(["docker-images"]);

  // Preview selection is local UI state, never a deletion request or permit.
  const [preview, setPreview] = useState<{ snapshot: typeof data; keys: string[] } | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<string>("");
  const [approvalBusy, setApprovalBusy] = useState(false);
  const selected = allowed && data && !error && !isFetching && preview?.snapshot === data
    ? preview.keys : [];
  const previewItems = data?.categories.flatMap(group =>
    group.items.flatMap((item, index) =>
      selected.includes(JSON.stringify([group.id, index])) ? [{ group, item, index }] : [],
    ),
  ) ?? [];

  const pilotSelected = previewItems.length === 1 && previewItems[0].group.id === "dev-artifacts" &&
    previewItems[0].item.id === "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985";

  async function confirmOwner() {
    if (!token || !pilotSelected || !data) return;
    const { group, item } = previewItems[0];
    const resourceFingerprint = (item as typeof item & { resourceFingerprint?: string }).resourceFingerprint;
    if (!resourceFingerprint) { setApprovalStatus("Fingerprint belum tersedia. Item tetap HOLD."); return; }
    setApprovalBusy(true); setApprovalStatus("");
    try {
      const response = await fetch("/api/system/vps-storage/owner-approval", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ category: group.id, resourceId: item.id, resourceFingerprint,
          inventoryGeneratedAt: data.generatedAt }), cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Konfirmasi Owner ditolak");
      setApprovalStatus(`Penghapusan worktree PASS · ${body.resourceOperations} operasi · branch ${body.branchPreserved} dipertahankan · receipt tercatat.`); setPreview(null); void refetch();
    } catch (error) { setApprovalStatus(error instanceof Error ? error.message : "Konfirmasi Owner gagal"); }
    finally { setApprovalBusy(false); }
  }

  function togglePreview(key: string) {
    if (!allowed || !data || error || isFetching) return;
    setPreview(previous => {
      const keys = previous?.snapshot === data ? previous.keys : [];
      return { snapshot: data, keys: keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key] };
    });
  }

  if (!allowed) return <NotFound />;

  return <div className="p-6 space-y-5 text-foreground">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2"><HardDrive /> Penyimpanan VPS</h1>
        <p className="text-sm text-muted-foreground">Inventaris detail, dengan proteksi image aktif dan rollback</p>
      </div>
      <button onClick={() => { setPreview(null); void refetch(); }} disabled={isFetching}
        className="rounded bg-blue-600 px-3 py-2 text-sm text-white flex items-center gap-2">
        <RefreshCw size={16} />{isFetching ? "Memuat" : "Perbarui"}
      </button>
    </div>
    <div className="rounded border border-amber-800 bg-amber-950/30 p-3 text-sm flex gap-2">
      <ShieldAlert size={18} /> Semua item terkunci kecuali pilot DEV yang ditetapkan. Tandai satu item untuk melihat fingerprint dan alasan sebelum konfirmasi Owner.
    </div>
    {error && <div role="alert" className="rounded border border-red-700 p-3">
      Inventaris read-only DEV belum dapat diakses. Periksa kesiapan file host dan feature flag.
    </div>}
    {data && <>
      <p className="text-xs text-muted-foreground">
        Pembaruan: {new Date(data.generatedAt).toLocaleString("id-ID")}
      </p>
      {data.categories.map(group => <section key={group.id}
        className="rounded-lg border border-border overflow-hidden">
        <button className="w-full p-4 flex justify-between items-center bg-muted"
          aria-expanded={expanded.includes(group.id)}
          onClick={() => setExpanded(v => v.includes(group.id) ? v.filter(x => x !== group.id) : [...v, group.id])}>
          <div className="text-left"><strong>{group.title} ({group.items.length})</strong><div className="text-xs text-muted-foreground">{summarizeSizes(group.items.map(item => item.sizeDisplay))} · {group.items.filter(item => item.protected).length} dilindungi</div></div>
          {expanded.includes(group.id) ? <ChevronDown /> : <ChevronRight />}
        </button>
        {expanded.includes(group.id) && <div className="divide-y divide-border">
          {group.items.map((item, index) => <div key={JSON.stringify([group.id, index])}
            className="flex items-start gap-3 p-3 hover:bg-muted/40">
            <input type="checkbox" className="mt-1" disabled={true}
              checked={false} aria-label="Penghapusan terkunci" />
            <div className="flex-1 min-w-0">
              <div className="break-all text-sm font-medium">{group.id === "dev-artifacts" ? item.id.split("/").filter(Boolean).pop() || item.name : item.name}</div>
              <span className="text-xs font-medium">{item.protected ? "HOLD · Dilindungi" : "Menunggu audit"}</span>
              <div className="text-xs text-muted-foreground">
                {item.reason}{item.created ? " · " + item.created : ""}
              </div>
              <div className="text-xs text-muted-foreground font-mono break-all">
                {(item as typeof item & { resourceFingerprint?: string }).resourceFingerprint ? `Fingerprint ${(item as typeof item & { resourceFingerprint?: string }).resourceFingerprint}` : "Fingerprint belum tersedia · tetap HOLD"}
              </div>
            </div>
            <div className="shrink-0 flex flex-col items-end gap-2">
              <span className="text-sm font-medium">{item.sizeDisplay}</span>
              <button type="button"
                aria-pressed={selected.includes(JSON.stringify([group.id, index]))}
                disabled={isFetching || !!error}
                onClick={() => togglePreview(JSON.stringify([group.id, index]))}
                className="rounded border border-border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">
                {selected.includes(JSON.stringify([group.id, index])) ? "Batalkan preview" : "Tandai preview"}
              </button>
            </div>
          </div>)}
        </div>}
      </section>)}
      <section aria-label="Preview pemilihan storage" className="rounded border border-border p-4 space-y-3">
        <div className="flex justify-between items-center gap-2">
          <h2 className="font-semibold">Preview terpilih ({previewItems.length})</h2>
          <button type="button" disabled={!previewItems.length} onClick={() => setPreview(null)}
            className="rounded border border-border px-2 py-1 text-xs disabled:opacity-50">Bersihkan pilihan</button>
        </div>
        {previewItems.length === 0 ? <p className="text-sm text-muted-foreground">Tandai item untuk melihat ukuran dan alasan HOLD.</p> : <>
          <p className="text-sm">{summarizeSizes(previewItems.map(({ item }) => item.sizeDisplay))}</p>
          <ul className="divide-y divide-border">
            {previewItems.map(({ group, item, index }) => <li key={JSON.stringify([group.id, index])} className="py-2 text-sm">
              <div className="break-all font-medium">{group.id === "dev-artifacts" ? item.id.split("/").filter(Boolean).pop() || item.name : item.name}</div>
              <div className="text-xs text-muted-foreground">{group.title} · {item.sizeDisplay} · HOLD</div>
              <div className="text-xs text-muted-foreground">{item.reason}</div>
              <div className="text-xs text-muted-foreground font-mono break-all">
                {(item as typeof item & { resourceFingerprint?: string }).resourceFingerprint ? `Fingerprint ${(item as typeof item & { resourceFingerprint?: string }).resourceFingerprint}` : "Fingerprint belum tersedia · tidak dapat diajukan"}
              </div>
            </li>)}
          </ul>
        </>}
        <div className="rounded border border-border p-3 space-y-2">
          <strong className="text-sm">Konfirmasi Owner dan hapus worktree DEV</strong>
          <p className="text-xs text-muted-foreground">Pilih tepat worktree audit-pr912-635fc985 (PR #929). Satu konfirmasi Google Super Admin akan menghapus folder worktree bersih yang sudah merged, mempertahankan branch, dan mencatat receipt. Tidak perlu tanda tangan atau unggah file.</p>
          <button type="button" disabled={!pilotSelected || approvalBusy || isFetching}
            onClick={() => void confirmOwner()} className="rounded border border-border px-3 py-2 text-xs disabled:opacity-50">
            {approvalBusy ? "Memproses..." : "Konfirmasi Owner & Hapus"}
          </button>
          {approvalStatus && <p role="status" className="text-xs text-muted-foreground">{approvalStatus}</p>}
        </div>
        <p className="text-xs text-muted-foreground">Penghapusan hanya mencakup satu Git worktree DEV yang telah ditetapkan. Image, volume, branch, repository utama, rollback, OpenClaw, dan PROD tidak disentuh.</p>
      </section>
      <div className="flex justify-between items-center rounded border border-border p-4">
        <span>Penghapusan massal tidak tersedia</span>
        <button disabled className="rounded bg-muted px-4 py-2 text-sm cursor-not-allowed">
          Penghapusan batch dinonaktifkan
        </button>
      </div>
    </>}
  </div>;
}
