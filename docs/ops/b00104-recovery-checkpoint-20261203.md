# B001-04 — checkpoint perbaikan auto-resume

Catatan pada 3 Desember 2026. Status ini membedakan verifikasi source, fixture isolasi, dan eksekusi live.

## Identitas dan batas kerja

- Lingkungan: CST-DEV, Supabase `xssrfshdrtdfupgqwfdw`; aplikasi AI Task Hub.
- Batch yang sudah ada: `cca69bba-0582-474b-aec8-1c478afbf09e`; job `B001-04`, Auto Resume PARTIAL.
- SOP: CST Global Development SOP v1.0.0, Core commit `231636835d4d24af0f7216ce7727875c3f498f3b`.
- Baseline aplikasi: `3d41facbbeda8d888a42e197b3466eb1841ab8fe`. Tree sama dengan runtime checkout `61e2cce418556d15c1d0de118de7d34ab332377d`.
- Tidak ada migrasi, perubahan role, credential, PROD, atau pengulangan B001-01–03 yang sudah PASS.

## Bukti live yang sudah diperiksa

- Login Google Owner pada AI Task DEV berhasil; UI menampilkan peran Super Admin.
- API semula mengembalikan readiness 503. Pool aplikasi berkapasitas empat client mengalami checkout timeout; DNS/TCP dan database terpisah masih tersedia.
- Satu restart terarah `ai-task-development` selesai exit 0. Setelah itu `/api/readyz` mengembalikan HTTP 200, `status=ready`, `database=ok`; halaman batch kembali menampilkan 12 job.
- Batch tetap 3 PASS dan 9 PENDING. B001-01/B001-03 diterima sebagai audit dengan temuan, bukan bukti bahwa seluruh temuan operasional selesai.
- Registrasi idempoten resmi untuk transport B001-04 berhasil HTTP 201: bridge `7c54c1e5-0c1f-4d69-ba50-614758bd7c78`, source OPENCLAW, external ID `batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-04`, status QUEUED. Tidak menambah baris job batch.
- Korelasi yang disiapkan untuk tindakan Owner: `b00104-owner-7c54c1e5-0c1f-4d69-ba50-614758bd7c78`. Ini identitas korelasi, bukan callback hasil atau ACK.

## Masalah dan perbaikan source

UI lama hanya menyediakan Owner link B001-03. Kontrol baru mencari satu bridge B001-04 dengan identitas tepat, menampilkan pasangan identitas, membaca ulang keadaan sebelum POST, dan memverifikasi respons link.

Recovery lama tidak mensyaratkan bridge terhubung saat claim dan tidak mengembalikan callback yang harus dipertahankan. Worker dapat membuat callback baru yang kemudian gagal terhadap finalizer. Perbaikan membatasi claim pada pasangan terhubung, mempertahankan callback, menolak lease/callback yang salah, dan merekonsiliasi pengiriman ulang hasil yang persis sama.

## Verifikasi dan pekerjaan berikutnya

UI: 13/13 regression PASS, typecheck library/frontend PASS, build frontend PASS. Backend: 33 unit/behavior regression PASS, API typecheck/build PASS, dan 10 kelompok skenario HTTP/PostgreSQL 16 disposable PASS. Fixture memeriksa identitas link, claim bersamaan, callback, fencing, auth terbatas, penolakan ACK producer, retry hasil identik, penolakan perubahan payload/event, serta riwayat yang tetap utuh. Tidak ada data batch live atau eksekusi OpenClaw nyata dalam fixture tersebut. Review source terpisah selesai tanpa temuan penghalang; guard persetujuan hasil tetap wajib, redirect tidak diikuti, dan penolakan izin tidak di-retry.

Belum ada Owner link, dispatch, worker claim, hasil B001-04, atau ACK B001-04 yang diverifikasi. Dedicated recovery identity yang ditemukan adalah worker VPS, bukan DELL; consumer DELL harus gagal sebelum claim bila identitas tidak cocok. Receiver canonical independen belum terverifikasi tersedia. Script ACK DELL lama yang ditemukan hanya menangani command Core legacy, sehingga tidak dapat menjadi bukti ACK B001-04.

Urutan lanjutan: selesaikan regression dan CI pada commit kandidat; deploy DEV melalui release gate yang berlaku; link Owner dan dispatch job yang sama; jalankan DELL dengan lease/provenance nyata; verifikasi hasil dan ACK receiver independen. Jangan gunakan PATCH status generik atau penerimaan audit untuk mengklaim PASS fungsional.
