# CST-DEV B001-06 — post-native BLOCKED recovery generation (Issue #299)

**Do not confuse this with no-effect recovery. The original native agent was invoked once** and reported `BLOCKED / EXIT_CODE_OBSERVATION_MISMATCH`, while the QA artifact independently recorded an expected parser exit 65. The original native instruction, raw output, receipt, journal and protected `NO_GO` record remain immutable. No source in this PR may reinterpret or rewrite the original report as `FAILED`.

## Existing facts

- Bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`, batch `cca69bba-0582-474b-aec8-1c478afbf09e`, job `B001-06` on CST-DEV.
- Exactly eight historical database events: original creation/claim; first custodian+Owner+reclaim; retry1 custodian+Owner+claim. Third lease expired `2026-12-03T15:54:57.237Z`. No legitimate `WORKER_FAILED`, `RESULT_RECORDED`, `CALLBACK_ACK`, callback or result verified.
- One actual OpenClaw native initial run ID `3974e24f-803f-44d5-8f92-94632e1ed161` returned a structured model report `BLOCKED`; QA file `attempt1.json` contains real exit 65 and `JSON_PARSE_ERROR`. Evidence is sealed in `/etc/ai-task/b00106-reclaimed-retry1-978fd789-c82f-487a-8a6c-ba5039f0bf5c/native-initial-blocked-readback.json` (0600).
- PRs #300/#301 implement source-only exit-code and actual file-byte verification, **not** a live recovery authorization.

## New source-level authorization contract

This new source intentionally has **two separate default-OFF flags**, unrelated to historical no-effect approvals:

- `AI_TASK_DEV_B00106_POSTNATIVE_ENABLED=true` — enables read-only status plus fresh, independently authenticated custodian and Owner receipt endpoints on **CST-DEV only**, pinned to the existing B001-06 source commit and company `default`.
- `AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED=true` — a **second operational gate**, required separately before the producer can request one new fenced 900-second lease. Do **not enable** until a distinct new-generation worker, root custody, DELL stage and receiver are independently tested and ready. Merge/deployment alone must not activate either flag.

These flags do **not** grant a worker invocation or ACK; the routes never call OpenClaw, ACK or mark the batch PASS.

The four scoped endpoints, through the existing credentials and session mechanism:

1. Signed-in Super Admin `GET /api/autonomous-batches/<batch>/jobs/B001-06/postnative-readiness`. It returns only bounded readiness: `POSTNATIVE_DISABLED`, `WAITING_POSTNATIVE_CUSTODIAN`, `READY_POSTNATIVE_OWNER`, `POSTNATIVE_EVIDENCE_EXPIRED_OR_CHANGED`, `POSTNATIVE_OWNER_APPROVED`, `POSTNATIVE_LEASE_CLAIMED`, or `POSTNATIVE_LEASE_EXPIRED`. No claim or receipt is issued by GET.
2. Independent CST-DEV recovery token `POST /api/bridge/dev/batches/<batch>/jobs/B001-06/postnative-custodian-verify`. It requires the exact eight historical event IDs/senders and expired third fence plus the **actual native run ID**, frozen instruction, intent, raw stdout, capture, receipt, original QA input, QA artifact, first-successor journal, the current post-native predecessor journal (`dc9aae63…`) and root NO_GO SHA-256 values pinned from protected evidence. DELL observation must be newer than two minutes. A new event `B00106_POSTNATIVE_BLOCKED_VERIFIED` is recorded; it cannot claim, execute or ACK.
3. New explicit session-based Owner-only `POST /api/autonomous-batches/<batch>/jobs/B001-06/postnative-owner-approve`, after re-reading `READY_POSTNATIVE_OWNER` and within five minutes of the custodian's receipt. The UI button is distinct from the historical no-effect approvals. It stores `B00106_POSTNATIVE_OWNER_APPROVED` and does not start a worker or lease.
4. Producer token `POST /api/bridge/dev/batches/<batch>/jobs/B001-06/postnative-claim` **only** if the second claim flag is enabled, exactly ten correctly linked events exist, both new receipts are fresh (at most five minutes), and the old third lease is expired. A PostgreSQL row-locked compare-and-swap changes only the fence and the expiry for the **same** existing bridge and inserts a single `JOB_CLAIMED` event with `b006PostNativeBlockedRecovery:true`. Exactly one winner in concurrent requests; no fifth claim, resets, status promotion, worker/result/ACK or database migration.

## Required operational execution after a future authorized claim

**NOT delivered by this PR:** a new root custody generation with separate directory, source pinned to the three frozen original file SHA-256s, an independent server readback, and a new release (not the expired root release from retry1); a new DELL operation directory with distinct `initial-native-intent.json`, session and raw capture; the fixed Windows exit-code propagation tested by PR #300; genuine new model report and QA proof; producer's post-native failure recording only after fully verified result contract; later genuine solver and execution, separate independent receiver ACK, and final signed-in Owner functional acceptance.

The historical `B00106_WORKER_INSTRUCTION` and native intent cannot be replayed, relabelled, overwritten or reset. The new worker must have a **distinct generation ID and exact new fence binding**. The claim feature flag must remain OFF until that implementation is reviewed and tested.

## Safety and quality gates

- No database schema change or extra Supabase grant; existing RLS, group and Owner session rules remain intact.
- Never expose Supabase secret/service role keys or producer/receiver credentials to UI/client, DELL, or model context.
- No new cloud provider or CodeX dependency, no password reset, no PROD deployment, no background worker scheduling.
- Unit guards reject wrong job/tenant, active lease, old Owner receipt reuse, forged native file hashes, stale DELL observation, extra/missing events, missing result fence and unauthorized renew.
- Disposable PostgreSQL16 HTTP integration verifies independent custodian / Owner / producer and one atomic CAS winner; it never contacts live CST-DEV.
- All backend/frontend typecheck and build plus isolated CI must pass before any actual DEV activation. **DEV test PASS is not a live B001-06 PASS**.

The remaining work on Issue #299 is explicitly to implement the new native generation and receipt/ACK workflow, not to reactivate no-effect.
