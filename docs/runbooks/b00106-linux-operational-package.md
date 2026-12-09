# B001-06 — paket operasional Linux, preflight dan pengujian proses nyata

## Tujuan dan status izin

Paket ini melanjutkan PR #423 pada base `932bcfc5727e39b0200ccdb9a4f198e6c163245a`.
Owner sudah menyetujui arah kunci baru khusus Linux dan penyiapan source/migrasi.
Paket ini menutup dua kekurangan bukti: proses OS Linux yang benar-benar terpisah,
serta eksekusi adapter Node melalui sesi PostgreSQL TLS yang benar-benar terpisah.

Source, LOCAL FIRST dan CI tidak memasang enrollment atau mengotorisasi tindakan
live. Tidak ada connector PostgreSQL kedelapan, route, startup hook, daemon signer,
jadwal model, penggunaan ulang key ONEJOB, atau perubahan sistem database.

SOP yang diperiksa: Global SOP v1.0.0 dan SOP komunikasi v1.1 pada Core develop
`ae8866bb57029c7990b0bba74ce490fc914ebbda`. AGENTS aplikasi tetap berlaku.
Pointer `docs/ai-kernel-v2.md` dalam AGENTS tidak ada pada base ini; tidak dibuat
pengganti aturan atau asumsi izin darinya.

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

**Writer nonfixture tetap ditolak dengan LIVE_OS_ADMISSION_ADAPTER_NOT_BOUND.**
Paket ini belum menyediakan provider custody host operasional yang di-enroll.
JSON caller, boolean, signature fixture atau WeakMap saja tidak mengatasi batas itu.
Reader preflight juga default OFF. Jalur fixture harus memakai database loopback
disposable, sesi SCRAM/TLS nyata dan credential sintetis; CST-DEV hosted tidak menjadi
target pengujian.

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

## Paket staging key berikutnya — keputusan operasional yang konkret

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

Perintah tersebut belum dijalankan. Sebelum eksekusi, keberadaan user dan group harus
diperiksa kembali. Numeric UID tidak boleh diasumsikan sebelum useradd berhasil.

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

Installer live, binding provider OS operasional, DDL/grant/credential scope, single
event13 commit/readback dan Owner OTP/event14 tetap memerlukan gate serta bukti
masing-masing. Worker/ACK/PROD tidak termasuk paket ini.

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

Pengujian OS dan pengujian PostgreSQL adalah dua bukti fixture terpisah. Keduanya
belum menjadi satu eksekusi end-to-end pada VPS/CST-DEV dengan key live.
