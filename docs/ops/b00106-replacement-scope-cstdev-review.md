# B001-06 — CST-DEV replacement observer scope change and reversal review

Checkpoint: 18 Dec 2026 WIB. Base develop `bd1b81fb0ae86a326a0e9f65d0da6de015c24acc` (PR #467, independent approval on `968b654307028775c2dd8cc7d02d3a54e4b43555`). SOP 1.1.0 critical DB/security. Owner approved preparation, isolated testing and a new PR only: **no live apply, role renewal, deploy, reservation, claim, execution, ACK or PROD**.

## Review artifacts and exact change

- `scripts/dev/b00106-replacement-scope-cstdev-review-apply.sql`: exact six SELECT-policy predicate changes from the approved disposable fixture.
- `scripts/dev/b00106-replacement-scope-cstdev-review-rollback.sql`: exact six prior catalog predicates captured via CST-DEV read-only inspection on 18 Dec. The inverse has a separate approval marker and rejects replay or drift.
- Both are intentionally outside migration/deployment paths. No new grant, role, credential, table, function, trigger or data write. No scripts set the approval marker. Never configure a runtime or CI to invoke these on a live connection.

Baseline 15 applicable policies:
`ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4`.
Expanded 15 applicable policies:
`50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385`.
The old adapter deliberately denies the expanded catalog; the new adapter is separately default OFF. Do not treat catalog change as runtime readiness.

## Admission and sequencing, not authorization

1. Require a new independent human review of the exact proposed commit and successful isolated PG17 fixture. Require separately explicit Owner authorization for the precise live apply or rollback action. A caller-set session GUC is **not** proof of approval or authenticated project identity.
2. Use the authenticated Supabase management connector with its exact external project selector `xssrfshdrtdfupgqwfdw` (CST-DEV); verify the name, ref, PostgreSQL 17 and current branch hash. Never use an arbitrary database URL, a default project, another project, or PROD. Exact selection must happen outside SQL. Only a separately reviewed operator invocation may pass the project and action markers. Do not store them globally or configure them on a role/database.
3. Repeat read-only preflight: original hash (expanded hash for rollback), exact scoped observer role and privileges, old parent BLOCKED/13 events, old archive FAILED/3 events, zero sessions for parent/archive/replacement, zero replacement ID/key/external ID or event collisions, B001-06 and B001-07 PENDING. Recheck immutable fence/history hashes and confirm runtime/worker stability externally. The administrative readback is not independent observer evidence.
4. Keep observer login expired and disconnected. Live guard checks this and known CST-DEV migration lineage. Observer renewal, credential custody and authenticated TLS readback are separate subsequent approvals. No role change is included here.
5. Schedule an agreed quiet DEV window. The scripts use one transaction, bounded timeouts and NOWAIT access-exclusive locks over six relevant relations, including three whose policies are unchanged, so the scoped catalog cannot be read while concurrently edited. This can briefly block traffic; if any lock is unavailable, abort rather than wait, do not automatically retry. The exact before/after fingerprints and scoped privilege matrix gate COMMIT. On any error explicitly ROLLBACK; if connection/commit outcome is uncertain, reconcile catalog read-only before deciding whether another action is needed.
6. Independently re-read catalog, permissions, parent/archive state, session absence, replacement collision absence, batch status, deployment/worker gates. If before-state remains, stop. If expected expanded state is observed but further verification fails, propose rollback, obtain separate approval, and use the inverse only while observer is again expired/disconnected and historical state remains unchanged. If either fingerprint/lineage differs, stop for DBA review. Neither script resolves a divergent catalog. No broad restore or data rewrite.

The fixture seam additionally requires the exact disposable database name, existing disposable marker, isolated address, no external project marker, and a distinct fixture-only action marker. It skips *live* lineage/expiry/historical guard checks deliberately; it does not simulate authenticated Supabase selection or live approval. The integration test executes the full scripts in the existing disposable PG17 runner, including wrong/missing marker rejection, spoofed live target denial, precondition drift, bounded lock rejection, repeat apply/rollback denial, exact expanded/original hashes, scope guards in both states, and unchanged protected history/ledger/next status. Existing fixture independently tests all collision branches and unrelated rows denied. No live database is used by CI. Do not mark B001-06 PASS on completion of this test.

## Remaining NO-GO

Live apply/reversal, observer renewal, direct read receipt, independent DELL worker exclusion, fresh purpose-bound Owner approval, reservation/claim/worker/result/ACK and B001-07 remain separate; this PR grants none.
