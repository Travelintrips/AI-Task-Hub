# B001-06 · Halaman persetujuan rencana khusus CST-DEV

Satu klik **Setujui rencana pemulihan B001-06** mencatat keputusan proyek setelah verifikasi Owner. Aplikasi membaca kembali catatan itu dari `audit_logs`. Keputusan pekerjaan tetap **HOLD**. Penentuan PASS membutuhkan hasil pemulihan yang terverifikasi dan ACK yang sesuai. Persetujuan rencana tidak menggantikan bukti asal atau memberi izin menjalankan pemulihan.

Paket ini memisahkan tampilan dan dua rute dari #457 agar proses utama yang terikat bukti pekerjaan lama dapat dipertahankan. Tidak ada perubahan pada workflow deployment, manifest aktif, konfigurasi ingress, izin, OTP, observer, ledger, worker, B001-07 atau PROD.

## Verifikasi kandidat tanpa akses ke layanan aktif

Gunakan checkout bersih dari SHA yang diperiksa. Jalankan AI Task DEV Verify dan uji berikut di mesin QA dengan Docker. Uji HTTP memakai dua kontainer sementara, tanpa jaringan eksternal, port publik, volume, akun atau data nyata. Uji pg hanya memeriksa opsi klien tanpa membuka koneksi.

```bash
set -euo pipefail
test -z "$(git status --porcelain)"
sha=$(git rev-parse HEAD)
node --test scripts/dev/b00106-recovery-plan.test.mjs scripts/dev/b00106-plan-service.test.mjs \
  artifacts/ai-task-center/src/lib/b00106-recovery-plan.test.mjs \
  scripts/dev/canonical-dev-google-handoff.test.mjs scripts/dev/b00106-owner-canonical-profile.test.mjs
docker build -f deploy/hostinger/Dockerfile.recovery-plan --build-arg PLAN_BUILD_SHA="$sha" -t "plan-qa:$sha" .
id=$(docker image inspect --format '{{.Id}}' "plan-qa:$sha")
CST_PLAN_IMAGE="$id" CST_PLAN_SHA="$sha" docker compose --env-file /dev/null \
  -f deploy/hostinger/compose.recovery-plan.dev.yml config --quiet
bash scripts/dev/test-b00106-plan-service.sh "$id" "$sha"
```

## Pemasangan dan aktivasi merupakan keputusan terpisah

1. Periksa review teknis, CI, persetujuan rilis dan kecocokan SHA sumber serta digest image yang dibangun dari checkout tersebut. Compose mewajibkan nilai image dan SHA. Operator harus membandingkan digest secara terpisah. Jangan menggunakan tag bergerak atau memindahkan bukti otorisasi aplikasi lama.
2. Gunakan proyek Compose terpisah `deploy/hostinger/compose.recovery-plan.dev.yml` pada loopback DEV. Jangan menggabungkannya dengan proyek aplikasi. Untuk OFF cukup isi `CST_PLAN_IMAGE` dan `CST_PLAN_SHA`. Biarkan `CST_PLAN_ON` kosong. Pastikan `/healthz` internal memberi `enabled=false` dan `decision=HOLD`, dan halaman serta dua API memberi 404. Jangan alihkan trafik ke layanan OFF.
3. Hanya setelah izin aktivasi, gunakan penyedia konfigurasi DEV yang disetujui untuk sesi yang sama dengan aplikasi utama, anon key DEV dan URL database CST-DEV port 5432 dengan `sslmode=verify-full` serta rantai sertifikat tepercaya. Gunakan hanya tiga masukan `CST_PLAN_SESSION_SECRET`, `CST_PLAN_ANON_KEY`, `CST_PLAN_DATABASE_URL`. Hindari mencetak nilai atau menyalin environment aplikasi. Jangan sertakan kunci layanan, kredensial bridge, berkas otorisasi atau volume. Sakelar aktivasi eksplisit adalah `CST_PLAN_ON=true`.
4. Uji kandidat sebelum mengalihkan trafik. Periksa sertifikat, respons tanpa login 401, isolasi rute, kebijakan akses DEV, sesi dan alur kembali Google. Health hanya memeriksa proses. Pengujian keputusan nyata memerlukan tindakan Owner sendiri. Jika respons POST tidak pasti, periksa status lewat GET dan hentikan bila hasil meragukan.

## Kontrak pengalihan setelah aktivasi disetujui

Pertahankan domain HTTPS `dev-ai-task.cstlogistic.co.id`, Host asli, header autentikasi dan kebijakan akses yang berlaku. Jangan mencatat body, header sensitif atau kueri. Terapkan pemilihan berikut pada ingress DEV setelah verifikasi kompatibilitas UI dengan backend aktif. Jangan mengarahkan seluruh awalan `/api` atau `/gpt02` ke paket ini.

| Permintaan | Tujuan |
| --- | --- |
| GET atau HEAD `/gpt02/b00106-owner-otp?action=recovery-plan` persis | Dokumen UI kandidat |
| GET atau HEAD `/` dan `/login` termasuk kueri | Dokumen UI kandidat untuk pendaratan Google |
| GET atau HEAD `/b00106-plan-assets/` diikuti nama aset hasil build | Aset kandidat |
| GET `/api/auth/gpt02/b00106-recovery-plan/status` | Status rencana |
| POST `/api/auth/gpt02/b00106-recovery-plan/approve` | Persetujuan rencana |
| Rute lain termasuk `/api/auth/google/start`, `/api/auth/google`, `/api/auth/me` dan halaman OTP biasa | Layanan semula |

Dokumen HTML berasal dari build UI lengkap. Mengalihkan dua halaman pendaratan juga berdampak pada login DEV biasa. Uji keduanya. Bukti Google sementara hanya ada di memori tab. Pengalihan yang memuat ulang dokumen setelah login dapat menghilangkannya. Pengguna yang belum masuk dapat login dahulu lalu membuka tautan rencana. Jangan menyalin token ke URL, penyimpanan atau halaman lain.

Untuk rollback, pulihkan aturan ingress lama terlebih dahulu, periksa login dan halaman utama DEV, lalu hentikan hanya proyek terpisah. Pertahankan riwayat keputusan. Jangan menjalankan ulang pekerjaan, memindahkan persetujuan atau menulis ledger.

Acuan pengembangan adalah CST Global Development SOP 1.1.0, Core-AI-Foundation `296a332abe86e60e3e88c3d014c3909a4bfcb257`. Catat SHA aplikasi, hasil CI, uji terisolasi dan bukti runtime aktual secara terpisah.
