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

## Aktivasi autentikasi GitHub App CST-DEV (review terpisah)

Pengecualian perubahan konfigurasi yang sempit, hanya pada transisi versi
yang sudah dilindungi plan, exclusion receipt, CI dan review independen.
Aplikasi privat CST DEV B00106 Review (App ID 6283799, installation ID
194490953) dipasang hanya pada Travelintrips/AI-Task-Hub dengan akses
Pull requests, Checks, Metadata read-only. Nama dan ID adalah metadata
publik, bukan rahasia.

* Overlay versi tetap menggunakan path root-only yang sudah diizinkan.
  Selain lima pin rilis yang ada, transisi awal hanya boleh menambahkan
  tiga variabel berikut dan satu bind mount file read-only:
  `B00106_GITHUB_APP_REVIEW_AUTH_ENABLED=true`,
  `B00106_GITHUB_APP_ID=6283799`,
  `B00106_GITHUB_APP_INSTALLATION_ID=194490953`.
* Contoh struktur satu volume Compose (bukan perintah provisioning):

  ```yaml
  - type: bind
    source: /etc/ai-task/b00106-github-review-app/runtime/b00106-github-review-app-key
    target: /run/credentials/b00106-github-review-app-key
    read_only: true
    bind:
      create_host_path: false
  ```

* Salinan node (UID 1000) dan salinan root untuk pemeriksa host harus
  file reguler terpisah, mode 0400, parent langsung root mode 0700,
  tanpa symlink/hardlink, isi identik. Salinan host harus diprovisikan
  sementara melalui custody operator pada
  `/run/credentials/b00106-github-review-root/b00106-github-review-app-key`.
  Tidak ada pemindahan key, provisioning, atau secret di source/CI.
  Host planner membaca hanya path ini dan menjalankan adapter yang sama
  dengan konfigurasi DEV yang tetap. Runtime menerima mount file,
  bukan seluruh direktori credential. Tidak ada fallback anonim ketika
  aktif. Jangan memakai private key yang pernah dikirim melalui chat.
* Planner menolak downgrade, ID berbeda, credential path yang dipilih
  caller, mount tulis, mount tambahan, non-node image, serta perubahan
  env atau service lain. Perubahan/rotasi salinan key di antara dua
  pemeriksaan menyebabkan fingerprint berbeda; ulangi preflight resmi.
  Tidak ada perubahan izin worker, receiver, coordinator, B001-07, PROD,
  OTP, database atau migration. Current-version check dengan auth aktif
  juga membutuhkan custody dan review live.
* Plan dan exclusion receipt PR lama tidak boleh dipakai ulang. Perlu
  review independen untuk commit baru, CI exact SHA, bukti DELL baru dan
  preflight operasional resmi. Rollback mempertahankan image lama dan
  seluruh bukti lama. Jangan mengubah plan, credential path, atau observer
  hanya untuk menyiasati HOLD. Provisioning live, unit checkpoint,
  rollback, dan aktivasi owner tetap merupakan tahapan terpisah.

## Jalur rilis aplikasi DEV independen ketika B001-06 HOLD (default OFF)

Keputusan Owner untuk Master #483/JOB-04: aplikasi DEV boleh menerima rilis
independen tanpa menghidupkan kembali B001-06, sementara jalur aktivasi
successor asli dan semua dokumen root-nya tetap utuh. Ini bukan approval
B001-06, bukan recovery, bukan observer/readback database B001-06, dan tidak
memindahkan izin versi lama ke source baru. Tidak mengubah PROD, schema,
credential, role, data, receiver atau Core AI. B00107 next intent dan seluruh
global workers harus OFF. Ketersediaan panel/OTP/lifecycle B001-06 sengaja
dinonaktifkan selama HOLD; jangan menggunakan jalur ini untuk menjalankannya.

- Jalur opt-in root-only: `/etc/ai-task/dev-independent-release/release-<40-char merge SHA>/release.json`
  dan `compose-hold.yml`. Jangan mengganti, menyalin ulang atau mengubah
  `/etc/ai-task/b00106-successor-activation/{plan,exclusion,replacement-exclusion}.json`.
  File regular root mode 0400/0600, tanpa symlink/hardlink, direktori root
  non-writable group/other. Hanya operator root setelah persetujuan Owner dan
  review manusia GitHub pada HEAD baru boleh memprovisikan stage. CI exact
  HEAD **dan** exact merge wajib SUCCESS. Release planner memeriksa review
  dan kedua check resmi secara langsung melalui GitHub App read-only yang
  sudah ada; tidak membaca / membuka observer B001-06 atau provider AI.
- Schema dokumen rilis: `kind=CST_DEV_INDEPENDENT_HOLD_RELEASE`, `version=1`,
  `environment=CST-DEV`, `mergeSha`, `candidateSha`, `prNumber` (integer),
  `priorMergeSha`, `priorImage`, `priorImageId` (immutable sha256),
  `legacyAuthoritySha256` (map nama persis tiga file root lama ke SHA256
  bytes-nya), `ownerDecisionRef` (referensi keputusan Owner yang nyata),
  serta `grantsClaim=false`, `grantsExecution=false`, `grantsAck=false`.
  Ini bukti scope administratif rilis saja, bukan receipt operasional
  B001-06. Manifest tidak menghasilkan otorisasi dengan sendirinya.
- Overlay hanya berisi `services.app.image=ai-task-hub:dev-hold-<12 char merge SHA>`
  dan `services.app.environment`: marker `AI_TASK_DEV_B00106_ADMIN_HOLD=true`
  serta semua nama di `HOLD_OFF` pada planner dengan nilai string "false".
  Jangan ubah pin B001-06 versi lama, konfigurasi keamanan, secret, port,
  mount, network, service, database, auth GitHub App, atau settings lain.
  Planner menolak switch B001-06/B001-07 lain yang true (kecuali marker HOLD
  dan auth App read-only), pergeseran konfigurasi, atau current worker aktif.
- Planner memverifikasi container DEV sehat, exact runtime build SHA, pin
  historis, root authority lama konsisten dan tidak berubah, image rollback
  yang sama, ancestry maju, Core AI DEV efektif dispatcher/safe workers/
  production workers/reviewer issuance OFF, serta konfigurasi hasil build
  identik kecuali image/marker dan action switches OFF. Tahap before/after
  mengikat identitas stage, receipt, authority, custody, core, dan container.
  Jalankan entrypoint Hostinger DEV resmi, bukan `docker run` atau bypass
  planner; hanya service app yang boleh diganti. Verifikasi SHA, HTTPS
  readiness, effective flags, bukti history/ledger tetap, dan readback
  fungsional yang diotorisasi. Simpan rollback image dan layer order lama.
- Rilis HOLD berikutnya membutuhkan manifest baru dan mengganti **hanya**
  layer HOLD terakhir, tanpa menumpuk layer atau mengganti pins lama.
  CURRENT tetap memerlukan manifest yang cocok, fresh review/CI dan semua
  pengaman HOLD. Stage hilang, perubahan receipt, auth/worker, review/CI
  tidak sah, atau attempt kembali ke jalur aktif tanpa prosedur eksplisit
  ditolak. Mengakhiri HOLD bukan bagian jalur ini; perlu keputusan Owner
  dan jalur aktivasi B001-06 yang direview secara terpisah.

### JOB-08 scoped activation during independent HOLD (one new reviewed release)

This is an exception only for the exact existing JOB-08 singleton (master483-job08-v1), not B001-06 consent, a production release or a generic worker. Ordinary HOLD releases do not admit any JOB08 environment keys. A forward reviewed release from an already-held runtime can add exactly the JOB08_KEYS listed in the planner plus explicit false values for the three global worker/dispatcher flags. In release.json add only job08Activation with jobId (one UUIDv4), coreReleaseSha (exact reviewed live Core), deadline (UTC ISO timestamp, at most 30 minutes ahead). All existing grants remain false. Set the matching scope values in protected compose-hold.yml and supply only the two individually provisioned DEV login DSNs, independently pinned public CA, dedicated 64-hex receiver token, Ed25519 public key and SPKI fingerprint. Never put credentials in Git, logs or issue comments. The Core official release must already be healthy with the same job ID/deadline and reviewed SHA; no reservation exists before the fresh Hub Owner admission. Planner validates the same runtime scope and credentials, effective Core profile and all legacy HOLD invariants before and after the build. Any unknown key, unrelated drift, active worker, stale deadline or inconsistent authority fails closed. The runtime deadline caps registration and blocks admission and ACK after expiry. No changes to legacy authority, database schema or generic role grants.

After the one run, immediately revoke the temporary LOGINs; no retry of the singleton. The deadline is a fail-closed backstop, not a substitute for closure. Remove the activation field and all JOB08 environment keys using a separately reviewed forward HOLD release (do not edit the active overlay under a running container). Core admission flags must be removed through its official reviewed DEV release. An active manifest cannot be replaced with another activation, even after expiry. An ordinary forward release removes the complete lane; preserve the prior evidence and verify role revocation/health. Avoid registering if there is insufficient time to finish the independent ACK before the deadline. No direct container recreation or arbitrary env changes outside the planner.


### B001-06 one-time refresh activation while independent HOLD remains in force

A forward DEV release may include `b00106RefreshActivation` in its root-only `release.json`. The nested object contains exactly `consentPrNumber`, `approvalHead`, and the full Owner-approved JSON `statement`. The statement deliberately separates two SHA domains: `deployedSha` must equal the exact running DEV predecessor and the release manifest's `priorMergeSha`; `consentBaseSha` must equal the exact `develop` base SHA on the consent PR. The GitHub App verifies that `deployedSha` is an ancestor of `consentBaseSha` using the repository compare endpoint. Neither value may replace the operational B001-06 `candidateSha` and `mergeSha` from the existing PR #484 checkpoint.

The planner verifies the exact fresh Owner review with the existing read-only GitHub App before and after the build. The resulting `compose-hold.yml` may enable only the bounded replacement lane: B001-06 admission, successor release/runtime/lifecycle, replacement runtime and refresh-review gate, one scoped execution, and one receiver Final ACK. It sets `B00106_SUCCESSOR_SOURCE_MERGE` to the new release merge SHA and pins the consent PR/head/deadline plus both SHA domains. Legacy successor OTP HTTP remains false. All other B001-06/B001-07 switches, global dispatcher/workers, production workers, and PROD changes remain false. The application independently rechecks the exact checkpoint and consent before the atomic reservation; the append-only ledger and observer readback bind the consumed authorization.

Do not hand-edit these files or enable flags directly. Provision the root-only release manifest and overlay only after the Owner-approved consent PR is available, then use the official DEV deployment planner.

#### Operator sequencing: reserve the forward merge, not a running image

A consent-only PR is not a deployment ticket. Coordinate all DEV deployment operators (including separate chat/automation sessions) before opening a fresh B001-06 consent window. A normal deployment by another operator can consume the required forward release and invalidate a correctly approved consent.

1. Read the effective running DEV image SHA, immutable image ID, container start time, all eight action flags and Core worker/dispatcher values. Preserve the current HOLD release and PROD identity.
2. Prepare a distinct forward source release on `develop`, obtain exact-head human source review, merge and wait for both exact merge CI jobs to succeed. **Do not deploy this merge in ordinary HOLD mode.** Keep it reserved for the separately approved B001-06 activation. The forward release merge must differ from the running predecessor.
3. Obtain fresh authenticated replacement-absence/history and root custody readback; complete the current DELL managed exclusion checks before operations that require live exclusion. Historical exclusion is limited to the inert reservation path. Do not overwrite historical evidence or fabricate new custody. Resolve any pre-existing blocker before asking for a short-lived Owner review.
   For a separately authorized exclusion refresh, retain the prior exact bytes under the fixed protected root as `replacement-exclusion.json.backup.sha256-<prior manifest SHA256>` (root-owned regular file, mode 0400, single link; create exclusively, never overwrite). Keep the original timestamped historical backup and every prior manifest. The planner accepts only the exact digest pinned by the prior manifest and rechecks the selected backup custody/digest before returning its decision; the new manifest must still match the current authority map. A present invalid backup fails closed. This is not a consent or authorization grant.
4. Open an unmerged consent-only PR based on that exact forward merge, with `deployedSha` equal to the still-running predecessor and `consentBaseSha` equal to the reserved merge. Confirm the runtime, PR base and develop head again immediately before requesting review. Keep enough time to complete the before/after-build review gates and atomic reservation; the review freshness limit and deadline both apply.
5. Once Owner review is authenticated, use only the reviewed forward deployment entrypoint. Recheck the predecessor identity and flags, release CI, consent and custody. If any other deployment advances the running SHA, stop without mutating the active manifest, creating a reservation, or reusing the consent; a fresh forward release and consent are required. Do not deploy on the same SHA, reuse a previous release manifest, or toggle the environment directly.
6. Require independent reservation readback, actual fenced lifecycle evidence and receiver Final ACK; reconcile ambiguous writes without blind retries. The final disable-only release must itself be separately reviewed and verified. Global workers, dispatcher, production workers and PROD remain unchanged/OFF.

This is an operator runbook clarification only. It does not change runtime gates, consent freshness, manifests, database, permissions, or grant reservation or execution.

### Reviewed DEV VPS inventory-only lane (default OFF)

Separate exact-SHA independent HOLD release; not a B001-06 activation,
Task #200 execution, production deployment or cleanup authority. Requires
an already-held ordinary predecessor; cannot share the release manifest
with JOB08, B001-06 refresh/disable/observer/runtime/continuation lanes.
The normal exact review, CI, forward ancestry, root authority, rollback,
Core and global-worker-off gates remain mandatory.

The root-only release manifest adds just `vpsStorageReadOnly` with exactly
`kind: CST_DEV_VPS_STORAGE_READONLY_V1`, `grantsDeletion: false` and
`credentialSha256`: three keys `reader.dsn`, `reader-ca.pem`, `google-uids`
mapped to SHA256 of the exact independently provisioned file bytes. Keep
all normal claim/execution/ACK grants false; no old receipt or owner ref
may be reused. No source/CI secret or individual digest output.

Only the seven exact variables in planner `VPS_ENV` and two exact
read-only directory mounts in `VPS_MOUNTS` are accepted. Both use
`bind.create_host_path: false`. The app receives only
`/run/cst-dev-vps-storage` (fresh protected inventory) and
`/run/cst-dev-vps-storage-credentials` (dedicated DEV reader DSN, TLS CA,
approved Supabase Auth UUIDs). Do not mount the token, parent secret
directory, audit directory, Docker socket or any other storage. The
existing Google session signing secret, auth project and global run
settings may not be changed. The integration must never set a legacy
password-bearing DSN or Google UID environment variable.

Host custody is checked before and after build: fixed root-owned
directories group 1000 mode 0750, regular single-link root:1000 files
0640, no symlink/untrusted parent, exact three credential names and
file digests, exact scoped reader role, DEV endpoint/project, TLS CA,
canonical UID allowlist, and a fresh read-only inventory with every row
protected. Credential stamps and directory identity enter the ordinary
release fingerprint; inventory inode can refresh atomically without
changing that identity. User authorization is still the existing recent
Supabase Google OAuth plus a live active Super Admin readback under the
separate scoped reader. The planner never provisions the role or secret,
enables units, creates approval evidence or deploys on its own.

Future ordinary HOLD releases must either carry precisely the same
scope or remove both mounts and all seven flags together through a
separately reviewed forward release. Changed credentials require a new
reviewed lane after disable; no silent rotation or unrelated changes.
Publisher/metadata timers require separately verified host provisioning
from PR #643, and no metadata token means the refresh timer stays OFF.
No actual activation or release manifest is created by this source PR.
