# B001-06 · Pemeriksaan pengiriman setelah #599

**HOLD · nol percobaan tambahan · Final ACK belum terverifikasi.** Ini catatan teknis untuk #483, tanpa permintaan persetujuan atau perubahan izin. Seluruh waktu dalam UTC.

## Bukti yang bisa dicocokkan

Pada 24 Desember 2026 pukul 11:22:54.840, koordinator mencatat intent #587 sebelum mencoba mengirim. [Kode koordinator](../../scripts/dev/b00106-generation3-continuation-coordinator.mjs) menyimpan respons klaim dalam langkah terpisah. Jurnal tanpa klaim cocok dengan beberapa kemungkinan, termasuk respons hilang setelah commit. Tidak ada dasar untuk mengirim ulang.

[Catatan #596](https://github.com/Travelintrips/AI-Task-Hub/pull/596) memuat tiga pengamatan RUNNING pada 13:15:51.388, 13:18:04.791 dan 13:21:51.257. [Manifest #598](https://github.com/Travelintrips/AI-Task-Hub/blob/c3b44647d958df1f113daa185f050a08af9b8603/docs/ops/b00106-589-reconciliation.json) cocok dengan successor, receipt, hash reservasi dan tiga hash jurnal di #596. Hash source reader dan komponen rekonsiliasi cocok dengan manifest. Pencocokan ini menggunakan arsip GitHub, tanpa membaca ulang jurnal live.

[Hasil operator dalam #599](https://github.com/Travelintrips/AI-Task-Hub/blob/9727e65c62c3e50d036348ab8d307779dcef0d7a/docs/ops/b00106-post-598-recovery-decision.md) mencatat UNRESOLVED_PRIOR_INTENT. Reader hanya melihat dua event dalam satu snapshot. ROLLBACK menutup transaksi pembaca. Status akhir transaksi penulis tetap tidak diketahui.

| Pertanyaan | Yang masih diperlukan dari arsip independen |
| --- | --- |
| Apakah permintaan mencapai tujuan? | Cocokkan kedua intent dengan catatan penerimaan server dan ID korelasi yang sama. Waktu, timeout, dan kode HTTP saja tidak cukup. |
| Apakah penulis melakukan commit? | Untuk setiap penerimaan, cocokkan keputusan aplikasi dengan bukti akhir transaksi penulis, atau bukti penolakan sebelum transaksi dibuka. Periksa kelengkapan riwayat termasuk cakupan RLS dan rentang retensi. |
| Apakah ada efek di luar database? | Cocokkan catatan handoff, antrean, penerimaan worker dan eksekusi tujuan untuk klaim awal. Ketiadaan respons lokal belum mengecualikan efek. |
| Bisakah kiriman lama diterima kemudian? | Buktikan semua salinan dalam antrean, pengiriman ulang dan permintaan aktif telah selesai atau ditolak secara permanen di seluruh penerima. Perlu bukti pemeriksaan ulang di bawah lock dan penolakan saat restart. Kedaluwarsa akses pembaca tidak menutup jalur pengiriman. |

Simpan hanya referensi aman, cakupan, waktu dan hasil pemeriksaan. Bila korelasi atau retensi tidak lengkap, tandai **tidak diketahui**. Bila ditemukan commit, periksa hasil yang sudah ada dan hentikan evaluasi non-commit. Jangan membuat handoff pengganti. Bukti lengkap sekalipun tetap memerlukan keputusan Owner terpisah sebelum eksekusi.

## Uji terisolasi

[Fixture PostgreSQL 17](../../scripts/dev/b00106-generation3-lifecycle-pg.qa.mjs) memakai database sekali pakai dan identitas sintetis. Jalankan melalui skrip test-b00106-generation3-lifecycle-pg17.sh dengan opsi --noeffect-only. CI DEV menjalankan skrip yang sama.

1. Ubah batas lease sintetis saat permintaan menunggu lock. Kedua waktu sudah lewat. Permintaan yang membawa nilai lama harus ditolak tanpa mengubah job dan event.
2. Tahan transaksi pertama tepat sebelum COMMIT. Penulis sudah melihat empat event. Snapshot lain masih melihat dua. Tahan pesaing dengan ID run berbeda dan verifikasi penantian aktual melalui pg_blocking_pids.
3. Lepas transaksi pertama. Snapshot lama masih melihat dua event meskipun commit berhasil. Snapshot baru harus melihat tepat empat, termasuk satu disposition dan satu klaim yang terikat ke ID klaim awal.
4. Periksa bahwa pesaing dan kiriman terlambat melalui koneksi baru ditolak sebelum perintah penulisan langsung. Bandingkan job dan riwayat. Kunci duplikasi mengacu pada klaim awal, bukan ID run.

Uji ini memeriksa jalur fixture dalam [lifecycle](../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs). Uji tidak membuktikan bahwa semua penerima live sudah menolak kiriman lama atau bahwa transaksi #587 berakhir tanpa commit. Tidak ada perubahan pada rute, worker, database aktif, workflow, atau otorisasi.
