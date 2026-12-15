# Issue 1968 · CST-DEV · Review prosedur dua izin baca

Status HOLD. Dokumen ini tidak memberi izin eksekusi. SOP CST 1.1.0 dari Core-AI-Foundation df693fbdd0e0a722e0a42973a2ee10431be68de9. Acuan AI-Task-Hub e22dc5f210b2ba968c057075ab635ff38d4f0180 dan PR #360.

## Keputusan yang diminta

Owner meminta koreksi dua hak SELECT permanen pada kolom ticket_id_sha256 dan owner_google_uid_sha256 di ai_platform.issue1968_owner_otp_reservations. Penerima hanya issue1968_owner_otp_issuer tanpa GRANT OPTION. Kueri asli tetap membandingkan kedua hash tersimpan. Target akhir 48/48, nol hak tambahan, lima peran tetap nonaktif. Login, masa berlaku, pemilik objek, RLS, data, histori ledger dan kontrol sekali pakai harus tetap utuh. Perubahan ini tidak mengizinkan migrasi, aktivasi, OTP, worker, signer atau tindakan di PROD.

## Pilihan jalur DBA

Utamakan operator yang sudah berwenang memberi kedua hak melalui prosedur yang disetujui. Jika tidak tersedia, Owner dapat mengajukan penilaian terpisah atas kewenangan sementara untuk operator bernama. ADMIN OPTION pada keanggotaan tidak dengan sendirinya memberikan hak SELECT WITH GRANT OPTION. Sampai seluruh syarat di bawah terbukti, status tetap HOLD dan operator dilarang mengubah keanggotaan atau memberi SET.

Jalur sementara hanya dapat dipertimbangkan untuk hubungan yang sudah ada antara postgres dan issue1968_schema_owner di CST-DEV. Kemampuan mengambil peran pemilik mencakup objek lain dan dapat melampaui dua kolom. DBA wajib mendokumentasikan cakupan efektif, membuktikan pembatasan sesi dan tindakan, serta menolak jalur ini jika akses yang lebih luas dapat digunakan di luar operasi yang disetujui. Dilarang membuat peran perantara, mengaktifkan pewarisan, memperluas hak administrasi atau mengubah akun layanan.

Sebelum eksekusi, tinjau prosedur teknis dan pemulihannya secara terpisah. Ikat bukti pada proyek, operator, waktu mulai dan akhir, objek, selisih izin, hash prosedur dan commit yang ditinjau. Wajib ada kewenangan DBA yang sah, persetujuan Owner sesuai cakupan, CI lulus, review OpenClaw dan persetujuan manusia GitHub selain penulis pada HEAD terkait. Persetujuan dokumen ini saja tidak mengizinkan eksekusi.

## Syarat transaksi dan verifikasi

1. Gunakan koneksi langsung dengan TLS terverifikasi. Sebelum perubahan, pemeriksa independen wajib membuktikan eksklusivitas administrasi sampai verifikasi akhir, termasuk sesi idle, pengelola role, migrasi dan perubahan hak paralel. Pencabutan harus tetap tersedia dan diutamakan. Jika ada pencabutan tertunda, perubahan kelayakan Owner, atau eksklusivitas tidak dapat dijamin tanpa menghalangi pencabutan, hentikan proses. Snapshot dan advisory lock saja tidak cukup.
2. Cocokkan baseline lengkap lima peran, kepemilikan, RLS, ACL langsung dan efektif, pemberi izin, seluruh opsi keanggotaan dan sesi. Hanya BEFORE yang sesuai persis dapat diproses. Jika AFTER, jangan ulangi perubahan. Hasil kosong, galat, status HOLD atau perbedaan yang tidak dijelaskan menghentikan proses.
3. Untuk jalur sementara, wajib ada bukti uji terisolasi dengan model keanggotaan dan pemberi izin yang sesuai. Uji pembatasan akses dari sesi lain, penolakan perubahan di luar lingkup, kegagalan, timeout, koneksi terputus, pencabutan bersamaan dan hasil commit yang tidak pasti. Fixture pemilik sintetis yang lama belum memenuhi syarat ini.
4. Batasi seluruh operasi pada satu transaksi READ COMMITTED dengan batas waktu kueri dan kunci dalam interval resmi. Dilarang menyimpan kewenangan sementara melalui commit antara. Sebelum commit, pastikan identitas awal kembali, semua hak sementara hilang, status AFTER sesuai dan satu-satunya selisih adalah dua SELECT langsung yang disetujui. Periksa kembali eksklusivitas, pencabutan dan batas waktu. Jika satu pemeriksaan gagal, rollback. Jangan menimpa pencabutan dengan memulihkan snapshot lama.
5. Tutup sesi operator. Pemeriksa independen menggunakan sesi baru untuk memeriksa ulang hasil dan memastikan tidak ada akses sementara tersisa sebelum menutup interval. Jika commit tidak pasti, lakukan pemeriksaan baca saja dan jangan mencoba ulang otomatis. Jika hasil menyimpang, tahan aktivasi dan eskalasi ke DBA untuk koreksi terbatas yang ditinjau. Simpan bukti tanpa rahasia. Hasil 48/48 tidak memberi izin aktivasi atau FINAL ACK.

## Pemeriksaan baca saja

Lingkup 48 hak kolom untuk tiga pasangan peran dan tabel PR #360. Periksa juga ACL langsung dan asal pemberian izin secara terpisah. Hasil ini tidak memverifikasi seluruh hak database. Kolom can_assume_owner dan can_grant_both menjelaskan sesi pemeriksa, terpisah dari kondisi penerbit.

```sql
with requirements(role_name,relation_name,privilege_name,columns_csv) as (values
('issue1968_owner_otp_issuer', 'ai_platform.issue1968_owner_otp_reservations', 'INSERT', 'ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,owner_email_sha256,owner_session_sha256,review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,expires_at'),
('issue1968_owner_otp_issuer', 'ai_platform.issue1968_owner_otp_reservations', 'UPDATE', 'attempt_used_at,attempt_sha256'),
('issue1968_owner_otp_issuer', 'ai_platform.issue1968_owner_otp_reservations', 'SELECT', 'ticket_id,ticket_id_sha256,nonce_sha256,owner_google_uid,owner_google_uid_sha256,owner_auth_session_id,owner_internal_user_id,owner_email_sha256,owner_session_sha256,review_receipt_sha256,rollback_plan_sha256,baseline_sha,candidate_sha,archive_sha256,attempt_used_at,attempt_sha256,expires_at,scope'),
('issue1968_owner_decision_writer', 'ai_platform.issue1968_signed_owner_decisions', 'INSERT', 'otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json'),
('issue1968_owner_decision_reader', 'ai_platform.issue1968_signed_owner_decisions', 'SELECT', 'otp_attempt_sha256,receipt_sha256,issue,environment,scope,receipt_json,inserted_at')),
wanted as (select role_name,relation_name,privilege_name,unnest(string_to_array(columns_csv,',')) as col from requirements),
actual as (select distinct role_name,relation_name,p as privilege_name,a.attname::text col from (select distinct role_name, relation_name from requirements) t join pg_attribute a on a.attrelid=relation_name::regclass and a.attnum>0 and not a.attisdropped cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p where has_column_privilege(role_name::name,a.attrelid,a.attnum,p)),
missing as (select * from wanted except select * from actual), unexpected as (select * from actual except select * from wanted),
issuer as (
  select r.oid id, c.oid rel, c.relowner,
    not (r.rolcanlogin or r.rolbypassrls or r.rolsuper or r.rolcreaterole)
    and r.rolvaliduntil < clock_timestamp()
    and c.relrowsecurity and c.relforcerowsecurity
    and c.relowner = 'issue1968_schema_owner'::regrole
    and not exists (select from pg_auth_members m where r.oid in (m.roleid,m.member)
        and not (m.roleid=r.oid and m.member='postgres'::regrole
          and m.grantor='supabase_admin'::regrole and m.admin_option
          and not m.inherit_option and not m.set_option))
    and not exists (select from pg_stat_activity where usesysid=r.oid)
    and not exists (select from pg_prepared_xacts where owner=r.rolname)
    and not exists (select from pg_proc where proowner=r.oid and prosecdef)
    and not exists (select from pg_roles x where not x.rolsuper and x.oid<>r.oid
      and (pg_has_role(x.oid,r.oid,'SET') or pg_has_role(x.oid,r.oid,'USAGE')))
    as dormant_snapshot
  from pg_roles r cross join pg_class c
  where r.rolname='issue1968_owner_otp_issuer'
    and c.oid='ai_platform.issue1968_owner_otp_reservations'::regclass
), report as (
  select (select count(*) from wanted) required,
    (select count(*) from actual) observed,
    (select count(*) from unexpected) unexpected_count,
    (select count(*) from missing where role_name='issue1968_owner_otp_issuer'
      and relation_name='ai_platform.issue1968_owner_otp_reservations'
      and privilege_name='SELECT'
      and col in ('ticket_id_sha256','owner_google_uid_sha256')) target_missing,
    dormant_snapshot,
    pg_has_role(current_user,relowner,'SET') can_assume_owner,
    has_column_privilege(current_user,rel,'ticket_id_sha256','SELECT WITH GRANT OPTION')
    and has_column_privilege(current_user,rel,'owner_google_uid_sha256','SELECT WITH GRANT OPTION') can_grant_both,
    has_column_privilege(id,rel,'ticket_id_sha256','SELECT WITH GRANT OPTION')
    or has_column_privilege(id,rel,'owner_google_uid_sha256','SELECT WITH GRANT OPTION') issuer_can_delegate
  from issuer
)
select *,case
  when required=48 and dormant_snapshot and not issuer_can_delegate and unexpected_count=0 then
    case when observed=46 and target_missing=2 then 'BEFORE'
         when observed=48 and target_missing=0 then 'AFTER'
         else 'HOLD' end
  else 'HOLD' end as snapshot_only
from report;
```

## Bukti sebelum review

- Katalog CST-DEV menunjukkan BEFORE, 46/48, dua target kurang, nol hak tak terduga dalam lingkup. Sesi pemeriksa tidak bisa mengambil peran pemilik atau memberikan kedua hak. Penerbit NOLOGIN dan kedaluwarsa.
- Empat simulasi hasil katalog dengan CTE baca saja menghasilkan AFTER untuk himpunan tepat dan HOLD untuk hak ekstra, dua kolom salah, serta satu hak kurang.
- Fixture PostgreSQL 17 terisolasi dormant-grant-x08b4eXb menguji perubahan dua hak, rollback, pemeriksaan hash tersimpan oleh kueri asli, penolakan pengulangan dan pencabutan. Fixture memakai pemilik sintetis dan tidak mereplikasi keanggotaan administratif Supabase. Tidak ada bukti eksklusivitas atau penerapan aktual.
