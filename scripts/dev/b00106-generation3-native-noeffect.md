# B001-06 Generation 3: consumed initial claim, no command

Draft / HOLD. Issue #483. Existing reservation and original native attempt are
immutable. PR #573 corrected the native prompt but is not an authorization to
replay the old intent or change its pinned source commit.

The reported BLOCKED native outcome has `commandExecuted:false`, null QA exit
code and null artifact digest. The DELL capture has zero successful native tools.
It is NOT a JSON parser failure and cannot be recorded as WORKER_FAILED. The
candidate read-only checker binds the four captured bytes, original reservation,
instruction, lease fence, terminal provenance, exact directory contents and
two-event state. It emits no grants and cannot reserve, claim, execute or ACK.
The native origin still needs independently authenticated readback.

Implemented and exercised in disposable PostgreSQL 17 only (new focused test):
- Atomic append of a no-effect disposition and one continuation claim under
  existing row lock. Existing reservation and old claim events preserved.
- Concurrent requests admit exactly one continuation; failed second append
  rolls back entire transaction; stale lease, changed receipt and replay denied.
- Existing real synthetic QA bytes, independent read-only observer and atomic
  callback/acceptance reach logical PASS, with 10 physical events and 8 logical
  lifecycle stages. No next-job dispatch; R11 and parent remain unchanged.
- Existing live route and root observer deny this fixture-specific variant.

Continuation wrapper and receiver candidate (new focused tests):
- Normal QA command and manifest are retained; continuation instruction has
  new lease fence, fixed distinct session and five separate native files.
- Disposable capture uses existing exclusive native intent: concurrent request
  invokes at most once, cached capture is read back, old files remain unchanged,
  old native run/session rejected. No live DELL launch is mounted.
- Independent byte inspector requires exact continuation context and checks
  original QA artifact contract. Receiver structural binding rejects old claim,
  stale fence, mismatch of no-effect digest, wrong run/session, and hidden physical
  history. Existing ordinary readback rejects continuation without context.
- Synthetic wrapper tests 3/3 and receiver binding tests 2/2 PASS. No live ACK.

Observer/checkpoint continuation integration (source-only):
- Independent consumed-state reader has an explicit continuation-selected
  physical history read using the same scoped DB transaction and fixed G3
  identity. History validator checks original reservation/claim, disposition,
  distinct continuation claim, later failure/solution/result/ACK linkage and
  logical versus physical counts. No raw lease token is returned.
- Operational checkpoint accepts the extension only with independently
  selected expected continuation receipt; the normal gate stays fail-closed.
  Locked state comparison includes continuation context, digest and count.
- New history and checkpoint tests 4/4 PASS. This is structure/fixtures, not an
  authenticated live observation. Existing runtime settings do NOT yet select
  this variant; live route and DELL invocation remain unmounted.

Remaining implementation in this same draft before requesting review:
- Bind the fixture transition to admitted live no-effect custody, exact existing
  claim and separately reviewed continuation scope; do not reinterpret the
  historical maxInitialClaims=1 grant. Unknown outcomes must use readback only.
- Source separation now structurally verified against actual Git objects for
  historical source, #573 candidate and #573 merge. Preserves manifest
  `7af229d6…`; exact QA and validator bytes unchanged. New namespace helper
  derives a distinct session and five continuation-native paths, but no
  live invocation or write path is mounted. The continuation-aware wrapper and
  receiver structural integration are now tested; exact live admission remains.
- The existing scoped DB observer now has a fixed, no-input prior-claim
  readback entry: verifies exactly two events, expired lease, no result,
  and matches the event fence to the database-computed lease SHA-256.
  It emits no lease token or grant; it is not yet mounted as live admission.
- The root readback now combines the existing protected receiver bundle,
  fixed Git source pair, and independent prior claim fingerprint without
  exposing the lease token. It verifies protected bytes, not Windows ACL or
  independent producer provenance; no live admission or disposition yet.
- Scope of the only permitted no-effect continuation is now in the same #574
  source review file; exact current Owner review, candidate and merge CI,
  #573 base, immutable scope and original deadline are required by the new
  reader. Source approval does not independently grant execution.
- Existing root socket now exposes a fixed, read-only continuation admission
  projection after exact review, current R11 custody, and native/DB binding.
  The client uses separate WeakSet admission and an immutable receipt digest.
  A live lifecycle method is source-wired to recheck admission under the
  existing row locks before one atomic disposition plus lease rotation. It
  is intentionally not mounted on producer transport until downstream live
  history and ACK paths are complete; original fixture remains isolated.
- Finish reviewed live scope admission, root custody selection, coordinator
  live writer/receiver integration together. The fixture coordinator now journals
  the original state/receipt digest before one POST, independently checks the
  committed claim before preparing a distinct handoff, and never POSTs after
  an uncertain response; missing raw lease token causes HOLD. This adapter is
  test-only, and is not registered on the live transport.
  Keep physical count separate from historical 8-event receipt; no blind retry.
- Keep old consent expiry, worker global OFF and PROD HOLD; no live continuation
  unless official gate accepts the exact reviewed transition and current custody.

The reconciliation CLI remains subject to existing exact reviewed-source gate;
this draft does not extend it or deploy code. No new reservation is allowed.
No evidence of live JOB-05 or Final ACK PASS is asserted here.

Post-transition observer and receiver integration (source only): the persisted
continuation receipt must bind the exact authenticated review and original
exclusion. The observer and locked writer independently validate physical
history before projecting logical events; original reservation and prior claim
remain in the immutable audit history. The root receiver selects the distinct
`initial-continuation.json` archive and binds the receipt, continuation context,
physical count (8 at ACK admission, 10 at terminal readback), and logical count
into checkpoint validation. This does not enable live producer transport,
renew consent or custody, or substitute for runtime JOB-05/Final ACK evidence.
The coordinator live handoff and exact reviewed release remain outstanding.

The independent DELL collector now accepts the explicit G3-only
`initial-continuation` readback phase. It reads the five distinct
continuation native files and the unchanged QA artifact namespace, double
reads the same paths, and normalizes only the bundle field names for the
existing native validator. Missing continuation files fail closed without
falling back to old native files. Its context is structural evidence from
the instruction; the root receiver must independently bind it to the
persisted reviewed context. No live native wrapper or coordinator mutation
is enabled by this collector.

## Integrated source candidate (supersedes earlier unmounted status above)

The explicit G3-only producer POST and independently authenticated readback
are mounted in source. The latter returns no raw lease token. A separate
protected continuation journal is fsynced before the only POST and binds the
old journal, reservation, new claim, independent readback, lease expiry and
handoff. An uncertain response permits readback only, including when no
recoverable lease token exists. The original three journal steps and native
files are preserved; the coordinator records failure against the new claim
and uses the distinct initial-continuation archive. Solve, execution and
receiver/Final ACK retain independent proof validation and atomic acceptance.

The root CLI selects the exact authenticated PR #574 review and clean
candidate/merge byte comparison, distinct from the historical reservation's
source manifest. DELL has a separate explicit continuation wrapper, disabled
by default, which requires a clean Git checkout at the reviewed candidate
source directory (including the reviewed merge object), fixed original source
bytes, unchanged original native evidence, the dedicated existing G3 profile,
corrected deterministic byte readback, and a distinct once-only native
intent/session. No worker invocation or deployment is part of local QA.
The ordinary corrected wrapper remains the source reference for later phases.
The protected coordinator handoff must be transferred by the authorized DELL
administrator through the existing evidence channel; no automatic transport,
worker activation or credential provisioning is introduced.

Local QA includes impacted Node regressions, synthetic coordinator-to-native-
capture-to-receiver recording, independent readback, and both isolated PG17
lifecycle scenarios through atomic synthetic ACK. This is not actual execution
or consent. The original consent deadline remains unchanged and has expired;
runtime remains fail-closed. Source review of this candidate does not restore
that consent, and any formal renewal/custody transition must be separately
approved before merge/deployment/actual continuation. No additional
reservation, actual database mutation, worker activation, B001-07 to B001-12
transition or PROD change is authorized.
