# Task #201 — source-only prepare admission candidate

Job SC-X904-956-COM-EVIDENCE; DEV only; Sport Center Admin PR #956 and #1002.
This is a read-only isolated source candidate, not the native issuer, preparation
transaction, hardware witness, or official release. The task identity and target are
pinned independently of callers. Both entry points delegate the reviewed signed
claims/PIC/instruction/ledger/relock checks to the existing reusable contract.
The target object is a scope assertion, not a signed binding or proof of provenance.

Policy source: CST Global Development SOP 1.2.0, Core-AI-Foundation commit
055bd275a7e3a6b907576e2a505274a26874a888; AI-Task-Hub base
9ee691a4b53f635124ddb4d28ea847eddc795c00. The missing local Kernel reference
was located in Sport-Center-Admin, original commit
98dd54b2e0dd9ef155317b6fb96144002105900a, blob
2ca3d9587a1cb51d4bab7607bbdfcc52edc08ed0 (same blob on develop).
The original document explicitly governs Sport Center; do not transplant its
application database/schema rules to Hub or assume a new Hub architecture.
No architecture, schema, endpoint, credentials, database access, deployment
unit, or runtime binding is changed by this candidate.

Verify only the new source tests:
`node --test scripts/dev/gpt02-reusable-preparer/task201/task201-prepare-only.test.mjs`.

Remaining mandatory live steps: separately reviewed Task201-specific
native release/authorized role and service scope; verify independent owner
and issuer decision and custody, exact task/PIC/instruction, one bounded lease,
atomic preparation/consumption with independent readback and relock. Role remains
NOLOGIN until the official gate. Do not adapt Task200 SQL or login at runtime,
reuse its credential, or treat the source test as authorization. The existing
official X904 observer/receiver policy and independent runtime custody are
required for actual signatures, six-path acceptance and Final ACK; never
derive any of these from this source candidate. No physical dispatch.

## Advisory review (OpenClaw isolated DeepSeek, 2 Jan 2027)

Two actual request/reply rounds in the replacement dedicated Sport Center chat
were verified. The original chat redirected to the home page. Initial
blockchain/proxy advice was rejected; the correction explicitly used existing
Supabase PostgreSQL. Accepted principles: re-read actual decision/grant and
scope at the consumption transaction, enforce native current lease fencing,
atomically consume at most once (including unknown-commit reconciliation),
and require independently verified receiver evidence. Explicitly mark both
runtime authority and target binding unverified in the read-only candidate.
Use the existing audited schema, lifecycle and role boundaries; do not
invent the suggested column names, receipt table, blockchain, or a new lease
architecture. Independent Final ACK occurs via the existing authorized
receiver lifecycle after the real result, not a self-certified preparer
transaction. Every live permission and release remains separately gated.

## Dedicated native transaction rehearsal (source-only)

The Owner requested continuation of the separate-role source candidate. The
fixture uses the exact pinned existing SQL sources and renders a standalone
isolated Task201 lane with **synthetic-only named login, NOLOGIN owner and
independent relock auditor**, not an approved hosted identity. It uses the
existing PostgreSQL test image, network none, no host mounts or ports, no
live secrets, database, service or worker connection. All records and
credentials are synthetic. The original source files are not modified.

Command: `python3 -B scripts/dev/gpt02-reusable-preparer/task201/test_native_role_isolated.py`.
VPS fixture result: PASS (five evidence groups). Verified wrong database
guard, exact rendered function hashes, FORCE RLS, first exact-task grant and
dormant role, denied other-task grants/targets and legacy/direct access,
native local fixture role login, transaction rollback, atomic one-time
preparation and grant consumption, replay denial and independent relock,
without dispatch, receiver ACK or other-task rows. A temporary synthetic
legacy sentinel role proves it receives no access to the new fixture lane.
The unique disposable container and its volumes are removed in finally.
No hosted credential verification or signature is implied.

**Unresolved before any hosted release:** this is a standalone isolated
role/ledger rehearsal; it does not prove coexistence with the existing
shared live ledger and relock watchdog. In particular, the legacy identity
is pinned by the shared grant lifecycle and relock source. Do not replace
or relax either live role, trigger, RLS policy, relock function, identity
check, or service. An independently reviewed exact Task201 native package
must preserve all other-task boundaries, define the actual separate role
and custody, and demonstrate coexistence and rollback on a representative
isolated schema before the native release gate. Actual grant, lease, X904
signature, six-path acceptance and Final ACK remain unverified.

## Proposed shared-boundary coexistence — isolated source rehearsal

Run `python3 -B scripts/dev/gpt02-reusable-preparer/task201/test_native_coexist_isolated.py`.
The pinned fixture source is instantiated in one disposable PG17 network-none
container. The proposed lane has a distinct synthetic owner, login and auditor;
the legacy function bodies and ACLs remain pinned. The proposed shared ledger
policy/transition guard partitions Task201 from the legacy lane, retains the
single global outstanding grant, requires both logins dormant at issuance, and
scopes each watchdog's read and revocation to its own lane. This is a **proposed
fixture installation only**, not a reviewed hosted migration. Existing source
files and actual role, guard and relock services are not changed.

VPS result: `TASK201_COEXIST_FIXTURE_PASS`, 4 evidence groups:
- atomic rollback of proposed install restores old function/guard/policy and
  removes new fixture identities; exact function-body pins verified;
- no cross-execute/direct ledger grants and independent auditor ACL;
- legacy lane prepares with new watchdog present; second outstanding grant
  and issuance while legacy login open rejected;
- Task201 native logged-in transaction interleaved with legacy watchdog,
  concurrent second login rejected, rollback restores issued grant, then
  one atomic preparation+consumption; replay denied, both lanes relocked,
  no other-task rows, dispatch, or Final ACK.

This supersedes only the standalone fixture's **missing joint fixture test**.
It does not attest to hosted schema/catalog/ACL parity or real service
custody, reviewed exact hosted migration and rollback, live grant or issuer
lease, X904, six-path acceptance or Final ACK. The proposed changes to shared
ledger policy and relock must receive independent exact-head review, catalog
scope validation and separate official release authorization before any live
application. The fixture guard intentionally refuses non-fixture databases.
No synthetic role name or credential is approved for hosted usage.
