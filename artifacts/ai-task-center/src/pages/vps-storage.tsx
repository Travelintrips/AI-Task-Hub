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
  const [approvalFile, setApprovalFile] = useState<File | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<string>("");
  const [signingCommand, setSigningCommand] = useState<string>("");
  const [approvalBusy, setApprovalBusy] = useState(false);
  const selected = allowed && data && !error && !isFetching && preview?.snapshot === data
    ? preview.keys : [];
  const previewItems = data?.categories.flatMap(group =>
    group.items.flatMap((item, index) =>
      selected.includes(JSON.stringify([group.id, index])) ? [{ group, item, index }] : [],
    ),
  ) ?? [];

  async function requestOwnerPayload() {
    if (!token || previewItems.length !== 1) return;
    const { group, item } = previewItems[0];
    setApprovalBusy(true); setApprovalStatus("");
    try {
      const query = new URLSearchParams({ category: group.id, resourceId: item.id });
      const response = await fetch(`/api/system/vps-storage/owner-approval-payload?${query}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok || !body.payload) throw new Error(body.error || "Payload approval tidak tersedia");
      const blob = new Blob([JSON.stringify(body.payload, null, 2) + "\n"], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = "vps-storage-owner-permit.json";
      anchor.click(); URL.revokeObjectURL(url);
      setSigningCommand(typeof body.signingCommand === "string" ? body.signingCommand : "");
      setApprovalStatus("Payload dibuat. Tanda tangani secara lokal di DELL, lalu unggah envelope hasil tanda tangan. Private key tidak diunggah.");
    } catch (error) { setApprovalStatus(error instanceof Error ? error.message : "Gagal membuat payload"); }
    finally { setApprovalBusy(false); }
  }

  async function submitOwnerSignature() {
    if (!token || !approvalFile) return;
    setApprovalBusy(true); setApprovalStatus("");
    try {
      const envelope = JSON.parse(await approvalFile.text());
      const response = await fetch("/api/system/vps-storage/owner-approval", {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ envelope }), cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Persetujuan ditolak");
      setApprovalStatus(`Approval sintetis PASS · ${body.receiptCount} receipt · operasi resource ${body.resourceOperations}`);
      setApprovalFile(null);
    } catch (error) { setApprovalStatus(error instanceof Error ? error.message : "Verifikasi signature gagal"); }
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
      <ShieldAlert size={18} /> Semua item terkunci. Anda dapat menandai item untuk preview inventaris saja. Tidak ada penghapusan atau persetujuan yang diproses.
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
          <strong className="text-sm">Persetujuan Owner (simulasi tanpa penghapusan)</strong>
          <p className="text-xs text-muted-foreground">Pilih tepat satu item, buat payload, tanda tangani secara lokal di DELL menggunakan kunci Owner, lalu unggah envelope bertanda tangan. Private key tidak diunggah.</p>
          <button type="button" disabled={previewItems.length !== 1 || approvalBusy || isFetching}
            onClick={() => void requestOwnerPayload()} className="rounded border border-border px-3 py-2 text-xs disabled:opacity-50">
            {approvalBusy ? "Memproses..." : "Buat payload tanda tangan Owner"}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <input type="file" accept="application/json,.json" disabled={approvalBusy}
              onChange={event => setApprovalFile(event.target.files?.[0] ?? null)} aria-label="Pilih envelope tanda tangan Owner" />
            <button type="button" disabled={!approvalFile || approvalBusy}
              onClick={() => void submitOwnerSignature()} className="rounded border border-border px-3 py-2 text-xs disabled:opacity-50">
              Verifikasi approval & catat receipt
            </button>
          </div>
          {approvalStatus && <p role="status" className="text-xs text-muted-foreground">{approvalStatus}</p>}
          {signingCommand && <code className="block break-all rounded bg-muted p-2 text-xs">{signingCommand}</code>}
        </div>
        <p className="text-xs text-muted-foreground">Preview berdasarkan snapshot inventaris. Persetujuan ini hanya mencatat nonce dan receipt simulasi; tidak menghapus resource.</p>
      </section>
      <div className="flex justify-between items-center rounded border border-border p-4">
        <span>Penghapusan belum diotorisasi</span>
        <button disabled className="rounded bg-muted px-4 py-2 text-sm cursor-not-allowed">
          Hapus terpilih (menunggu verifikasi)
        </button>
      </div>
    </>}
  </div>;
}
