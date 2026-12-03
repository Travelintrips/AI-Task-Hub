# B001-05 — proposal orchestration awal dan fase 1 DELL

## Status dan batas paket

**SOURCE PROPOSAL ONLY. Persetujuan aktivasi B004 tidak mengaktifkan B005.**
Dokumen dan modul ini tidak mendaftarkan job, menjalankan SQL, mengambil lease,
menyalakan flag, menjalankan OpenClaw, atau mengubah Nginx saat dibaca/import.
Aktivasi dan eksekusi B005 harus lebih dahulu menyebut commit final, admission
reference yang nyata, pasangan konfigurasi Nginx/boot yang direview, dan lingkup
register → Owner link → enqueue → dispatch → normal failure → recovery → ACK.

CST Global Development SOP v1.0.0; sumber Core
231636835d4d24af0f7216ce7727875c3f498f3b, blob
2604b3c1abbc1e45d7d290c6b029a1205476a5f7. Gunakan commit penuh hasil review/merge
B005 untuk manifest source; jangan menganggap hash proposal awal sebagai commit
yang sudah aktif.

| Identitas | Nilai tetap |
| --- | --- |
| Project | CST-DEV, xssrfshdrtdfupgqwfdw |
| Batch yang sudah ada | cca69bba-0582-474b-aec8-1c478afbf09e |
| Job yang sudah ada | B001-05, Auto Recovery FAILED |
| Normal worker | gpt02-dev |
| Recovery worker | gpt02-dev-recovery |
| External ID dan idempotency key | batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05 |
| Callback setelah registrasi | b00105-owner-<UUID bridge aktual> |
| Producer transport | http://127.0.0.1:18181, dari VPS canonical saja |
| Skenario | B00105_TRANSIENT_EXIT75_V1 |

Modul menggunakan schema dan fungsi Supabase yang sudah ada. Tidak ada schema,
grant, principal Core, API publik producer, JWT Owner, atau receiver ACK baru.
Pembuatan bridge OPENCLAW tidak membuat command/task AI Core dan tidak mengisi
ai_task_id/core_task_id. Label dan callback bukan receipt kerja.

## CLI VPS, protected state, dan input yang exact

Adapter lengkap berada di scripts/dev/b00105-initial-cli.mjs; tidak perlu
menulis adapter baru saat aktivasi. CLI hanya menerima satu stage:
show-plan, register, dispatch, claim, atau fail. Tidak ada argumen URL,
env-file, directory, SQL, Owner JWT, DELL command, ACK atau reset state.

Path runtime tetap, belum dibuat oleh pekerjaan source-only ini:

| Path / nama file di runtime directory | Isi dan sumber |
| --- | --- |
| /etc/ai-task/b00105-initial-20261203 | Directory regular root:root 0700; disiapkan hanya saat instalasi yang disetujui |
| approved-source-plan.json | Objek lengkap hasil initialSourcePlan, dengan manifest dan commit final yang disetujui |
| owner-link-readback.json | Readback aktual dari Owner UI: batchId, jobKey, bridgeJobId, callbackId, status PENDING |
| native-worker-run.json | Bytes UTF-8 stdout JSON asli CLI OpenClaw, bukan JSON yang disusun dari template |
| attempt1.json | Salinan bytes asli file attempt1 DELL, tanpa perubahan line ending |
| observed-evidence.json | Observasi coordinator actual: path Windows attempt1, exitCode=75, secondAttemptAbsent=true, nativeReceiptSha256 |
| state.json | Journal private otomatis, termasuk private dispatch/normal leases; tidak diekspor |
| coordinator.lock | Lock exclusive otomatis; tidak dihapus otomatis bila ditinggal proses lain |
| register-result.json | Wrapper receipt registrasi resmi untuk Owner UI |
| claim-result.json | Hasil handoff pertama NORMAL_LEASE_HELD yang dipertahankan; bukan status baru pada re-entry |
| phase1-instruction.json | Prompt/plan tanpa credential yang boleh dipindahkan ke DELL |
| fail-result.json | Receipt failure pertama beserta input checkpoint yang dipertahankan |
| owner-checkpoint-input.json | Receipt UUID dan native projection actual untuk UI checkpoint |

Seluruh file regular root:root 0600, satu hardlink, tanpa symlink. CLI menolak
special permission bits, owner/mode yang salah, input di atas batas, FIFO,
pathname/descriptor yang berubah, dan perubahan size/mtime/ctime selama read.
Read dibatasi maxBytes+1; ENOENT setelah identitas sempat diamati adalah
reconciliation error, bukan state kosong. Directory parent /etc dan
/etc/ai-task juga harus root-owned dan tidak group/world writable.

Adapter memakai O_EXCL single-writer lock, fsync file, atomic rename dan fsync
directory. Tidak ada autounlock stale lock, penurunan permission, overwrite
env, atau pemulihan state secara spekulatif. State menyimpan intent sebelum
request dan memvalidasi planHash pada pembacaan ulang. Jangan mencetak state
atau memindahkan seluruh runtime directory ke DELL.

Payload phase1 yang tepat dan hash-nya disimpan bersama phase1Prepared dalam
satu durable state write. Jika CLI berhenti sebelum atau di antara penulisan
claim-result.json dan phase1-instruction.json, re-entry claim memvalidasi payload
tersimpan terhadap plan/scope yang dipin, lalu melengkapi artifact yang belum ada
di bawah lock yang sama. Respons tetap NORMAL_LEASE_ALREADY_HELD dengan
phase1AlreadyPrepared=true; lease, session, command dan handoff pertama tetap
sama. Tidak ada claim atau native launch kedua, dan sisa lease minimal tetap
450 detik. State legacy yang sudah prepared tetapi tidak memiliki payload/hash,
atau payload/hash yang berubah, memerlukan rekonsiliasi eksplisit.

Artifact yang sudah ada harus memiliki konten canonical JSON yang sama; bytes
file existing tidak ditulis ulang. Konten berbeda, termasuk JSON null, ditolak.
Envelope materialisasi internal tidak dicetak ke stdout. Aturan yang sama
menjaga fail-result.json dan owner-checkpoint-input.json: input/receipt yang sama
dapat melengkapi file yang belum ada tanpa POST /fail baru atau menimpa bukti.

CLI membaca hanya /etc/ai-task/development.env yang existing dan protected;
compose.development.env bukan sumber credential. Hanya producer token serta
tujuh key admission yang diperlukan dipilih secara literal di memory.
Tidak ada eval/interpolation/shell expansion, dan recovery token, receiver
token, DB URL maupun key lain tidak dipilih. Nilai process-only
AI_TASK_DEV_B00105_INITIAL_EXECUTE wajib true untuk stage mutasi; key yang sama
di file env tidak mengaktifkan CLI. Opt-in ini tidak menggantikan persetujuan
B005 dan tidak ditulis ke runtime env.

Sebelum tahap apa pun, CLI memeriksa HEAD checkout sama dengan sourceCommit
yang disetujui. Kedua source coordinator dan semua lima source worker harus
tracked serta tidak berbeda dari HEAD; SHA256 dan Git blob tiap entry manifest
juga dihitung ulang. Source yang berubah ditolak sebelum request.

### Penyiapan input setelah aktivasi disetujui

Gunakan source checkout pada commit penuh yang disetujui. Buat runtime directory
yang belum ada sebagai root:root 0700. Jika sudah ada, verifikasi isinya;
jangan menimpa untuk menghilangkan state pending. Generator manifest di bawah
menghasilkan approved-source-plan.json. Penulisan input memakai adapter yang
sama, bukan permission default editor:

~~~js
// Hanya pada instalasi B005 yang sudah disetujui, setelah plan konkret tersedia.
await mkdir('/etc/ai-task/b00105-initial-20261203', {mode:0o700});
const store = await openPrivateStore('/etc/ai-task/b00105-initial-20261203');
await store.withLock(() => store.write('approved-source-plan.json', plan));
~~~

mkdir gagal bila directory sudah ada; jangan mengubahnya menjadi overwrite
otomatis. Untuk input berikutnya, buka store yang sama dan tulis hasil
observasi yang sudah diverifikasi di bawah withLock. Contoh bentuk input
readback setelah Owner link:

~~~json
{
  "batchId":"cca69bba-0582-474b-aec8-1c478afbf09e",
  "jobKey":"B001-05",
  "bridgeJobId":"<UUID bridge aktual>",
  "callbackId":"b00105-owner-<UUID bridge aktual>",
  "status":"PENDING"
}
~~~

File native-worker-run.json dan attempt1.json disalin sebagai bytes asli
dengan mode0600, bukan melalui serialisasi ulang JSON. Setelah penyalinan,
coordinator membuat observed-evidence.json dari observasi nyata:

~~~json
{
  "path":"C:\\Users\\user\\AppData\\Local\\AI-Core\\b00105-evidence\\<UUID bridge aktual>.attempt1.json",
  "exitCode":75,
  "secondAttemptAbsent":true,
  "nativeReceiptSha256":"<SHA256 bytes asli native-worker-run.json>"
}
~~~

### Perintah CLI per tahap, hanya setelah persetujuan

Jalankan dari checkout bersih pada commit yang sama dengan approved source
plan. Ini daftar perintah untuk handover; tidak dijalankan dalam persiapan:

~~~sh
node scripts/dev/b00105-initial-cli.mjs show-plan
AI_TASK_DEV_B00105_INITIAL_EXECUTE=true node scripts/dev/b00105-initial-cli.mjs register
~~~

Setelah Owner link dan guarded managed enqueue yang dijelaskan berikut:

~~~sh
AI_TASK_DEV_B00105_INITIAL_EXECUTE=true node scripts/dev/b00105-initial-cli.mjs dispatch
AI_TASK_DEV_B00105_INITIAL_EXECUTE=true node scripts/dev/b00105-initial-cli.mjs claim
~~~

Hanya setelah actual DELL phase1, salinan artifact/native serta observasi
independen tersedia:

~~~sh
AI_TASK_DEV_B00105_INITIAL_EXECUTE=true node scripts/dev/b00105-initial-cli.mjs fail
~~~

Opt-in berlaku pada satu process, bukan export/persist konfigurasi.
CLI register mengeluarkan wrapper yang dapat ditinjau UI; claim hanya
mengeluarkan lokasi phase1-instruction.json yang aman dan leaseUntil;
fail mengeluarkan lokasi owner-checkpoint-input.json yang aman. Semua stage
juga menyimpan hasil aman di <stage>-result.json. Tidak ada token di stdout.
CLI tidak pernah menjalankan SQL, Owner link, OpenClaw, recovery consumer,
renew/reset lease, result, ACK atau direct batch PATCH.

Modul scripts/dev/b00105-initial-orchestration.mjs tetap import-only dan
menyediakan tahap eksplisit tersebut. B005_ENQUEUE_SQL hanya konstanta untuk
langkah managed Supabase terpisah. Tidak ada DB credential loader.

## Urutan awal resmi setelah persetujuan B005

1. **Review keadaan aktual.** Owner membaca ulang batch B005 PENDING, belum ada
   bridge/link/outbox yang bertentangan, B004 PASS dengan evidence, tidak ada
   job RUNNING/PARTIAL/FAILED/BLOCKED. Jika keadaan berbeda, rekonsiliasi objek
   yang sudah ada; jangan membuat batch/job pengganti.

2. **Register internal secara idempoten.** register mengirim POST
   /api/bridge/jobs pada loopback canonical, dengan source OPENCLAW, externalId
   dan idempotencyKey tetap di tabel, title Auto Recovery FAILED.
   Server mengembalikan receipt registrasi resmi dan bridge QUEUED. Modul
   mempertahankan respons itu tanpa mengubahnya:

   ~~~json
   {
     "stage": "REGISTERED",
     "registrationReceipt": {
       "accepted": true,
       "created": true,
       "task": {
         "id": "<UUID bridge aktual>",
         "source": "OPENCLAW",
         "external_id": "batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05",
         "status": "QUEUED",
         "created_at": "<timestamp server>"
       }
     },
     "plan": {
       "kind": "B00105_INITIAL_PLAN",
       "batchId": "cca69bba-0582-474b-aec8-1c478afbf09e",
       "jobKey": "B001-05",
       "bridgeJobId": "<UUID bridge aktual>",
       "callbackId": "b00105-owner-<UUID bridge aktual>",
       "sourceCommit": "<commit penuh yang disetujui>",
       "admissionId": "<referensi persetujuan yang nyata>"
     }
   }
   ~~~

   Re-entry dengan private state yang tersimpan tidak meregistrasi ulang.
   Jika respons registrasi hilang, key yang sama dapat direkonsiliasi melalui
   registrasi server yang idempoten; tidak pernah mengganti key. Objek plan
   adalah turunan identitas, bukan bukti run/ACK.

3. **Owner link melalui UI yang terautentikasi.** Masukkan receipt resmi dan
   callback di atas. UI/Owner membaca ulang identitas, lalu memakai endpoint
   existing POST /api/autonomous-batches/<batch>/jobs/B001-05/bridge-link.
   Bukan JWT buatan coordinator. Catat readback aktual:
   batchId, jobKey, bridgeJobId, callbackId, status PENDING. Modul dispatch
   memerlukan readback ini; server tetap otoritatif untuk link/outbox.

4. **Enqueue guarded yang sudah ada.** Dengan kewenangan managed Supabase
   CST-DEV yang disetujui, panggil tepat satu fungsi existing:

   ~~~sql
   SELECT public.autonomous_batch_enqueue_verified_successor(
     'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid,
     'B001-04',
     'B001-05'
   ) AS enqueued;
   ~~~

   Perlu hasil enqueued=true. Fungsi memeriksa predecessor PASS+evidence,
   successor PENDING, tidak ada pekerjaan aktif/gagal/blocked dan tidak ada
   successor PENDING yang dilompati. Tidak ada trigger yang otomatis
   meng-enqueue B005 ketika B004 PASS. Jangan INSERT outbox atau mengubah
   status/lease secara manual. Ini langkah mutasi terpisah; dokumen ini tidak
   mengizinkan atau mengeksekusinya.

5. **Dispatch dan konfirmasi internal.** dispatch(ownerLinkReadback) memanggil
   POST /api/bridge/dev/batches/<batch>/jobs/B001-05/dispatch-claim dengan
   leaseSeconds=180, lalu dispatch-confirm dengan private token yang sama.
   Token tetap di private state VPS. Sebelum normal claim, modul memeriksa
   queue resmi GET /api/bridge/dev/openclaw-batch-queue?batchId=<batch>:
   tepat bridge yang terdaftar, exact externalId, status QUEUED/WAITING_FOR_WORKER,
   dan server hanya menampilkan batch PENDING + outbox DELIVERED.

6. **Normal claim sekali.** claim mengirim POST /api/bridge/jobs/<bridge>/claim
   dengan owner=gpt02-dev dan leaseSeconds=600. Validasi receipt aktual,
   normal owner, fencing token, status RUNNING, dan sisa lease minimal 450 detik.
   Private token tidak menjadi bagian plan DELL. Modul mempersist payload dan
   hash handoff bersama prepared marker sebelum mengembalikan phase1. Re-entry
   hanya dapat melengkapi artifact handoff pertama yang identik secara konten
   canonical JSON; tidak mengambil lease baru atau mengizinkan launch kedua.

7. **Jalankan fase 1 DELL berikut tepat sekali**, simpan raw native JSON tanpa
   rekonstruksi ID, lalu coordinator memverifikasi artefak dan laporan.

8. **Kirim fail internal setelah verifikasi nyata.** reportFailure menerima
   workerRun native aktual serta observedEvidence berisi path, bytes UTF-8
   yang benar-benar dibaca coordinator, exitCode aktual 75, dan
   secondAttemptAbsent=true yang benar-benar diamati.
   Modul memeriksa source/command/operation, hash file, artifact attempt1,
   dan native projection sebelum POST /api/bridge/jobs/<bridge>/fail.
   eventId tetap b00105-worker-failed:<runId aktual>; reason dibangun oleh
   b005FailureReason, bukan narasi sukses buatan.
   Panggilan pertama harus menghasilkan receipt UUID dan status FAILED.

9. **Owner checkpoint melalui UI.** Hasil tahap berisi ownerCheckpointInput:
   bridgeJobId, callbackId, failureReceiptId aktual dan workerRun projection
   aktual. UI membaca updated_at terbaru sendiri sebelum POST failure-checkpoint.
   Producer /fail saja belum mengubah status batch menjadi FAILED.

10. **Tunggu expiry asli.** /fail tidak menghapus lease_until. Jangan renew
    setelah failure, memendekkan lease, mengubah jam DB atau menghapus token.
    Recovery hanya mulai ketika preflight B005 yang sah menyatakan eligible,
    setelah expiry server yang asli dan checkpoint Owner tervalidasi. Kemudian
    pakai consumer recovery B005 yang terpisah, satu result, ACK receiver
    independen, dan Owner functional acceptance.

## Manifest source dan paket DELL yang exact

Source root tetap:

    C:\Users\user\AppData\Local\AI-Core\b00105-source\<full-40-hex-reviewed-commit>\

Manifest source-manifest.json memuat kind B00105_SOURCE_MANIFEST, sourceCommit,
serta tepat lima entry path/gitBlob/sha256 dalam urutan B005_SOURCE_FILES:

| File relatif | Kegunaan |
| --- | --- |
| scripts/dev/b00105-controlled-recovery-probe.mjs | Operasi QA attempt1/attempt2 yang sama |
| scripts/dev/batch-failed-recovery-consumer.mjs | Consumer recovery B005 berikutnya |
| scripts/dev/batch-partial-recovery-consumer.mjs | Konfigurasi/transport dan sanitasi environment existing |
| artifacts/api-server/src/lib/b00105-failed-recovery.mjs | Kontrak failure/recovery dan hashing |
| artifacts/api-server/src/lib/b00104-worker-evidence.mjs | Native projection dan canonical JSON |

Coordinator mengambil bytes dari commit final yang disetujui, bukan dari
working tree yang masih berubah:

~~~js
const files = Object.fromEntries(B005_SOURCE_FILES.map(path => [
  path, execFileSync('git', ['show', approvedFullCommit + ':' + path], {cwd: sourceCheckout})
]));
const manifest = buildInitialSourceManifest(approvedFullCommit, files);
const manifestBytes = canonicalJson(manifest) + '\n';
const plan = initialSourcePlan({
  sourceCommit: approvedFullCommit,
  node: observedExistingDellNodePath,
  admissionId: actualApprovedAdmissionReference,
  manifest,
});
~~~

Salin kelima bytes asli dengan struktur relatif yang sama dan manifestBytes
ke source root itu. Jangan menulis ulang line endings atau overwrite source
yang hash-nya berbeda. Cocokkan setiap Git blob dan SHA256 setelah penyalinan.
Hash manifest dihitung atas bytes UTF-8 canonical JSON dengan satu LF terakhir;
plan.manifestSha256 menjadi pin out-of-band di prompt.

Node DELL yang sebelumnya digunakan B004 adalah
C:\Users\user\AppData\Local\OpenClaw\deps\node24-compatible\node-v24.22.1-win-x64\node.exe.
Verifikasi path Node dan CLI OpenClaw existing sebelum aktivasi; jangan install
runtime/CLI baru. Source commit, node path, command, operation ID dan evidence
path harus sama pada fase awal maupun recovery. Tidak ada test fixture di
manifest worker dan fixture tidak boleh dipakai sebagai native receipt.

## Fase 1 nyata di DELL

Coordinator menyiapkan initialPhase1Instruction(plan, bridgeId), tanpa token
producer/lease/receiver. Instruction memuat source-manifest pin, command dan
result contract. Jalur tetap Desktop Commander → CLI OpenClaw existing →
native read/exec. Gunakan agent gpt02-dev dan session key:

    batch-cca69bba-0582-474b-aec8-1c478afbf09e-B001-05-initial

Argumen CLI adalah agent --agent gpt02-dev --session-key <nilai di atas>
--message <JSON instruction> --timeout 420 --json, melalui spawn shell:false.
Gunakan workerEnvironment existing untuk menghapus AI_TASK_*, SUPABASE_*,
DATABASE_URL, SESSION_SECRET dan PGPASSWORD dari child environment. Pertahankan
profil/auth OpenClaw yang memang sudah disetujui. Native CLI stdout disimpan
utuh sebagai evidence private; jangan mengubah runId/turnId/sessionId.

Langkah worker yang diwajibkan instruction:

1. Baca manifest dan verifikasi pin manifest, commit serta semua hash source.
2. Pastikan <bridge>.attempt1.json, <bridge>.attempt2.json dan <bridge>.lock
   belum ada di b00105-evidence. Jika ada, berhenti untuk rekonsiliasi.
3. Dari source root versi tersebut, panggil Node existing tepat sekali dengan
   args: scripts/dev/b00105-controlled-recovery-probe.mjs <bridge> <commit>.
4. Ukur exit **probe** 75; CLI OpenClaw pembungkus dapat exit0 karena turn
   selesai dengan laporan failure yang sah. Jangan mencampur dua exit code.
5. Baca attempt1 nyata dan hitung SHA256 file; pastikan attempt2 tetap tidak ada.
   Probe harus melaporkan attempt=1, cached=false, effectPerformed=false.
6. Kembalikan satu JSON B00105_FAILED_CHECKPOINT dengan outcome FAILED,
   classification TRANSIENT, code CONTROLLED_TRANSIENT_EXIT75 dan fakta aktual.
   Native terminal receipt berasal dari OpenClaw, bukan dari template JSON.

File yang dibuat oleh probe:

    C:\Users\user\AppData\Local\AI-Core\b00105-evidence\<bridge>.attempt1.json

Ini kegagalan QA terkontrol yang memang disetujui, bukan klaim kegagalan bisnis
spontan. Attempt2 adalah satu efek QA terukur pada recovery, tidak mengulang
side effect bisnis. Worker tidak memanggil producer API, DB, claim/result/ACK,
tidak mengubah settings, tidak membaca credential/env, dan tidak menjalankan
B001-01–04 atau B001-06–12.

Coordinator membaca kembali file nyata melalui DELL setelah native turn,
mencocokkan observed process exit, source manifest, command, original run/session
dan file hash. Hash/projection sendiri bukan autentikasi OpenClaw. Jangan
menyusun laporan worker dari fixture atau mengarang hash setelah teks worker.

## Timeout, retry dan rekonsiliasi

| Keadaan | Perilaku |
| --- | --- |
| Registrasi tidak pasti | Gunakan identitas/key yang sama; server idempotent. Jangan membuat key baru. |
| Dispatch claim/confirm tidak pasti | Berhenti; intent private dipertahankan. Baca state outbox existing secara read-only sebelum tindakan lain. |
| Normal claim tidak pasti | Jangan claim ulang. Rekonsiliasi lease/receipt existing tanpa mencetak token. |
| CLI berhenti saat materialisasi handoff | Re-entry claim memulihkan artifact yang belum ada dari payload/hash durable, mempertahankan first claim-result dan syarat lease; tidak claim/launch ulang. |
| Artifact handoff/checkpoint existing berbeda | Tolak dan rekonsiliasi; jangan overwrite atau menghapus file agar retry lolos. |
| Native turn tidak pasti | Jangan jalankan probe/turn kedua. Periksa session/native receipt dan artefak yang ada. |
| Probe exit selain 75 atau artifact lama | Jangan submit controlled failure. Simpan fakta BLOCKED untuk rekonsiliasi. |
| Normal lease habis sebelum /fail | Modul menolak pengiriman. Jangan reset/renew/rekayasa expiry untuk menyelamatkan laporan. |
| /fail tidak pasti atau unexpected duplicate | Jangan POST kedua otomatis. Verifikasi event dan payload actual read-only sebelum handoff berikutnya. |
| Receipt /fail tersimpan dan input sama | Modul mengembalikan receipt yang sama tanpa POST baru. |
| Native report/artefak berbeda pada replay | Tolak input berubah; evidence awal tetap dipertahankan. |

State pending tidak boleh dihapus hanya agar retry lolos. Generic /fail server
saat ini memeriksa event ID pada replay tanpa membandingkan reason; karena itu
unexpected duplicate memerlukan rekonsiliasi payload asli. Tidak ada fallback
ke SQL status update, fabricated checkpoint, receiver ACK sendiri, atau public
producer prefix.

## Verifikasi source-only

Perintah verifikasi modul ini:

    node --test scripts/dev/b00105-initial-orchestration.test.mjs scripts/dev/b00105-initial-cli.test.mjs

Dua puluh tiga test lokal (16 protocol +7 adapter/CLI) PASS memakai state
in-memory, directory sementara yang terisolasi, HTTP mock, native fixture dan
credential palsu.
Test tidak mengakses jaringan, hosted DB atau OpenClaw. Cakupan bermakna:
default-off, exact source manifest, stable registration/callback, private
lease isolation, durable intent, uncertain delivery tanpa claim ulang, actual
artifact/exit correlation, expiry asli, replay failure, dan loopback-only
transport tanpa redirect/ACK; protected bounded/stable read, special-mode/link
rejection, lock exclusivity, atomic persistence, deletion race dan reviewed
HEAD binding seluruh dependency. Fault tests juga menguji interruption sebelum
dan di antara artifact handoff, payload/hash durable yang hilang atau berubah,
konten existing yang berbeda, JSON null, expiry lease, first receipt yang tetap,
dan materialisasi Owner checkpoint tanpa POST baru. Kelulusan test bukan bukti
aktivasi atau worker B005 live.
