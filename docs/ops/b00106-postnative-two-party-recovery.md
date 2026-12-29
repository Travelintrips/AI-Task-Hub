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


## 4 December 2026 — expired post-native Owner approval and one bounded renewal

**Verified operational event sequence, CST-DEV (not PROD):**

- 05:37:10 UTC — independent DEV recovery custodian receipt event 9, ID
  `77657f95-36c0-4d3e-88bf-6a7d87241f46`, tied to the frozen DELL/VPS
  manifest SHA-256 `68bf571f9eacdfb97d1e63aaa93f40b490610f8d2b2e2d5ea57b3851a48b9432`.
- 05:41:48 UTC — actual signed-in Owner receipt event 10, ID
  `e76253f9-da2a-4379-afed-9284a50a7e0c`, referring to event 9.
- At 05:43 UTC, read-only execution of the **actual source guard**
  `postnativeClaimIntent` against these real rows refused the claim:
  `B00106_POSTNATIVE_NEW_TWO_PARTY_APPROVAL_REQUIRED`. The original
  custodian evidence exceeded the five-minute freshness window. This is
  correct security behavior. The existing Owner UI erroneously still reported
  `POSTNATIVE_OWNER_APPROVED`, because its readiness path did not inspect
  the claim's freshness requirement.
- Database remained **10 original events, 3 claims, 0 result, 0 ACK**, with the
  separate post-native claim flag disabled. These receipts are preserved
  unmodified; **do not rewrite received_at or reuse their approval**.

**Bounded source-only recovery amendment (PR #314):**

1. For exactly ten original events, the readiness endpoint distinguishes
   `POSTNATIVE_APPROVAL_EXPIRED` from actually claim-ready Owner approval.
2. A fresh read from the DELL native evidence source must be verified
   independently again. Only the scoped recovery custodian principal can call
   `POST /api/bridge/dev/batches/<batch>/jobs/B001-06/postnative-refresh-custodian-verify`.
   This accepts a **new** observation within two minutes; binds to
   event-9 custodian, event-10 Owner, unchanged third lease/fence and
   the pinned native/QA hashes, and records exactly one event 11
   `B00106_POSTNATIVE_CUSTODIAN_REFRESHED`. Never grant a claim, worker or ACK.
3. When that new event is recent, readiness becomes
   `READY_POSTNATIVE_OWNER_REAPPROVAL`. Only a real signed-in Owner/Super
   Admin can click the **separate** button and call
   `POST /api/autonomous-batches/<batch>/jobs/B001-06/postnative-owner-reapprove`.
   It re-reads the latest custodian proof, then records exactly one event 12
   `B00106_POSTNATIVE_OWNER_REAPPROVED`. No Owner credentials are sent to
   the custodian and no Owner approval is inferred from event 10.
4. The existing producer endpoint can consider **one** new fenced 900-second
   claim only when both refreshed receipts are under five minutes old and
   the distinct default-off `AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED`
   operational flag has been independently authorized and enabled. If
   permitted, event 13 is the only new `JOB_CLAIMED`. Nothing dispatches
   OpenClaw or creates a worker result/ACK automatically.
5. If the single renewed custodian/Owner window expires again,
   `POSTNATIVE_RENEWAL_EXHAUSTED` is displayed. Additional refreshes
   and a fifth claim are **fail-closed**. They require manual security
   reconciliation and a *separately reviewed new contract*, not looping or
   repurposing old event IDs.

The shared historical event readback bound is 14 rows so it can detect
an invalid 14th event after the permitted 13-row history. This proposal
does not disable any RLS policy, add a database login, modify passwords,
create any actual post-native receipt or change PROD. **Source tests and
CI passing do not authorize deployment or claim4.**


## 4 December 2026 — downstream 13-event compatibility gate

After one approved **post-native** renewal, the precise event lineage is:

- Events 1–8: original three fenced claims and the two earlier no-effect
  custodian/Owner approval pairs; original native report remains BLOCKED
- Event 9: `B00106_POSTNATIVE_BLOCKED_VERIFIED` (original post-native custodian)
- Event 10: `B00106_POSTNATIVE_OWNER_APPROVED` (original Owner)
- Event 11: `B00106_POSTNATIVE_CUSTODIAN_REFRESHED` (NEW custodian)
- Event 12: `B00106_POSTNATIVE_OWNER_REAPPROVED` (NEW Owner)
- Event 13: **exactly one** new `JOB_CLAIMED`, if a separately approved
  producer/lease gate allows it

The old generation path continues to recognize exactly **11** events
(8 historical + original custodian + original Owner + claim). The newer
generation path recognizes exactly **13** with a strictly validated
11th/12th receipt pair and the 13th claim. All other counts—including
12 and 14—are rejected, rather than silently truncating the database
event readback.

The independent, direct-TLS, scoped PostgreSQL reader now reads up to
**14 rows** to detect an extra event. Before it can return the readback,
it checks the exact previous custodian and Owner IDs, renewed event
kind/sender/event IDs, frozen source/QA hashes, third claim fence, new
device observation freshness (120 seconds), both renewed Owner lineage
and lease-claim timestamps (300 seconds), and the fourth claim's exact
custodian/Owner IDs and sealed protected readback hash. The returned
`historicalEventCount`, `custodianReceiptId`, `ownerReceiptId`, and
`claimReceiptId` refer to the actual final generation, not the old
approvals.

Both the token-free DELL handoff and independent server preflight accept
only **11 or 13** verified events, while rejecting mismatched receipts,
root release hash, claim fence, unknown or forged status and any
result/ACK promotion. **Server preflight always returns NO_GO.**

This fixes a source-only incompatibility that would otherwise waste a
one-time, 900-second lease: the downstream reader originally required
exactly 11 rows and would reject the 13-row renewed approval path.
The new code is deliberately not proof that the live reader has a LOGIN
or a direct TLS/RLS identity. It creates no Supabase credential, does not
change a permission, enable the claim flag, dispatch OpenClaw, touch PROD,
or make an Owner approval. A live claim must not be issued before the
actual independent reader login, new root release, source and DELL
handoff, worker, and independent ACK path are ready.
