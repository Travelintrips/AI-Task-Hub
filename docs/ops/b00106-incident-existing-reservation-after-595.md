# B001-06 DEV incident decision for the existing reservation

## Decision requested from bizportal

Approve investigation and isolated tests of a reconciliation path for the existing reservation only. Keep this PR open and unmerged. Approval grants **zero live attempts**, including under a new request ID. It does not permit a claim, lease change, handoff, worker activation, result write, ACK, deployment, database change or production access. It does not extend #595. Hold the live job until the evidence below resolves the original outcome. If it cannot be resolved, retain HOLD.

## Evidence bound to one job

- CST-DEV release #589 `da85faf950d3a108f9e32ac3c8271ad8ec9d5ee5`. Detached read-only observer #595 `4ed4df693b11a95454bd4d4e3c35c6d812e01ab9`, CI [2306](https://github.com/Travelintrips/AI-Task-Hub/actions/runs/51591665555). Its authorization expires 2026-12-24 17:00 UTC. Fresh custody remains required.
- Successor `dd5bcc43-1613-4a6d-96af-26b0cd7c6f92`, receipt `1b0c7f86-eb73-483d-8542-992b9f0f8ea8`, reservation SHA-256 `83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879`.
- #587 `fa584f7e9872d888051c17e7c73ff96ac6bf2902` is spent. Its recovery intent dated 2026-12-24 11:22:54.840 UTC has no saved claim. No handoff can be reconstructed from that intent.
- Authenticated observations on 24 Dec 2026 at 13:15:51.388, 13:18:04.791 and 13:21:51.257 UTC each returned RUNNING, two visible events, no result, no verification, zero remaining attempts and UNDETERMINED. These counts do not prove non-commit or absence of an external effect. #595 does not verify terminal receipts or the full event chain.

| Immutable journal | SHA-256 |
| --- | --- |
| state.json | f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836 |
| native-continuation-transport.json | 7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17 |
| native-continuation-transport-recovery.json | 996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0 |

## Why a new journal is unsafe

In [the coordinator](../../scripts/dev/b00106-generation3-continuation-coordinator.mjs), missing intent can trigger a POST after a two-event read. Changing the file name or approval ID could therefore repeat #587. Preserve both intents, state, OTP ledger, and consumed reservation. Never delete or edit a journal to enter a first-attempt branch. Never retry continue-native-noeffect. The [lifecycle](../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs) binds the disposition and replacement claim to the original claim ID and checks the old lease under lock. The journal records intent before the request. A timeout can lose the response.

## Proposed reconciliation and duplicate prevention

1. In one authenticated, read-only snapshot verify identity, consumed receipt, reservation, old claim, lease fence, all ordered event IDs and hashes, disposition, any replacement claim, result, callback and acceptance. Establish that the observer can see the complete relevant history. Independently reconcile native evidence, pending delivery and any in-flight request. Keep credentials and raw tokens out of logs. No evidence may be fabricated from event counts.
2. If already complete, verify only. If a committed continuation exists, require the original durable claim, matching live lease, exact handoff and disposition evidence before considering any subsequent stage. Missing claim token, stale lease or competing activity forces HOLD. Never mint a substitute token or redispatch to recover a missing response.
3. If non-commit and no external effect are positively established and late delivery is fenced, return evidence for a separate Owner decision. A future design must serialize contenders on the existing job, recheck all proofs under lock, enforce one unique disposition and claim per original claim across all paths, and atomically couple the disposition, conditional lease transition and claim. Require a zero-write loser on conflict and read-only reconciliation after any uncertain outcome. New reservation, reset, alternate transport or replay of #587 remain prohibited. If no safe distinct transition exists, stop.
4. On partial, inconsistent, stale or unavailable evidence, fail closed. No direct status change or synthetic ACK. Any implementation needs independent exact-head review, isolated CI, deployment approval and fresh release-specific authority before live use.

## Acceptance and regression evidence

For [G3 continuation history](../../artifacts/api-server/src/lib/b00106-generation3-continuation-history.mjs), eight physical events mean WAITING_FOR_ACK. Terminal acceptance requires ten physical events (eight logical stages), COMPLETED, verified OpenClaw evidence and OpenAI reviewer decision on this successor, matching result and callback receipts, CALLBACK_ACK and B00106_SUCCESSOR_ACCEPTED bound to the same continuation, verified result, batch PASS, next job PENDING and independent Owner acceptance. Neither CI nor this decision is terminal proof.

Ran the existing #589 continuation coordinator and continuation history test files in a disposable network-isolated environment. 15/15 passed, including lost-response no-replay, changed evidence, duplicate events and mismatched ACK. These are fixture results. Before any new implementation, additionally test simultaneous contenders, delayed original delivery, restart after commit before response, partial visibility, and a second request using a different incident ID. Require zero additional effects in every replay scenario.
