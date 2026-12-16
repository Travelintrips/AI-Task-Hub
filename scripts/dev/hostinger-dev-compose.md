# Rilis Hostinger untuk DEV dengan B001-06 aktif

Pemeriksa ini hanya berlaku untuk aplikasi AI Task DEV. Pemeriksaan CI pada commit develop dan pemeriksaan setiap tahap Compose tetap berjalan. Konfigurasi produksi tidak menggunakan pemeriksa baru.

## Sebelum penggantian

1. Skrip membaca urutan berkas dari kontainer DEV. Nama proyek, layanan, berkas lingkungan dan urutan awal harus sesuai konfigurasi DEV. Hanya berkas tambahan dengan nama yang dikenal di direktori aktivasi B001-06 milik root yang diterima.
2. Hasil gabungan harus sesuai dengan aplikasi aktif. Pemeriksa membandingkan pengaturan, mount, port, jaringan, kebijakan restart dan perintah pemeriksaan kesehatan di memori. Versi aktif yang sudah cocok tidak perlu diganti.
3. Perpindahan versi memerlukan rencana dan bukti pengecualian yang sah di host untuk sumber dan merge baru. Tahap akhir yang sudah diprovisikan mengikuti pola `staged-<8 karakter awal SHA sumber>/compose-hotfix.yml`. Tag image baru harus berbeda dari tag aktif dan memuat delapan karakter awal SHA merge. Tag lama harus tetap menunjuk image aktif. Skrip tidak membuat, menyalin atau mengubah bukti maupun izin.
4. Pemeriksa memanggil validator review B001-06 yang sudah ada. Hanya identitas rilis, commit sumber, nomor PR dan kedua SHA review yang boleh berbeda. Kunci pengaturan tetap lengkap. Perubahan status panel, aktivasi OTP, worker atau migrasi tidak termasuk proses ini.
5. Sesudah build, skrip memeriksa ulang bukti, identitas kontainer, berkas tahap, image dan pengaturan sebelum mengganti layanan app saja. Pemeriksaan aplikasi terhadap checkpoint, histori, persetujuan dan izin eksekusi tetap berlaku.

## Jika tertahan

- `DEV_COMPOSE_HOLD_TRANSITION_REQUIRED` berarti versi yang dituju belum tercakup dalam rencana B001-06 di host. Pertahankan versi aktif sampai transisi dengan bukti independen dan persetujuan yang sesuai selesai. Jangan mengedit SHA untuk memakai ulang persetujuan versi lama.
- `DEV_COMPOSE_HOLD_ACTIVE_DRIFT` berarti konfigurasi yang dapat disusun kembali tidak sama dengan runtime. Cocokkan dengan konfigurasi yang disetujui dan riwayat operasi sebelum mencoba lagi.
- `DEV_COMPOSE_HOLD_INSPECTION_FAILED` berarti bukti tidak dapat dibaca dengan lengkap. Periksa layanan Docker, Compose, akses berkas dan format dokumen tanpa mencetak nilai environment.
- `DEV_COMPOSE_CHANGED_DURING_BUILD` berarti kondisi berubah ketika build berjalan. Aplikasi lama belum diganti. Ulangi pemeriksaan dari awal pada versi yang disetujui.

Tag pemulihan lama dipertahankan. Pemeriksa ini tidak menerbitkan otorisasi, menjalankan rekonsiliasi ledger atau melakukan rollback otomatis. Pengujian lokal menggunakan data sintetis dan tidak memanggil layanan aktif.

```sh
python3 -I -B scripts/dev/hostinger-dev-compose-test.py
bash scripts/dev/test-hostinger-dev-sha-pin-isolated.sh
node --test scripts/dev/verify-hostinger-dev-ci-run.test.mjs
```
