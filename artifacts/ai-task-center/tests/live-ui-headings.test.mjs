import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const headings = [
  ["src/pages/intake-sessions.tsx", "Sesi Penerimaan AI"],
  ["src/pages/conversation-intake.tsx", "Alur Penerimaan Pesan"],
  ["src/pages/document-intake.tsx", "Penerimaan dan Validasi Dokumen"],
  ["src/pages/mini-form-config.tsx", "Pengaturan Formulir"],
  ["src/pages/conversation-tests.tsx", "Rangkaian Pengujian Percakapan"],
  ["src/pages/ai-dispatcher.tsx", "Pembagian Pekerjaan AI"],
  ["src/pages/knowledge-base.tsx", "Panduan dan Pengetahuan"],
  ["src/pages/governance.tsx", "Aturan dan Hak Akses"],
  ["src/pages/training.tsx", "Pelatihan dan Umpan Balik AI"],
  ["src/pages/ai-observability.tsx", "Pemantauan Kinerja AI"],
  ["src/pages/creative-ai.tsx", "Kreasi AI — Pembuat Logo"],
  ["src/pages/customers-crm.tsx", "Pengelolaan Pelanggan"],
  ["src/pages/vendors.tsx", "Pusat Informasi Pemasok"],
  ["src/pages/vendor-review-admin.tsx", "Pemeriksaan Pendaftaran Pemasok"],
  ["src/pages/fleet-risk.tsx", "Skor Risiko Armada"],
  ["src/pages/fleet-cost.tsx", "Biaya per Kilometer"],
  ["src/pages/fleet-route-profitability.tsx", "Keuntungan Rute"],
  ["src/pages/fleet-fuel.tsx", "Analisis Bahan Bakar"],
  ["src/pages/fleet-tires.tsx", "Siklus Pemakaian Ban"],
  ["src/pages/fleet-utilization.tsx", "Pemakaian dan Ketersediaan Armada"],
  ["src/pages/purchasing-intelligence.tsx", "Analisis Pembelian"],
  ["src/pages/executive-intelligence.tsx", "Analisis Manajemen"],
  ["src/pages/executive-command.tsx", "Pusat Kendali"],
  ["src/pages/quotations.tsx", "Penawaran"],
  ["src/pages/audit-log.tsx", "Riwayat Aktivitas"],
  ["src/pages/export.tsx", "Ekspor dan Cadangan Data"],
  ["src/pages/onboarding.tsx", "Panduan Awal"],
  ["src/pages/company-governance.tsx", "Pusat Pengaturan Perusahaan"],
  ["src/pages/company-onboarding-factory.tsx", "Pendaftaran Perusahaan"],
  ["src/pages/holding-dashboard.tsx", "Ringkasan Grup"],
  ["src/pages/ai-operations.tsx", "Pusat Pengelolaan Asisten AI"],
];
for (const [path, label] of headings) test(path + " Indonesian heading", () => assert.ok(read(path).includes(label)));
test("technical navigation has distinct labels", () => {
 const layout = read("src/components/layout/app-layout.tsx");
 assert.ok(layout.includes('"Pusat Pemantauan": "Ringkasan Teknis"'));
 assert.ok(layout.includes('"AI Observability": "Pemantauan Kinerja AI"'));
});
test("task details use Indonesian action labels", () => {
 assert.ok(read("src/pages/ai-task-detail.tsx").includes("Kembali ke Daftar"));
 assert.ok(read("src/components/task-audit-panel.tsx").includes("Belum ada audit untuk pekerjaan ini."));
 assert.ok(read("src/components/shipment-tracking.tsx").includes("Pelacakan Pengiriman"));
});
