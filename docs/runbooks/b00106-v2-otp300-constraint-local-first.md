# B001-06 — perubahan constraint OTP V2 90 → 300 detik (LOCAL FIRST)

**Status: SOURCE-ONLY QA / DEFAULT OFF.** Perubahan ini **tidak** merupakan migrasi database CST-DEV dan sama sekali tidak dapat dipakai ke Supabase atau PROD. Tidak mengaktifkan event13, signer, Google/Owner OTP, claim, worker, ACK, atau deployment.

## Dasar fakta dari CST-DEV (baca-saja, 9 Des 2026)

- Kode pada `develop` PR #415 telah MERGED dan memiliki pengaman OTP V2 maksimum **300 detik**, tetapi `ai_task_bridge.b00106_v2_action_otp_issues_check` di hosted CST-DEV masih tepat **90 detik**: `CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:30'::interval))))`.
- Tabel baru `ai_task_bridge.b00106_v2_action_otp_issues` dan `ai_task_bridge.b00106_v2_action_otp_consumptions` sudah ada dari migrasi DEV terpisah, masing-masing **0 baris**, dengan RLS + FORCE RLS. Ledger historis lama dipertahankan.
- Trigger `b00106_v2_consumption_freshness_guard` sudah ada: `SECURITY DEFINER`, `search_path=pg_catalog`, bukan `EXECUTE` publik. Ia tetap harus direview secara independen sebelum digunakan sebagai otorisasi.
- Writer event13 masih NOLOGIN dan B001-06 mempunyai 12 event, belum event13. Perubahan batas OTP saja **tidak** membuktikan event13 atau persetujuan Owner.

## SQL yang disiapkan, tetapi hanya dapat diuji secara lokal

- `scripts/dev/b00106-v2-otp300-constraint-local-candidate.sql`: transaksi atomik mengganti satu constraint dari 90 menjadi 300 detik, **hanya** jika database `b00106_v2_action_qa`, flag QA eksplisit, nama dan isi constraint tepat, kedua ledger kosong, FORCE RLS/izin INSERT terbatas dan trigger kedaluwarsa sudah ada. Mengunci kedua tabel dengan NOWAIT serta lock/statement timeout. Tidak membuat role, mengubah policy, privilege, trigger, data, atau membuat OTP.
- `scripts/dev/b00106-v2-otp300-constraint-local-rollback.sql`: rollback atomik 300 menjadi 90, menolak bila salah satu ledger tidak kosong (mencegah pembatalan tiket yang sudah beredar).
- Kedua SQL **sengaja tidak menerima** `current_database()='postgres'`, sekalipun diberi flag QA. Jangan mengubah batas itu tanpa keputusan serta review DEV tersendiri.
- Migrasi ini tidak melakukan validasi kredensial Google atau kepemilikan signer. GUC PostgreSQL adalah pengaman tambahan, **bukan bukti autentikasi project**.

## Bukti yang wajib diperiksa

Di DELL terisolasi, jalankan:

```powershell
node --test scripts/dev/b00106-v2-otp300-constraint-local-contract.test.mjs
& .\scripts\dev\b00106-v2-otp300-constraint-pg17-local-qa.ps1
pnpm run typecheck
pnpm --filter ./artifacts/api-server run build
git diff --check
```

Harness PostgreSQL 17 membuat database QA baru hanya pada `127.0.0.1:59469`, mereplikasi keadaan 90 detik, menolak migrasi default-OFF, membuktikan 299 detik diterima/301 ditolak, kesalahan tindakan dan replay ditolak, konsumsi terlambat ditolak, rollback nonempty ditolak, rollback empty berhasil, RLS/trigger/ledger lama tidak berubah, kemudian menghapus server uji.

## Gate untuk penerapan operasional CST-DEV di masa mendatang

1. Review independen SQL/rollback, hasil uji 17, SHA CI, pemilik trigger `SECURITY DEFINER`, dan peran reader/issuer. Persetujuan kode bukan izin DDL.
2. Verifikasi identitas **project Supabase CST-DEV** dari sumber terpercaya di luar GUC SQL, snapshot constraint/empty rows, bukti lock readiness, RLS, hak akses, serta kemampuan rollback. Tulis artefak migrasi khusus DEV secara terpisah dengan pengunci project yang kuat.
3. Minta otorisasi aktivasi **khusus DEV**; eksekusi DDL dengan akun migrasi berwenang dan verifikasi post-COMMIT read-only terpisah. Jangan membuka runtime OTP pada saat yang sama.
4. Setelah kesesuaian skema, signer independen yang nyata, event13 hasil INSERT autentik dan reader TLS/RLS, Google Owner session dan OTP unik harus dibuktikan secara terpisah. Worker, result, ACK, dan PROD tetap masing-masing NO_GO sampai pengujian dan otorisasi tersendiri.

**Kesimpulan:** patch lokal adalah bahan review dan QA saja. Tidak ada database hosted atau rahasia yang digunakan oleh script.
