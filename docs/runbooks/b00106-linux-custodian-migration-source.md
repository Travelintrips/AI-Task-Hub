# B001-06: kandidat migrasi custodian Linux dan nonce custody

## Keputusan dan batas pekerjaan

Owner menyetujui arah penggantian custodian Windows dengan **kunci baru khusus Linux** pada 9 Desember 2026, setelah penelusuran public pin lama. Persetujuan mencakup penyelesaian kode dan paket migrasi untuk pengujian serta review. Ini melanjutkan [Issue #416](https://github.com/Travelintrips/AI-Task-Hub/issues/416); issue tetap terbuka sampai bukti operasional tersedia.

Paket ini **SOURCE ONLY**. Tidak menghasilkan private key live, tidak memasang trust, tidak membuat akun/credential live, tidak menjalankan DDL CST-DEV, tidak mengaktifkan writer, dan tidak menulis event13/event14. Semua kunci baru dalam pengujian bersifat sintetis dan hanya hidup di fixture. Tidak ada konektor PostgreSQL kedelapan, route/startup hook, service signer yang berjalan terus-menerus, atau jadwal model baru.

SOP: CST Global Development SOP v1.0.0, Core-AI-Foundation branch develop, source commit `d0c805ab0307b42825b31fdaff9596a0d583a8f5`, blob `2604b3c1abbc1e45d7d290c6b029a1205476a5f7`. Base aplikasi: `3fe0c17450f90c5304150950131ef486636e0843`. Review harus terikat SHA aktual PR ini.

## Identitas yang dipertahankan dan diganti

| Elemen | Kontrak |
| --- | --- |
| Project / job | CST-DEV `xssrfshdrtdfupgqwfdw` / `978fd789-c82f-487a-8a6c-ba5039f0bf5c` |
| Custodian lama | SPKI SHA256 `c2cac27149a89070fd51aaec056d514ce5769dfc4c6001bb02bc9eefbac59b48` |
| Owner issuer tetap | SPKI SHA256 `26a3890cca73280882486eb8ec59cbc86acb338de465235ecc70a1b2df4046b3` |
| Manifest lama, hash byte | `7ab133cabf68382ff5be82f1e0ae143fb0ba70075d1a3aac40c06c53119722f6` |
| Source historis penandatanganan | `3f4fd7d8bdfd9254e987b462eb93dc56da718299`, tetap |
| Custodian/verifier baru | Custodian dan verifier berbeda satu sama lain, dari pin Windows lama, dan dari Owner issuer; public material belum mengesahkan host atau possession |
| Principal Linux | Signer dan verifier berbeda nama serta UID, UID 1..4294967294 |

Source historis adalah kontrak job yang sudah dipin. Jangan menggantinya dengan SHA implementasi terbaru atau menyebutnya sebagai review baru atas source aplikasi. Kedua nilai dicatat terpisah.

Key lama didokumentasikan sebagai candidate Windows. Pemeriksaan DELL menemukan path dari source checker publik dan direktori induk, tetapi metadata/ACL private file ditolak. Tidak ada dasar untuk menyimpulkan key hilang atau menyalin/mengubah ACL-nya. Generic ONEJOB signer tidak menjadi cadangan untuk B001-06.

## Public migration candidate dan enrollment

`prepareB00106V2LinuxTrustMigrationCandidate` menerima hanya public PEM target dan data konfigurasi Linux. Ia membaca snapshot public trust yang ada, memeriksa dua pin lama serta hash byte manifest, lalu menghasilkan:

- lima public artifacts target: tiga file consent trust, enrollment JSON, dan public PEM verifier;
- tiga public artifacts sebelumnya untuk bukti dan rencana pemulihan;
- expected-current manifest/hash/pin sebagai prasyarat CAS;
- hash target public files serta hash enrollment dengan domain terpisah.

Fungsi tersebut tidak menulis file atau melakukan CAS. Perubahan whitespace pada manifest lama pun menolak kandidat; jangan otomatis menerima baseline yang berubah.

`loadB00106V2LinuxEnrollment` memakai root tetap `/etc/ai-task/b00106-v2-linux-enrollment` dan existing consent trust. Di luar fixture Node, ia mensyaratkan Linux, owner root, path tetap, ancestor yang aman, non-symlink, regular file dengan satu hard link, ukuran terbatas, dan tanpa group/world write. File dibuka dengan NOFOLLOW dan diperiksa melalui descriptor. Public parser menolak private PEM meskipun `crypto.createPublicKey` dapat menurunkan public key dari private input.

Enrollment memakai schema tepat 16 field dan mengikat host hash, job/event, project, source historis, principal/UID dan tiga public pin. Owner issuer tidak boleh berubah dalam migrasi custodian ini. Pin custodian Windows lama tidak boleh diberi label Linux atau dipakai sebagai verifier.

Hash konfigurasi:

```text
SHA256("CST_DEV_B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_V1\n"
       + canonicalJson(enrollment) + "\n")
```

Konfigurasi root-owned merupakan sumber nilai yang diharapkan. Ia belum membuktikan bahwa proses signer/verifier benar-benar berjalan sebagai UID tersebut, memegang private key, atau telah menerima izin live.

## Attestation V2 dan komposisi sumber

Attestation V1 tetap tersedia sebagai diagnostik source-only. Wrapper enrollment baru mensyaratkan **V2**:

```text
purpose: CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2
domain:  CST_DEV_B00106_LINUX_ENROLLED_OS_ATTESTATION_V2\n
```

V2 menandatangani seluruh field V1 ditambah `hostIdentitySha256` dan `enrollmentSha256`. Expected pin/host/UID diperoleh wrapper dari loader; caller tidak dapat memberikan `authenticated:true` atau mengganti expected key melalui opsi wrapper. Validity window harus positif dan maksimal 90 detik; ini adalah jendela attestation host, bukan pengganti OTP Owner lima menit. Semua persiapan/review yang lama harus selesai sebelum proof segar diterbitkan oleh fasilitas signing yang kelak diotorisasi.

`prepareB00106V2LinuxEnrolledEvent13Source`:

1. Membaca enrollment dan consent trust yang cocok.
2. Memeriksa 12 event historis dan tanda tangan Ed25519 custodian atas exact event13.
3. Memeriksa signature verifier V2 terhadap host/enrollment/payload/source yang sama.
4. Menyamakan pin serta manifest dari setiap pembacaan dengan trust yang benar-benar dipakai untuk signature verification.
5. Menghasilkan INSERT lima kolom dan proposal nonce yang terikat proof tersebut.

Pengikatan snapshot diperlukan karena signature payload tidak memasukkan public key. Tanpanya, rotasi file di antara pembacaan bisa mencampurkan konfigurasi A dengan signature yang diperiksa memakai key B. Regresi mengganti fixture trust di tengah pembacaan dan harus ditolak.

Semua hasil tetap menyatakan host custody, writer, reader, nonce persistence, event13, Owner consent, claim, worker dan ACK belum diotorisasi. Flag tersebut tidak boleh diubah menjadi true untuk melewati gate.

## Proposal persistensi nonce custody

Tabel yang **diusulkan**, belum dibuat di CST-DEV:

```text
ai_task_bridge.b00106_linux_custody_nonce_consumptions
```

Tujuannya khusus attestation Linux V2. Ledger OTP Owner, Owner nonce, review OpenClaw dan review-renewal tetap memakai tujuan masing-masing.

Record proposal mengikat nonce, exact event13/job/purpose, signing-payload digest, canonical event-payload digest, source, custodian/verifier pins, host/enrollment digest, principal/UID dan waktu. Tiga field public tambahan menyimpan canonical attestation JSON, signature verifier, dan canonical enrollment JSON agar proof tidak hilang bersama proses.

Persisted enrollment dari row adalah **bukti yang disuplai**, bukan trust root. Rekonstruksi dan audit setelah restart tetap memerlukan public key verifier historis yang dipercaya dan pembaca database terautentikasi. Pemeriksaan row yang berasal dari caller tidak membuktikan sumber database. Private key dan password tidak menjadi field ledger.

`b00106-v2-linux-custody-nonce-plan.mjs` adalah pembentuk record murni; ia memeriksa bentuk/digest tetapi tidak melakukan autentikasi signature sendiri. Wrapper wajib memverifikasi kedua signature lebih dahulu. Candidate yang ditandai WeakMap hanya mengikat objek dalam proses; itu bukan token otorisasi live.

Eksekutor di `scripts/dev/b00106-v2-linux-custody-nonce-isolated.mjs` hanya menerima konteks test eksplisit, database disposable bernama tepat, role test langsung, TLS dan loopback. Database `postgres` CST-DEV ditolak. Eksekutor tidak mengimpor `pg`; allowlist tujuh konektor tidak diubah.

## Transaksi dan batas pembuktian PostgreSQL

SQL fixture menolak database lain sebelum DDL. Pada disposable PostgreSQL17:

- writer dan reader mempunyai login SCRAM/TLS berbeda;
- writer tetap hanya dapat INSERT lima kolom `job_events`; INSERT ke ledger baru merupakan **tambahan scope yang diusulkan hanya untuk fixture**;
- nonce mempunyai unique constraint, scope checks dan deferred FK terhadap event13;
- nonce dan event13 dimasukkan dalam satu transaksi; kegagalan salah satu menggagalkan keduanya;
- reader independen memeriksa kedua row sesudah COMMIT;
- executor menolak transaksi caller yang sudah berjalan; COMMIT yang hasilnya tidak diketahui menghasilkan keputusan NO_GO tanpa retry atau klaim rollback sukses.

Freshness diperiksa pada INSERT, jalur deferred check normal, dan readback. PostgreSQL memperbolehkan pemegang sesi memajukan constraint trigger menggunakan `SET CONSTRAINTS ... IMMEDIATE`. Karena itu, deferred trigger **bukan jaminan expiry-at-COMMIT terhadap pemegang credential yang menjalankan SQL sewenang-wenang**. Fixture mencatat batas ini; fixed executor tidak menerima kontrol transaksi dari caller, dan proof yang kedaluwarsa pada readback tetap NO_GO. Jangan menyebut fixture sebagai perlindungan lengkap terhadap administrator atau credential holder arbitrer.

Client executor harus baru, tidak dibagi dengan caller lain, dan tetap eksklusif sepanjang pemanggilan. Pemeriksaan idle menolak transaksi yang sudah berjalan; ia tidak mencegah kode lain mengantrekan SQL pada client yang sama. Deferred FK berarah nonce ke event: ia mengikat keberadaan event ID, bukan kesamaan payload, dan tidak mewajibkan raw INSERT event13 mempunyai nonce. Pemegang credential dengan SQL arbitrer masih dapat memasukkan event tanpa nonce; atomic pair yang dibuktikan merupakan sifat fixed executor, bukan jaminan skema terhadap setiap penulis. Fixture membuktikan batas itu; exact payload dan public proof diperiksa oleh source binding dan dual-row readback.

Unit executor Node memakai mock protokol/session dan tidak diklaim sebagai autentikasi transport nyata. Fixture PostgreSQL menjalankan SQL identity/catalog/clock yang diekspor serta transaksi nyata melalui sesi psql SCRAM/TLS terpisah. Ia tidak mengeksekusi adapter Node secara end-to-end terhadap server.

Perbandingan katalog fixture hanya membuktikan pemeriksaan yang benar-benar dilakukan. Ia bukan attestation server lengkap, bukan seluruh drift detection live, dan tidak membuktikan identitas custodian OS.

## FORCE RLS dan kesiapan akses live

Inventaris baca-saja 9 Desember 21:29 WIB: 12 event, event13=0, ledger OTP0/0; RLS ON, FORCE RLS OFF; writer NOLOGIN/connectionLimit0; observer password kedaluwarsa 7 Desember23:35 WIB. Runtime masih SHA343c71ed saat pemeriksaan21:30 WIB; flag claimfalse, writerConnectunset, flagOTP yang ada true. Ini baseline bertanggal, bukan asumsi keadaan masa depan.

Usulan perubahan FORCE RLS hanya satu flag tabel. Sebelum menerapkan, kandidat migration live harus mengunci dengan batas waktu pendek, memeriksa baseline terkini, menjaga policy/grant/role/event tetap sama, dan mempunyai rollback kondisional yang tidak menimpa aktivasi berikutnya. FORCE RLS tidak menghapus BYPASSRLS. Script staging role lama tidak boleh dijalankan ulang untuk melakukan perubahan ini.

Fixture PG17 membuktikan perilaku owner non-bypass, BYPASSRLS, lock contention dan rollback secara terisolasi. Tidak ada migration live yang dijalankan. Credential writer/reader, TTL baru, scope ledger serta penerapan DDL membutuhkan gate yang sesuai dengan paket konkret hasil review.

## Urutan review dan penerapan berikutnya

1. LOCAL FIRST DELL: Node Windows untuk kompatibilitas sumber, Node24 pada Linux untuk POSIX, PostgreSQL17 disposable untuk transaksi/privilege/lock, workspace typecheck dan API build.
2. Satu push setelah semua pemeriksaan relevan selesai. Review OpenClaw mencatat persis berkas/diff yang dilihat, SHA dan hasil; formal GitHub review serta CI mengikuti exact head.
3. Sebelum staging live, tetapkan principal/UID/host dan public pin konkret, fasilitas signing yang sah, data proof custody, scope nonce database, dan restore plan. Penggantian pin tidak boleh dilakukan hanya berdasarkan kandidat sintetis.
4. Pemasangan trust/enrollment memerlukan CAS terhadap baseline sebenarnya, arsip public artifacts lama, pengendalian pembacaan selama perubahan, dan pemeriksaan fail-closed saat keadaan parsial. Paket ini belum menyediakan installer live.
5. Sesudah enrollment dan akses sah, lakukan preflight baca-saja dengan reader terpisah. Event13 nyata, Google/email OTP lima menit, event14 dan worker/ACK tetap mengikuti gate masing-masing. PROD tidak termasuk paket ini.

Jangan memindahkan kunci Windows, mengaktifkan ONEJOB signer, memperluas policy existing untuk memalsukan proof, atau menganggap CI sebagai bukti custody.

## Perintah pengujian

```powershell
node --test artifacts/api-server/src/lib/b00106-v2-linux-custody-attestation.test.mjs
node --test artifacts/api-server/src/lib/b00106-v2-linux-enrollment.test.mjs artifacts/api-server/src/lib/b00106-v2-linux-trust-migration.test.mjs artifacts/api-server/src/lib/b00106-v2-linux-enrolled-source.test.mjs artifacts/api-server/src/lib/b00106-v2-linux-custody-nonce-plan.test.mjs
python -B scripts/dev/b00106-v2-linux-migration-pg17-local.py
pnpm run typecheck
pnpm --filter ./artifacts/api-server run build
```

Jalankan suite Node yang sama di Linux untuk menutup pemeriksaan POSIX yang dilewati Windows. CI menjalankan Node24 Linux; fixture PG17 khusus DELL tidak menghubungi database hosted. Simpan hasil aktual, versi, hash berkas kandidat, status cleanup dan keterbatasannya, tanpa private key atau credential.

Referensi: [PostgreSQL17 RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html), [ALTER TABLE](https://www.postgresql.org/docs/17/sql-altertable.html), [SET CONSTRAINTS](https://www.postgresql.org/docs/17/sql-set-constraints.html), [Node24 crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html), [Node24 filesystem](https://nodejs.org/docs/latest-v24.x/api/fs.html).
