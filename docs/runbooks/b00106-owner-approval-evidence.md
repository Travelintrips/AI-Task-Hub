# B001-06 — additive Owner consent evidence, candidate only

This source stages one narrowly scoped, durable evidence row for the single B001-06 bridge job. The existing `ai_task_bridge.job_events` history, legacy v2 custodian/Owner event sequence, existing claim/worker/ACK gates, and PROD remain unchanged.

## SQL and roles

`scripts/dev/b00106-owner-approval-evidence-dormant.sql` creates `ai_task_bridge.b00106_owner_approval_evidence` with `FORCE ROW LEVEL SECURITY`, no policies or grants, and unique `job_id`, `event_id`, and OTP attempt digest. It does **not** create an active DEV approval, role login, or release permission. The event contains digests only: Owner ID/session, reviewer, source, command, and OTP attempt, not email addresses, OTP codes, or Google tokens.

Independent future identities:
- `ai_task_b00106_owner_approval_writer_dev`: authenticated TLS, narrowly scoped INSERT only.
- `ai_task_b00106_owner_approval_reader_dev`: authenticated TLS, SELECT only.

The writer cannot read or mutate existing rows; the reader cannot insert or alter. Runtime components must obtain each connection from protected server credentials and verify TLS, actual `session_user=current_user`, RLS, and matching privileges. A privileged `SET ROLE` is not equivalent to an authenticated login. There is no production or broader-service fallback.

## Source behavior

`insertB00106ApprovalEvidenceOnce` accepts only the exact bridge UUID and well-formed digest record, and runs a parameterized `INSERT ... ON CONFLICT DO NOTHING`. Its result *never* asserts live Owner consent. `readB00106ApprovalEvidence` independently checks the database role and compares all returned digest fields. A conflicting row or missing event is rejected; receipt spoofing cannot satisfy source readback.

The approval **writer** is now connected to the staged HTTP `POST /confirm` flow through a restricted server-only port. It inserts exactly one candidate audit row **only after** the code matches and the independent OTP-attempt reader verifies the persisted digest. A separate reader then checks the exact event. The local OTP **reader** is also connected: only after a valid synthetic code and an atomically consumed attempt does the server call the independent approval-reader port to match the persisted digests. Missing protected reader credentials or a readback failure denies confirmation; successful readback remains `NO_GO` and is not a recorded Owner approval. A live read-only CST-DEV check on 6 Dec 2026 found that the issuer role now has LOGIN with narrowly scoped INSERT privileges, but the running DEV container still lacks protected issuer credentials, TLS CA, OTP and SMTP configuration; both HTTP feature flags are OFF. The source flow now requires a matching OTP and authenticated independent attempt readback before writing a candidate audit row; an independent reader then verifies the exact persisted event. Without LIVE Google Owner identity, genuine reviewer provenance, independently provisioned DEV role credentials and release authority, the candidate is not an operational approval. The event is therefore a source-only candidate rather than an operational approval.

## Validation

- Source HTTP/core tests: correct OTP plus independently verified attempt -> one digest-only audit event and exact independent readback; wrong OTP, replay, missing writer, missing reader, forged receipt, duplicate insert or mismatched event -> fail closed. The result still returns `ownerApprovalRecorded:false`, `grantsClaim:false`, and `NO_GO`.
- Disposable PostgreSQL 17 loopback: real TLS + SCRAM for two distinct roles, FORCE RLS, 2 concurrent writer attempts -> 1 stored row, independent reader readback, forbidden SELECT/INSERT/DELETE denied; cleanup after test.
- No remote database, no real Owner email, no claim, no ACK, no PROD updates.

## Remaining gates

A safe activation needs an approved additive DEV migration, verified restricted credentials, immutable record after a **real successful** purpose-specific OTP verification and authenticated readback of the OTP-attempt ledger, trusted OpenClaw advisory evidence, an independent source review, and a separately authorized command/claim decision. Existing historical events must not be relabeled or bypassed. If any evidence is missing, return `NO_GO`.

## Independent OTP attempt readback using the SAME audit reader

The existing audit reader role `ai_task_b00106_owner_approval_reader_dev` can be narrowly extended, after separate review, to SELECT only the five B001-06 digest columns on `ai_task_bridge.v2_owner_nonce_intents`. Its `created_at` column remains hidden. This introduces **no third runtime principal**, and never gives the INSERT-only OTP issuer SELECT privileges.

`readB00106OwnerOtpAttemptEvidence` verifies the approval-reader's real TLS/session identity, then checks FORCE RLS on the attempt table, exactly one B001-06-restricted reader SELECT policy, exactly one existing issuer INSERT policy, no unexpected policies, and only the five required column-read grants. It independently queries the exact job, nonce and ticket digests and compares all five stored fields. Missing rows, stale or forged digests, overly broad grants, loose policies and SET ROLE impostors are rejected.

**Critical distinction:** the attempt row is written *before* the OTP code is compared, including when the code is wrong. An exact persisted attempt therefore proves only durable consumption, **never a correct OTP, Owner approval or release authority**. This source component returns `otpCodeVerifiedByThisModule:false` and `NO_GO` even after successful database readback.

Verified in disposable PostgreSQL 17 using the same reader TLS/SCRAM connection as the independent approval audit readback, with RLS and a job-scoped policy. Real DEV has no SELECT policy on the legacy attempt table, so this code is not operational there. No live database policy, historical event, claim, worker or PROD change was made.
