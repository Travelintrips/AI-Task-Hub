# B001-06 — pemulihan OTP Owner yang sederhana (CST-DEV only)

## Keputusan desain

Persetujuan tetap berasal dari **satu Super Admin Owner** melalui Google login yang sah dan OTP email khusus B001-06. OpenClaw tetap reviewer source teknis, bukan penandatangan persetujuan. Semua langkah terikat pada job asli B001-06 dan source commit yang direview.

OTP salah tetap menghabiskan percobaan. **Jangan menghapus catatan lama atau menghilangkan constraint `job_id`** di `ai_task_bridge.v2_owner_nonce_intents`. Agar tersedia pemulihan, buat generasi append-only baru (maksimal generasi 2 dan 3) menggunakan tabel khusus `ai_task_bridge.b00106_owner_otp_recovery_generations`. Ini adalah satu-satunya tabel baru yang diajukan; tidak memerlukan Windows signer, Windows Service, atau akun kedua.

## Alur pemulihan yang direncanakan

1. Owner login ulang Google; `authVerifiedAt` harus baru (maksimal 60 detik), dengan Google/provider validation dan sesi terverifikasi di server yang aktif. User dan review manifest dari browser tidak cukup.
2. Owner memilih aksi eksplisit `REQUEST_FRESH_B00106_OWNER_OTP_AFTER_FAILED_ATTEMPT`. Reader database khusus mengonfirmasi percobaan sebelumnya benar-benar sudah terpakai oleh B001-06, termasuk nomor generasi, identitas Owner, dan digest tiket sebelumnya.
3. Sistem mencatat **generasi baru secara atomik**, dengan nonce dan tiket baru. Hanya satu baris per `(job_id,generation)`; setiap retry membutuhkan aksi Owner baru. Tidak ada pemakaian ulang tiket atau nonce lama.
4. Kode OTP baru diterbitkan setelah pencatatan dan audit sukses oleh layanan email yang terautentikasi. Pemulihan maksimum dua generasi. Setelah generasi 3 salah, tetap NO_GO dan butuh proses insiden khusus terpisah.
5. Bahkan jika OTP benar, persetujuan/claim tidak otomatis terjadi: bukti review OpenClaw harus diverifikasi asalnya, dan aksi persetujuan Owner yang nyata harus dicatat melalui reader/writer berhak akses terbatas, diikuti verifikasi transaksi dan izin rilis terpisah.

## Batas yang dipertahankan

- SQL `scripts/dev/b00106-single-owner-recovery-generations-dormant.sql` adalah **DORMANT / SOURCE ONLY**: tanpa GRANT ataupun RLS policy yang mengizinkan INSERT. Jangan terapkan di CST-DEV aktif sebelum migrasi dan review lengkap.
- `b00106-single-owner-otp-recovery.mjs` hanyalah pemeriksaan kontrak dari data yang diberikan pemanggil; **bukan** bukti autentikasi Google, review OpenClaw, riwayat database, atau konsumsi nonce.
- Script `scripts/dev/b00106-single-owner-recovery-pg17-isolated.py` menjalankan PG17 sementara di loopback, membuat policy test-only hanya di cluster sementara, menguji INSERT ganda, dan membersihkan cluster. Tidak menyentuh Supabase/PROD.
- Skema operasi baru, pengiriman email sungguhan, recovery persistence, source review provenance, event approval, dan CAS/worker tetap **BELUM DIIKAT**. Keputusan aktivasi `NO_GO`, claim false.
