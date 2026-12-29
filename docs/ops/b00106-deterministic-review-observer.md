# Pemeriksaan otomatis B001-06 di CST-DEV

PR #449 menyediakan pemeriksaan baca-saja untuk insiden #299. Setelah operator mendaftarkan pemeriksa independen dan mengaktifkan pemicu, penerbitan jendela pemeriksaan resmi memulai satu proses. Proses membandingkan bukti tanpa memerlukan isian ulasan ledger di GitHub atau panggilan ke layanan AI. Persetujuan teknis untuk perubahan sensitif tetap berlaku pada kode yang dipasang.

## Cara kerja

1. Unit `b00106-automated-review.path` memantau perubahan pada `automated-review/window.json` di bawah direktori aktivasi B001-06. Unit ini tidak menggunakan jadwal berkala. Berkas yang sudah ada ketika pemantau dimulai tidak memicu pemeriksaan.
2. Unit `b00106-automated-review.service` menjalankan `node scripts/dev/b00106-expired-initial-reconcile.mjs automated-review` satu kali. Proses memverifikasi identitas unit, PID, grup proses, ID pemanggilan, asal kode, persetujuan teknis dan CI untuk #449 serta referensi asli #438. Berkas yang berubah atau jendela kedaluwarsa menghentikan pemeriksaan.
3. Pembaca arsip mencocokkan delapan berkas, rencana, jurnal koordinator, pekerjaan kedaluwarsa, dua peristiwa asli dan batas perubahan pada pekerjaan induk. Observer PostgreSQL harus memakai TLS, memiliki akses terbatas sesuai RLS dan masa berlaku yang berakhir paling lambat saat jendela ditutup.
4. Pembaca persetujuan terpisah memeriksa satu konfirmasi V4. Nonce dalam konfirmasi memilih penerbitan dan percobaan yang tepat, termasuk ketika ada beberapa OTP lama. Pemeriksa membentuk ulang reservasi dan membandingkan seluruh isinya dengan peristiwa asli. Kedua koneksi memakai transaksi baca-saja dan ditutup setelah pemeriksaan.
5. Hasil normal memuat `verification=MATCH` dan `decision=HOLD`. Hasil membuktikan kecocokan data dalam proses terdaftar itu saja. Kegagalan menghasilkan kode keluar 2 tanpa mencetak isi ledger. Tidak ada pengiriman ulang otomatis, penulisan ledger atau penerbitan OTP.

## Pemasangan setelah persetujuan teknis

Templat di `deploy/hostinger` belum terpasang dan secara bawaan nonaktif. Gunakan lingkungan pemeriksa independen yang disetujui. Jangan memakai layanan checkpoint yang sedang berjalan sebagai pemeriksa. Sediakan sumber bersih yang sudah ditinjau di `/opt/ai-task/review-tools/b00106-449/source`, Node 22 atau lebih baru di direktori `bin` di sampingnya, dependensi aplikasi yang sesuai dan akses baca kedua identitas yang sudah ada melalui pengelola kredensial resmi. Lingkungan khusus pembaca harus menyediakan pengaturan `B00106_APPROVAL_READER_DB_*` dan CA terverifikasi. Jangan memuat konfigurasi aplikasi penuh. Operator yang berwenang mengaktifkan `B00106_AUTOMATED_REVIEW_ENABLED` hanya pada unit terisolasi itu.

Sesudah pemeriksa siap, gunakan jalur resmi untuk jendela observer maksimum 15 menit. Berkas jendela harus berupa JSON kanonis milik root yang diakhiri satu baris baru. Kontraknya ada di `checkReviewWindow`. Berkas mengikat unit, identitas pekerjaan, cakupan, kebijakan, waktu mulai dan akhir, serta manifest sumber yang terverifikasi. Publikasikan secara atomik setelah pemantau aktif. Program tidak membuat berkas ini, mengubah izin, atau memperpanjang masa berlaku akun. Operator memulihkan masa berlaku semula dan menutup jendela sesuai prosedur yang berlaku.

Untuk menghentikan pemantauan, hentikan unit path dan kembalikan konfigurasi khusus pembaca ke kondisi nonaktif. Pertahankan layanan checkpoint, histori dan data transaksi. Mode lama `deterministic-review` tetap menghasilkan laporan diagnostik. Mode administrasi #447 tetap terpisah. Hasil otomatis ini tidak boleh disalin sebagai pernyataan manusia, digunakan sebagai izin tulis atau dianggap sebagai FINAL ACK.

## Verifikasi

Jalankan rangkaian V3 melalui `node --test scripts/dev/b00106-archival-evidence-v3-candidate.test.mjs`. Uji integrasi memakai `scripts/dev/test-b00106-expired-initial-pg17.sh` dengan dan tanpa `--archival-only` pada PostgreSQL 17 sementara. Gunakan `systemd-analyze verify` untuk kedua templat. Uji sintetis tidak menyatakan pemeriksaan data DEV aktual telah berlangsung.

Acuan perubahan ini adalah SOP CST 1.1.0, Core-AI-Foundation `296a332abe86e60e3e88c3d014c3909a4bfcb257`, AI-Task-Hub #449 dari `5ad64d3c4b3223f3315a0f5826409158857ac4bb` dan develop `ff55d9e1c5904970835a324a87e2694899ee1060`.
