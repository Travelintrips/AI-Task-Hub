# B001-05 — rekonsiliasi klaim tanpa efek

## Lingkup dan bukti yang dipertahankan

Paket ini memperbaiki handoff yang tidak menyampaikan konfirmasi lease kepada
OpenClaw. Native run 476886c2-7291-4039-942f-7abca3603e60 berhenti sebagai BLOCKED
sebelum memanggil tool atau probe. CLI exit0 bukan exit75. Bukti itu tidak boleh
dikirim sebagai WORKER_FAILED.

CST Global Development SOP v1.0.0, Core commit
231636835d4d24af0f7216ce7727875c3f498f3b, blob
2604b3c1abbc1e45d7d290c6b029a1205476a5f7. Aplikasi/worker yang tetap digunakan:
44c9620153b81aac73670fc5566b427047e22490, CST-DEV xssrfshdrtdfupgqwfdw.
Commit adapter berbeda dan harus dicatat pada release root; perubahan ini tidak
memerlukan deployment aplikasi, schema, Nginx, atau provider baru.

Native/lock asli, state.json, claim-result.json, phase1-instruction.json,
registrasi, link Owner, dan outbox DELIVERED dipertahankan. Receipt independen:

- Path: /etc/ai-task/b00105-initial-20261203/no-effect-verification-476886c2-7291-4039-942f-7abca3603e60.json
- SHA256: 0ca9f3e34a40ca0802cd1719cdb76f07e90cf822974cbd21cd3215d2e53b3150
- Klaim lama: 835f5b12-2557-4423-9212-f7109bb40231
- Expiry asli: 2026-12-03T09:07:03.093858Z
- Raw native SHA256: 457388be940967233c333490a796a1f8d1de4f825b970182ac343c46dba7ef75

## Mengapa jalur resmi dapat dipakai

Normal POST /api/bridge/jobs/:id/claim memang menerima RUNNING setelah expiry
DB yang asli. Ia menghasilkan fencing token dan JOB_CLAIMED baru serta tidak
menghapus event lama. Checkpoint B5 mengikat normal claim yang sesuai dengan
token CURRENT, bukan menghitung semua normal claim sebagai satu. Ia tetap
memerlukan tepat satu WORKER_FAILED nyata, lalu satu recovery result dan ACK
independen untuk penerimaan fungsional.

CLI awal sengaja tidak menyediakan re-claim: guard state/450 detik dan immutable
handoff tetap berlaku. Jangan menjalankannya ulang, menghapus state/lock, renew,
reset expiry, mengubah status dengan SQL, atau mengulang register/dispatch.
Adapter ini memakai journal terpisah dan satu intent baru setelah rekonsiliasi.

## Input yang disiapkan sebelum klaim baru

Seluruh file di directory runtime existing root0700; file JSON root:root0600,
regular, satu hardlink, tanpa symlink. Penulis memakai openPrivateStore/withLock
dari release44c. Jangan mencetak state.json atau development.env.

Verifier menyiapkan normal-reconciliation-readback.json dengan bentuk berikut.
Ini deskripsi schema, bukan receipt aktual:

- kind B00105_NORMAL_RECONCILIATION_READBACK; version1; verifier
  cst-dev-independent-source-verifier; semua field RECONCILE_SCOPE exact.
- priorNoEffectVerificationSha256 sesuai pin di atas.
- deviceObservation: observedAt aktual, priorNativeSha256 exact,
  originalBlockedNativePreserved, originalLaunchLockPreserved, attempt1Absent,
  attempt2Absent, probeLockAbsent, confirmationArtifactsAbsent semuanya true.
- registryObservation: observedAt, bridgeId, source OPENCLAW, externalId exact,
  bridgeStatus RUNNING, owner gpt02-dev, batchStatus PENDING, outboxStatus
  DELIVERED, bridgeCallbackId exact, callbackId null, evidenceCount0,
  resultPresent false, originalClaimFenceMatches true, currentNormalFenceReceiptId
  sama dengan receipt lama, leaseExpired true dan leaseUntil asli.
- events hanya JOB_CREATED dan klaim lama; normal claim receivedAt
  2026-12-03T08:57:03.093858Z. Tidak ada lease token atau event_id fencing.
- b004: status PASS, evidenceCount8, evidenceSha256
  997080133586e91ef46620cc7d9922dad51acfde5dbc055fc0ecf0a6097ab769.

Kedua observasi harus berumur maksimal120 detik saat klaim. Siapkan dan review
seluruh source, test, launcher DELL dan callback sebelum mengambil observasi
segar. Root kemudian membuat normal-reconciliation-release.json secara
write-once, berisi:

| Field | Sumber |
| --- | --- |
| kind | B00105_NORMAL_RECONCILIATION_RELEASE |
| version | 1 |
| seluruh RECONCILE_SCOPE | konstanta exact adapter |
| action | CLAIM_ONCE_AFTER_NO_EFFECT_AND_EXPIRY |
| adapterCommit | commit penuh adapter yang sudah direview |
| originalStateSha256 | hash bytes state.json, dihitung di VPS tanpa output isi |
| noEffectVerificationSha256 | pin receipt independen di atas |
| readbackSha256 | hash bytes readback segar actual |
| originalInstructionSha256 | a49a85c41cfd4c01dd4e7d63fe4b0852f0d4616993bb47522334a3afe4d1d082 |
| sourceManifestSha256 | 4d61acd0e71a1f712a5378b763a111364f8a5d525515aaa8f96b989450b756ab |
| releasedAt | waktu pelepasan aktual sesudah kedua observasi |

Release memakai persetujuan B005 yang sudah berlaku dan keputusan rekonsiliasi
root yang konkret. Schema ini tidak menciptakan persetujuan pengguna baru.

## Eksekusi root dan handoff DELL

Setelah review source/CI serta launcher siap, dari checkout adapter yang bersih:

~~~sh
AI_TASK_DEV_B00105_INITIAL_EXECUTE=true node scripts/dev/b00105-no-effect-reconciliation-cli.mjs claim
~~~

Adapter memverifikasi checkout worker44c terpisah, commit adapter yang dirilis,
byte helper protokol, original state dan receipt/no-effect/readback/release.
Intent private disimpan sebelum satu POST resmi. Token baru hanya disimpan di
normal-reconciliation-state.json. Tidak ada retry otomatis bila hasil request
tidak diketahui.

Hasil sukses mempersist normal-reconciliation-instruction.json dan
normal-reconciliation-claim-result.json. Handoff memuat instruction asli,
hash sumber, riwayat klaim tanpa efek, serta coordinatorConfirmation yang berasal
dari respons klaim resmi: accepted, owner, status RUNNING, waktu observasi dan
expiry baru. Tidak ada token. Hash bytes canonical JSON + LF dipertahankan
sebelum artifact materialization; re-entry hanya dapat memperbaiki artifact
pertama yang belum tersimpan ketika lease masih cukup, tanpa claim baru.

Verifier membaca kembali tepat dua normal claim dan fence current baru sebelum
root melepas launcher DELL. Bila ada receipt asing atau status berbeda, hentikan
sebelum probe. Salin hanya exact bytes handoff dan release DELL yang mengikat
hash tersebut. Launcher memakai stem baru serta menyatakan bahwa klaim lama
telah berakhir tanpa efek, sedangkan klaim CURRENT baru adalah lease eksekusi.
Historical launch lock dipertahankan; operation/probe files wajib masih absen.
Probe tetap operasi yang sama pada source44c dan dijalankan pertama kali sekali.

## Failure, recovery dan penerimaan

Sesudah native actual exit75 dan pemeriksaan independen CLEAR, salin:

| File private baru | Isi actual |
| --- | --- |
| normal-reconciliation-native-worker-run.json | raw native stdout bytes |
| normal-reconciliation-attempt1.json | raw attempt1 bytes |
| normal-reconciliation-observed-evidence.json | path Windows, exitCode75, secondAttemptAbsent true, nativeReceiptSha256 |

~~~sh
AI_TASK_DEV_B00105_INITIAL_EXECUTE=true node scripts/dev/b00105-no-effect-reconciliation-cli.mjs fail
~~~

Adapter memakai verifyInitialFailure yang sama, current private lease baru,
dan intent WORKER_FAILED sebelum satu POST. Timeout atau duplicate tak terduga
memerlukan rekonsiliasi; tidak ada POST kedua otomatis. Result actual tersimpan
pada normal-reconciliation-fail-result.json dan input Owner pada
normal-reconciliation-owner-checkpoint-input.json.

Checkpoint Owner dan recovery memakai proof dari klaim normal BARU yang
benar-benar mengeksekusi probe. Tunggu expiry alami lease baru itu sebelum
recovery. Bukti klaim tanpa efek pertama tetap disimpan. Verifier dan ACK harus
mengakui dua normal claim (satu tanpa efek, satu eksekusi), satu failure nyata,
satu recovery claim/result, dan satu ACK independen. Jangan mengurangi hitungan
atau menyebut klaim pertama sebagai klaim yang menghasilkan exit75.

## Verifikasi

~~~sh
node --test scripts/dev/b00105-no-effect-reconciliation.test.mjs
~~~

13 pengujian in-memory mencakup default-off/import inert, pin original/no-effect,
expiry/fence/history/B4/freshness, handoff tanpa credential, ketidakpastian
claim/fail tanpa retry, fencing token baru, artifact interruption/mismatch,
expiry baru, perubahan failure replay, dan journal null/falsy/non-object.
Kelulusan source test tidak membuktikan eksekusi live.
