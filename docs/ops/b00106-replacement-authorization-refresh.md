# B001-06 CST-DEV replacement authorization refresh — source-only review

Master #483 JOB-05. Base AI Task `6bce9d22e710561a4807123032eda2c7c16172fc`. CST Global Development SOP 1.1.0, Core AI Foundation SOP blob `49f35f9f6e5efc1dd7de6c808620155b325d828b`; Core current reviewed DEV `5d6ed39a4e7fc531c74f12d6d36b56dbc82b5453`. Critical security/authorization: distinct human exact-head review required. AGENTS references absent docs/ai-kernel-v2.md; no architecture change assumed.

## Actual audit checkpoint (21 December 2026 WIB)

- Batch 001: B001-01–05 PASS, completed callback and result verified; 06 PENDING (parent BLOCKED, 13 events); 07–12 PENDING with no bridge. Archive `279452c5-0ba9-4ddc-8666-b4bd6aa58819` already FAILED with three events, including actual administrative reconciliation; no native ACK. Fixed replacement `6e65c1b6-1881-4d1d-9804-ad9a188bfe0a` absent. Do not repeat historical reconciliation, Native A, or prior PASS jobs.
- Exactly one confirmed replacement OTP, candidate #479 `52390b9007385ae152372f51cb05b5a50bec763b`, confirmed 19 Dec 07:39:20.654 UTC. Historical manifest digest `1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a`. Exact confirmation row canonical evidence digest `ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db`; read-only administrative read, not independent runtime evidence. Prior row must remain immutable. Existing plan now binds a different candidate; old OTP is not interchangeable. No new OTP, no rebind, no role renewal. Observer expired with zero sessions. Global worker OFF, B001-06 HOLD, PROD container IDs unchanged.

## New source-only proof gate

Owner approved preparation of a separately reviewed one-time CST-DEV authorization refresh, using exact JSON GitHub Owner review like JOB-08. This does **not** authorize bypassing the original OTP checks or live execution. New isolated domain binds historical confirmation digest, original manifest/candidate, parent/archive/replacement, new exact reviewed candidate and merge, new manifest, current exclusion and history/acceptance digests, deadline. Requires canonical Owner account, distinct PR author, open nonmerged consent PR, base SHA matching reviewed merge, exact head and fresh APPROVED review body, no outstanding objections, deadline <=30 minutes and approval <=10 minutes old. Uses the existing narrow GitHub App read only; default OFF, no route, no new DB connector, no issuance, writer or lifecycle mount. Pure inspector cannot authenticate caller inputs. Even direct GitHub result explicitly grants no reservation, claim, execution or ACK.

## Follow-up required before any live reservation

1. Fresh independent read-only ledger from existing TLS/RLS approval reader; compare immutable three original OTP rows and pinned historical confirmation digest. Independently check current exact archive and parent fence, predecessor and absent replacement, and fresh actual managed exclusion/custody; no new observation fabricated from old receipts.
2. Verify current candidate and merged CI independently (existing review adapter), bind exact new manifest. Separate Owner GitHub review is consent only, never a source PR merge approval or Core admission.
3. Review a durable append-only, one-shot consumption contract atomically bound to exact replacement reservation and authenticated distinct read/write principals. A single source-only proof is not consumable by current OTP writer; existing WeakMap, OTP/lease/fencing, original history and native/receiver checks are deliberately untouched. If new schema or route is necessary, obtain explicit approval for that exact change, backup, isolated PG17 validation and review. Do not put the GitHub consent digest into the old OTP columns, alter previous confirmation, or grant writer/claim on a fixture. Reconcile uncertain commit via independent readback, never retry INSERT.
4. Only after all independently reviewed gates and separate explicit activation may the existing B001-06 lifecycle execute the approved remaining operations once, with current custody, actual source result, separately authenticated final ACK and Owner acceptance. JOB-08's tested fenced recovery pattern is evidence for design, not B001-06 authority or ACK.
5. B001-07–12 remain pending until their actual authorized predecessor gates and original-scope results pass. No global worker, model fallback, PROD, generic dispatch or broadened access.

## Verification

Only new focused structural review tests; historical tests/effects not repeated manually. CI mandatory on exact head. No live source/deployment, OTP ledger, role, secret, database or service mutation, no HOLD change.


## Application release binding and one-shot activation

The refresh consent statement carries two distinct SHA bindings:

- `deployedSha` is the exact AI Task DEV application merge SHA. The consent PR base must be `develop` at this SHA, and the deployed image must contain the same SHA in `artifacts/api-server/dist/build-sha`.
- `mergeSha` and `candidateSha` remain bound to the existing B001-06 operational checkpoint and its PR #484 authority. They must not be replaced with the application release SHA.

A root-only independent-HOLD release may carry one `b00106RefreshActivation` object containing the consent PR number, exact reviewed head, and complete JSON statement. The Hostinger planner verifies the fresh Owner APPROVED JSON review before building and again before cutover. Only this one-time activation may enable the B001-06 replacement lifecycle and its bounded execution/receiver routes. The legacy successor OTP HTTP route remains OFF; the consent is the fresh GitHub review, not a new OTP. Global dispatcher, DEV safe workers, production workers, and PROD changes remain OFF.

The fresh GitHub review is required at reservation time. Once the reservation event and append-only consumption ledger have committed atomically and independent readback succeeds, subsequent lifecycle stages rely on that immutable persisted proof; they do not require the ten-minute GitHub review freshness window to remain open. The database deadline and one-time limits remain enforced by the ledger and lifecycle gates.
