# B001-06 · Keputusan Owner untuk validasi terisolasi

25 Desember 2026 WIB · #483 JOB-05 · Eksekusi DEV HOLD · 0 percobaan tambahan

**Rekomendasi** — Terima hasil validasi model PostgreSQL sebagai bukti teknis terbatas. Lanjutkan integrasi dan review pada salinan skema aplikasi yang terisolasi. Pertahankan HOLD untuk transaksi #587. Penerimaan bukti ini tidak memberi izin merge, deployment, pengiriman, perubahan reservasi, klaim, hasil atau ACK.

## Bukti lokal

Node 24.24.0, pg 8.16.3, PostgreSQL 17.9. Klaster baru sementara hanya di loopback dengan autentikasi SCRAM. Direktori klaster dihapus seusai uji. Identitas successor, receipt, hash reservasi dan tiga hash jurnal sesuai [manifest #598](https://github.com/Travelintrips/AI-Task-Hub/blob/c3b44647d958df1f113daa185f050a08af9b8603/docs/ops/b00106-589-reconciliation.json). Satu baris sintetis mewakili reservasi yang ada. Tidak ada akses DEV.

| Skenario | Hasil lokal |
| --- | --- |
| Status arsip tidak pasti | HOLD, nol perubahan |
| Status aktif | Maksimal tiga pembacaan, lock dilepas saat menunggu, HOLD bila tetap aktif atau tidak pasti |
| Bukti hilang, berbeda, kedaluwarsa atau bertentangan | HOLD |
| Penulis lain mengubah status pengiriman saat transaksi menunggu lock | Pemblokiran teramati melalui pg_blocking_pids. Setelah lock lepas, status PENDING menghasilkan HOLD |
| Galat setelah dua penulisan sebelum commit | Kedua penulisan rollback |
| Dua koneksi bersaing, jawaban commit sengaja diabaikan, koneksi baru membaca ulang | Satu reservasi, satu transisi, revisi 1. Trigger audit mencatat dua perubahan milik satu penulis. Pesaing dan koneksi baru memakai hasil tersimpan |

Enam skenario PASS. Node melaporkan tujuh termasuk induk. Hanya uji PostgreSQL baru yang dijalankan. [Kode uji](../../scripts/dev/b00106-self-recovery-pg-isolated.qa.mjs) memiliki SHA-256 `0c0a469c0701752424921e1551c87cb86005c10347e4a5580e53b45969298e48`. Untuk reproduksi pada mesin uji non-root dengan dependensi tersebut dan biner PostgreSQL di PATH gunakan `node --test scripts/dev/b00106-self-recovery-pg-isolated.qa.mjs`.

## Batas keputusan

Model menyimpan bukti dan checkpoint di baris yang sama. Kondisi ROLLED_BACK, NONE dan FENCED adalah input simulasi. Tidak ada pembuktian historis non-commit, ketiadaan efek eksternal atau penutupan pengiriman tertunda. Tidak ada uji putus jaringan aktual, skema aplikasi, worker atau Final ACK. Pengujian ini tidak mengubah [keputusan #599](https://github.com/Travelintrips/AI-Task-Hub/pull/599) atau mengaktifkan [proteksi #601](https://github.com/Travelintrips/AI-Task-Hub/pull/601). Keputusan eksekusi terpisah tetap memerlukan bukti yang ditetapkan di #599.
