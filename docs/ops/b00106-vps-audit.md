# Pemeriksaan B001-06 dari VPS CST-DEV

Jalankan sekali dari direktori kerja VPS menggunakan akun yang sudah berwenang.

```sh
node scripts/dev/b00106-vps-audit.mjs
```

Perintah ini membandingkan delapan berkas dalam arsip terlindungi, jurnal koordinator, sumber V4 yang dipatok, serta hash PostgreSQL untuk tugas dan kedua peristiwa asli. Koneksi aplikasi memakai TLS dengan sertifikat Supabase yang diverifikasi, transaksi baca-saja dan ROLLBACK. Hanya status dan hash dari kueri yang diproses di luar kontainer. Keluaran tidak memuat token atau kredensial. Tidak memerlukan sesi Windows, akun baru, aktivasi observer, model AI atau proses terjadwal.

Kode keluar 0 berarti data cocok pada waktu pengamatan. Keputusan tetap HOLD. Kode keluar 1 memerlukan pemeriksaan ulang atas perbedaan atau kegagalan koneksi. Jangan mengulang worker atau mengubah bukti untuk mendapatkan hasil cocok.

Pemeriksaan administratif ini tidak mengautentikasi asal bukti DELL, tidak menggantikan observer independen, dan tidak memberikan izin untuk menulis peristiwa, hasil atau ACK. Penggunaan sumber bukti baru untuk rekonsiliasi memerlukan peninjauan independen. Pertahankan ketentuan PR #445 dan persetujuan terbatas Owner. Proses ini terpisah dari perubahan hak akses #1968.

Basis develop a3aa4a1e1f9d7c9d62733cf2b98e4907d1ef5123. SOP 1.1.0 df693fbdd0e0a722e0a42973a2ee10431be68de9. Status lokal untuk review.
