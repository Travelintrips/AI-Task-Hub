# Issue 1968 · CST-DEV · Review prosedur dua izin baca

Status HOLD. Dokumen ini tidak memberi izin eksekusi. SOP CST 1.1.0 dari Core-AI-Foundation df693fbdd0e0a722e0a42973a2ee10431be68de9. Acuan AI-Task-Hub e22dc5f210b2ba968c057075ab635ff38d4f0180 dan PR #360.

## Keputusan yang diminta

Apakah dua hak SELECT permanen khusus kolom ticket_id_sha256 dan owner_google_uid_sha256 pada ai_platform.issue1968_owner_otp_reservations dapat dipisahkan dari aktivasi penerbit OTP? Penerima hanya issue1968_owner_otp_issuer tanpa GRANT OPTION. Kueri asli tetap membandingkan kedua hash tersimpan. Jangan mengubah login, masa berlaku, keanggotaan, pemilik, RLS, data, OTP, worker, signer atau PROD.

Owner menyetujui usulan dengan syarat review independen. Persetujuan atas dokumen hanya menilai kebijakan. Jika tidak ada jalur DBA berwenang yang sudah tersedia, tetap HOLD. ADMIN OPTION pada keanggotaan tidak dengan sendirinya memberikan hak SELECT WITH GRANT OPTION. Jangan memberi SET atau membuat peran perantara.

## Urutan dan batas

1. Pastikan identitas proyek CST-DEV lewat koneksi terverifikasi secara terpisah. Jalankan pemeriksaan baca saja di bawah memakai sesi baru dengan visibilitas katalog yang memadai. Hasil kosong, galat, HOLD, identitas tidak pasti atau perubahan akses yang tidak dijelaskan menghentikan proses. BEFORE hanya menunjukkan kondisi awal. AFTER berarti jangan mengulang perubahan.
2. Reviewer independen harus menilai risiko admin lain mengaktifkan peran atau mengubah keanggotaan di tengah proses. Snapshot tidak menjamin eksklusivitas, tidak mendeteksi seluruh sesi SET ROLE dan tidak membuktikan tidak adanya akses istimewa. Jika risiko tidak dapat diterima tanpa eksklusivitas, pertahankan persyaratan lama. Pencabutan izin harus tetap tersedia dan tidak boleh dibatalkan otomatis.
3. Hanya setelah review dan otorisasi DBA, gunakan prosedur transaksi yang ditinjau terpisah untuk memeriksa ulang kondisi awal, membatasi perubahan pada dua hak tersebut, memeriksa AFTER serta selisih ACL, keanggotaan dan RLS sebelum commit. Rollback jika berbeda. Dokumen ini tidak memuat eksekutor. Akun tanpa kewenangan langsung tidak boleh menjalankan perubahan.
4. Pemeriksa independen memeriksa ulang di sesi baru setelah commit. Jika commit tidak pasti, jangan ulangi. Jika ada penyimpangan, hentikan aktivasi dan eskalasi ke DBA untuk pemulihan terbatas pada hak yang terbukti baru. Jangan memulihkan snapshot lama secara menyeluruh. Aktivasi dan pemulihan runtime tetap memerlukan review tersendiri.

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
