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

Remaining implementation in this same draft before requesting review:
- Define an append-only no-effect disposition and exactly one fenced continuation
  of the consumed reservation. Reconcile unknown outcomes by readback only.
- Review forward binding for corrected source (#573) without rewriting historical
  manifest or instruction. Use separate new invocation intent and phase namespace;
  existing artifacts and original attempt must remain immutable.
- Update lifecycle, checkpoint/observer/receiver history validation together and
  exercise the transition on disposable DEV fixtures, including duplicate,
  ambiguous outcome, expired consent, concurrency and replay rejection.
- Keep old consent expiry, worker global OFF and PROD HOLD; no live continuation
  unless official gate accepts the exact reviewed transition and current custody.

The reconciliation CLI remains subject to existing exact reviewed-source gate;
this draft does not extend it or deploy code. No new reservation is allowed.
No evidence of live JOB-05 or Final ACK PASS is asserted here.
