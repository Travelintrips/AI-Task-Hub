# B001-06 automated archival review — candidate V2 (CST-DEV only)

Stacked on exact PR #447 head `dbf1fb22c4506a8d1bd1b29ed95283ea3b4f4de0`. This change adds a **non-admitting validation candidate**. The existing live V1 human review, policy digest, OTP V4, ledger, transaction and deployment gates remain unchanged. No new approval, receipt, key, DB role, observer window or mutation has been authorized or provisioned.

## Verified isolated QA on srv1792369 (2026-12-15)

- Candidate validator: 37/37 tests PASS using two distinct synthetic HMAC keys. Tests re-sign bad claims, not just corrupt signatures. Binds exact commit, policy, scope, successor, archive, coordinator journal, job, original events, V4 confirmation, nonce, observer identity and reviewer run; fresh bounded timestamps; exact no-grants flags.
- Disposable PostgreSQL 17 (network none, no host ports, no existing storage): concurrent duplicate consumption has exactly one winner; separate connection replay and reused run ID denied; insert-only scoped role; wrong purpose denied; exact row count; container removed. 7/7 checks PASS.
- Existing OpenClaw source-only modules previously 30/30 PASS; not evidence of runtime archival review.

## Required before a live policy replacement

1. Establish separate authenticated read-only collector custody: independently read the eight actual archive files, journal and exact scoped CST-DEV database through the existing verified TLS/RLS observer. The author's diagnostic report is not independent evidence. Never hand credentials or raw sensitive evidence to the model.
2. Establish the exact OpenClaw reviewer principal and trusted execution capture for the new archival scope; the currently observed reviewer provider differs from the existing source-only transport contract. An HMAC over caller claims does not authenticate an actual reviewer. Use separately enrolled trusted server keys; no model-minted authority.
3. Bind the real completed reviewer run and independent collector evidence; implement reviewed durable scoped nonce admission in the actual approved database (the fixture is not a migration). No reuse of synthetic keys, claims or fixture DB.
4. Review a new immutable policy and implement a distinct default-OFF live adapter; maintain exact CI, source provenance, Owner OTP and compare-and-append with independent readback. Review and authorization for the changed mechanism are separate from previous V1 scope. Preserve original events, lease and V4 ledger; no worker, claim, result, ACK or B001-07.
5. Only after actual evidence and new policy gates pass, consider the exact administrative RUNNING -> FAILED transition plus one event. No native DELL proof or FINAL ACK can be inferred.

The candidate returns HOLD, liveTrustEnrolled=false, nonceConsumed=false, independentExaminationProven=false and all execution grants false, even for valid synthetic receipts. It has no live caller. The PG17 test is isolated QA only. Do not merge as an operational bypass.

## Integrated receipt/nonce fixture

The existing disposable PG17 CI fixture now verifies a synthetic dual-signed receipt before attempting a scoped nonce insert. Invalid and expired signed receipts cause zero insert attempts; concurrent valid receipts have exactly one winner, and replay is denied. The fixture container is explicitly labelled, network-isolated and has no published ports or persistent mounts. VPS composition QA 12/12 checks PASS, including all seven prior database checks. This is not an authenticated live OpenClaw run and does not establish live authority; the original gate remains unchanged.
