# B001-06 JOB-05 · CST-DEV activation after #589

## Decision requested from the independent Owner

Approve or reject the following scope for the existing incident under #483.
Keep this PR open and unmerged. Record the decision against the exact head.
Approval permits preparation of the reviewed forward transition from #589
and independent read-only verification through the existing controls.
It grants zero new transport attempts and no runtime authority. Any head
or base change requires a new review.

## Fixed evidence on 24 December 2026

- Reviewed #589 candidate `964b407d2903497d149975e794e97dbff4e0a667`.
- Deployed develop merge `da85faf950d3a108f9e32ac3c8271ad8ec9d5ee5`.
  [Candidate CI](https://github.com/Travelintrips/AI-Task-Hub/actions/runs/51576567390)
  and [merge CI](https://github.com/Travelintrips/AI-Task-Hub/actions/runs/51577774314) passed.
  Health and readiness returned 200. Admin HOLD is on. G3 and global workers are off.
- Previous release #586, consent #587 head `fa584f7e9872d888051c17e7c73ff96ac6bf2902`.
  Its one recovery attempt returned an uncertain outcome. Historical readback
  showed RUNNING with two events and no commit. Require a fresh readback.
- Successor `dd5bcc43-1613-4a6d-96af-26b0cd7c6f92`.
  Existing receipt `1b0c7f86-eb73-483d-8542-992b9f0f8ea8`.
  Reservation SHA-256 `83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879`.

| Immutable evidence | SHA-256 |
| --- | --- |
| state.json | f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836 |
| native-continuation-transport.json | 7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17 |
| native-continuation-transport-recovery.json | 996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0 |

## Conditions before live activation

1. Keep HOLD. The existing renewal validator does not bind the #589 parent
   and the planner cannot activate this dormant release. Require a separate
   reviewed source change with negative tests for stale proofs, changed
   journals, duplicate transport, wrong SHA and expired consent. Preserve
   all three journals, the consumed reservation and the original attempt limit.
2. Require independent exact-head review, candidate and merge CI, verified
   deployment and matching observer source. Require separate machine-validated
   consent on the actual deployed SHA before any live activation. No reuse of
   #587. The current observer authorization ends 2026-12-24T13:00:00Z.
   This decision grants no extension or credential, role, grant or RLS change.
3. Require fresh DELL custody with administrator observation and five
   non-administrator denials within 15 minutes. Verify both checkpoint proofs
   from one authenticated snapshot within 15 seconds. Stop on mismatch,
   unavailable evidence or drift. Never infer non-commit from a timeout.
4. Reconcile by independent readback only. If already committed, verify the
   existing result without replay. If uncommitted or uncertain, retain HOLD
   and return for a separate incident decision. No new reservation, claim,
   execution, handoff, result write or ACK is authorized by this review.

## E2E acceptance

Require authenticated terminal readback for this successor, COMPLETED with
eight events, matching result and receipt, verified Final ACK and independent
Owner acceptance. Record runtime SHA, timestamps, worker flags and unchanged
PROD identity. Keep #483 open until those checks pass. Synthetic tests and
GitHub approval alone cannot establish completion.
