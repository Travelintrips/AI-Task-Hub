# CST-DEV B001-06 — manual reconciliation after the one-shot renewal expired

**Review proposal, not an execution authorization.** Scope only project `xssrfshdrtdfupgqwfdw`, Batch 001 B001-06, bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`. Do not change PROD, the original native capture, credentials, or the existing source pins.

## Verified production-like DEV facts — 5 December 2026

- The DEV post-native claim runtime flag was enabled separately; root preclaim over direct TLS/RLS and the frozen source passed. CI on commit `b8340a30b59b7ca7d2058ce7348232cf8cb8b06e` passed 150/150.
- Fresh independent custodian event 11: `B00106_POSTNATIVE_CUSTODIAN_REFRESHED`, received `2026-12-05T08:05:39.949305Z`, receipt `eaceb1a0-d5ea-47bb-bba7-46aa17d8abaa`.
- Explicit signed-in Owner event 12: `B00106_POSTNATIVE_OWNER_REAPPROVED`, received `2026-12-05T08:06:48.925543Z`, receipt `528594af-ede6-471a-bb08-f3f31221d1e2`.
- The official independently authenticated root reader returned `B00106_POSTNATIVE_APPROVAL_READER_INSUFFICIENT_RENEWAL_WINDOW_REMAINING` before any producer claim. Its **120-second** budget from custodian/Owner is stricter than the server's general 300-second freshness bound, deliberately preserving at least three minutes for the downstream chain.
- Independent read-only database check at `2026-12-05T08:08:05.593852Z` showed **12 events, three historical `JOB_CLAIMED`, no fourth claim, zero result/ACK**. The root claim-custody, approved release, and generation directories remained empty.
- Both receipts are authentic historical evidence, not transferable current authority. The one-shot event IDs must not be reused, retimestamped, deleted, or replayed.

## Engineering decision: closed until explicitly versioned v2 approval

The current endpoint intentionally supports exactly one renewed custodian and Owner pair. It cannot safely send a fourth claim with an expired pair. The proper engineering task is a **separately approved v2 recovery contract** that preserves all 12 events and, if later authorized, permits exactly one *new* pair and the first post-native fourth claim. Do not extend the currently expired 120-second limit or infer fresh consent from the old Owner's login.

### Required v2 implementation and proof gates

1. **Independent forensic reconciliation.** Confirm directly under the narrow CST-DEV TLS/RLS reader that there are exactly 12 events, three historical claims, no callback/result/ACK, third lease expired, and that the new receipts (11 and 12) match the frozen original instruction/native/run/evidence hashes and unique previous Owner/custodian IDs. Obtain a separately verified DELL/OS readback of the seven original files, unchanged. Reject any deviation or an ambiguous/outstanding producer intent.
2. **Review distinct scope and idempotency.** Introduce a new v2 authorization scope with separate `event_id` prefixes and a durable one-shot intent. Do **not** re-use `B00106_POSTNATIVE_CUSTODIAN_REFRESHED` or `B00106_POSTNATIVE_OWNER_REAPPROVED` as the new events. Reject old and new scopes mixed together, duplicate deliveries, and any fourth/fifth claim attempt lacking exact historical lineage.
3. **Preserve event ordering.** The only permissible next state *after independent approval and reviewed source* is event 13 = new independent v2 custodian, event 14 = new authenticated Owner/Super Admin v2 reapproval, and event 15 = the **first fourth** `JOB_CLAIMED` if a separately fenced, one-shot producer POST succeeds. Any extra event or second fourth claim must fail closed. The historic event count remains 12 until the new flow is explicitly approved.
4. **Coordinate readiness, not a race.** Before creating event 13, verify the live DEV-only claim flag, origin routing, same pinned image/source, root encrypted systemd mounts, direct reader, separate DELL generation, worker executable and receiver/ACK path. Request Owner action in the same coordinated window; the root reader must validate a **fresh 120-second budget** and create the durable producer intent only after both new approvals are validated. Never silently increase the historical expiry budget.
5. **Extend all downstream schema/event readers together.** The current `b00106-postnative-approval-reader.mjs` requires exactly 12 events; `postnativeClaimIntent` accepts 10/12; the `postnative-generation-contract.mjs` and independent DB reader only admit 11/13. These and their tests, root release binder, server preflight, DELL worker/receiver evidence checks, Owner UI, and one-shot journal must all be migrated to recognize the *new 15-event generation* **only after** a reviewed v2 policy. They must continue to reject 12-event stale claims and preserve original 11/13 compatibility.
6. **Independent approval and release gates.** Codex and an independent security/custodian review, complete DEV CI and disposable PostgreSQL/Windows tests, distinct new Owner consent (never assistant-inferred), then one exact fenced lease and one native worker invocation. Result, receiver ACK, and final Owner functional acceptance remain separate steps with independently authenticated proofs.

### Explicitly forbidden shortcuts

- Changing `received_at`, raising the 120-second threshold, deleting/reordering events, converting an old `BLOCKED` run to `FAILED`, resetting journals, using a generic `recovery-claim` endpoint, or obtaining a new lease through direct SQL.
- Automatically submitting a new custodian receipt or Owner approval; reusing a previously signed-in session as a new consent.
- Letting the current DEV-only claim flag substitute for approval, starting the worker before valid root release, issuing an ACK from a fixture, or touching PROD.
- Exposing producer, receiver, service role, or Supabase credentials in UI, source control, logs, or model output.

## Current release decision

`NO_GO_MANUAL_RECONCILIATION_REQUIRED` — the previous Owner approval is **recorded and valid as history**, but **expired as authority** for a new claim. B001-06 remains PENDING. This document creates no new event, lease, claim, worker result, or ACK.

Related evidence: [Issue #299](https://github.com/Travelintrips/AI-Task-Hub/issues/299), merged [PR #345](https://github.com/Travelintrips/AI-Task-Hub/pull/345).
