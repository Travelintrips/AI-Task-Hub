import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("mobile menu trigger is under its provider, visible only below md, and can close", () => {
  const layout = read("components/layout/app-layout.tsx");
  const sidebar = read("components/ui/sidebar.tsx");
  assert.match(layout, /<SidebarProvider><AppLayoutContent>/);
  assert.match(layout, /const \{ isMobile, setOpenMobile \} = useSidebar\(\)/);
  assert.match(layout, /<header className="[^"]*md:hidden">\s*<SidebarTrigger[^>]*aria-label="Buka menu navigasi"/);
  assert.match(layout, /<SidebarTrigger className="md:hidden h-10 w-10" aria-label="Tutup menu navigasi"/);
  assert.match(sidebar, /<Sheet open=\{openMobile\} onOpenChange=\{setOpenMobile\}/);
  assert.match(sidebar, /<SheetTitle>Menu navigasi<\/SheetTitle>/);
  assert.match(sidebar, /toggleSidebar\(\)/);
});

test("primary and secondary links and profile close mobile menu only", () => {
  const layout = read("components/layout/app-layout.tsx");
  assert.match(layout, /if \(isMobile\) setOpenMobile\(false\)/);
  assert.equal([...layout.matchAll(/<Link href=\{item.href\} onClick=\{closeMobileMenu\}/g)].length, 2);
  assert.match(layout, /<WouterLink href="\/profile" onClick=\{closeMobileMenu\}/);
  assert.match(layout, /onClick=\{logout\}/);
});

const labels = {
  "components/sla-badge.tsx": ['on_track:  { label: "Sesuai target"', 'due_soon:  { label: "Segera jatuh tempo"', 'overdue:   { label: "Terlambat"'],
  "pages/mini-form-analytics.tsx": ["Analisis Formulir", 'title="Total Sesi Penerimaan"', 'title="Tingkat Pengiriman"', "{d} hari"],
  "pages/driver-admin.tsx": ["Administrasi Pengemudi", "Total Pengemudi", "Dokumen Menunggu"],
  "pages/portal.tsx": ["Portal Pelanggan", "Nomor Pekerjaan (Opsional)"],
  "pages/fleet-dashboard.tsx": ["Biaya per Kilometer — Tren Bulanan", "Peringkat Pengemudi", 'type: "critical_alert", label: "Peringatan Kritis"'],
  "pages/conversation-tests.tsx": ['value="cases">Kasus Uji', 'value="runs">Riwayat Pengujian', 'value="gate">Gerbang Kualitas'],
  "pages/knowledge-base.tsx": ['value="intents"', "Master Tujuan Pesan", "Aturan Kata Kunci", "Templat Dokumen"],
  "pages/governance.tsx": ['value="routing"', "Pengarahan", "Matriks SLA", "Persetujuan"],
  "pages/training.tsx": ["Data Pelatihan", "Versi Instruksi"],
  "pages/ai-observability.tsx": ["Kondisi AI — Hari Ini", "/> Penggunaan", "/> Kesalahan"],
  "pages/ai-operations.tsx": ['id: "overview",     label: "Ringkasan"', 'id: "registry",    label: "Daftar Asisten"'],
  "pages/company-governance.tsx": ["Tata Kelola", "Skor Kondisi", "Audit Keamanan"],
  "pages/holding-dashboard.tsx": ['id: "health", label: "Skor Kondisi"', 'id: "alerts", label: "Peringatan"'],
  "pages/intake-sessions.tsx": ["Tidak ada sesi penerimaan ditemukan"],
  "pages/conversation-intake.tsx": ["Tidak ada sesi penerimaan"],
  "pages/creative-ai.tsx": ["Total Permintaan"],
  "pages/fleet-risk.tsx": ['ALL: "Semua", CRITICAL: "Kritis", HIGH: "Tinggi", MEDIUM: "Sedang", LOW: "Rendah"', 'filter === "ALL" ? rows : rows.filter((r) => r.risk_level === filter)', 'onClick={() => setFilter(level)}'],
  "pages/fleet-cost.tsx": ["← Ringkasan Armada"],
  "pages/fleet-route-profitability.tsx": ["← Ringkasan Armada"],
  "pages/fleet-fuel.tsx": ['value="benchmarks">Tolok Ukur'],
  "pages/fleet-tires.tsx": ["Siklus Pemakaian {criticalCount"],
  "pages/fleet-utilization.tsx": ['value="trips">Riwayat Perjalanan'],
  "pages/reports.tsx": ['value="team">Tim', 'value="customers">Pelanggan'],
  "pages/executive-command.tsx": ["Penerimaan Percakapan", "Gerbang Kualitas AI"],
};
for (const [path, expected] of Object.entries(labels)) {
  test(path + " localized display labels", () => {
    for (const label of expected) assert.ok(read(path).includes(label), label);
  });
}
