# B001-06 — Replacement observer scope / source-only review

Checkpoint: 18 December 2026 (WIB). Repository: AI-Task-Hub, develop base
`65e74e573de1a9c0a91cde9ebebddc45dbe365a0` (PR #466).
CST Global Development SOP 1.1.0, Core-AI-Foundation develop
`296a332abe86e60e3e88c3d014c3909a4bfcb257`. Classification: critical DB/security.
Owner approved **source-only** candidate for the read scope and adapter. This
does not authorize applying the policy to live DEV, renewing a role, issuing
OTP, signing, reservation, claim, worker, ACK, deployment or PROD.

## Evidence and exact boundary

Administrative read-only CST-DEV inspection on 18 Dec established the archived
successor FAILED with three events, old parent BLOCKED with thirteen, zero
session rows for either, and no replacement ID/key/event. The original
observer-policy catalog had 15 policies, SHA-256
`ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4`.
This administrative observation is not an authenticated dedicated observer
receipt and must not be used to set a release flag.

The existing observer `ai_task_b00106_observer_dev` keeps the exact same
role, TLS connector, column privileges, and all original policy branches.
The disposable candidate changes exactly six existing SELECT policies
(permissive and restrictive on jobs, events, sessions):

- jobs: expose collision rows for the fixed replacement UUID, exact OPENCLAW
  idempotency key, or exact external ID, even if another field is malformed;
- events: expose a collision on the globally unique replacement reservation
  event ID;
- sessions: read only the two already-granted columns for the fixed archived
  and replacement job IDs in addition to the original parent.

No wildcard predicate, new connector, role, table, grant, writer, DDL in a
migration path, or SECURITY DEFINER function. The SQL file checks the fixture
database, fixture marker, loopback/private fixture address, fixture admin
login, and exact baseline catalog; it verifies the computed new catalog
fingerprint before commit. It is **not an executable live migration**.
If the actual PG17 deparsed catalog differs from the predicted pin, the
transaction fails closed and the candidate must be corrected and re-reviewed.
The legacy observer guard still rejects any new fingerprint.

## Adapter

`readReplacementArchiveWithExpandedScope()` is an unmounted, no-argument
source-only read entrypoint. It reuses the dedicated TLS connector, its
principal/CA checks, the exact new policy fingerprint and parent/predecessor
fences. The original entrypoint is unchanged in intent and still returns
unknown archived session visibility. The expanded entrypoint has a separate
default-OFF admission flag and checks the four counts in the same repeatable
read read-only snapshot, rejects any positive/invalid count, verifies the
historical archive, rolls back, closes, and reports no execution authority.
It does not expose raw lease tokens or event payloads.

An exact collision absence result is not a global search or OS-worker
exclusion; it is timestamped and must be checked again under the separately
reviewed reservation transaction locks. DOS/DELL worker exclusion, fresh
purpose-bound Owner approval, independent human review, runtime admission
and result/ACK remain separate requirements. Release remains NO_GO.

## QA

Run the existing replacement Node tests and the existing isolated PG17
archival-only fixture through AI Task DEV Verify. The added fixture exercises
the actual six policy changes against the disposable existing registry,
including both scope fingerprints, count-only reads, collisions by each
identifier, exact reservation-event collision, session visibility and denial
of unrelated session rows. The live database is never used by this fixture.
Independent human review of the exact final head is required before any
subsequent release decision.
