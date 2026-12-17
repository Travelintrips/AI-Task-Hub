# B001-04 — DELL recovery handover and controlled checkpoint

Recorded 3 December 2026. This checkpoint distinguishes deployed transport, source verification, and the live job.

## Approved scope and live identity

The Owner explicitly approved moving the dedicated Batch 001 recovery binding to DELL `gpt02-dev-recovery`, using the existing `gpt02-dev` agent, with PARTIAL recovery/report authority and a separate receiver ACK.

- CST-DEV project: `xssrfshdrtdfupgqwfdw`.
- Existing batch: `cca69bba-0582-474b-aec8-1c478afbf09e`.
- Existing B001-04 bridge: `7c54c1e5-0c1f-4d69-ba50-614758bd7c78`.
- Persisted callback correlation: `b00104-owner-7c54c1e5-0c1f-4d69-ba50-614758bd7c78`.
- Owner link persisted at 2026-12-03T05:41:07.733832Z.

The dedicated credential was rotated while changing only the server recovery worker binding and its dedicated token. DELL received the scoped credential through an RSA-OAEP-SHA256 envelope and stores it with Windows DPAPI CurrentUser protection in a directory limited to the DELL user and SYSTEM. No producer or receiver ACK credential was given to DELL. The temporary wrapping private key was retired after verified DPAPI storage.

The DEV app was recreated with the same image/source (commit `8fdd77d7d190140984b5ceaf7b527d045e41dbc8`). The new credential returns HTTP 200 and worker `gpt02-dev-recovery`; the former credential returns application HTTP 401 `DEV_BATCH_RECOVERY_AUTH_REQUIRED`.

## Exact recovery transport

The public bridge prefix pointed to a legacy service and rejected the new preflight. The accompanying Nginx snippet adds only three exact Batch 001/B001-04 recovery routes to the canonical AI Task DEV application. It retains dedicated credential checks, strips browser/bearer credentials, restricts methods, and disables upstream mutation retry.

Nginx syntax validation and reload passed. A real DELL probe at 2026-12-03T06:08:33.129Z verified:

| Probe | Observed |
|---|---|
| Scoped recovery preflight | 200, exact batch and DELL worker |
| Missing scoped credential | 401 |
| Broad producer queue with only recovery credential | 403 |
| GET on recovery-claim | 405 |
| GET on recovery-result | 405 |

The preflight correctly reported B001-04 as PENDING, bridge RUNNING, outbox DELIVERED, no callback/result verification, and recoveryEligible=false. This is not a recovery execution or ACK.

## Source changes in this commit

A narrow Super Admin checkpoint endpoint and UI import actual native OpenClaw output, retain its real run/terminal receipt, and append a controlled PARTIAL checkpoint only after an existing delivered normal claim. Generic B004 PATCH cannot replace evidence or promote status.

Functional acceptance for B004 requires the original checkpoint, separate recovery claim, one correctly correlated recovery result, and one independent receiver ACK. Other jobs retain their existing acceptance behavior. The consumer stores the actual bounded native receipt and preserves the original phase-one evidence hash. Hashes bind evidence; independent verification of the actual DELL files remains necessary.

Source verification completed:

- 77 focused backend/helper/consumer regressions PASS.
- 23 focused frontend regressions PASS.
- API and frontend typecheck/build PASS; official generated clients/types updated.
- 10 grouped HTTP/PostgreSQL16 functional scenarios PASS.
- 10 grouped existing HTTP/PostgreSQL16 recovery scenarios PASS.
- Independent UI/backend review completed without a blocking finding.
- Both PostgreSQL fixtures are disposable: liveBatchTouched=false, realOpenClawExecuted=false.

## Live job progress at this checkpoint

Normal dispatch and delivery for the existing B004 bridge succeeded. The normal producer remains on VPS as coordinator; the actual worker is DELL `gpt02-dev`. One normal claim was created. Its same fencing lease was renewed; a lost HTTP response was reconciled by database readback at 06:16:22.914101Z, showing the renewal persisted at 06:12:24.544757Z and was valid until 06:22:24.544757Z.

An initial CLI state override was rejected before agent execution. The official default agent configuration was then verified. Native run `2bcbb3ec-ba9d-4e56-ab47-0c5fbcca53fa` returned BLOCKED before source/tests, because it looked for a Desktop Commander connector inside OpenClaw. The continuation instruction clarifies the actual authorized chain: Desktop Commander launches OpenClaw, which uses its own native local read/exec tools. That continuation was launched against the same existing normal claim.

No live controlled PARTIAL checkpoint, functional result, receiver ACK, or B004 PASS is claimed by this document. At the last canonical batch read, B001-01–03 were PASS and B001-04–12 were PENDING. B001-01/B001-03 remain accepted audits with recorded operational findings.

## Runtime instability observed

CST-DEV PostgreSQL restarted at approximately 05:55:20, 06:05:56, and 06:13:29 UTC. Postgres logged unclean recovery; current logs did not establish OOM, maintenance, or an operator cause. The API also restarted automatically after database disconnections. A successful readiness probe establishes availability at that instant, not sustained stability.

Reconcile any uncertain mutation through its persisted identity before retrying. Never make a PARTIAL state merely to unlock recovery, rewrite a lease timestamp, fabricate a receipt, or use audit acceptance to claim functional completion.

## Phase-one verification and explicit continuation plan

Native DELL run `8543b315-e26c-4292-8fcb-0a82b38e32c7` subsequently completed the real local phase and returned controlled PARTIAL. Its run and turn match, session is `12a5884f-2e9e-41fc-8d03-fe502e49aa03`, terminal disposition is visible/non-rerouted, and native tool summary records 13 successful calls with read/exec/write. The phase-one artifact contains 23 PASS/0 FAIL fixture tests per invocation (not 46 distinct tests). Its independently recomputed SHA-256 is `3ad7474133962d01fa11de91ea5524ced2f0fef21cfebaf194e3204257551b91`; the native response hash is `b52f1a0ace0d3a8b58296d425540386ce6fdccc5694d754c292866e3fa84ac6b`. Both original source blob hashes match. All 13 independent native/payload/file contract checks passed.

Official exact-session journal export/tail returned Session not found. A separate per-command journal was therefore not obtained; native receipt, actual file hashes, source blobs and artifact TAP were verified. No final ACK or functional completion is implied.

The continuation runner additionally requires an explicit approved source commit and exact versioned DELL source root `C:\Users\user\AppData\Local\AI-Core\b00104-source\<40hex commit>`. Its plan fixes the manifest, five required source files, and two-file Node test command. Missing/scope-mismatched configuration is rejected before preflight or claim, and a worker PASS for a different source commit is rejected before receipt storage or submission. This follow-up passed 34 targeted helper/consumer tests and independent diff review. The earlier PR head `c311e04dc63e6c505db32ff18ccb56f7e6ffcbb3` passed full AI Task DEV Verify; the updated head must pass its own release gates.
