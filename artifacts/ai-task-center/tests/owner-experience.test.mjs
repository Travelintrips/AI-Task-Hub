import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const dashboard = read("src/pages/owner-dashboard.tsx");
const board = read("src/pages/ai-task-board.tsx");
const notificationsBell = read("src/components/notifications-bell.tsx");
const layout = read("src/components/layout/app-layout.tsx");
const detail = read("src/pages/ai-task-detail.tsx");
const messages = read("src/pages/messages.tsx");
const documents = read("src/pages/documents.tsx");
const team = read("src/pages/team.tsx");
const login = read("src/pages/login.tsx");
const html = read("index.html");
const legacyDashboard = read("src/pages/dashboard.tsx");
const legacyTasks = read("src/pages/tasks.tsx");
const setup = read("src/pages/setup.tsx");
const unifiedDashboard = read("src/pages/unified-dashboard.tsx");

test("five Owner summary cards are keyboard-accessible links to matching work filters", () => {
  for (const filter of ["all", "fresh", "working", "completed", "attention"]) {
    assert.ok(dashboard.includes('href="/ai-tasks?ownerFilter=' + filter + '"'));
  }
  assert.ok(dashboard.includes('aria-label={title + ": " + count + " pekerjaan. Buka daftar pekerjaan."}'));
  assert.match(dashboard, /focus-visible:ring-2/);
  assert.match(dashboard, /group-hover:border-blue-300/);
});

test("work list applies each Owner summary filter and can clear it", () => {
  assert.match(board, /const requestedOwnerFilter = initialParams\.get\("ownerFilter"\)/);
  assert.match(board, /ownerFilter !== "all"/);



  assert.match(board, /fresh: \["new", "new_inquiry", "pending"\]/);
  assert.match(board, /working: \["assigned", "in_progress", "processing", "waiting_customer", "waiting_vendor"\]/);
  assert.match(board, /completed: \["completed", "done", "paid"\]/);
  assert.match(board, /attention: \["failed", "blocked", "error", "needs_attention"\]/);
  assert.match(board, /setOwnerFilter\("all"\)/);
  assert.match(board, /Ringkasan: " \+ ownerFilterLabels\[ownerFilter\]/);
});

test("Owner-facing navigation and browser metadata use Indonesian labels", () => {
  for (const label of ["Beranda", "Pekerjaan", "Pesan Masuk", "Dokumen", "Tim", "Menu lainnya"]) {
    assert.ok(layout.includes(label), "missing navigation label: " + label);
  }
  assert.match(html, /<html lang="id">/);
  assert.match(html, /AI Task — Pusat Pekerjaan/);
  assert.match(login, /Kata sandi/);
});

test("common work, message, document and team actions are translated", () => {
  for (const phrase of ["Daftar Pekerjaan", "Buat Pekerjaan", "Muat Ulang", "Perlu perhatian"]) {
    assert.ok(board.includes(phrase), "missing work-list phrase: " + phrase);
  }
  for (const phrase of ["Kotak Pesan WhatsApp", "Muat Ulang", "Lihat Pekerjaan #"]) {
    assert.ok(messages.includes(phrase), "missing message phrase: " + phrase);
  }
  for (const phrase of ["Pemeriksaan Dokumen", "Unggah Dokumen", "Nama Berkas", "Nilai Pemeriksaan"]) {
    assert.ok(documents.includes(phrase), "missing document phrase: " + phrase);
  }
  assert.match(documents, /documentStatusLabel\(doc\.status\)/);
  for (const phrase of ["Anggota Tim", "Koordinator Impor", "Pengawas"]) {
    assert.ok(team.includes(phrase), "missing team phrase: " + phrase);
  }
});

test("work detail common actions and statuses use Indonesian wording", () => {
  for (const phrase of ["Kembali", "Penanggung Jawab", "Batas waktu", "Dokumen", "Unggah", "Pratinjau", "Riwayat Aktivitas"]) {
    assert.ok(detail.includes(phrase), "missing detail phrase: " + phrase);
  }
  assert.match(detail, /failed: "Gagal"/);
  assert.match(detail, /blocked: "Terhambat"/);
  assert.ok(team.includes("Anggota tim yang dapat menerima pembagian pekerjaan dari asisten AI"));
  assert.ok(messages.includes("Pastikan sambungan Fonnte sudah diatur pada menu Koneksi Sistem."));
});


test("legacy work views and setup remain readable in Indonesian", () => {
  for (const phrase of ["Nomor Pekerjaan", "Baru masuk", "Menunggu dokumen", "Tinggi", "Lulus"]) {
    assert.ok(legacyDashboard.includes(phrase), "missing legacy dashboard phrase: " + phrase);
  }
  for (const phrase of ["Pekerjaan", "Buat Pekerjaan Baru", "Judul Pekerjaan", "Penanggung Jawab", "Selesai"]) {
    assert.ok(legacyTasks.includes(phrase), "missing legacy work phrase: " + phrase);
  }
  assert.ok(setup.includes("Pengaturan awal sudah selesai"));
  assert.ok(setup.includes("AI Task — Pusat Pekerjaan"));
  assert.ok(unifiedDashboard.includes("Ringkasan Pekerjaan"));
  assert.ok(unifiedDashboard.includes("Buat / Kelola Pekerjaan"));
  assert.ok(unifiedDashboard.includes("Tanda Terima (ACK) Terverifikasi"));
});


test("Owner summary and recent work use the same active/archive visibility as the work list", () => {
  assert.ok(dashboard.includes('fetch("/api/ai-tasks/storage"'));
  assert.ok(dashboard.includes('storageMap.get(task.id) ?? "active"'));
  assert.ok(dashboard.includes("storageQuery.isSuccess"));
  assert.ok(dashboard.includes("const keys = activeTasks.map"));
  assert.ok(dashboard.includes("[...activeTasks].sort"));
  assert.ok(board.includes('storageMap.get(t.id) ?? "active"'));
});

test("notification bell uses Indonesian wording and relative-date locale", () => {
  assert.ok(notificationsBell.includes('import { id } from "date-fns/locale"'));
  assert.ok(notificationsBell.includes("locale: id"));
  assert.ok(notificationsBell.includes("Pekerjaan baru dari WhatsApp"));
  assert.ok(notificationsBell.includes("Pekerjaan prioritas tinggi"));
  assert.ok(notificationsBell.includes("Pekerjaan #${data.taskId}"));
  assert.ok(!notificationsBell.includes("Task baru dari WhatsApp"));
  assert.ok(!notificationsBell.includes("Task prioritas tinggi"));
});

test("remaining technical pages expose Indonesian labels instead of English UI copy", () => {
  const training = read("src/pages/training.tsx");
  const taskDetail = read("src/pages/task-detail.tsx");
  const purchasing = read("src/pages/purchasing-intelligence.tsx");
  const fleetDashboard = read("src/pages/fleet-dashboard.tsx");
  const fleetMaintenance = read("src/pages/fleet-maintenance.tsx");
  const intake = read("src/pages/conversation-intake.tsx");
  const coreChat = read("src/pages/ai-core-chat.tsx");

  assert.ok(training.includes('<SelectItem value="pending">Menunggu</SelectItem>'));
  assert.ok(training.includes('<SelectItem value="archived">Diarsipkan</SelectItem>'));
  assert.ok(training.includes("Akurasi Maksud"));
  assert.ok(training.includes("Log Prediksi"));
  assert.ok(!training.includes('<SelectItem value="pending">Pending</SelectItem>'));
  assert.ok(!training.includes("Filter intent..."));

  assert.ok(taskDetail.includes('<SelectItem value="in_progress">Sedang dikerjakan</SelectItem>'));
  assert.ok(taskDetail.includes('<SelectItem value="completed">Selesai</SelectItem>'));
  assert.ok(!taskDetail.includes('<SelectItem value="in_progress">In Progress</SelectItem>'));

  assert.ok(purchasing.includes('<TabsTrigger value="dashboard">Dasbor</TabsTrigger>'));
  assert.ok(purchasing.includes("Menunggu Tinjauan"));
  assert.ok(purchasing.includes("Dampak Anggaran"));
  assert.ok(!purchasing.includes('<TabsTrigger value="dashboard">Dashboard</TabsTrigger>'));
  assert.ok(!purchasing.includes("Pending Review"));

  assert.ok(fleetDashboard.includes("Dasbor Armada"));
  assert.ok(fleetDashboard.includes("Perbarui Risiko"));
  assert.ok(fleetMaintenance.includes("Menunggu Persetujuan"));
  assert.ok(!fleetMaintenance.includes("<strong>Pending</strong>"));

  assert.ok(intake.includes("Pekerjaan Dibuat"));
  assert.ok(intake.includes("Muat ulang"));
  assert.ok(coreChat.includes("function executionStatusLabel"));
  assert.ok(coreChat.includes('completed: "Selesai"'));
  assert.ok(coreChat.includes('blocked: "Terblokir"'));
});


test("Owner summary never presents unknown counts as zero or an all-clear status", () => {
  assert.match(dashboard, /const summaryReady = tasksQuery\.isSuccess && storageQuery\.isSuccess/);
  assert.match(dashboard, /\{summaryReady \? \(\s*<section aria-label="Ringkasan pekerjaan"/);
  assert.match(dashboard, /Ringkasan pekerjaan belum tersedia/);
  assert.match(dashboard, /\{!summaryReady \? \([\s\S]*?Status pekerjaan belum dapat dipastikan\.[\s\S]*?\) : summary\.attention > 0/);
  assert.match(dashboard, /<Link href="\/ai-tasks\?ownerFilter=attention">Periksa pekerjaan/);
});
