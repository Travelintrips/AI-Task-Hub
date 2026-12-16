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
Pemulihan otomatis belum tersedia. Sebelum pemasangan diperlukan rencana
pemulihan yang teruji untuk interupsi, verifikasi berkas pada target, review
independen dan izin Owner terpisah. PR ini tidak menjalankan pemasangan.
