# B001-06 — receipt review OpenClaw terikat OTP Owner (source-only)

Status: CST-DEV, **NO_GO**. Owner tunggal Super Admin Google + OTP email; OpenClaw reviewer teknis, **bukan** penandatangan Owner dan bukan pemberi izin eksekusi.

## Pembatas baru

Modul `b00106-openclaw-review-receipt.mjs` memverifikasi HMAC SHA-256 domain `CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1` atas identitas run, commit sumber, digest review, job B001-06 dan masa berlaku. Hanya sumber **server** yang boleh mengambil hasil run OpenClaw melalui konektor autentikasi, memverifikasi asalnya, lalu membuat receipt memakai secret khusus server yang tidak pernah diberikan ke browser atau agent. Modul ini hanya **memeriksa receipt**; tidak membuat credential, menandatangani receipt, memanggil OpenClaw, atau mengklaim OpenClaw benar-benar telah diautentikasi.

Alur source-only `issueB00106SingleOwnerOtp` dan `inspectB00106SingleOwnerOtpOnce` kini **memerlukan receipt yang cocok** sebelum menyentuh port email, reservasi penerbitan atau pencatatan percobaan. HMAC harus dikunci pada instance server yang tepercaya; klien tidak boleh memilih `serverReviewSecretBase64url` atau mengganti `reviewReceipt`. Nilai `review` biasa dari input pengguna tidak mempunyai otoritas. Review dengan commit berbeda, run berbeda, receipt kedaluwarsa dan MAC palsu harus ditolak.

## Batas otorisasi

Hasil verifikasi HMAC tidak membuktikan pengambilan hasil OpenClaw dari sumber sebenarnya, kepemilikan eksklusif secret pada host server, autentikasi Google/Owner, database RLS atau persetujuan release. `grantsClaim`, `grantsLease`, `grantsExecution`, `grantsAck` dan `ownerApprovalRecorded` tetap **false**. Implementasi HTTP/provenance server nyata, secret provisioning, audit immutable dan penautan role restricted PostgreSQL **belum ada**. Jangan gunakan receipt sintetis dari tes sebagai bukti operasional.

## Bukti lokal

Unit test dengan kunci sintetis pada worktree DELL menguji bentuk receipt yang sah dan penolakan token, digest, masa berlaku, perubahan review, kunci palsu, serta pemblokiran OTP sebelum `deliverOtp` dan `reserveAttemptOnce`. Tidak ada email asli yang dikirim, tidak ada perubahan database DEV atau PROD, tidak ada event13/14, claim atau ACK. PR tetap Draft.
