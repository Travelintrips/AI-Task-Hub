# B001-06 replacement integration — source-only draft, NO GO

This is a continuation of #471, not a deployment or a new executor. The already
archived V4 successor and original parent must remain untouched. #469 stays HOLD.

Implemented in this slice:
* Existing issue/attempt OTP cryptography, Owner claim shape, one-shot attempt
  and five-minute ticket functions are reused with one fixed replacement action,
  distinct ticket prefix/domain, exact reviewed archive manifest, and fresh clock.
  There is no HTTP mount or live OTP endpoint.
* Existing three ledger tables, roles and TLS/transaction validation are reused
  through replacement-specific fixture adapters. These adapters refuse the
  hosted database name even if test flags are present.
* Existing fixture-only additive SQL and its new exact inverse preserve historic
  rows, indexes, grants and role membership. The inverse refuses if any
  replacement ledger row exists; it is not an instruction to delete history.
  The PG fixture tests apply -> inverse -> reapply and refusal after insertion.
* Local Node tests exercise real OTP crypto with synthetic delivery and ledger
  ports, exact three-row projection, cross-generation rejection, replay denial,
  and rejection of the ordinary postgres database even with fixture flags.
* Added a CI PostgreSQL fixture that commits replacement-only DDL in the
  disposable registry, uses real OTP HMAC and three existing TLS roles to
  issue/attempt/confirm, and independently reads the three persisted rows
  in one read-only snapshot. Archive projection, identity, review and delivery
  are synthetic. Historic ledger digest is checked unchanged.
* Added a source-only reservation binding and rollback-only atomic transaction
  candidate reusing the V4 parent fence, predecessor probe, archive SQL,
  collision probe, exact ledger rows and existing INSERT statement. It does
  not commit. CI tests rejection when the exact pinned archive is absent.
  The fixed scope, manifest, confirmation digest and replacement key are not
  substituted by the random V4 fixture child.

Still required in this same draft before READY FOR REVIEW:
* Verify the newly added real TLS ledger test in CI (local environment has no
  PostgreSQL/Docker).
* Positive atomic replacement reservation test with a valid isolated archived
  successor snapshot; current archive pins are real incident digests and cannot
  be replaced by a synthetic archive without a separately scoped fixture
  contract. The rollback-only candidate must not be treated as a live writer.
  Existing V4 producer/registry remain action/key-pinned.
* Reuse existing executor and independent root receiver with the replacement
  reservation hash, operation and callback; test the actual registry transition
  WAITING_FOR_ACK -> atomic CALLBACK_ACK + acceptance -> COMPLETED/PASS in the
  disposable database. Prove old records unchanged and replay/different identity
  rejected. Existing V4 end-to-end test is regression coverage only; not evidence
  of replacement end-to-end completion.
* Verify full CI and separately review an exact CST-DEV apply/rollback candidate
  before any future operational approval. Current SQL is fixture-only and rejects
  hosted application. Host authentication and observer renewal are not part of
  this source-only draft.

NO deployment, merge, active database change, observer renewal, role activation,
worker activation, or live ACK. B001-06 remains PENDING until real independent ACK.

## Third source-only slice: fixed replacement end-to-end fixture

The prior 57-test source slice passed both DEV Verify jobs, including the real
TLS ledger test. This slice prepares a third PG17 harness invocation
`--replacement-ack` using the actual archival-only fixture with the archived
ID fixed and the replacement ID fixed. The fixture projection deliberately
uses synthetic incident custody fields, but binds the actual archived row and
history digests, actual parent/predecessor hashes, and fresh committed OTP.
The original exact incident validator is unchanged and must reject this
synthetic archive. The normal candidate still rolls back; only the explicit
disposable E2E mode can commit a fixture reservation.

The existing lifecycle, claim, QA operations and independent fixture receiver
are reused, with an explicit replacement-only fixture binding (no live
mount). The test requires one concurrent reservation, rollback on failed
reservation INSERT, rejection of V4/invalid confirmation, QA exit 65 then 0,
a separate observer readback, rejection of an altered receiver result,
rollback of ACK when acceptance fails, one atomic ACK and PASS, and unchanged
archive/parent/old ledger and B001-07 PENDING. Synthetic worker envelopes,
Owner review and mail remain fixtures. The existing production root receiver
is not activated or proven authenticated by this test.

Important scope finding: reviewed #468 observer event policies permit the
replacement reservation collision event, but not all subsequent replacement
job events. The new isolated test first verifies #468's exact fingerprint,
then extends ONLY the two event read policies to the fixed replacement job,
with exact key and external ID. The resulting catalog is checked by the
disposable-only observer path and is NOT accepted as live authority. An exact
reviewed CST-DEV policy apply/rollback candidate and separately authenticated
host proof remain required before any future actual execution and ACK.

Local Node: 58/58 PASS, syntax checks passed. The harness mode is prepared but
not automatically invoked by DEV Verify: workflow update was blocked by a
credential safety check on existing workflow contents. E2E remains unverified. No merge,
deployment, hosted database change, observer renewal or worker activation.

## Workflow credential correction (authorized separately)

The Issue1968 disposable service's literal password and static connection
URI have been removed from DEV Verify. A local PostgreSQL 17 container now
uses a per-run cryptographically random password, binds only loopback port
5432 (the existing schema test's fixed guard), masks the password and URI,
and is destroyed by an always-run cleanup. The ephemeral connection URI is
available only to the scratch GitHub Actions job. No repository secret, hosted
database credential, or active database is used. The existing tests keep their
connection environment variable and the new PG17 replacement ACK harness is
added to the existing isolated verification job. Latest E2E result remains
pending until that job completes.

## ACK observer scope candidate (source review only)

The credential-corrected DEV Verify run 50247126605 completed successfully:
both jobs passed, including disposable PostgreSQL 17 replacement OTP through
atomic ACK, Issue1968 schema verification, and cleanup. This is not live proof.

The separately authorized pair under `scripts/dev/` is
`b00106-replacement-ack-scope-cstdev-review-apply.sql` and
`b00106-replacement-ack-scope-cstdev-review-rollback.sql`.
They are not migrations or deployment hooks. The only catalog mutations are
the USING predicates of `b00106_successor_events_guard` (restrictive) and
`b00106_successor_events_read` (permissive) on `ai_task_bridge.job_events`.
The #468 collision and historical scope is preserved. The additional read
requires the fixed replacement UUID, OPENCLAW source, exact idempotency key,
and exact external ID. All other policy fields and policies must remain intact.
The apply pins the reviewed #468 fingerprint; rollback proves the exact
candidate catalog by recompiling its static predicates in a transaction and
then restores the pinned #468 fingerprint. Any mismatch rolls back the whole
transaction. No grants, role renewal, or row writes are included.

Live use would require separately authorized, independently authenticated
CST-DEV project selection, PostgreSQL 17, exact migration lineage, expired
disconnected observer, unchanged historical incident, and no replacement
reservation/session/event; neither a caller-set GUC nor a fingerprint
authenticates the project. Both scripts acquire NOWAIT access-exclusive
locks on the six observer relations, abort on contention, and are intended
ONLY before reservation, not as a post-execution rollback or history deletion.
The disposable fixture exercises the exact candidate files, lock contention,
drift rejection, rollback/reapply and the end-to-end replacement readback.
No live lifecycle observer fingerprint is enrolled by these scripts or tests.
New CI is required for this revision; no merge, deployment, active database
change, observer renewal, or worker activation is authorized.

## Minimal replacement ledger review candidate

The existing fixture SQL is reused as an atomic review-only pair:
`scripts/dev/b00106-replacement-otp-ledger-cstdev-review-apply.sql` and
`scripts/dev/b00106-replacement-otp-ledger-cstdev-review-rollback.sql`.
Only the three action CHECK constraints and the six existing SELECT/INSERT
policy predicates change. The distinct roles, old action scopes, index,
foreign key, trigger and row history are retained; unchanged state and the
exact inverse predicates are verified inside the same statement. The candidate
refuses any replacement ledger history (including rollback), uses NOWAIT
locks, requires the exact authenticated project and incident lineage for live
use, and is not a migration or runtime activation. The existing disposable
OTP/E2E test uses these candidate files, including replay and inverse checks.
The actual OTP, reservation and receiver remain disabled on hosted runtime;
the candidate is not authority to issue or consume an OTP, or reserve/execute.
No merge, deployment or live application authorized. New CI required.

## Operational read path: first real host admission prerequisite

The preflight entrypoint reuses the existing root-protected activation plan
loader and authenticated direct observer connector. It is explicitly gated,
fixed to the replacement operation, rejects fixture contexts and stale/old
plan bindings, and checks the reviewed ACK catalog fingerprint produced by
the PG17 isolated apply candidate. The historical #468 admission remains
separate and cannot silently self-enroll the newer scope. The same independent
read-only transaction verifies the parent fence, archived operation, exact
predecessor and zero replacement collisions/sessions, with fresh database
clock. Invoke the existing archive-reader CLI with `--operational-preflight`
only from an authorized, correctly configured CST-DEV root host; it prints
only PASS/NO_GO, no record payloads. No root plan or evidence is created.

This is the first real admission prerequisite, not an execution enablement.
The existing root loader verifies managed legacy exclusion; it does not by
itself authenticate the later archived successor's execution exclusion.
Fresh actual host custody and independently verified exclusion of that
operation are still required before permitting an operational OTP, reservation
or lifecycle. The hosted write/OTP/ACK paths remain disabled for replacement.
No merge, deployment, active database change, role renewal or worker activation.

## Follow-up operational admission: bind reviewed replacement custody to OTP manifest (NO GO)

The previous operational preflight had verified the original managed legacy
exclusion, not the later archived V4 successor. It now reuses the same fixed
root-owned activation directory and protected-file loader to require
`replacement-exclusion.json`, with canonical bytes and root-only permissions.
This is a separately collected **administrative observation**, not a new signer
or an automatic receipt generator. It must be bound to the exact archived
successor and new fixed replacement, reviewed candidate/merge, runtime config,
legacy exclusion receipt and the three archived DB digests observed in the
independent read-only transaction. It must record fresh observation (maximum
one hour, future tolerance five seconds), zero managed old execution processes,
services and scheduled execution tasks, revoked old admission, protected
archive ACL verification and independent administrator readback. A read-only
audit task is not an execution task. Absence of a matching process or a chat
transcript alone does not establish revocation/custody; do not manufacture this
file from assertions or test examples. It proves only managed exclusion, not
arbitrary OS execution security.

The same preflight reuses the existing GitHub read-only review adapter and
existing successor review settings. Exact PR head and merge must match the
root plan; independently approved merged DEV PR and both exact CI checks are
required, with a fresh authenticated review at use. The existing generation
proposal now binds the verified review digest and the new exclusion receipt
digest to the exact archive, parent and predecessor. Only the proposal digest
is returned; the CLI prints only PASS/NO_GO, never root receipt bytes or DB
record payloads. The proposal remains explicitly NO_GO and has no OTP,
reservation, claim, execution or ACK authority.

## Operational source composition (default off)

This candidate uses the existing Owner OTP HTTP route, delivery provider,
ledger writer and independent reader; it does not create a second OTP
service. The server chooses the fixed replacement action; a replacement
ticket cannot be confirmed as V4. After confirmation the authenticated
consent readback binds the issue, attempt and confirmation records to the
exact replacement manifest, independently reviewed source and current root
checkpoint. Replacement is one-shot: an uncertain or consumed attempt must
not be blindly retried.

The existing successor reservation writer verifies fresh consent and archive
fences inside a bounded serializable transaction. The root observer must
read the exact persisted reservation and event history independently; local
insert success cannot grant claim authority. Existing root checkpoint and
receiver services use generation-specific coordinator and receiver journal
directories. Existing lifecycle and final acceptance transactions require the
authentic replacement checkpoint, exact registry readback and independent
native evidence. The final ACK/acceptance transaction remains the only path
to logical PASS. Generic bridge intake denies the reserved replacement
namespace.

The new B00106_REPLACEMENT_RUNTIME_ENABLED flag defaults off and is in
addition to the existing reviewed runtime controls. OTP/reservation requires
execution and receiver execution explicitly disabled. Actual execution
and ACK remain separately gated. The distinct root-protected exclusion
receipt, plan and journals must be independently provisioned; no test or
source command produces operational custody evidence. The exact ledger DDL,
RLS permissions, authenticated observer, review, runtime configuration and
operator custody must be verified before operational use. No deployment,
database mutation, observer renewal, worker activation, or receipt creation
is performed by this PR. The fixture remains isolated; fixture results,
a successful build or an HTTP response are not actual ACK evidence.
