# B001-06 R11 no-effect disposition and generation 3 — draft, CST-DEV ONLY

Owner authorized **preparation / review / isolated testing only**, not live DML, DDL, additional execution, lease renewal, or a new consent. The prior #549 consent is consumed. #553 HOLD merge a1636a80eff68884c08444b9ae0d15060e5c2f4d is deployed, 9/9 scoped flags false, core global OFF, health/readiness 200 after transient startup 503, PROD image/start unchanged. #554 native raw-byte correction merged 0d3e5b4529d560e5f779463bca66bd19141dc025, exact merge CI still independently required; it is not deployed or sufficient for execution.

SOP_READ: Core-AI-Foundation develop SOP 1.2.0 at 19eba0f8fcfa042a14c1106becb1fcc557b1151a read; AI Task AGENTS.md at a1636a80 read. Base for draft: post-#554 develop. JOB-05 actual final acceptance remains unverified.

## Source and evidence

The immutable incident scope JSON pins the R11 replacement, prior archived job, parent, one reservation, refresh proof, old lease expiration, exact native instruction/intent/capture/stdout digests, and seven absent QA/output files observed on DELL after lease expiration. DELL file hash readback was non-elevated and does not authenticate OS exclusion. Native BLOCKED is not the exit-65 QA failure, nor a result or ACK; do not synthesize either. The existing R11 immutable native archive and journal are evidence and must not be edited or replayed.

The generation 3 identity is fixed in this draft, distinct from both earlier generations; its new idempotency/external ID and reservation event ID are separate. No R11 ledger row can be reused. The proposed administrative disposition is distinct from native worker failure; no pass, result_verified_at, callback, ACK or batch advancement; neither previous job may be reactivated. Preserve old lease, two event records, historical archived job, parent, predecessor and ledger exactly. One append-only administrative event and one narrowly scoped status/summary timestamp change may be proposed under locked authenticated state, not executed by this draft. New generation requires actual committed disposition and separate new consent.

## Tested, not live-ready

- 4 isolated Node contract tests: exact identity and no authority; active lease/replay/result/session/extra event/collision rejected; changed native/ledger/consent evidence rejected; PROD/global/alias/privilege escalation rejected.
- Actual disposable PostgreSQL 17 behavioral model, network none, temp tables, synthetic IDs: wrong fence denied, forced rollback, one administrative append with original events and ledger unchanged, duplicate attempt denied; entire fixture rolled back and container removed. This is NOT the deployed registry/RLS, no active database or production data, and does not prove actual DB migration or writer admission.
- Structural projection accepts only the pinned incident identity, expected counts, held state, and digest-shaped fields. It does **not authenticate** digest-shaped inputs, root custody, independent observer, approval, or transition authority. No runtime entrypoint, routes, connectors, credentials, DDL, live DML, or flags are added.

## Remaining required implementation before marking ready

1. Extend the existing authenticated root observer with a fixed read-only projection for the exact expired R11 row, claim event, full history fingerprints, B001-05 acceptance, parent/archived fingerprints, active sessions, consumed ledger row hash and absence of callbacks/results. Collect independent elevated DELL evidence for the R11 replacement itself, not merely earlier archived ID; root archive must match scope. Never emit raw lease or credentials. Pin actual digests in a reviewed exact scope; don't replace with fixture values.
2. Design reviewed compare-and-append writer using existing locked transaction core and exact authorized mutation. Current RLS and triggers restrict replacement to R11; audit every reference and test exact real schema/roles in disposable PG17. Administrative receipt must explicitly remain non-executable; separate actor/authority; lock parent/predecessor/archived/R11/ledger and exact events, enforce atomic rollback and exact post-state delta. Read back independently; if uncertain, no retry.
3. Review generation-3 scope in code, migration, DB RLS/event triggers, refresh V2 ledger uniqueness, runtime/observer/coordinator/receiver/ACK policies, and planner. Preserve old consent rows and unique event identities; no sweeping substitutions of hard-coded R11 ID. Exact scoped V2/next-domain consent and separate one-time consumption; enforce only fresh generation, no global activation. Full real-schema fixture positive and negative paths required before human review and live migration.
4. Merge and deploy only after exact CI, code review, backup, actual authorized migration plan, fresh proof and separate specific Owner approval; keep all flags OFF until new consent is valid. Live recovery is separate from administrative disposition. No PROD change. No Final ACK until independent actual evidence.

Draft only — do not approve/merge/deploy as an implementation ready for live actions.
