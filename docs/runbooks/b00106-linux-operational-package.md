# B001-06 — paket operasional Linux, preflight dan pengujian proses nyata

## Tujuan dan status izin

Paket ini mempertahankan pekerjaan PR #423, #424, dan #425. Lapisan berikutnya
berangkat dari merge PR #425 `74e192a88cf220acfbc42e0a132af16b7e64a07f`.
Owner sudah menyetujui arah kunci khusus Linux dan penyiapan source/migrasi;
akun dan key pending sudah tersedia. Lapisan OS dan adapter dipakai kembali
untuk menyiapkan lifecycle observer, caller sekali jalan, dan delta database
beserta rollback saat belum ada consumption.

Source, LOCAL FIRST dan CI tidak memasang enrollment atau mengotorisasi tindakan
live. Tidak ada connector PostgreSQL kedelapan, route, startup hook, daemon signer,
jadwal model, penggunaan ulang key ONEJOB, atau perubahan sistem database.

SOP yang diperiksa: Global SOP v1.0.0 dan SOP komunikasi v1.1 pada Core develop
`ae8866bb57029c7990b0bba74ce490fc914ebbda`. AGENTS aplikasi tetap berlaku.
Pointer `docs/ai-kernel-v2.md` dalam AGENTS tidak ada pada base ini; tidak dibuat
pengganti aturan atau asumsi izin darinya.

## Caller sekali jalan dan pembaca yang dikelola caller

`scripts/dev/b00106-postnative-direct-reader.mjs` tetap merupakan connector
observer existing. Export `connectAuthenticatedB00106ObserverClient()` memberikan
client baru yang idle dan eksklusif. Ia memakai hostname/role/credential ID/CA
yang sama, memverifikasi CA pin dan peer TLS secara independen, menjalankan guard
principal dalam transaksi read-only singkat, lalu meminta ROLLBACK terkonfirmasi
dan status protokol I sebelum handoff. Pembacaan credential baru memeriksa
ancestor, ownership, canonical path, no-follow FD serta metadata sebelum/sesudah
read. Caller harus mengamati error koneksi dan menutup client. Cleanup ketika
koneksi gagal dibatasi waktunya. Fungsi pembaca lama tetap mengembalikan bytes
kanonis melalui transaksi dan lifecycle lamanya.

`scripts/dev/b00106-linux-event13-one-shot.mjs` adalah caller manual tetap. Ia
tidak menerima DSN, query, payload, proof, path key atau fungsi pengganti dari CLI.
Command hanya berbentuk:

```text
node scripts/dev/b00106-linux-event13-one-shot.mjs --run-one-event13 --credential-deadline <canonical UTC ISO>
```

Contoh bentuk command tersebut bukan perintah aktivasi. Nilai deadline harus
berasal dari credential finite yang disetujui dan cocok dengan role database.
Caller membuat operationId baru dan satu context maksimal120detik; context itu
dipertahankan sampai readback. Deadline ini tidak mengubah OTP Owner lima menit.

Produksi memerlukan root Linux pada srv1792369, Node24, APP_ENV=development,
NODE_ENV=development, launcher tepercaya tanpa loader override, dan ketiga
opt-in existing: B00106_EVENT13_WRITER_CONNECT_ENABLED,
B00106_LINUX_FIXED_DB_ADAPTER_ENABLED, serta B00106_LINUX_OS_ADMISSION_ENABLED.
Source closure dan graph dependency diverifikasi root-controlled sebelum import
aplikasi/pembacaan secret. Pemeriksaan ownership/hash bukan autentikasi review
commit; installer tepercaya tetap harus memasang source yang disetujui.

Credential observer menggunakan ID existing `ai-task-b00106-observer-dev-dsn`.
ID writer yang diusulkan adalah `ai-task-b00106-v2-event13-writer-settings`, berisi
tepat delapan field existing factory: host,port,database,user,password,caPem,
caSha256,tlsServerName. Keduanya hanya dibaca dari mount credential systemd
root-owned. Launcher tepercaya memakai LoadCredentialEncrypted; metadata mount
decrypted saja tidak membuktikan directive enkripsi yang dipakai launcher.
Paket source ini tidak membuat credential atau unit.

Urutan operasional dalam satu proses:

1. Observer baru membaca snapshot12event, lalu ditutup sebelum OS admission.
2. Adapter menerbitkan admission melalui coordinator Linux existing.
3. Writer baru menjalankan satu transaksi fixed nonce/event, lalu ditutup.
4. Observer baru membaca ulang kedua baris melalui handle attempt asli.
5. Admission yang belum digunakan dibuang; handle consumed tidak dibuka ulang.

Jika respons COMMIT tidak diketahui, caller tidak mengulang execute maupun
admission. Ia memakai handle rekonsiliasi asli selama proses/context masih ada.
Hasil executor yang malformed sesudah percobaan transaksi juga tetap UNKNOWN.
Output hanya field publik yang dipilih; credential, raw error dan handle privat
tidak diserialisasi.

| Exit/status | Makna |
| --- | --- |
| 0 / EVENT13_RECORDED_OWNER_RECEIPT_REQUIRED | Readback cocok dan fresh, cleanup selesai; Owner/claim/worker tetap belum diberi izin |
| 1 / REJECTED_BEFORE_TRANSACTION atau penolakan transaksi yang diketahui | Tidak ada hasil sukses; tidak ada retry otomatis |
| 2 / COMMIT_ACK_UNKNOWN_RECONCILED | Baris cocok ditemukan, tetapi ketidakpastian acknowledgment awal tetap dicatat |
| 2 / unknown, expired, atau cleanup/readback incomplete | Jangan menyimpulkan rollback atau mengulang operasi; simpan receipt dan lakukan rekonsiliasi |

Fixture-only export memakai natural Node test child serta opt-in disposable
existing. Ports protokol hanya tersedia pada fungsi fixture; CLI produksi tidak
dapat memilihnya. Semua hasil fixture tetap synthetic/no live authority.

## Migration dan rollback ledger yang disiapkan

SQL tetap tersedia dalam `scripts/dev/b00106-linux-nonce-preparation/`.
Entrypoint live adalah `b00106-linux-nonce-prepare-dev.sql` dan
`b00106-linux-nonce-rollback-dev.sql`; entrypoint disposable memakai suffix
`-fixture.sql`. Keduanya memakai fragmen common/prepare-body/rollback-body yang
tetap melalui psql `\ir`, bukan SQL yang diganti melalui input caller. Hostname/project tidak dibuktikan
oleh GUC buatan atau nama database postgres. Operator migration tetap harus
memakai koneksi admin CST-DEV langsung dengan DNS dan TLS CA yang dipin,
sslmode=verify-full, tanpa impersonasi role.

Forward memeriksa baseline tabel/role/policy/row count, keadaan dormant writer,
ledger yang belum ada, serta default privileges. Ia mengambil lock terbatas,
membuat ledger/policy/constraint/trigger tetap, lalu mengaktifkan FORCE RLS untuk
ledger dan job_events. Tidak ada LOGIN, password, perpanjangan credential,
event INSERT atau OTP dalam migration ini.

Rollback hanya untuk katalog poststate yang cocok, ledger kosong dan event13
belum ada. Ia mengembalikan flag FORCE sebelumnya serta menghapus objek baru
dengan dependensi yang dibatasi. Drift, consumption atau event13 menolak rollback;
tidak ada penghapusan bukti yang sudah committed. Lock tabel bukan lock seluruh
role/OTP global; pengelolaan deployment tetap memakai operator DB tepercaya.

`scripts/dev/b00106-linux-nonce-preparation-pg17-local.py` menjalankan entrypoint
fixture di cluster PostgreSQL17 baru, melalui TLS/SCRAM, dengan opt-in
B00106_LINUX_NONCE_PREPARATION_FIXTURE=
DISPOSABLE_LOCAL_PG17_NONCE_PREPARATION_ONLY. Harness menguji penerapan, kondisi
penolakan dan rollback tanpa memuat credential hosted. Keberhasilan fixture
tidak menyatakan migration live sudah diterapkan.

## Bukti OS dalam fixture

Harness Linux menjalankan custodian dan verifier sebagai dua UID/GID numerik
fixture yang berbeda. Kunci sintetis berada di direktori berbeda dengan mode `0700`,
private file `0600`. Source dan executable yang dipakai child harus dibaca dari
snapshot yang dikendalikan root. Group tambahan, UID/GID dan kemampuan privilege
diturunkan sebelum koneksi Unix dibuat; NoNewPrivileges diperiksa.

Verifier menggunakan kernel Unix peer credentials, lalu memeriksa signature atas
request B001-06 yang sudah dibentuk dengan kontrak existing. Signer tidak menerima
arbitrary signing bytes, domain, job, key path atau assertion authenticated:true.

Kredensial peer adalah snapshot pada saat koneksi dibuat. Socket yang dibuat root
sebelum penurunan privilege tidak boleh dianggap bukti UID signer sesudahnya.
Rujukan primer: [Linux unix(7), SO_PEERCRED](https://man7.org/linux/man-pages/man7/unix.7.html).

Signature custodian, bytes V2 attestation dan komposisi enrollment memakai fungsi
yang sudah ada. Semua grants dan keputusan live pada hasil source tetap false/NO_GO.
Hasil fixture tidak membuktikan custody VPS, identitas manusia independen,
nonexportability key, atau ketahanan terhadap root host yang jahat.

## Adapter database tetap

Adapter baru menerima client dari boundary koneksi yang sudah disediakan dan tidak
mengimpor pg. Preflight membaca snapshot tepat job dalam transaksi read-only.
Writer membentuk ulang source package dari snapshot internal dan proof; caller
tidak dapat memasukkan rencana SQL bebas atau mengganti false flags menjadi izin.

Pemeriksaan tambahan mencakup direct session identity, TLS dan target tetap,
role/privilege/policy yang sesuai, deadline credential finite dan exact, serta
deadline operasi yang eksplisit. Seluruh context (operationId, notBefore, expiresAt,
credentialDeadline) dikunci saat preflight dan tidak boleh digeser pada execute atau
readback. Deadline operasi dibatasi maksimal 120 detik.
Batas ini adalah batas operasi yang diusulkan oleh source, bukan perubahan OTP Owner
lima menit atau bukti persetujuan penggunaan credential.

Urutan write tetap: BEGIN serializable, guards, nonce INSERT, event13 INSERT,
freshness, COMMIT, lalu readback melalui reader terpisah. Snapshot sejarah 12 event
dan job diperiksa ulang. BEGIN/COMMIT yang hasilnya tidak pasti tidak boleh diikuti
retry otomatis atau klaim bahwa rollback pasti berhasil. Caller wajib menutup
client dalam `finally`; adapter tidak memiliki lifecycle koneksi. Rekonsiliasi
independen diperlukan. Window yang sudah kedaluwarsa tidak dapat diperpanjang
melalui context dengan operationId yang sama; recovery setelah restart/window
kedaluwarsa belum disediakan oleh paket ini.

**Penghubung OS sekarang tersedia sebagai source default OFF.** Adapter memerlukan
handle yang diterbitkan sendiri setelah snapshot database terautentikasi, satu
coordinator Linux tetap, observasi kernel nyata dan verifikasi ulang dua signature.
Literal LIVE_OS_ADMISSION_ADAPTER_NOT_BOUND telah diganti oleh pemeriksaan bukti
proses yang sebenarnya; JSON caller, boolean atau salinan handle tetap ditolak.
Jalur ini belum dipasang atau dijalankan pada key/database live. Reader preflight
juga default OFF. Fixture tetap hanya loopback PostgreSQL disposable dengan
SCRAM/TLS dan key/kredensial sintetis; CST-DEV hosted bukan target pengujian.

## Delta database yang perlu direview sebelum penerapan

Tidak ada DDL di bawah ini yang telah dijalankan di CST-DEV.

| Objek | Perubahan yang diusulkan |
| --- | --- |
| ai_task_bridge.job_events | FORCE ROW LEVEL SECURITY satu tabel; struktur, owner, enam policy existing dan lima kolom INSERT writer dipertahankan |
| ai_task_bridge.b00106_linux_custody_nonce_consumptions | Tabel khusus custody V2; 19 kolom input publik + consumed_at dari waktu DB |
| Writer existing | Tambahan INSERT hanya pada 19 kolom nonce; tidak diberi SELECT |
| Observer existing | SELECT ledger nonce dengan policy job/event/purpose yang dipin |
| Function/trigger freshness | SECURITY INVOKER, search_path pg_catalog, tanpa akses tabel atau SECURITY DEFINER |
| Credential activation | Perubahan terpisah; deadline finite, role, secret custody dan relock harus dipin dalam operasi yang disetujui |

Nama policy yang disiapkan untuk adapter:
`b00106_linux_custody_nonce_insert_dev` dan
`b00106_linux_custody_nonce_read_dev`. Nama freshness yang diharapkan:
`b00106_linux_nonce_commit_freshness_dev`.

Kolom INSERT nonce:
`job_id,event_id,purpose,nonce_sha256,attestation_sha256,payload_sha256,
event_payload_sha256,source_sha256,custodian_key_sha256,verifier_key_sha256,
host_identity_sha256,enrollment_sha256,principal,uid,observed_at,expires_at,
attestation_json,attestation_signature,enrollment_json`.

Baseline inventaris **9 Desember 2026, 23:21 WIB**:
catalog SHA256 `39701b3802e05bf45a2805d2a4720b088475b6c0ad6d1f897e32a11900a0ee6c`;
12 event hash `2ed6c0b9e990a148226f0ff7737e7626621536c636563481c7857c67c49ab711`;
event13 = 0; OTP 0/0; writer NOLOGIN / connlimit 0; observer password expired; FORCE OFF.
Baseline ini harus dibaca ulang sebelum tindakan yang disetujui.

Penerapan membutuhkan lock singkat dengan timeout/NOWAIT, CAS katalog di bawah lock,
pemeriksaan ulang poststate, serta rollback yang menolak consumption, drift atau
aktivasi berikutnya. Lock job_events tidak mengunci seluruh role global/ledger OTP.
Script dormant lama menolak role/policy yang sudah ada dan tidak boleh dijalankan
ulang sebagai aktivasi.

FK nonce→event satu arah tidak mewajibkan raw SQL event INSERT mempunyai nonce.
Deferred freshness dapat dipaksa lebih awal oleh pemegang sesi SQL bebas.
Signature, exact payload, atomic pair dan trusted readback tetap menjadi tanggung
jawab fixed executor. Credential writer tidak boleh diberikan kepada SQL caller
umum. Keberadaan driver observer lama juga tidak memperluas allowlist tujuh pg
connector; binding baru membutuhkan dasar izin scope yang eksplisit.

## Staging yang sudah diselesaikan dan riwayat ruang lingkup

**Checkpoint 10 Desember 2026, 00:54 WIB:** Owner telah memberi persetujuan
bersyarat “setuju kaluau belum ada”. Akun custodian UID/GID974 digunakan kembali;
verifier UID/GID973 dibuat locked/nologin tanpa home. Dua key Ed25519 khusus Linux
dibuat oleh UID masing-masing di lokasi pending. Dua diagnostic signature dan
penolakan akses silang PASS; repeated COMPLETE tidak menimpa file.

Public pin custodian pending:
`b377ae5fa02382b33472b9afc62573ae4c3942899d2de77ce839fcb6224558fc`.
Public pin verifier pending:
`e6f2453f7affdbf3fd24fdbaa4495a4bd41b35027e704ef9f637bbc53d3011fe`.
Active trust dan Owner issuer tetap. Tidak ada enrollment aktif, DDL/grant/password
DB, event13/event14 atau OTP yang diterapkan oleh staging. Private bytes tetap
di VPS. Persetujuan staging ini tidak perlu diminta ulang.

Uraian berikut menyimpan proposal sebelum staging sebagai riwayat; keberadaan
akun/key tidak boleh ditafsirkan dari snapshot lama, dan perintahnya jangan
dijalankan ulang tanpa pemeriksaan create-only yang sama.

### Riwayat proposal staging sebelum persetujuan

Inventaris VPS pada **9 Desember 2026, 23:46 WIB**:

- Host: `srv1792369`; target job `978fd789-c82f-487a-8a6c-ba5039f0bf5c`, CST-DEV.
- Custodian existing: `cst-b00106-custodian`, UID/GID `974`, shell `/usr/sbin/nologin`,
  password locked, tanpa supplementary group.
- `cst-b00106-verifier` belum ada.
- `/var/lib/cst-b00106-linux-custody-pending` belum ada.
- `/etc/ai-task/b00106-v2-linux-enrollment` belum ada.

Persetujuan arah Linux tidak perlu diulang. Tindakan operasional berikut yang
dapat dimintakan keputusan setelah source/test direview ialah:

1. Buat satu akun verifier system yang terkunci dan nologin bernama
   cst-b00106-verifier. UID/GID dialokasikan OS dan wajib positif, berbeda dari `974`,
   serta tidak mengambil akun/group lain yang sudah ada.
2. Buat dua kunci Ed25519 baru di host ini, masing-masing oleh UID custodian dan
   verifier, hanya di subtree pending yang disebutkan. Parent root-owned `0711`,
   masing-masing subdirektori owner-role `0700`, private file `0600`.
3. Buat private file secara create-only/exclusive/no-follow. Bila candidate path
   atau key sudah ada, hentikan dan rekonsiliasi; jangan overwrite atau menghapus
   material yang mungkin sudah dibuat oleh invokasi sebelumnya.
4. Turunkan privilege dan bersihkan group/env sebelum keygen. Private bytes tidak
   dicetak, disalin ke workstation, dimasukkan repo, atau dikirim dalam laporan.
   Hanya public PEM, SPKI fingerprint, metadata owner/mode dan receipt diagnostik
   yang boleh diekspor.
5. Periksa public keys berbeda dari satu sama lain, pin custodian Windows lama,
   dan Owner issuer. Simpan manifest candidate publik dan hasil pengamatan OS.
   Jika proof diagnostik dibuat, domainnya harus khusus diagnostic staging,
   sehingga tidak dapat dipakai sebagai signature event13/Owner approval.
6. Pertahankan active trust, Owner issuer, database, OTP dan worker. Staging key ini
   tidak memasang enrollment, tidak merotasi trust aktif, tidak menerbitkan credential
   DB, tidak menandatangani event13, dan tidak menjalankan event13/event14.

Perintah pembuatan akun yang dimaksud adalah:

```sh
useradd --system --user-group --no-create-home --shell /usr/sbin/nologin cst-b00106-verifier
passwd -l cst-b00106-verifier
id cst-b00106-verifier
```

Perintah akun tersebut telah dijalankan sekali setelah persetujuan dan pemeriksaan
ketiadaan user/group. UID/GID yang dialokasikan OS adalah973. Akun maupun dua key
pending yang sekarang tersedia harus digunakan kembali; jangan membuat ulang.

Gate ini berasal dari batas source-only yang tercatat pada AGENTS dan runbook PR #423:
pembuatan key/enrollment/credential live merupakan tindakan operasional terpisah.
Approval source/CI bukan otorisasi secret provisioning. Tidak ada framework approval
baru atau token buatan yang ditambahkan oleh paket ini.

## Setelah staging disetujui dan dibuktikan

Gunakan public artifacts nyata untuk prepareB00106V2LinuxTrustMigrationCandidate.
Pertahankan source historis `3f4fd7d8bdfd9254e987b462eb93dc56da718299` dan Owner issuer
SPKI `26a3890cca73280882486eb8ec59cbc86acb338de465235ecc70a1b2df4046b3`.
Candidate harus menolak drift manifest lama `7ab133ca…19722f6` dan pin lama
`c2cac271…bac59b48`. Jangan mengganti nilai tersebut dengan SHA aplikasi terbaru.

Pemasangan source/public trust/enrollment, penerapan DDL/grant, credential scope,
single event13 commit/readback, dan Owner OTP/event14 tetap memerlukan ruang
lingkup operasional serta bukti masing-masing. Caller dan migration yang kini
tersedia sebagai source tidak memasangnya otomatis. Worker/ACK/PROD tidak termasuk paket ini.

## Menjalankan pengujian

Gunakan file test OS dan adapter yang disertakan pada commit paket ini. Fixture OS
memerlukan Linux root untuk menjatuhkan UID, Node 24 yang tepercaya, dan filesystem
disposable; ia tidak boleh dijalankan dengan key atau direktori live.

Pengujian Node protokol dapat berjalan sendiri. Pengujian TLS PostgreSQL nyata
dipanggil melalui hook di b00106-v2-linux-migration-pg17-local.py setelah pemeriksaan
fixture yang sudah ada. Credential sintetis hanya melewati environment child yang
dibatasi dan dibersihkan; receipt tidak memuat password. Simpan exitcode, cakupan,
versi, hash source dan cleanup aktual. Jangan menghitung skip sebagai PASS.

Perintah pada Linux disposable dari root repository:

```sh
node --test artifacts/api-server/src/lib/b00106-v2-linux-fixed-db-adapter.test.mjs
sudo python3 -B scripts/dev/b00106-linux-os-custody.test.py \
  --run DISPOSABLE_LOCAL_LINUX_OS_ONLY --node /absolute/root-controlled/node24
```

Path Node di atas adalah placeholder executable lokal yang sudah diverifikasi.
CI menyalin binary Node dari actions/setup-node ke direktori temporary milik root,
menjalankan fixture, lalu menghapus salinan itu. Harness menolak executable atau
ancestor yang dapat diganti user biasa. Ia tidak membuat akun Linux persisten.

Dua fixture paket awal tetap disimpan sebagai bukti masing-masing. Pengujian
gabungan source baru menambahkan satu proses Linux Node24 yang memakai snapshot
PostgreSQL17, menjalankan coordinator/dua role Linux, memperoleh handle internal,
menulis nonce+event sintetis dan melakukan dual readback melalui reader terpisah.
Hasilnya tidak menjadi bukti eksekusi VPS/CST-DEV dengan key live.

## Penghubung proses OS dan lifecycle admission

Source ini melanjutkan merge PR424 `e42fb6fe1d5a8ef33de298d4b8ff519c79802e2a`.
Tidak ada perubahan allowlist tujuh connector, import pg baru pada server,
route/startup binding, service signer, atau aturan Owner/worker.

Urutan API yang disiapkan adalah readB00106V2LinuxFixedPreflight,
runB00106V2LinuxFixedOsAdmission, executeB00106V2LinuxFixedTransaction, lalu
readB00106V2LinuxFixedPostCommit. Semua menerima context yang sama, dengan empat
field operationId/notBefore/expiresAt/credentialDeadline. Client reader/writer
baru, eksklusif, dan berbeda wajib ditutup caller dalam finally.

Snapshot terikat WeakMap adapter. Snapshot palsu, JSON copy, callback executor,
path key, atau authenticated:true ditolak sebelum coordinator dipanggil.
Satu snapshot hanya memperoleh satu permintaan OS, termasuk bila proses gagal.
Handle admission mengikat exact snapshot identity, context, mode, payload event,
attestation, trust/enrollment/host digest. Consume berlangsung synchronously sebelum
await/BEGIN pertama. Kegagalan, race atau unknown COMMIT tidak membuka ulang handle.
discardB00106V2LinuxFixedOsAdmission membuang handle yang belum digunakan dan
membersihkan konfigurasi publik fixture; ia tidak mengizinkan penerbitan ulang.

Boundary menjalankan Python tetap dengan shell=false dan environment terbatas.
Node berasal dari process.execPath yang diverifikasi root-owned dan Node24.
Coordinator, role contract dan closure relative import diverifikasi root-owned,
regular/no-follow, serta seluruh ancestor aman sebelum eksekusi. Source disalin
ke snapshot root0444/direktori0555 untuk child. sourceManifestSha256 mencatat
bytes yang dipakai; hash itu bukan autentikasi commit review atau trust root baru.

Coordinator live hanya menerima host srv1792369, akun custodian974/verifier973,
active trust/enrollment yang sudah tervalidasi, serta key existing di
/var/lib/cst-b00106-linux-custody-pending. Tidak ada fallback ke ONEJOB, Windows,
key baru, public proof lama, atau caller-provided UID. Root run directory
/run/ai-task-b00106 harus sudah disediakan oleh langkah instalasi yang disetujui.
Operasi memakai subdirektori create-exclusive dan menghapus temporary
public/socket/source sendiri setelah selesai; private key existing tidak dihapus.

Signer membuka koneksi Unix sesudah privilege drop. Verifier mengamati
SO_PEERCRED dan /proc, lalu membuat challenge acak. deviceObservedAt merujuk
waktu observasi kernel/host itu. Kedua role membentuk kembali event dari sealed
snapshot/context; signer tidak menerima byte signing bebas. Verifier menghasilkan
attestation V2 menggunakan encoder existing setelah kedua bukti diverifikasi.

Source prep menetapkan expiry signature issued+90detik. Adapter memeriksa sisa
window berdasarkan clock DB dan monotonic elapsed sebelum request OS, lalu
memverifikasi ulang proof pada clock DB sebelum INSERT/COMMIT. Window operasi
maksimal120detik tidak mengubah OTP Owner lima menit.

Pemanggilan operasional tetap membutuhkan APP_ENV=development serta dua opt-in
default OFF: B00106_LINUX_FIXED_DB_ADAPTER_ENABLED=true dan
B00106_LINUX_OS_ADMISSION_ENABLED=true. Root/Linux/host/Node24 checks, active
enrollment, finite credentials, direct TLS/CA, role/catalog/FORCE RLS dan five-column
event INSERT semuanya wajib lulus. Opt-in environment bukan persetujuan Owner.

Mode fixture memakai NODE_ENV=test, natural Node-test child context dan exact
B00106_LINUX_FIXED_DB_FIXTURE_ENABLED=DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY.
Ia memakai executable fixture tetap, numeric UIDs/key/roots disposable dan output
fixtureOnly=true. Coordinator mengekspor konfigurasi publik saja, lalu menghapus
private fixtures. Boundary membuat public roots sendiri untuk revalidation DB
dan membersihkannya setelah execute/discard. Tidak ada fixture override pada live.

Semua child berada dalam owned process group. Timeout/signal menghentikan group,
coordinator melakukan reap dan cleanup. BEGIN/COMMIT dengan hasil tidak pasti
tetap hanya boleh direkonsiliasi melalui retained attempt dan reader independen.
Recovery setelah kehilangan proses atau kedaluwarsa context belum disediakan.

Trusted root host, installer dan kode dalam proses privileged berada dalam trust
boundary. WeakMap bukan sandbox terhadap arbitrary JavaScript di proses tersebut;
key bukan HSM/nonexportable. Credential writer tetap hanya boleh dipegang fixed
executor karena raw SQL dapat mengabaikan pairing/freshness yang menjadi kewajiban
executor. Owner/event14/claim/worker/ACK tidak diotorisasi oleh proof/event13 ini.

### Gate operasional yang masih terpisah

Source baru belum menginstal enrollment/trust, menyiapkan nonce ledger/grants/FORCE
RLS, membuat/merotasi credential, membaca private key VPS, menulis event13/event14,
mengirim OTP, atau mengaktifkan worker/PROD. Paket publik actual key yang sudah
disiapkan digunakan kembali saat migrasi aktif mendapat ruang lingkup yang
disetujui. Merge source dan CI tidak boleh dilaporkan sebagai aktivasi live.

## Uji gabungan Linux dan PostgreSQL 17

Workflow `AI Task DEV Verify` memiliki job terpisah pada Ubuntu 24.04,
`B00106 actual Linux OS and PostgreSQL 17 composition`. Helper
`scripts/dev/b00106-linux-bound-qa-deps.py` memverifikasi signature PGDG dan
mengekstrak tiga paket PostgreSQL 17 ke direktori sementara; mode
`--stage-source` menyalin source serta hanya graph dependensi `pg` pengujian
ke direktori milik root. Tidak ada instalasi paket sistem atau perubahan akun.

`scripts/dev/b00106-linux-os-pg17-composed-local.py` menggunakan akun
`postgres` yang sudah ada untuk cluster loopback terisolasi, sementara Node 24
milik root menjalankan snapshot pembaca, coordinator OS, admission internal,
transaksi nonce/event, dan readback independen dalam satu proses Node.
Opt-in khususnya adalah
`B00106_FIXED_DB_OS_COMPOSED_FIXTURE=ACTUAL_LINUX_OS_AND_PG17_ONLY`.

Tes kegagalan admission memakai proses OS nyata dengan protokol database
terkendali; tes integrasi positif memakai PostgreSQL 17 nyata melalui
TLS/SCRAM. Keduanya dibedakan dalam keluaran pengujian. Hilangnya pengakuan
COMMIT diuji pada protokol terkendali. Dua kasus caller tambahan menjalankan
lifecycle yang sama dengan OS dan PostgreSQL17 nyata: hasil normal serta COMMIT
nyata yang acknowledgment-nya disembunyikan pada boundary aplikasi pengujian.
Kasus kedua memakai handle attempt asli dan fresh reader untuk rekonsiliasi;
ia tidak diklaim sebagai fault injection jaringan PostgreSQL. Seluruh fixture tetap tidak memberi kewenangan live.
Jika penghapusan direktori public fixture ditolak filesystem, error cleanup
tetap dilaporkan, admission tetap habis terpakai, dan pembersihan manual mungkin
diperlukan; direktori tersebut tidak menyimpan private key.
