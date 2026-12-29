# B001-06 one-time authorization refresh — CST-DEV

Master #483 JOB-05. Based on PR #505 merge `a5661fffe461b8955703af331831993354c0450d`.

## Scope

- Existing blocked-reservation transaction is reused; a fresh authenticated Owner review is re-fetched immediately before the single reservation write.
- V2 reservation binds the exact PR, Owner review, manifest, candidate and merge, with a short deadline.
- One append-only consumption row and its reservation event commit in the same transaction. Deferred constraint triggers enforce both directions.
- The old OTP confirmation is compared as immutable historical evidence; it is not renewed or relabelled as new execution authority.
- Exact one-job limits are fixed in both the manifest and database constraints: one reservation, one initial claim, one failure, one recovery claim, one solution, one result, one Final ACK and one acceptance.
- Global workers and production changes are fixed false. No generic role or mutation privilege is added.
- Existing approval reader and root observer get SELECT-only RLS policies on the single fixed row. Root observer independently verifies the persisted reservation and ledger inside its read-only snapshot.
- Existing lifecycle gates require the V2 proof for initial claim and every later write; receiver/final readback uses the same persisted V2 reservation and independent ledger proof.
- No automatic retry. Rollback is allowed only before reservation; after consumption, rollback is prohibited and history is retained.

## Verification

- Focused Node tests cover exact scope, fresh Owner review, V2 reservation binding, independent readback normalization, duplicate prevention and one-shot observation binding.
- PostgreSQL 17 disposable fixture covers apply/rollback/apply before use, atomic event+ledger commit, unpaired-event denial, duplicate/edit denial, SELECT-only observer access, historical row retention and rollback denial after consumption.
- These are isolated tests only. They are not live reservation, claim, recovery or ACK results.

## Live release gates

1. Exact source PR CI and Owner approval.
2. Verified current CST-DEV backup and exact project/database identity.
3. Apply the explicit DEV-only migration; verify RLS, role state, policies and independent readback.
4. Open a separate consent-only PR with a short-lived exact JSON statement. It must remain open/unmerged and have a fresh distinct Owner APPROVED review. Existing observer login validity is temporarily extended only through 2026-12-21 17:00 UTC, with no new privileges or memberships.
5. Re-fetch that review immediately before the single reservation, then independently verify the committed V2 ledger.
6. Only after the exact one-time lifecycle gates pass may the existing recovery sequence run once and be verified through the independent receiver and Final ACK.

Current status in this branch: source integration and focused tests are prepared; no live DDL, reservation, claim, recovery, ACK, worker activation or PROD change has occurred. B001-06 remains HOLD.
