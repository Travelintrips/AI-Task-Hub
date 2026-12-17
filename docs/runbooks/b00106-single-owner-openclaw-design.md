# B001-06 — Owner tunggal + OpenClaw reviewer (CST-DEV only)

## Decision

Owner approved changing the *target design* on 6 December 2026: exactly one Google-verified Super Admin approves the B001-06 command with purpose-bound email OTP. OpenClaw (`cst-engineering-reviewer`) gives an independent **technical advisory review**, not an owner signature or a cryptographic custodian attestation. No new custom Windows signer or OS service.

This is a **source-only alternative policy**, not a new live approval endpoint or deployment approval. The earlier two-key v2 implementation remains locked in the existing DEV runtime until an independently reviewed migration replaces it. Passing this precheck is never an execution grant.

## Minimum implementation gates

1. Reuse existing verified Google Super Admin identity and the existing narrow active-Owner database identity reader. Exactly one active Owner. Require the existing server-verified JWT and a fresh signed-in Google session; a caller-supplied `user` object does not prove authentication.
2. Review using `cst-engineering-reviewer`, with immutable source SHA, run ID, tool provenance and exact B001-06 job. Advisory PASS is not a signature. Store a durable server-authenticated review record that cannot be spoofed by user requests or modified after issuance.
3. Add a B001-06-specific Owner action (not `APPROVED_DESIGN_ONLY`), email OTP tied to the exact immutable command digest and current Owner session, one-shot issuance and attempt reservations in the existing authenticated RLS PostgreSQL ledger. Reject wrong OTP and replay atomically, and define a legitimate fresh-ticket recovery procedure.
4. Commit an Owner approval in the **existing DEV database**, with authenticated issuer authority, immutable event evidence and readback. Do not silently relabel the old event13/14 cryptographic pair as valid under the new design; implement and test the new event schema/migration with compatibility and rollback protection.
5. Separate operational review and claim gate: independently read the actual event, nonce, one-time CAS and signed-in Owner evidence, then require distinct explicit release approval before lease/worker/ACK. Preserve historical 12 events. Never weaken existing CI assertions to obtain PASS.

## Explicit stop conditions

No trust root enrollment, no candidate custodian key use, no Windows WDAC changes, no DEV worker/claim activation, no production effects. Source-only review `PASS_SCOPED_SOURCE_ONLY` and the new `inspectB00106SimplifiedOwnerPolicy` precheck **never** grant permission. If any step is missing, remain `NO_GO`.

## Local-first evidence

Worktree created from PR #350 SHA `68530125d2c66bddfc09dfb7e84b36dd600d099c`. New standalone fail-closed source policy and tests are isolated from existing two-party runtime; no live endpoint and no database changes. A verified Owner login, purpose-specific OTP, review provenance and independent database authorization still require actual integration and live test evidence.

## Source-only OTP prototype (follow-up)

The independent `b00106-single-owner-otp.mjs` module issues a purpose-specific, 90-second HMAC ticket under an injected durable issuance permit and checks a separate injected one-shot atomic attempt **before** comparing the 8-digit code. A wrong code burns its sole attempt. The module rechecks current Owner session claims, exact review digest and source commit on confirmation and always returns `NO_GO`.

The input ports (`reserveIssueOnce`, `deliverOtp`, `reserveAttemptOnce`) are **unconnected** to live authenticated email/PostgreSQL services; success from a mock callback is not database proof. A verified OpenClaw review *text* is not authentic provenance. Do not expose this prototype through a route or reinterpret the old custodian-dependent OTP ticket as the new Owner consent.

Operational integration requires a server-trusted review record, authenticated active Owner JWT/provider evidence, a real shared persistent rate/attempt ledger with duplicate prevention, a safe fresh-ticket recovery flow after wrong OTP, and a separate command-specific Owner approval event plus independent DB readback. None is authorized by source-only tests.

## CST-DEV ledger read-only confirmation

Direct read-only database inspection on 6 December 2026 shows `ai_task_bridge.v2_owner_nonce_intents` already has the five non-nullable command fields `job_id`, `nonce_sha256`, `otp_subject_sha256`, `explicit_consent_sha256`, and `ticket_jti_sha256`, plus generated `created_at`. The new source-only attempt port now passes exactly those five fields; no new table was created. Existing uniqueness on `job_id`, nonce, and ticket is required and must not be disabled.

**Recovery blocker:** uniqueness on `job_id` permits only one consumed attempt for B001-06 across its lifetime. A wrong code therefore needs a separately authorized recovery design before real email OTP can be enabled; do not delete/overwrite the old row or drop the unique constraint as an expedient retry mechanism. Existing issuer role remains NOLOGIN and is not made operational by this source contract.

## Isolated actual PostgreSQL 17.12 QA (6 December 2026)

The source-only `b00106-single-owner-db-attempt.mjs` adapter now requires exact five-column digests, B001-06 bridge UUID, direct PostgreSQL `current_user=session_user=ai_task_b00106_v2_owner_issuer_dev`, and a single parameterized `INSERT ... ON CONFLICT DO NOTHING`. No `SET ROLE` shortcut, SELECT/UPDATE/DELETE or approval/claim grant. Passing a mocked client response does **not** constitute authenticated DB evidence.

A separate disposable local PostgreSQL 17.12 cluster (loopback only) tested the same SQL constraints and INSERT shape with two concurrent actual psql processes using a temporary LOGIN role *only within the disposable cluster*: exactly one `INSERT 0 1`, one `INSERT 0 0`, one persisted row. Test stopped and removed its cluster; no CST-DEV/PROD database modified. Re-run using `python scripts/dev/b00106-single-owner-pg17-isolated.py` from the worktree.

**Operational blocks remain:** the real CST-DEV issuer is still NOLOGIN, and this adapter cannot legitimately access it; trust/TTL and dedicated TLS session attestation, source-reviewed OpenClaw provenance, live Owner Google session and email OTP delivery, wrong-OTP recovery generation, new approval event schema and independent readback are not bound. Releasing this source code grants nothing.
