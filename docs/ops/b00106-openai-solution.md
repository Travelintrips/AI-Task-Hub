# B001-06 — solusi OpenAI diteruskan ke OpenClaw

## Tujuan dan status bukti

B001-06 membuktikan bahwa kegagalan nyata menghasilkan solusi dari model OpenAI
yang sudah digunakan oleh `gpt02-dev`, lalu solusi tersebut dijalankan oleh run
OpenClaw yang berbeda. Job memakai satu operasi QA terbatas: validator JSON
menemukan UTF-8 BOM, solver memilih satu tindakan yang diizinkan, dan executor
memperbaiki salinan tanpa mengganti input asli.

Kelulusan tes source tidak menetapkan PASS pada job. PASS fungsional memerlukan
tiga run native yang nyata, bukti file, receipt server, ACK penerima independen,
dan penerimaan melalui kewenangan Owner yang sudah ada. Dokumen ini tidak
merupakan receipt eksekusi live.

| Cakupan | Nilai tetap |
| --- | --- |
| Project | CST-DEV `xssrfshdrtdfupgqwfdw` |
| Batch | `cca69bba-0582-474b-aec8-1c478afbf09e` |
| Job | `B001-06` |
| Worker | `gpt02-dev` |
| External identity | `batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06` |
| Callback | `b00106-owner-<bridge UUID aktual>` |
| Scenario | `B00106_JSON_BOM_REMEDIATION_V1` |
| API producer | Loopback VPS `http://127.0.0.1:18181` |

Prasyaratnya adalah B001-05 berstatus PASS dengan checkpoint
`FUNCTIONAL_COMPLETE_B00105` dan bukti penerimaan fungsionalnya. B001-04 dan
B001-05 yang telah selesai tidak dijalankan ulang.

## Sumber dan admission

Admission secara default nonaktif. Konfigurasi yang diperlukan ialah lingkungan
DEV, project yang tepat, release ID, commit source penuh, nama model OpenAI yang
sudah ada, dan path binary Node yang sudah dipakai di DELL. Server memvalidasi
konfigurasi ini sebelum mengizinkan lifecycle B001-06.

Server memerlukan `NODE_ENV=development`, `APP_ENV=development`,
`AI_TASK_DEV_B00106_ENABLED=true`, `AI_TASK_DEV_B00106_PROJECT_REF` dengan
project pada tabel di atas, serta `AI_TASK_DEV_B00106_RELEASE_ID`,
`AI_TASK_DEV_B00106_SOURCE_COMMIT`, `AI_TASK_DEV_B00106_OPENAI_MODEL`, dan
`AI_TASK_DEV_B00106_NODE_BIN` dari release aktual. Flag
`AI_TASK_DEV_B00106_EXECUTE` hanya mengaktifkan tahap CLI VPS yang disebutkan
di bawah; flag worker terpisah hanya mengaktifkan launcher DELL. Pertahankan
konfigurasi B001-04/B001-05 yang sudah berjalan.

Admission menyimpan nama model native tanpa suffix profile. Preflight
`agents list --json` menerima referensi exact `openai/<model>` atau referensi
yang sama dengan suffix profile existing `@openai:<profile>`. Suffix tidak
mengubah provider/model yang diterima dari requested/effective/responseModel
native; ketiganya tetap harus cocok persis dengan konfigurasi admission.

Catat versi dan sumber CST Global Development SOP, commit aplikasi, kandidat
worker, hasil AI Task DEV Verify pada SHA yang tepat, serta release operasional.
Gunakan SOP v1.0.0 dari Core source
`231636835d4d24af0f7216ce7727875c3f498f3b` sebagai baseline yang telah diperiksa;
perubahan SOP berikutnya perlu diperiksa ketika ditemukan.

Manifest worker memuat hash bytes dari tiga file pada commit kandidat:

- `artifacts/api-server/src/lib/b00106-openai-solution.mjs`
- `scripts/dev/b00106-qa-operation.mjs`
- `scripts/dev/b00106-openai-solution-worker.mjs`

Materialisasikan source dari commit yang sudah diperiksa. Launcher dan worker
memeriksa manifest serta ketiga file sebelum native execution. Jangan menyalin
fixture tes sebagai evidence, mengisi placeholder dengan hasil yang diharapkan,
atau menyimpulkan provenance model dari konfigurasi agent saja.

## Kewenangan yang digunakan

| Pelaksana | Tanggung jawab |
| --- | --- |
| Owner | Menautkan bridge asli dan menerima hasil fungsional melalui sesi aplikasi yang sah. |
| Koordinator VPS | Memakai producer credential yang sudah ada untuk register, dispatch, claim, dan pencatatan bukti. |
| OpenClaw DELL | Menjalankan fase native dengan source, operasi, release context, dan waktu eksekusi yang dibatasi. |
| Penerima independen | Memeriksa bytes dan rantai receipt, kemudian memakai ACK credential terpisah hanya di VPS. |

Token producer, ACK, database, dan sesi Owner tidak masuk ke instruksi worker.
Private lease token tetap di VPS; release context hanya memuat hash fence dan
waktu kedaluwarsanya. OpenClaw menggunakan konfigurasi default yang sudah ada;
override state/config/profile dan credential aplikasi lain dibuang dari
lingkungan child. Tidak ada principal, provider, grant, atau pesan eksternal
baru dalam alur ini.

## Persiapan bridge dan dispatch

1. Periksa admission, source, CI, dan prasyarat B001-05 secara aktual.
2. Register bridge melalui producer resmi memakai external identity dan
   idempotency key tetap. Persist receipt sebelum melanjutkan. Respons yang
   tidak diketahui tidak boleh diikuti register kedua secara buta.
3. Tautkan UUID dan callback aktual melalui Owner UI. Periksa kembali row
   B001-06 masih PENDING dengan pasangan bridge/callback yang sama.
4. Enqueue memakai fungsi yang sudah ada dan sudah memvalidasi predecessor:

   ```sql
   SELECT public.autonomous_batch_enqueue_verified_successor(
     'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid,
     'B001-05',
     'B001-06'
   ) AS enqueued;
   ```

   Ini adalah pemanggilan fungsi guarded melalui akses managed yang sah.
   Koordinator hanya mengekspor teks `B006_ENQUEUE_SQL`; ia tidak mengeksekusi
   SQL, menulis status langsung, atau membuat outbox pengganti.
5. Panggil dispatch claim dan confirm resmi. Native phase baru boleh dimulai
   setelah konfirmasi delivery tersimpan dan current normal claim diterima.

Semua mutasi mempunyai intent persisten sebelum request. Journal yang sudah ada
harus dibedakan dari file yang belum ada. JSON null, tipe salah, langkah rusak,
atau rencana berbeda merupakan kondisi rekonsiliasi, bukan alasan membuat
journal baru.

## CLI dan penyerahan antarperangkat

Semua perintah VPS berikut dijalankan dari checkout rilis yang HEAD dan file
terlacaknya cocok dengan kandidat yang sudah diperiksa. Direktori state tetap
`/etc/ai-task/b00106-openai-solution`, dimiliki root dengan mode 0700; setiap
input dan journal berisi JSON pada file root 0600. `plan.json` berisi
`{config, manifest}` aktual. Jangan menampilkan `state.json` atau environment
kanonis karena keduanya dapat memuat lease/credential privat.

Pemeriksaan awal tidak mengaktifkan HTTP atau native worker:

```sh
node scripts/dev/b00106-openai-solution-cli.mjs show-plan
node scripts/dev/b00106-openai-solution-cli.mjs inspect
```

Sesudah release operasional, tahap koordinator memakai opt-in eksplisit:

```sh
AI_TASK_DEV_B00106_EXECUTE=true node scripts/dev/b00106-openai-solution-cli.mjs register
AI_TASK_DEV_B00106_EXECUTE=true node scripts/dev/b00106-openai-solution-cli.mjs dispatch
AI_TASK_DEV_B00106_EXECUTE=true node scripts/dev/b00106-openai-solution-cli.mjs initial
```

Jalankan tahap itu berurutan sesuai prasyarat, bukan sebagai satu skrip tanpa
pemeriksaan. Antara register dan dispatch diperlukan Owner link, hasil
`owner-link-readback.json`, dan enqueue guarded yang dijelaskan di atas. Bentuk
readback ialah `{batchId, jobKey, status, bridgeJobId, callbackId}`, seluruhnya
berasal dari row yang benar-benar tersimpan.

`initial` memperoleh claim aktual dan menghasilkan `handoff-initial.json`.
Koordinator tidak mengasumsikan transport DELL tersedia. Orchestrator luar yang
sudah diotorisasi menyalin bytes handoff itu secara persis ke
`C:\Users\user\AppData\Local\AI-Core\b00106-evidence\<operationId>\initial-instruction.json`,
memeriksa kembali hash, source, waktu, dan ketidakadaan native intent sebelumnya,
lalu menjalankan worker DELL satu kali. Gunakan binary Node dan source root dari
plan yang telah diperiksa, serta CLI OpenClaw yang sudah ada:

```powershell
$env:AI_TASK_DEV_B00106_WORKER_EXECUTE = 'true'
try {
  & $b006Node "$b006SourceRoot\scripts\dev\b00106-openai-solution-worker.mjs" initial $b006OperationId $b006SourceCommit
} finally {
  Remove-Item Env:\AI_TASK_DEV_B00106_WORKER_EXECUTE -ErrorAction SilentlyContinue
}
```

Variabel `$b006Node`, `$b006SourceRoot`, `$b006OperationId`, dan
`$b006SourceCommit` harus diisi dari release/claim aktual; tidak boleh diganti
dengan contoh fixture. `OPENCLAW_CLI_PATH` dikonsumsi oleh parent wrapper untuk
CLI existing dan tidak diwariskan sebagai override ke child native.

Worker menyimpan `{phase}-native-intent.json`, raw
`{phase}-native.stdout.json`, `{phase}-native.capture.json`, serta
`{phase}-native.receipt.json` di direktori operasi yang sama. Capture ini tidak
menggantikan pemeriksaan file QA atau receipt server.

Pemeriksa independen mengukur artifact nyata dan provenance native, kemudian
menyimpan `observed-initial.json` di VPS. Bentuknya `{workerRun, observation}`;
observation awal berisi `exitCode`, `artifactBytes`, `originalSha256`, dan
`outputAbsent`, semuanya berdasarkan pengamatan aktual. Setelah itu:

```sh
AI_TASK_DEV_B00106_EXECUTE=true node scripts/dev/b00106-openai-solution-cli.mjs observe-initial
AI_TASK_DEV_B00106_EXECUTE=true node scripts/dev/b00106-openai-solution-cli.mjs initial
```

Panggilan `initial` kedua menggunakan hasil native yang telah dipersist untuk
mencatat failure resmi. Ia tidak menjalankan native kedua. Jangan memanggilnya
sebelum `observe-initial` berhasil, atau bila identity/hash observation berbeda.

Setelah normal lease berakhir alami, pola solver adalah `solve`, handoff ke
`solve-instruction.json`, satu native worker dengan argumen `solve`, simpan
`observed-solve.json`, `observe-solve`, lalu `solve` untuk mencatat plan resmi.
Observation solver memuat `solutionBytes` canonical dari solusi model aktual.
Jika `solve` mengembalikan status waiting, gunakan expiry server tersebut;
jangan membuat claim baru atau memperpanjang lease.

Tahap `execute` pertama menyiapkan `solution-handoff.json`. Salin hanya bytes
solusi yang tercatat ke `solution.json` DELL dan persist pengukuran
`solution-file-readback.json` berupa `{path, sha256}`. Lanjutkan `execute` untuk
mematerialisasikan `handoff-execute.json`, jalankan native executor sekali,
kemudian simpan `observed-execute.json`, panggil `observe-execute`, dan panggil
`execute` untuk menyerahkan result. Observation akhir berisi `exitCode`,
`artifactBytes`, `originalSha256`, `outputSha256`, dan `solutionBytes` aktual.

Tahap observasi mengadopsi hasil dari intent yang sama. Penggunaan CLI kembali
untuk meneruskan journal tidak berarti mengirim ulang request atau native call.
Gunakan `inspect` untuk melihat langkah completed/pending tanpa membuka token.

Receiver mempunyai input terpisah: `receiver-preflight.json` dari readback
server yang baru, `receiver-observed.json` berisi observation ketiga fase, dan
`receiver-identity.json` berisi `{receiver}` independen. Perintah
`receiver-verify` menghasilkan `receiver-ack-input.json` setelah pemeriksaan;
perintah itu tidak membaca atau mengirim credential producer/ACK/Owner.
Pengiriman ACK tetap merupakan langkah penerima independen yang terpisah dan
hanya boleh dilakukan sesudah pemeriksaan penuh serta release operasional.

## Tiga fase native

### 1. Kegagalan awal

Normal claim memakai owner `gpt02-dev`. Instruksi dibentuk dari respons claim
aktual dan menyatakan bahwa otorisasi eksekusi saat ini sudah aktif. Instruksi
memuat phase, operation ID, source commit, release ID, hash fence, waktu terbit,
dan expiry yang cocok dengan lease tersebut.

Native worker menjalankan command `initial` yang tetap. Validator harus benar-
benar menghasilkan exit 65 dan `JSON_PARSE_ERROR`. Simpan `original.json` dan
`attempt1.json`, ukur hash bytes, dan periksa bahwa output perbaikan belum ada.
Metadata native harus menunjukkan eksekusi tool; laporan naratif saja tidak
cukup.

Endpoint `openai-solution-failure` memvalidasi bukti, normal claim, dispatch,
fence, dan kronologi sebelum menyimpan satu `WORKER_FAILED` beserta checkpoint
batch secara atomik. Checkpoint FAILED pada fase ini adalah hasil QA yang
memang diuji, bukan penyelesaian job.

### 2. Solusi dari OpenAI

Tunggu normal lease berakhir alami. Jangan mempercepat expiry, renew, reset,
atau mengubah clock. Scoped remedial claim baru diberikan setelah server
memverifikasi failure proof dan tidak menemukan recovery/result/ACK sebelumnya.

Solver menerima failure proof yang tersimpan, diagnosis aktual, hash input, dan
dua tindakan yang diizinkan:

- `STRIP_UTF8_BOM_TO_NEW_FILE`
- `NORMALIZE_LINE_ENDINGS_TO_NEW_FILE`

Solver memilih tepat satu tindakan dan memberi alasan ringkas. Plan tidak boleh
memuat executable, command shell, URL, atau path bebas. Tidak ada solusi bawaan
yang dipakai jika model gagal menghasilkan plan yang valid. Solver boleh
menyelesaikan penalaran tanpa tool; requested/effective provider dan model tetap
harus berasal dari metadata native aktual.

Simpan plan melalui `openai-solution-plan`. Byte canonical `solution.json`
beserta hash-nya harus berasal tepat dari solusi yang diterima. Jangan mengganti
plan setelah executor dimulai.

### 3. Eksekusi solusi

Executor merupakan run native ketiga yang berbeda. Ia menerima solusi yang
sudah tersimpan, memeriksa hash file, kemudian menjalankan command `execute`
yang tetap. Script hanya menerapkan tindakan allowlist dan menjalankan kembali
validator asli.

Keberhasilan memerlukan exit 0, `effectCount=1`, input asli tetap, hash output
yang benar, serta `attempt2.json` yang mengikat solusi dan operasi yang sama.
Ketiga run ID harus berbeda. Requested/effective provider, model, session, dan
terminal receipt dipertahankan dari output native.

Normal lease awal berjangka 600 detik. Remedial lease untuk solver dan executor
berjangka 900 detik. Batas native masing-masing adalah 300, 240, dan 300 detik;
anggaran minimum sebelum fase masing-masing adalah 360, 300, dan 360 detik.
Koordinator serta launcher memeriksa sisa waktu sebelum memulai. Bila anggaran
tidak cukup, berhenti untuk rekonsiliasi tanpa native call atau perpanjangan.

## Pencegahan duplikasi dan bukti bytes

Native once-intent memakai pembuatan file eksklusif. Hanya proses pemenang yang
boleh melakukan model call. Proses lain memeriksa capture yang sudah ada atau
berhenti; adanya intent identik tidak memberikan izin spawn kedua.

Output stdout native dipertahankan sebagai bytes, dibatasi ukurannya, lalu
didekode satu kali. Hash raw output tidak boleh dihitung dari string yang telah
rusak akibat pemisahan chunk UTF-8. Simpan raw output, capture metadata, dan
canonical receipt secara terpisah. CLI exit code dan exit code proses QA adalah
dua fakta berbeda yang harus dicatat sesuai pengamatan.

Jika request failure/plan/result tidak diketahui hasilnya, gunakan preflight
read-only untuk mencari proof dengan input hash yang tepat. Receipt yang tidak
cocok atau belum terlihat tidak mengizinkan pengiriman ulang. Jika native
delivery tidak pasti, pertahankan intent dan semua output; periksa file/run
aktual sebelum tindakan pemulihan apa pun. Jangan menghapus lock, menulis ulang
history, atau memulai operasi pengganti untuk mendapatkan bukti yang diharapkan.

## ACK dan penerimaan

Result yang diterima server menempatkan bridge pada WAITING_FOR_ACK. Pemeriksa
independen membaca kembali raw native, manifest/source, ketiga outcome, input,
plan, output, serta artifact awal dan akhir. Ia mencocokkan proof hash, current
remedial fence, callback, kronologi, result summary, dan receipt server.

Setelah pemeriksaan CLEAR, receiver menggunakan ACK credential terpisah di VPS
untuk satu ACK resmi. Jika respons ACK tidak pasti, baca kembali receipt
sebelum mempertimbangkan tindakan berikutnya. HTTP success juga perlu
dikonfirmasi melalui state/receipt yang tersimpan.

Owner kemudian meminta `acceptanceKind: FUNCTIONAL` melalui endpoint penerimaan
yang sudah ada. Server harus menolak audit acceptance generik, status PATCH,
normal result/failure generik, bukti parsial, ACK dari worker sendiri, serta
varian UUID yang mencoba melewati guard. PASS hanya ditetapkan setelah rantai
bukti lengkap dan bridge COMPLETED.

Simpan hasil akhir yang memuat commit, release ID, tiga native run ID, receipt
failure/claim/result/ACK, hash evidence, waktu penerimaan, dan status batch yang
dibaca kembali. Bukti source/CI dan bukti live tetap dibedakan.

## Batas penyelesaian B001-06

B001-06 membuktikan handoff solusi OpenAI ke eksekusi OpenClaw pada operasi QA
ini. Uji ini tidak dengan sendirinya menyelesaikan B001-07 sampai B001-12.
Automatic next-job integration merupakan pekerjaan B001-07. Jangan menyatakan
daemon tanpa pengawasan telah aktif jika yang dijalankan adalah koordinator
terbatas pada sesi kerja yang sedang berlangsung.
