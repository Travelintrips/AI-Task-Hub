# B001-05 Auto Recovery FAILED — proposed DEV package

Status: **PROPOSED, source-only, default-disabled; no B005 runtime activation**. The controlled scenario and FAILED recovery extension still require explicit approval. Source tests, a draft PR and the completed B004 flow do not authorize this different scope.

The package now includes a legitimate authenticated Owner UI, guarded backend contracts, initial producer orchestration source, a separate DELL recovery consumer, and an exact boot/transport candidate. Review and CI status must be confirmed for the final commit before presenting activation approval. No B005 live failure, bridge registration, outbox, recovery, result, ACK, grant or public-route activation has been performed by this proposal.

## Source and observed runtime baseline

Repository: Travelintrips/AI-Task-Hub. Initial backend proposal was preserved as `df59d295c548b84e56cdc54c813446d01bf8062d` on `proposal/dev-b00105-failed-recovery-20261203`. Develop `d27668f1cba6e1c7460aa66d5831f1341ca64897` was integrated normally, without history rewriting, in merge `1ad96bf9577c792f5fb48a96f6a1cceb188cee64`. Worktree: `/opt/ai-task-b00105-failed-recovery-proposal-20261203`.

CST Global Development SOP v1.0.0, Core source `231636835d4d24af0f7216ce7727875c3f498f3b`, blob `2604b3c1abbc1e45d7d290c6b029a1205476a5f7` applies.

The existing target is Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, job `B001-05`, title **Auto Recovery FAILED**, company `default`, DEV only. Root's read-only runtime reconciliation on 2026-12-03 recorded B004 functional Owner acceptance at 07:33:04.627 UTC and the batch at **4 PASS / 8 PENDING**. B005 remained PENDING, with no linked bridge, callback or outbox. Those are observations, not B005 test results.

The API service's observed database role is `postgres`, with the existing table/function authority and BYPASSRLS. No new database grant, RLS policy, role, schema, table or column is proposed. The separate `aicore_dev_runtime` identity has SELECT on bridge jobs and lacks event-writing authority; it must not be repurposed for registration, failure reporting or ACK. Existing database privileges do not replace application Owner/producer/recovery/receiver checks.

## Proposed controlled failure

Scenario `B00105_TRANSIENT_EXIT75_V1` is a bounded local QA operation. Under a normal DELL lease, an approved Node probe persists immutable attempt-one evidence and actually exits 75. The same correlated operation under a separately fenced recovery lease persists attempt-two evidence and exits 0. Repeating a completed operation reads its cached outcome without another completion effect. Corrupt or uncertain lock/history state fails closed for reconciliation.

This scenario is proposed acceptance coverage for recovery of a controlled transient failure. It is not a historical business incident or proof of permission, authentication or platform failures. Those classes do not enter automatic retry. Generic PATCH, fabricated FAILED/PARTIAL, copied B004 evidence and audit acceptance are not alternatives to the actual sequence.

## Admission and authority

All new B005 checkpoint/recovery/functional-accept operations require the existing DEV/default-company/canonical-batch/DELL binding plus:

- `AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED=true`.
- `AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID` referencing the real explicit approval.

No default enables either setting. The reference is provenance, not a credential. Initial orchestration additionally requires its explicit coordinator-only execution opt-in. The existing dedicated recovery credential remains separate from producer and independent ACK authority. The OpenClaw child receives none of the AI Task credential environment.

The prior PARTIAL/report admission does not authorize FAILED recovery. Enabling configuration or supplying an invented approval reference cannot substitute for permission.

## Owner UI and real receipt flow

The B005 component is visible only to the exact DEV Owner on the canonical row. It reads admission through the application's existing generated authenticated client. Disabled or unavailable admission leaves all mutation controls unavailable and states that activation is pending.

The registration input accepts the actual initial-orchestration `REGISTERED` wrapper: untouched official `registrationReceipt` and a separately labelled derived `B00105_INITIAL_PLAN`. Preview checks the actual UUID, OPENCLAW source, canonical external ID, QUEUED receipt, stable callback, source commit and admission reference. It does not claim registry-global uniqueness from a truncated listing. The Owner explicitly confirms the displayed UUID/callback before the existing guarded bridge-link operation.

The existing link response returns job key and bridge UUID. The UI accepts that actual response shape, then verifies the persisted callback through normal batch refetch before showing confirmed linking.

Failure checkpoint preview accepts actual native OpenClaw output and the **receipt UUID returned by the official /fail response**. It never derives a receipt UUID from event_id. Run/session IDs and payload text are projected unchanged; concrete steps, exact fixed command, actual source commit, failure classification and evidence path/hash are displayed read-only. Browser SHA-256 verification checks the command hash. An explicit confirmation is invalidated when report, receipt, row context or admission changes.

Functional acceptance is offered only for the admitted linked FAILED row. The Owner reviews actual recovery and independent receiver evidence. The generated acceptance operation requests FUNCTIONAL, and the server validates the full chain. A fixture test count or a generic successful HTTP response cannot display B005 PASS.

Every mutation rechecks current context and fresh admission before sending. No browser-token export, custom authenticated fetch, producer credential, worker claim or receiver ACK is implemented in the UI. Unknown mutation delivery is reconciled by readback before retry.

## Initial registration and dispatch

See [initial orchestration](b00105-initial-orchestration.md) for exact staged source, private journal/lease handling, DELL phase-one instructions and reconciliation.

Normal registration is the existing internal canonical producer route at `127.0.0.1:18181/api/bridge/jobs`, with source OPENCLAW and stable external ID/idempotency key `batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05`. The public exact `/api/bridge/jobs` location is a passive-sync alias and must not be used for normal registration.

B004 PASS does not automatically enqueue B005: no batch-table trigger or canonical route calls `autonomous_batch_enqueue_verified_successor`. The initial orchestration explicitly uses that existing SECURITY INVOKER function after reconciling B004 PASS/evidence, B005 PENDING and the original linked bridge. Existing producer dispatch-claim/dispatch-confirm then delivers the existing outbox entry. Normal claim and official WORKER_FAILED reporting remain producer-authorized stages; recovery authority cannot replace them.

These source stages are proposals until their complete source/CI review and explicit runtime approval. No new batch job or parallel bridge is created to bypass uncertainty.

## Exact boot/transport proposal

See [boot and transport proposal](b00105-boot-transport-proposal-20261203.md) and `scripts/dev/b00105-boot-admission/admission-manifest.PROPOSED.json`.

The new candidate is prepared and independently reviewed; it is not installed. It pins the proposed whole DEV vhost and both exact B004/B005 snippets, preserving the protected Owner Ledger closure and previous approved branches. B005 adds only three exact failed-recovery preflight/claim/result public routes. It exposes no normal producer or ACK endpoint.

B004's approved vhost/snippet pair does not admit this new pair. Activation must identify the reviewed source revision, exact gate/vhost/snippet hashes, rollback bytes and the additional FAILED scope. No vhost, installed gate, snippet, systemd, credential or service change has been applied for B005.

## Evidence sequence after approval

1. Register the existing B005 work through the official internal producer path; review and link its actual bridge/callback through Owner UI.
2. Reconcile predecessor PASS and enqueue the existing successor through the guarded function. Dispatch/confirm normally and acquire the normal `gpt02-dev` lease.
3. Actual DELL OpenClaw executes the approved controlled command once and preserves real exit-75/native/file evidence. The orchestrator records the official WORKER_FAILED event under the current normal lease.
4. Owner records the observed failure checkpoint with the exact failure receipt UUID and native output. Existing checkpoint/evidence is preserved and extended.
5. Wait for natural normal lease expiry. The existing /fail route does not clear lease_until. No lease/status fabrication is allowed.
6. A separately admitted recovery claim supplies a new fence on the same bridge/callback. Resume the same idempotent operation from its original failure evidence and approved exact source snapshot.
7. Record the actual structured recovery result once; reconcile uncertain delivery with its stable event/payload/fence. Independent receiver verifies actual files, native receipt and measured outcomes before ACK.
8. Owner functional acceptance validates failure, both claims, exact result and independent ACK before B005 PASS.

## Verification and review checkpoint

All local native fixtures and credentials are synthetic. Temporary-file tests and disposable loopback PostgreSQL tests are not live DELL proof.

- New helper/consumer/probe: **14 tests PASS**. Actual temporary child processes exit75 then exit0; immutable failure bytes and single completion effect are checked.
- Existing B004/PARTIAL/auth/acceptance regressions at the backend checkpoint: **70 tests PASS**.
- B005 Owner UI: **11 tests PASS**; combined with existing B003/B004 UI tests: **34 tests PASS**.
- B005 actual HTTP + PostgreSQL16 fixture: **12 check groups PASS**. This includes default-off admission, real official failure receipt requirement, concurrent checkpoints/claims, callback/fence/lineage rejection, exact replay, independent ACK and functional acceptance.
- The added overlap case forces a claim transaction to begin while the Owner checkpoint holds/waits on its lock. The accepted claim now uses one post-lock database timestamp for both its lease and event; actual result submission then succeeds. Independent review confirmed the fix.
- Existing B004 HTTP + PostgreSQL16 regression: **10 check groups PASS**.
- Official OpenAPI codegen/library typecheck, API typecheck/build and frontend typecheck/build have passed locally. Final revision validation and full draft-PR CI must be read from their actual results.
- Boot compatibility suite: **17 distinct tests**, passed in synthetic and exact-pair modes. The candidate preserves the currently installed `83adf6d6` window-snapshot policy while adding the unchanged B005 vhost/snippet pins. These are the same seventeen tests in two modes, not thirty-four. The Nginx snippets are unchanged from the isolated syntax check in PR282; no service change is performed by these tests. See the boot transport runbook for the superseded candidate and current exact pins.
- Initial orchestration and executable adapter: **23 tests PASS** (16 protocol + 7 private filesystem/lock/source-binding tests). They cover explicit stage progression, unknown-response reconciliation, bounded stable reads, exact private modes and binding to the tracked clean source revision. The phase-one payload/hash is durable with its prepared marker; interrupted artifact writes can be repaired under the existing lock without another claim or native launch. The original claim/failure receipts remain immutable: existing canonical JSON content must match and existing file bytes are left untouched. Fault tests also cover missing legacy payload, changed hashes, mismatching/null artifacts, lease limits and Owner-checkpoint materialization without another failure POST. See the accompanying runbook for the concrete VPS commands and DELL handover. These tests do not execute the live B005 worker.
- Independent review covered the backend/finalizer, post-lock race fix, UI/auth/response contracts, exact boot candidate, initial producer orchestration and private CLI adapter. The link-response contract, protected-state ENOENT race and phase-one prepared-to-artifact interruption findings are closed in source with focused tests and independent review. Any later source changes require corresponding review.

CI includes UI, backend/consumer/probe, initial orchestration and boot suites alongside existing B004 gates. Full CI completion, final source commit, actual DELL source staging and Owner approval remain separate gates.

## Remaining live work

Source preparation does not activate the proposal. After final review and CI, present the exact commit/PR, scenario, runtime flags and boot/transport hash pair for explicit approval. Only then may the approved DEV deployment, exact source staging and staged normal/failure/recovery/ACK/Owner flow run.

B005 is still pending in the last reconciled live state. No B005 actual run, exit75 artifact, failure checkpoint, recovery result, ACK or PASS is claimed here.
