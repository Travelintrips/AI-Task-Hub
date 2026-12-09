# B001-06 — CST-DEV OTP V2 constraint 90→300 detik

**Status: kandidat review kode / DEFAULT OFF / tidak di-deploy.** Klasifikasi SOP CST Global Development SOP **versi 1.0.0** (21 November 2026, sumber `Travelintrips/Core-AI-Foundation` branch `develop`, blob SHA `2604b3c1abbc1e45d7d290c6b029a1205476a5f7`): perubahan database kritis DEV, bukan izin rilis.

Dokumen ini menyiapkan migrasi terarah untuk **Supabase project CST-DEV** (reference `xssrfshdrtdfupgqwfdw`) saja. Koneksi dan pemilihan project **harus** dilakukan oleh konektor Supabase tepercaya dengan parameter `project_id` yang tepat. Parameter GUC PostgreSQL, nama database `postgres`, dan baris fingerprint migrasi **bukan autentikasi project** jika berdiri sendiri. Berkas SQL ini sengaja tidak dipakai oleh pipeline deployment.

## Keadaan aktual yang dibaca tanpa mutasi (9 Desember 2026)

- Project selector dari `list_projects`: CST-DEV `xssrfshdrtdfupgqwfdw`, bukan Sport Center PROD `nzdweipzckfszczzqtuw`.
- `current_user=session_user=current_database()='postgres'` pada project CST-DEV.
- Constraint `ai_task_bridge.b00106_v2_action_otp_issues_check` saat ini tepat `CHECK (((expires_at > issued_at) AND (expires_at <= (issued_at + '00:01:30'::interval))))` (90 detik).
- Kedua ledger OTP tindakan V2 kosong (0 issue / 0 consumption), RLS dan FORCE RLS aktif, trigger expiry ada; role issuer LOGIN tidak BYPASSRLS, role event13 writer NOLOGIN.
- Fingerprint migrasi CST-DEV terverifikasi: `20261209090638` (ledger khusus V2), `20261207175104` (custodian NOLOGIN), `20261207192103` (event13 NOLOGIN guard).
- B001-06 masih 12 event; **event ke-13 belum tercatat**. Kedua ledger historis Owner lama tetap utuh.

## Artefak untuk review, tanpa aktivasi

1. `scripts/dev/b00106-v2-otp300-cstdev-review-candidate.sql` mengubah **satu** constraint 90 menjadi 300 detik dalam transaksi. Ia membutuhkan project selector eksternal dan nilai sesi opt-in `cst.verified_supabase_project_ref=xssrfshdrtdfupgqwfdw` serta `cst.b00106_otp300_dev_change_approval=EXPLICIT_REVIEWED_CST_DEV_OTP300_ONCE`. Flag hanya konfirmasi tambahan, **bukan bukti identitas**. Script memeriksa tiga fingerprint, dua ledger kosong, RLS, kebijakan, role, izin, trigger dan constraint awal yang tervalidasi. Penguncian `ACCESS EXCLUSIVE NOWAIT` dan timeout mencegah penantian panjang atau perubahan di tengah pengecekan.
2. `scripts/dev/b00106-v2-otp300-cstdev-review-rollback.sql` mengembalikan constraint menjadi 90 detik, tetapi hanya jika kedua ledger **masih kosong**. Apabila ada tiket yang sudah diterbitkan, rollback otomatis harus ditolak dan memerlukan proses insiden/penanganan terpisah; jangan menghapus/men-reset tiket untuk meloloskan rollback.
3. `scripts/dev/b00106-v2-otp300-cstdev-pg17-local-qa.ps1` membuat fixture PostgreSQL 17 pada `127.0.0.1:59471`, menggunakan nama database `postgres` dan fingerprint migrasi tiruan agar bentuknya sesuai CST-DEV. Ia sengaja **tidak** menyambungkan ke Supabase.
4. `scripts/dev/b00106-v2-otp300-cstdev-contract.test.mjs` mengunci kebijakan sumber pada CI.

## Hasil pengujian minimum sebelum review GitHub

```powershell
node --test scripts/dev/b00106-v2-otp300-cstdev-contract.test.mjs
& .\scripts\dev\b00106-v2-otp300-cstdev-pg17-local-qa.ps1
pnpm run typecheck
pnpm --filter ./artifacts/api-server run build
git diff --check
```

Uji lokal wajib menunjukkan migrasi default-OFF ditolak; salah project/fingerprint ditolak; 90→300 PASS; 299 detik diterima, 301 ditolak; replay/salah tindakan ditolak; expired consumption ditolak; rollback saat ledger berisi ditolak; rollback saat kosong PASS; hak akses, RLS, trigger dan ledger historis terjaga; cluster sementara dihentikan dan dihapus.

## Gate operasional terpisah (BELUM DIOTORISASI)

- Review formal independen + CI pada commit PR terkunci dan CI pascamerge.
- Penanggung jawab yang memiliki hak migrasi melakukan preflight baru melalui **konektor Supabase** yang terikat `project_id='xssrfshdrtdfupgqwfdw'`; project id harus dicocokkan dengan nama CST-DEV lewat `list_projects` sebelum SQL apa pun dieksekusi. Jangan menggunakan alamat host/cookie browser atau GUC semata sebagai pembuktian.
- Ambil snapshot schema, jumlah tiket 0, RLS dan trigger sebelum DDL; jalankan migrasi khusus CST-DEV **sekali** dengan flag sesi yang tepat hanya sesudah otorisasi operasi. Simpan histori, hasil commit dan bukti baca ulang melalui koneksi read-only lain. Jika terjadi ketidakcocokan atau race, **NO_GO**.
- Jangan mengaktifkan route SMTP/OTP Owner hanya karena constraint telah berubah. Integrasi session Google Owner dan tanda tangan custodian, event13, event14, worker, ACK, serta PROD memiliki gate masing-masing.

**Keputusan saat ini: NO_GO** untuk migrasi langsung CST-DEV, OTP live, event13/14, worker dan PROD. Artefak ini adalah persiapan review, bukan perintah deploy.
