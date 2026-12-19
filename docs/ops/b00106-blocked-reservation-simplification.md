# B001-06 CST-DEV — three-control BLOCKED reservation candidate

Owner scope: source-only draft to develop, no merge, deployment, live DB mutation,
new OTP, worker, receiver or FINAL ACK changes.

Baseline: PR #479 merge 2b031bcd59d56f5b3ad59e661fd5b336c20ad78c.
SOP: CST Global Development SOP v1.1.0, Core AI Foundation 296a332abe86e60e3e88c3d014c3909a4bfcb257.
Security-sensitive change: distinct independent human review and DEV CI required
before release. This candidate is not a release approval.

## Three primary controls

1. Exact previously confirmed Owner OTP ledger lineage. No OTP reissue, change
   to chronology, replay semantics, candidate/manifest binding, or role permissions.
2. Database integrity: the existing authenticated TLS observer reads archive,
   parent/predecessor, fence, exact scope and replacement collision domain in one
   read-only transaction. A single count pair distinguishes ABSENT from PRESENT;
   anything ambiguous fails closed. The existing writer rechecks the immutable
   archive, ledger and collisions under the atomic database fence. A persisted
   BLOCKED reservation requires independent readback; uncertain commits never
   cause a blind second INSERT.
3. DEVELOPMENT only: the existing reviewed-image, root Unix socket and scoped
   role controls remain. The new reservation-only client requires both execution
   and receiver flags false, no fixtures, and the existing reviewed DEV build.

## Historical vs current exclusion

The original root-protected exclusion receipt is still bound to immutable archive
facts, reviewed candidate, config and legacy retirement receipt. In the new
reservation-only observation it proves historical custody, not current exclusion
of execution. The elapsed 60-minute limit does not deny this inert reservation
observation. Future timestamps, changed digests, revoked conditions, unexpected
sessions, altered claims and any granted execution/ACK are rejected.

OTP issue/confirmation checkpoint, lifecycle state checkpoint and receiver/final
readback remain strict and retain the 60-minute current-exclusion check. New
reservation-only proof kind and client WeakSet are distinct and cannot be
accepted by those authorities. The existing current database freshness bound
(5 seconds) and exact manifest/review binding remain.

## Activation limitation

The current confirmed OTP is bound to an exact candidate, review and manifest.
Changing deployed HEAD or review/exclusion hashes can invalidate that binding.
This draft intentionally does not migrate, reinterpret, renew, manufacture or
discard any prior consent. No new OTP is authorized. Before deployment the
existing confirmation must be assessed under the official authorization policy;
if it does not match, remain HOLD and seek a separate reviewed migration plan.
No new endpoint has been called on the VPS. No runtime PASS is claimed.

## Verification

Node 24: focused archive reader and successor runtime test suites, including
historical vs current exclusion, absence/presence/collision, proof type isolation,
non-BLOCKED statuses and invalid environment/authority. Local tests execute in
test/development mode only. Full CI and independent human review pending.
