# B001-06 CST-DEV: archival administrative disposition policy candidate

**Review-only, no live apply entrypoint.** Issue #299, proposal SHA256
50f9fe1e1d07bd4e6cb2b600b6a9382e8d2fda8f07d71af3694f9b9a1c4d3162;
previous scope SHA256 0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae.
Preserve PR #445's separate origin and authorization requirements and PR #446's
read-only audit. No exception to Windows security policy.

The proposed administrative disposition is NOT an authenticated worker failure.
The existing protected archive, journal, expired claim, original V4 consent,
and independent scoped PostgreSQL readback are checked by the existing
transaction core in a disposable registry. The branch requires explicit
test-only admission and never invokes the live writer entrypoint.

The candidate appends the existing proposed reconciliation event with a
receipt-only payload (kind B00106_ARCHIVED_INITIAL_ADMIN_DISPOSITION).
It never calls the native failure-proof constructor on that branch. The
receipt explicitly has nativeOriginAuthenticated=false, independentDbAuthenticated=false
(fixture observer), ownerDecisionAuthorized=false, independentPolicyReviewAccepted=false,
all execution/result/ACK grants false, and hold=true. The live and test
lifecycle refuse the receipt even when test-only native reconciliation
compatibility is enabled. Original lease and prior history remain intact.
The independent scratch readback requires the exact appended receipt,
original two event hashes, original job fields except status/result_summary/
updated_at, and unchanged predecessor and parent. Rollback, replay, concurrent
writers, forged observer input, altered receipt, and unrelated job-field
drift are tested. The original native-reconciliation fixture remains separate.

## Local tests

Use the existing disposable PostgreSQL 17 TLS runner:

    bash scripts/dev/test-b00106-expired-initial-pg17.sh --archival-only

There is no hosted connection, actual OTP, actual native origin receipt,
live apply, dispatch, or production action in this test. The ordinary
runner without an argument still exercises its original synthetic-native
continuation and terminal ACK; that is not an actual FINAL ACK.

## Review decision needed

Independent reviewer: evaluate the exact archival policy proposal against
the archived incident and original authorization. Is recording this strictly
non-executable administrative disposition acceptable while native origin
remains unauthenticated? No reviewer or Owner authority is manufactured by
this candidate. If accepted, any later live one-shot requires an expressly
authorized changed evidence mechanism, genuine independent archive/ledger
review, the existing authenticated scoped Supabase observer, the exact
durable V4 consent and source, reviewed runtime admission and fresh compare-
and-append, plus independent readback. No new OTP is proposed; do not reuse
the old conditional Owner permission as unconditional approval. Do not
create a native failure proof, alter the lease, repeat the initial worker,
or start B001-07. An ambiguous commit must be reconciled by readback,
not retried. Actual continuation requires a separately valid native evidence
and execution path. The administrative disposition cannot mark B001-06 PASS.

SOP CST Global Development 1.1.0, Core-AI-Foundation
df693fbdd0e0a722e0a42973a2ee10431be68de9. Base develop e22dc5f210b2ba968c057075ab635ff38d4f0180.
