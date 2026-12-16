# Panel status Owner #1968 untuk CST-DEV

**Hanya untuk review kode. OTP dan persetujuan tetap ditutup.** Perubahan ini
tidak memasang berkas, membuka akses ledger, atau menjalankan layanan. Acuannya
adalah AI-Task-Hub #283 dan Travelintrips/Core-AI-Foundation#1968.

Halaman statis menginformasikan penundaan. Halaman tidak memuat JavaScript,
formulir, login, atau koneksi eksternal. Dalam konfigurasi usulan, tiga rute
OTP dan dua aset lama mengembalikan HTTP 503 dengan status HOLD tanpa upstream.
Halaman ini tidak membaca keadaan layanan secara langsung.

## Pemeriksaan terpisah

Jalankan dari akar repositori dengan Python 3.11+ dan GNU patch.

```sh
python3 -I -B scripts/dev/b00105-boot-admission/test_boot_admission.py
python3 -I -B scripts/dev/issue1968-panel-hold/test_hold.py
python3 -I -B scripts/dev/issue1968-panel-hold/test_recovery.py
```

Tes menerapkan patch hanya pada salinan sementara pemeriksa #283. Tes memeriksa
hash sumber, patch, hasil, HTML dan konfigurasi. Simulasi transisi memakai isi
situs sintetis dan metadata pemilik berkas tiruan. CI ini tidak membuktikan
kesiapan situs yang melayani pengguna.

| Berkas atau keadaan | SHA-256 |
| --- | --- |
| Pemeriksa #283 | `c1b854f64e35f6024316c280ddaa115a7bdfd48e7a392da0cf34f786b8dd852a` |
| Pemeriksa usulan di direktori sementara | `2e70ae0b61cc6f60c7cf58b1a9f314911cfb944beddaf22b3c248edd6ebaab98` |
| Situs tertutup B001-05 | `65279449b8db413e3ff2f23c33290a87d4d47077235cdf1375cf119ed98e3e1c` |
| Situs tertutup dengan panel statis | `4d89023acf79a51f4946d2b06409aec9bfbff3f48e16c5fa9337ce416fb15b28` |

## Batas pemasangan

Usulan hanya menambah satu varian situs tertutup. Pemeriksa tetap memvalidasi
B001-04 dan B001-05, memeriksa berkas konfigurasi panel dan mensyaratkan
cadangan tepercaya yang identik untuk varian baru. Konfigurasi panel lama
tidak diterima. Hash HTML diperiksa di CI saja.

Mengganti situs dan cadangannya adalah dua operasi terpisah. Jika terputus
di tengah penambahan atau pelepasan panel, pemeriksa menolak pasangan yang
berbeda versi. Nginx bersama bisa gagal menyala dalam kondisi tersebut.
Empat simulasi menguji kedua urutan dan pengembalian salinan secara eksplisit.

## Pemulihan pada salinan sementara

Modul `recovery.py` menguji pemulihan berkas tertutup pada Linux. Tidak ada
perintah pemasangan atau integrasi dengan startup Nginx. Proses uji baru
memanggil `recover()` setelah proses penulis berhenti mendadak. Uji ini tidak
membuktikan pemulihan setelah listrik padam atau reboot VPS.

1. `change()` memeriksa kedua berkas, isi panel, dan ketiga konfigurasi yang
   diperlukan untuk varian panel. Proses menyiapkan dua salinan pemulihan dan
   dua pengganti. Jurnal dalam direktori privat mengikat identitas dan hash
   berkas. Checksum jurnal mendeteksi kerusakan. Kepercayaan berasal dari
   kepemilikan direktori dan berkas yang diperiksa.
2. Proses menyimpan jurnal sebelum penulisan pertama, mengganti berkas satu
   per satu, lalu menjalankan pemeriksa yang sama dengan PR #450. Transaksi
   selesai saat jurnal dipindahkan ke arsip setelah kedua berkas lulus.
3. Bila jurnal masih aktif, `recover()` memeriksa kedua tujuan dan seluruh
   salinan yang dibutuhkan sebelum menulis. Proses mengembalikan versi awal
   sekalipun kedua berkas sudah diganti. Jika pemulihan terputus, pemanggilan
   berikutnya melanjutkan dari berkas terakhir yang terverifikasi.
4. Perbedaan tanpa jurnal, perubahan tak dikenal atau kegagalan verifikasi
   menghentikan proses. Pemeriksa #283 dan patch #450 tetap utuh. Satu-satunya
   perubahan yang diizinkan dalam simulasi ialah penambahan atau pelepasan
   baris konfigurasi panel statis yang telah ditetapkan.

Semua penulis perlu memakai kunci yang sama. Direktori transaksi dan kedua
tujuan harus berada di sistem berkas yang sama, pada jalur tepercaya dan
stabil. Arsip dibuat di dalam direktori sementara dan dibersihkan bersama
salinan uji. Implementasi operasional masih memerlukan pengaturan penyimpanan
jurnal persisten, retensi arsip, pemanggilan sebelum pemeriksaan startup,
pengujian terpisah, review independen, dan izin Owner. Pengecualian apa pun
harus menghentikan transisi. Panel dan OTP tetap tidak diaktifkan oleh kode ini.
