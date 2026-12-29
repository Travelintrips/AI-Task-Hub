# Persetujuan rencana pemulihan B001-06

Khusus AI Task CST-DEV, insiden #299, pekerjaan 279452c5-0ba9-4ddc-8666-b4bd6aa58819. Acuan SOP CST 1.1.0 pada Core-AI-Foundation `296a332abe86e60e3e88c3d014c3909a4bfcb257` dan AI-Task-Hub develop `77a7355e00d8d4e9743cc549428182065f02250c`. Perubahan ini mencakup antarmuka Owner, autentikasi, dan riwayat audit aplikasi. Review manusia untuk commit terkait diperlukan sebelum penerapan.

## Cakupan keputusan

Owner menyetujui rancangan pemeriksaan otomatis atas arsip VPS dan ledger dalam kebijakan V3. Keputusan perencanaan tetap terpisah dari izin menjalankan pekerjaan. Sistem tidak memakai tanggapan chat, PDF lokal, atau hasil MATCH terdahulu sebagai otorisasi runtime. Sistem tidak menghasilkan bukti DELL, berkas persetujuan, perubahan ledger, hak akses, sesi observer, OTP, klaim, hasil, atau ACK. Status operasional tetap HOLD.

## Alur aplikasi

Pada versi yang telah ditinjau dan diaktifkan di CST-DEV, buka rincian batch dan pilih **Tinjau rencana pemulihan B001-06**. Jalur aplikasinya adalah `/gpt02/b00106-owner-otp?action=recovery-plan`. Halaman menggunakan login Google yang sudah ada dan mempertahankan pilihan halaman setelah verifikasi identitas. Kembali dari Google hanya memeriksa status. Saat bukti identitas masih berlaku, satu klik **Setujui rencana pemulihan B001-06** mencatat keputusan perencanaan.

Server memeriksa sesi aplikasi, kecocokan akun Google aktif, pemilik global terkini, ID permintaan, proyek dan lingkungan DEV. Tombol tidak memproses OTP. Satu keputusan terikat pada cakupan pekerjaan, sidik jari rancangan V3 dan akun yang cocok. Transaksi serial melalui kunci penasihat khusus pekerjaan hanya menambah satu baris di riwayat audit aplikasi. Tampilan sukses memerlukan pembacaan ulang ID dan waktu yang sama setelah commit. Jika hasil permintaan tidak pasti, periksa status. Jangan mengulang penulisan secara otomatis.

## Sebelum aktivasi

Fitur mati secara bawaan. `B00106_RECOVERY_PLAN_ENABLED` khusus tampilan dan pencatatan keputusan. Pertahankan seluruh pembatas lingkungan, kontrol eksekusi dan pengaturan persetujuan terpisah. Pastikan pemetaan tabel audit dan identitas pada lingkungan DEV telah diperiksa sebelum mengaktifkan. Tidak ada migrasi, akun baru atau konektor baru. Untuk menghentikan fitur, nonaktifkan sakelar tersebut tanpa mengubah riwayat audit.

Jalankan `node --test scripts/dev/b00106-archival-evidence-v3-candidate.test.mjs` dan AI Task DEV Verify. Sebelum menyatakan fitur siap di DEV, verifikasi melalui aplikasi dengan Owner yang sah dan pastikan hanya ada satu baris audit, tidak ada perubahan riwayat pekerjaan, serta pembacaan ulang setelah muat ulang menunjukkan waktu yang sama. Persetujuan rencana tidak boleh diterima oleh layanan eksekusi. Pemulihan aktual masih memerlukan verifikasi baru yang berwenang, jalur eksekusi yang ditinjau, hasil asli, pemeriksaan penerima dan ACK independen.
