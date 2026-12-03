# B001-05 Auto Recovery FAILED — PROPOSED DEV scenario

Status: **PROPOSED, source-only, NOT activation-ready**. This scenario and FAILED runtime admission have NOT been approved historically. No live failure, recovery, bridge registration, outbox, result, ACK, grant, or public route is activated by these files. The implementation provides a guarded Owner API and generated SDK, but no B005 authenticated Owner UI has been implemented or verified. A generated API alone is not a browser submission path. Do not export browser tokens, inject raw authenticated fetch, or repurpose a service credential to fill this gap.

Baseline: AI Task develop `3bc328c07c1084d8c222b2debfabf83d17fd56e1`. CST Global Development SOP v1.0.0, Core source `231636835d4d24af0f7216ce7727875c3f498f3b`, blob `2604b3c1abbc1e45d7d290c6b029a1205476a5f7`. Existing Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, existing job `B001-05`, company `default`, DEV only. B001-04 behavior and evidence remain unchanged.

## Proposed controlled failure

The bounded QA scenario is `B00105_TRANSIENT_EXIT75_V1`. An approved local Node probe, correlated to the original B005 bridge UUID, records immutable attempt-one evidence and exits 75 on its first invocation. The same command after a separately fenced recovery records attempt-two success and exits 0. Repeating the command reads the existing outcome without repeating its completed effect. This is a deterministic local DEV test, not an incident in a business system and not proof of unrelated failure classes.

Before activation, the Owner must explicitly approve this scenario and the additional B005 FAILED claim/report scope. The previous DELL admission only covers PARTIAL/report. Never substitute a generic PATCH, invented FAILED status, copied B004 proof, or audit acceptance for actual failure/recovery evidence.

## Proposed admission, default disabled

All new failure-checkpoint, failed-recovery and functional-accept mutations require all existing DEV/default-company/canonical-batch/DELL checks plus:

- `AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED=true`.
- `AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID` referencing the real explicit approval, not an invented approval.

No defaults enable these settings. An approval reference is provenance, not a credential. The existing dedicated recovery credential stays separate from producer, readback and independent ACK credentials. The worker child receives none of the AI Task credential environment.

No RLS, GRANT, schema, table, column, role or credential changes are proposed. The existing app role must already have the SELECT/INSERT/UPDATE authority used by B004 on `autonomous_batches`, `autonomous_batch_jobs`, `autonomous_batch_dispatch_outbox`, `ai_task_bridge.jobs`, and `ai_task_bridge.job_events`. If catalog inspection reveals missing authority, stop and propose that concrete change separately; do not add grants as a workaround.

The separate `deploy/hostinger/nginx.development-b00105-failed-recovery.PROPOSED.conf` is unapplied and must not be included before explicit activation approval. It opens only the three exact B005 failed-preflight/claim/result locations; no broad `/api/bridge/` access or receiver ACK path. The B004 NGINX snippet is unchanged. B004's proposed boot admission pins an exact B004 vhost/snippet hash pair; B005 would require a fresh concrete vhost plus snippet candidate, reviewed hashes and a new explicit boot/transport admission. B004 approval cannot admit this different pair. No B005 boot candidate has been built or approved here.

## Evidence sequence

1. Finish B004 through its real independent ACK and functional Owner acceptance. Use the existing verified-successor rule for the existing B005 row; no new batch job.
2. Root/orchestrator registers and Owner-links one canonical B005 bridge and callback, dispatches normally, and obtains the normal `gpt02-dev` lease. Broad producer authority stays with the orchestrator.
3. Actual DELL work executes the approved probe. Preserve native output and the real exit-75 artifact. Record the official `/bridge/jobs/:id/fail` event with the current normal lease and a structured reason derived from that observed native report.
4. Authenticated Owner records the failure checkpoint using the exact failure receipt UUID, native output, link/callback and reviewed updatedAt. Append the proof and preserve earlier checkpoint/evidence. No fabricated result or ACK.
5. After the previous lease expires naturally, the narrowly admitted recovery worker obtains a new lease for that same FAILED bridge. Classification must remain transient; permission/authentication/platform denials do not enter automatic retry.
6. Resume only the same correlated local operation from its persisted failure evidence. The probe has two actual attempts at most; uncertain result delivery is reconciled by the stable run event and exact payload rather than executing again.
7. Record structured outcome under the new lease, await the independent receiver's verification of actual files/hashes/command outcomes, then Owner functional acceptance. A failure report is not a result; a worker result is not an ACK.

## Proposed API contracts

- Owner `POST /autonomous-batches/{id}/jobs/{jobKey}/failure-checkpoint?companyId=default`: `{bridgeJobId, callbackId, expectedUpdatedAt, failureReceiptId, workerRun}`. Exact B005 only; actual normal claim + matching official WORKER_FAILED required. Response records FAILED and a failureProofHash; exact repeats are read-only.
- Dedicated worker `GET /bridge/dev/batches/{batchId}/jobs/{jobKey}/failed-recovery-preflight`: exact B005 admission and eligibility only.
- Dedicated worker `POST .../failed-recovery-claim`: `{leaseSeconds}`; exact original bridge/callback, valid failure proof and expired lease; one concurrent winner; fresh fencing token.
- Dedicated worker `POST .../failed-recovery-result`: `{eventId, leaseToken, callbackId, resultSummary}`; exact functional proof, callback, owner and lease; safe exact delivery retries only.
- Owner existing `POST .../accept-verified-bridge`: B005 requires `{acceptanceKind:"FUNCTIONAL"}` and full failure/normal-claim/recovery-claim/result/independent-ACK chain. Disabled admission cannot fall through to generic audit acceptance.

## Isolated verification plan

Use only disposable loopback PostgreSQL and synthetic credentials/data for HTTP integration tests. Exercise disabled admission, scope/role rejection, genuine failure receipt requirement, append-only history, exact checkpoint replay, one concurrent claim, stale fencing, no automatic retry for permission denial, duplicate result delivery, separate ACK, functional acceptance, and preservation of B004 and all other jobs. The local probe test uses a temporary directory and verifies actual nonzero then zero outcomes and no additional effect on replay. Source/unit/fixture/CI checks are not live DELL evidence.

## Source checkpoint and remaining boundaries

Worktree: `/opt/ai-task-b00105-failed-recovery-proposal-20261203`; branch `proposal/dev-b00105-failed-recovery-20261203`, based on the exact baseline above. No commit, push, PR, merge or deployment is implied by this checkpoint.

Implemented source: the exact B005 admission/read API; Owner failure checkpoint and functional acceptance; separately fenced failed preflight/claim/result; bounded native evidence and original failure lineage; a separate DELL consumer with a fixed same-source command; immutable local probe with real exit75/exit0 and cached completion; generated contract/client/Zod; disposable tests and CI entries. Existing B004 helper, consumer, UI, evidence and NGINX source are not changed.

Focused verification already completed:

- New helper/consumer/probe: **14/14 PASS**. The probe test executes real child processes only against a temporary directory; exit75 then exit0 are observed, failure bytes remain unchanged, concurrent recovery performs one completion effect, and later invocation is cached.
- Existing B004/PARTIAL/auth/acceptance focused regressions: **70/70 PASS**.
- Official OpenAPI codegen, library typecheck, API typecheck and API build: **PASS**.

- New B005 disposable HTTP + PostgreSQL 16: **11/11 check groups PASS**. Default-disabled admission, exact Owner/tenant/credential boundaries, official failure receipt, stale-review rejection, concurrent checkpoint and claim, callback/fence/lineage rejection, exact result replay after lease expiry, independent ACK, functional acceptance, and preservation of all eleven other fixture jobs are verified.
- Existing B004 disposable HTTP + PostgreSQL 16 regression: **10/10 check groups PASS**. B004 behavior remains intact.
- `git diff --check`: **PASS**.

Commands run from this worktree:

```bash
pnpm --filter @workspace/api-spec run codegen
node --test artifacts/api-server/tests/b00105-failed-recovery.test.mjs scripts/dev/b00105-controlled-recovery-probe.test.mjs scripts/dev/batch-failed-recovery-consumer.test.mjs
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/api-server run build
node scripts/dev/test-b00105-failed-recovery-http-postgres16.mjs
node scripts/dev/test-b00104-functional-http-postgres16.mjs
node --test artifacts/api-server/tests/b00104-worker-evidence.test.mjs scripts/dev/batch-partial-recovery-consumer.test.mjs artifacts/api-server/tests/dev-batch-recovery-auth.test.mjs artifacts/api-server/tests/dev-batch-partial-recovery-claim.test.mjs artifacts/api-server/tests/dev-batch-recovery-preflight.test.mjs artifacts/api-server/tests/verified-autonomous-batch-accept.test.mjs artifacts/api-server/tests/verified-autonomous-batch-accept-route.test.mjs
git diff --check
```

The first B005 HTTP fixture run exposed a test-harness-only parser assumption: the expected out-of-scope 404 is HTML from Express. The harness now permits that 404 without changing route behavior; the full rerun passed. No unresolved test failures remain in the checks listed above. Full CI and independent source review are still outstanding.

Both disposable fixtures cleaned up their temporary API processes and database containers. All fixture data and credentials were synthetic, with `liveBatchTouched=false`, `realOpenClawExecuted=false`. The proposed admission was enabled only in an isolated child process for testing; no runtime admission was granted. Neither native fixtures nor generated UUIDs are live OpenClaw evidence.

Remaining activation work is deliberately outstanding:

1. Independent source review and a clean committed/CI-tested proposal.
2. A legitimate B005 Owner UI for exact bridge linking/review, official failure-receipt review, explicit failure checkpoint submission and functional acceptance; no alternate browser-auth transport.
3. A concrete approved source snapshot/manifest and normal DELL execution plan. First invocation must run once under a normal lease, save actual failure/native evidence, and publish the official failure event through the orchestrator's existing producer authority.
4. Explicit Owner approval of this proposed controlled scenario and the narrow **FAILED** claim/report extension, recorded as a real admission reference. PARTIAL approval alone remains insufficient.
5. A fresh reviewed vhost/snippet boot admission for B005's exact public routes. Existing RLS/application privileges need read-only verification; any missing permission requires its own concrete review and must not be changed by this proposal.
6. Actual normal failure, checkpoint, natural lease expiry, separately fenced recovery, independent receiver verification and Owner functional acceptance.

No live PASS, complete B005 user flow, Windows execution, RLS catalog validation, or runtime activation is claimed.
