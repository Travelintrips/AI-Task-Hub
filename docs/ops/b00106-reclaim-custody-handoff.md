# B001-06: bounded post-reclaim custody (CST-DEV, source-only)

The original B001-06 bridge is `978fd789-c82f-487a-8a6c-ba5039f0bf5c`. It has one historical first `JOB_CLAIMED` event and one expired first lease. As of the initial assessment, the DELL operation folder contained only `initial-instruction.json` with SHA-256 `0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c`; no native call, effect, result, or ACK was observed. This is **not** by itself authorization to reclaim.

`b00106-root-reclaim-custody.mjs`, `b00106-reclaimed-coordinator.mjs`, and `b00106-dell-reclaim-stage.mjs` are default-disabled, scoped operational helpers. They do not change any active service on merge. Their tests use synthetic receipts and disposable filesystem state only.

## End-to-end authorization, separately required

1. **Server activation:** release B001-06's exact default-off route from PR #291 only after root verifies source, DEV scope, and the exact current production-independent container identity. There is no automatic enablement.
2. **Independent evidence:** the independent DEV custodian reads a *fresh* DELL process, file, and source snapshot, plus the original server event history and old lease fence, verifying no native execution. The existing scoped recovery credential may attest it via the `no-effect-verify` API. This attestation is a separate identity; a JSON `sender` alone is not authentication.
3. **Owner approval:** the authorized Super Admin signs in with the existing Google-backed session and approves the exact custodian receipt through `no-effect-reclaim-approve`. No approval is inferred from chat history or an earlier job.
4. **One-time reclaim:** the authorized producer uses exactly those two receipts to call `no-effect-reclaim` once. The guarded database transaction locks the old bridge/job, records a *second* fenced lease, and retains the first claim event. Concurrent or repeated requests must be rejected. Only the new signed-in server response is a claim receipt; never invent one.
5. **Independent readback and root release:** read current server state after the claim and compare exact new token fence and event lineage. Root verifies the release hash and all private file hashes, with current expiry, and uses `b00106-root-reclaim-custody.mjs` to create a *new* root-owned 0700 successor directory containing a distinct `state.json` and immutable lineage. Original `state.json` and original `handoff-initial.json` remain unchanged. The script neither creates a claim nor invokes any worker.
6. **New coordinator handoff:** use the *frozen B001-06 source* at `3f4fd7d8bdfd9254e987b462eb93dc56da718299` through the explicitly scoped recovered coordinator. The original first `native-initial` intent is not treated as a completed run and is not replayed. The recovered state allows one *new* native initial handoff only with the fresh lease and unexpired root release. It refuses `register`, `dispatch`, or arbitrary stages. It does not issue ACK or mark PASS.
7. **DELL instruction custody:** confirm the current operation folder still has only the old instruction and zero matching active native processes. The DELL stage verifies the original instruction bytes, the new actual instruction, the signed-in server receipt/readback, and root release bytes; then it moves the old instruction to a hash-named archive and writes the new one once. If a stage crashes after an intent, STOP for reconciliation: do not delete the intent or rerun the stage blindly.
8. **Native execution and results:** launch the existing `gpt02-dev` worker once with sufficient new lease budget. Capture actual OpenClaw provenance and QA effect, then have the independent receiver verify bytes, result, callback and ACK via its existing separate credential. Only the actual Owner session can accept `FUNCTIONAL` after matching evidence.

## Files and isolation

Root original directory: `/etc/ai-task/b00106-openai-solution`.
Root successor directory: `/etc/ai-task/b00106-reclaimed-978fd789-c82f-487a-8a6c-ba5039f0bf5c` (must not exist before a reviewed release).
DELL original operation: `C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-evidence\\978fd789-c82f-487a-8a6c-ba5039f0bf5c`.
DELL incoming handoff: `C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-reclaim-handoff\\978fd789-c82f-487a-8a6c-ba5039f0bf5c`.

All root operation files require ownership/permissions checks. No producer, receiver, Owner session, or DB credentials are copied to DELL. Source hash and old claim fence are immutable. The three scripts require separate explicit flags before any filesystem mutation. No network changes, model/provider additions, release to PROD, or scheduled/unattended controller are included.

## Evidence limitations / activation gate

- All three script unit suites and the existing B001-06 HTTP + PostgreSQL 16 fixture must pass on one reviewed exact source SHA before considering live use.
- These helpers **do not themselves implement automatic cross-device transfer or online Owner/custodian approval**. An existing authorized orchestrator must provide the protected actual receipt bytes; the source files do not grant permission to create them.
- Do not enable `AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED` or run any live reclaim merely because this PR merges.
- Successful source CI is not proof that a live DELL worker ran. PASS still requires one valid new worker execution, independent result and ACK, and Owner acceptance.
