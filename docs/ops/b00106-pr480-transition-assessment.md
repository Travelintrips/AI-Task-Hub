# CST-DEV B001-06: PR479 → PR480 historical confirmation assessment (HOLD)

This is an offline, source-only review candidate. It targets the already merged
PR480 exact SHA, not the head/merge of this assessment PR. Do not merge it merely
to deploy PR480; doing so changes the develop SHA and creates another transition.

## Purpose and boundary

The current container, root plan and exclusion receipt were observed on PR479.
The planner correctly rejects a transition to PR480 without independently
provisioned, exact-version evidence. A recorded OTP confirmation is not a new
grant. PR480 preserves candidate/review/exclusion/manifest binding; the live
writer rechecks that binding under locks. No transfer, reissue, replay, or
retargeting of consent is implemented here.

The assessment reconstructs the original replacement manifest with the exact
PR479 review/exclusion and reuses the existing three-row OTP chronology and
binding validator. It independently reconstructs a proposed PR480 manifest
from the same archive and verifies the fixed reservation identity, same archive,
parent, predecessor, scope, and unchanged runtime config apart from release ID
and source commit. It requires complete zero collision/session counts, an
independent new exclusion observation with the original one-hour freshness
bound, exact candidate/merge, DEV, independent review shape and CI success.
An existing reservation is not absence and must be reconciled independently
through the existing readback, never repeated.

The inputs are **structural projections**, not proof of authentication. Even a
successful result is source-only, grants nothing, and remains HOLD. In
particular it cannot be used by the runtime admission WeakMaps, writer,
execution, worker, receiver, ACK, or deployment planner. It neither creates
nor writes a plan/receipt, ledger, config, service, or database. No CLI that
accepts operator-authored authorization documents is provided.

## Reviewer procedure

1. Independently validate the actual evidence under existing dedicated root
   custody, official GitHub review adapter, TLS read-only principal and source
   policy. Reconstruct prior review and prior protected exclusion exactly;
   never replace old ledger digests with PR480 values.
2. Independently collect new DELL and operational preflight evidence for the
   exact PR480 candidate/merge. Keep original evidence immutable. Check fresh
   observer and no worker/receiver grants; do not open new privileges.
3. Evaluate the structural compatibility helper only in an isolated reviewer
   context with authenticated evidence projections. If any projection is
   absent, ambiguous, revoked, stale, or doesn't match, remain HOLD. Do not
   manufacture plan, exclusion or authorization evidence from fixtures.
4. A separate independently reviewed decision is still required for how a
   verified historical confirmation could authorize **only** a BLOCKED
   reservation in the new version. The current writer rejects differing
   manifest bindings; do not bypass that check. Any future change must bind
   both old and new manifests explicitly under the existing atomic fence and
   must keep claim, execution, receiver and FINAL ACK inaccessible. There is
   no approval for a live write, service change, OTP or deployment here.

This tooling deliberately does not claim that the real prior confirmation is
compatible: actual old review, receipt, and ledger rows have not been read
together under the required independent authenticated transaction.

## Local proof

Run, on a clean checkout with Node 24:

```sh
NODE_ENV=test APP_ENV=development node --test scripts/dev/b00106-pr480-transition-assessment.test.mjs
```

Fixtures are synthetic and only validate structural compatibility and fail-closed
negative cases. No live connection or output of OTP/session/credential data.
