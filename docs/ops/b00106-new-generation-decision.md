# B001-06 CST-DEV: normal lifecycle successor — design decision

**DESIGN ONLY / NO_GO.** Owner selected the conditional OpenClaw advisory direction, not a live dispatch or release. Preserve PR #433 and all historical evidence. The present document does not authorize a job, OTP, role, lease, dispatch, migration, merge or deployment.

## Verified baseline

- Original canonical batch: cca69bba-0582-474b-aec8-1c478afbf09e, job B001-06, bridge 978fd789-c82f-487a-8a6c-ba5039f0bf5c.
- Latest DEV readback: B001-05 PASS, bridge COMPLETED, independent callback verified; B001-06 PENDING, bridge RUNNING with expired lease, delivered outbox, 13 events and 3 claims, no callback or verified result. One B001-06 job and bridge. An expired lease is not cancellation or proof that the old process is absent.
- PR #432 additive recovery OTP tables are live in CST-DEV and are bound to the old bridge. They are not a reusable authorization for a successor.
- PR #433 base design checkpoint: 4c2950ec725e92949bac38188715274a58bb75d9. Its required CI was green, but it is not a complete recovery runtime.
- OpenClaw advisory run f2a65427-7a83-4cd3-8e2b-b53162cedb85 recommended evaluating a fresh DEV generation using the ordinary lifecycle, conditionally. It did not inspect source or authorize activation.

## Decision and limits

Evaluate a successor operation with an immutable parent relationship, not another claim against the historical bridge. Reuse the existing scenario, normal worker, solver, and independent receiver. Preserve the original 13 events, old files and receipts, and original batch/job identity. No fabricated predecessor PASS, copied evidence as new proof, or reuse of old approval. A new ordinary batch or a different job key is not automatically B001-06 and must not be used to evade its special admission and acceptance requirements.

## Minimal design requirements (not implemented)

| Boundary | Reuse | Required behavior before release |
|---|---|---|
| Identity | Batch registry and bridge registration | Explicit reviewed generation-to-parent binding, distinct operation and callback identity; no unrelated batch can be classified as the successor. |
| Predecessor | Verified B001-05 evidence | Verify the actual original predecessor from its authoritative source. Do not clone its status or invent an ACK in a new batch. |
| Exclusivity | Existing registration idempotency and dispatch fencing | Independently reconcile the old worker and old lease; an authorized terminal/superseded treatment must prevent any further old-job effects. Reserve at most one approved successor per parent. Per-batch uniqueness alone does not guarantee this. |
| Owner consent | Existing Google identity and email OTP service | Bind fresh approval to the actual successor identity, reviewed source and current state. The old recovery ledger is not compatible as-is. |
| Execution | Normal initial, solve and execute phases | Use new operation/session/artifact identity with original QA bytes and reviewed implementation. Observe real child exits; preserve old directories. |
| Acceptance | Existing result proof and independent ACK | Verify all three actual native runs, exact evidence, one result and independent ACK; only then reconcile logical B001-06 acceptance and normal successor progression. Do not mark either record PASS prematurely. |

## Implementation boundaries

The canonical scope and worker release contract currently pin the original batch in b00106-openai-solution.mjs. The dedicated lifecycle in b00106-openai-solution.ts, general registration/claim/result/ACK guards in job-bridge.ts, and linking/acceptance in autonomous-batches.ts must agree on the same reviewed generation. The coordinator, worker instructions and UI must carry the same identity. General batch creation and generic acceptance alone are insufficient. Existing outbox predecessor foreign keys are same-batch, so a cross-batch successor requires an explicit reviewed predecessor design. No broadening of privileges, weakening of admission, or temporary generic acceptance is approved.

## Completion gate

1. Reviewed single successor identity and old-job exclusivity contract.
2. Local negative and positive integration tests including duplicate requests, concurrent attempts, stale OTP, wrong identity and missing predecessor.
3. Exact candidate GitHub review and CI, with DEV runtime staged without dispatch.
4. Real Owner email OTP for that exact candidate and operation.
5. Genuine native initial failure, solver and repaired-copy execution; independent result/ACK readback, then authorized logical job acceptance.
6. Confirm historical bytes and event history remain unchanged, no duplicate effects and no PROD operation.

Until gates 1–3 are satisfied, do not request OTP or register/dispatch a successor. No new credentials or Windows signer are proposed. If a required integration operation remains unavailable, keep the candidate inert and record the exact blocker rather than using a different execution mechanism to circumvent it.

## Reservation transaction candidate (local-first, no live authority)

The successor source candidate now uses the existing registry tables, not a replacement registry. The parent batch/job and original bridge link stay unchanged. A deterministic parent-scoped idempotency key permits at most one reserved child, with a distinct operation and callback ID. The child starts BLOCKED without a lease, result or ACK. The reservation receipt binds the reviewed candidate, parent and historical-event digests, old fence, original predecessor acceptance, exclusion proof and new consent manifest. The separate read-only reader rechecks the receipt and original predecessor.

The executable reservation adapter is restricted to the explicitly marked disposable database in Node test context. No live HTTP route, runtime writer, new credentials, schema migration or worker dispatch is introduced. Local tests use the actual registry migrations with synthetic evidence; they are not evidence of a live successor reservation or independent runtime observer authentication.

The minimal remaining authorization design is to reuse the existing three recovery OTP ledgers and existing issuer/confirmation/reader roles. Their current action constraint and RLS only admit the historical recovery action. A separately reviewed successor action could bind the exact `authorizationManifestSha256` via the existing `snapshot_sha256` field, retaining the old action, FK, unique nonce and expiry constraints. No new table or signer is required by this proposal. Ledger readiness must be action-scoped. The existing observer also cannot read the original B001-05 and reserved successor rows. Any new policy must be SELECT-only and limited to the exact predecessor/parent and one deterministic successor key/receipt, including only necessary outbox/session evidence. Neither this note nor a source test grants those permissions.

Before a live reservation: independently authenticate durable old-worker exclusion and the approved parent quarantine; obtain the exact successor authorization from the real one-shot Owner OTP ledger; recheck the current parent under lock; admit a separate authenticated reader; verify candidate CI and review. Do not use the test-only executor, raw request hashes, old OTP receipts, the historical observer's privileges, or a generic bridge path to bypass any of these gates. RELEASE HOLD remains.

## Successor OTP action candidate — same ledger and role boundary

The existing recovery OTP cryptographic implementation and ledger adapters now have separately pinned successor profiles (test-only; no live route). The successor ticket uses a distinct HMAC domain and action, binds the complete authorization-manifest digest in snapshot_sha256, and rejects a historical ticket, changed parent/child identity, changed review, stale consent or mismatched predecessor before consuming an attempt. The consent reader checks the exact three ledger records and produces the source-only reservation intent. The existing recovery action's readiness counts are now explicitly filtered by parent and action.

The reviewed SQL candidate in scripts/dev/b00106-successor-action-ledger-review-candidate.sql changes only the existing action CHECK and six exact RLS predicates to admit the new action alongside the historical one. It verifies the original checks, policies, primary keys and enabled freshness triggers before changing anything. Existing tables, roles, global nonce/ticket uniqueness, foreign keys, expiry trigger and historical rows remain intact. No grants or new signer are introduced. The actual candidate is exercised in the existing disposable PG17 suite; the local PG16 compatibility harness reuses the original table/policy/trigger DDL after its PG17 fixture admission guard only. Source PASS does not authorize applying the candidate to CST-DEV.

Live CST-DEV catalog inspection: the old observer has no membership, no SELECT on sessions or outbox, and no scoped readback function for outbox. Sessions has RLS, but autonomous_batch_dispatch_outbox currently has RLS disabled. Do not give the observer blanket SELECT on this table, silently enable RLS with unreviewed effects on other callers, or introduce a privileged readback bypass. A separately reviewed exact-row read projection/policy and independent connector are still required for the successor. The successor test profile must remain unmounted until the approved exclusion/quarantine and authenticated current manifest/review ports are installed. No OTP may be issued before those gates and independent code review pass.

## Successor observer candidate — fixed read-only scope

The review candidate scripts/dev/b00106-successor-observer-review-candidate.sql retains the existing observer identity and four original policies. It adds permissive and restrictive SELECT predicates for the exact predecessor, historical parent, and one deterministic successor key; the original batch also gains a restrictive guard. Sessions grants only job_id and last_seen_at for the parent; outbox grants only batch_id, job_key and status for original B001-05/B001-06. No direct table-wide SELECT grant on either relation, no new role, no definer function, and no write grant. The outbox RLS activation explicitly preserves existing aicore_dev_runtime and built-in pg_read_all_data/pg_write_all_data scopes without a PUBLIC policy. The gate rejects an unexpected previously granted non-bypass principal. Existing table/column ACLs of other users are unchanged. The candidate is NOT applied to hosted DEV.

The actual disposable registry test now establishes the original observer policies, creates foreign jobs/rows and a spoofed successor, then applies the candidate. A separate observer LOGIN reads the exact predecessor proof, parent facts and successor receipt. It cannot read foreign rows, raw session IDs, outbox lease tokens, or mutate records. Existing outbox core read/write, Hostinger bypass and pg_read_all_data access are preserved. An additional permissive probe cannot escape the restrictive guard; catalog fingerprint drift is rejected by the application reader. Local PG16 policy catalog fingerprint: ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4 (15 exact applicable policies); a different PostgreSQL deparse/policy layout fails closed and must be reviewed. This fixture is not proof of hosted TLS or live policy installation.

The new fixed reader composition uses the existing authenticated direct-TLS observer connector, requires a read-only repeatable-read transaction, exact login/privilege matrix and pinned policy fingerprint, and returns only scoped facts and reservation proof. It remains default OFF, unmounted and grants no execution. No claim is made that the old process is excluded: a zero heartbeat count and BLOCKED status alone are insufficient. Actual durable worker exclusion/quarantine approval, PG17 policy readback, exact current authorization manifest, successor OTP, and the trusted runtime producer still have to be reconciled before enabling dispatch. RELEASE HOLD remains.

## Historical parent quarantine candidate — durable database fence

Read-only CST-DEV observation at 2026-12-13T18:46:05Z: original bridge RUNNING with expired lease, logical job PENDING, outbox DELIVERED, exactly 13 events/3 claims, no result or callback, no recent session, no successor and no existing user triggers on the five protected relations. Parent row, event history and old-fence digests are pinned in scripts/dev/b00106-parent-quarantine-review-candidate.sql. DELL original seven files still match; exact old run/bridge process matches zero. The one matching enabled scheduled task is the custody inventory publisher (no direct worker/native-agent invocation matched by the read-only check); it was not changed. DEV container's old no-effect/retry1/normal admission flags are still enabled, though postnative claim is OFF. These observations are not proof of permanent host exclusion.

The review-only SQL serializes the exact transition against existing writers, rechecks the reviewed parent identity, expired lease, link, outbox, no active heartbeat, 13 events/3 claims and all three digests, then changes only historical bridge status RUNNING to BLOCKED and updated_at. Ten ALWAYS triggers use one fixed SECURITY INVOKER function: deny old bridge writes and canonical old OPENCLAW identity aliases, additions/changes/deletions to the old event and session rows, historical outbox mutations and batch identity/link replacement. Other rows may still be operated on; logical B001-06 progress/acceptance will require the separately reviewed successor route and is not granted here. Whole-table TRUNCATE on those five tables is intentionally denied because it would destroy the preserved records; this is a retention policy impact for independent review. No new role/credential or broad privilege grant. A DBA with DDL rights remains outside the application fence. Live apply requires exact explicit reviewed CST-DEV approval and unchanged pinned hashes. It has NOT been applied.

Producer fixture and scoped observer now require the exact installed trigger catalog and fixed guard-source SHA256 (1836d3b425cb88fad8448dd40f5fc55f1da63f84d518548830c00d544ffdb06f) rather than trusting BLOCKED alone. In the actual disposable registry, unapproved/stale-digest/active-session transition attempts fail, approved test transition preserves original row fields and all event hashes, old lease/result/ACK/event/heartbeat/re-link/redispatch/TRUNCATE writes fail, one distinct successor reservation succeeds, and disabled trigger causes independent reader denial. The original 15-policy observer check and unrelated outbox access still pass. The database fence is necessary but not sufficient for host/process exclusion, live TLS/manifest authentication, actual OTP or execution. RELEASE HOLD remains.
