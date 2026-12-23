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

Remaining implementation in this same draft before requesting review:
- Bind the fixture transition to admitted live no-effect custody, exact existing
  claim and separately reviewed continuation scope; do not reinterpret the
  historical maxInitialClaims=1 grant. Unknown outcomes must use readback only.
- Review forward binding for corrected source (#573) without rewriting historical
  manifest or instruction. Use separate new invocation intent and phase namespace;
  existing artifacts and original attempt must remain immutable.
- Extend live checkpoint/observer/receiver history validation together; physical
  count must not be misrepresented as the historical 8-event receipt. Validate
  continuation-specific ambiguity, consent and source gates before activation.
- Keep old consent expiry, worker global OFF and PROD HOLD; no live continuation
  unless official gate accepts the exact reviewed transition and current custody.

The reconciliation CLI remains subject to existing exact reviewed-source gate;
this draft does not extend it or deploy code. No new reservation is allowed.
No evidence of live JOB-05 or Final ACK PASS is asserted here.
