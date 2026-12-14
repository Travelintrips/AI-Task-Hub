# B001-06 expired initial claim: narrow reconciliation candidate

**CST-DEV / REVIEW ONLY / NO-GO for live changes.** This proposal is not a new OTP version, a worker invocation, lease renewal, approval, or FINAL ACK. It preserves the original V4 consent, reservation, claim, and eight-file initial archive.

## Actual incident

The existing successor had one claim, the worker produced genuine exit-65 evidence during the lease, and the failure-record request was journaled before lease expiry. The response was HTTP 409; the exact historical subcode is not known. The observer credential validity expired before the record request, a confirmed timing gap and plausible explanation. Independent read-only observer connectivity was subsequently verified with the original credential within an Owner-authorized finite window, then closed. These findings do not authorize a new live write.

## Minimal candidate

- Use the existing registry and immutable parent fence, not a replacement OTP ledger or a new job. The two historical events remain unchanged.
- Require exact two-event RUNNING state, expired original lease, matching V4 reservation and original claim, predecessor and parent hashes, preserved archive, handoff, lease fence, and failed request journal. Verify original evidence and request chronology before the expiry. Require a separate scoped observer read and recheck the complete fingerprint inside the locked transaction.
- Append a distinct B00106_INITIAL_FAILURE_RECONCILED event from the reconciliation principal, using the actual reconciliation timestamp. Do not claim a new worker submission or backdate a worker event. Atomically move the existing scratch successor to FAILED, without creating or changing the original lease or setting any callback, PASS, or ACK.
- A failed transaction rolls back both changes. Concurrent attempts allow only one append. Subsequent replay or changed state is rejected.
- The old lifecycle parser deliberately refuses this new event. The fixture cannot authorize a new claim, execute any worker, or resume the live lifecycle.

## Test evidence and remaining gates

The dedicated fixture runs the existing real registry/OTP/RLS migrations and the actual native archive validator in disposable PostgreSQL 17 over local TLS. Owner, mail transport, native metadata, and the shortened historical lease/failed POST are explicitly simulated. It uses real child process exit 65, real independent read-only database principal, actual row locks, rollback, concurrent writers, and original row/event and OTP-ledger preservation checks. Local test: PASS, including denial of active lease, altered archive or journal, copied observer object, normal expired-lease recording, premature remedial claim, and replay. The shortened lease is set only in the scratch fixture; database time is not overridden. The original live-shaped parser remains fail-closed.

Do not mount this fixture in a live API or adapt its synthetic origin as authorization. Before a live reconciliation, require a reviewed exact transition design with independent authenticated archive provenance, a fresh scoped observer read, existing durable consent and original claim verification, explicit authority for this new state transition, reviewed consumer compatibility and exact DEV release/rollback. The current V4 application remains unchanged. If a different executor policy is required, review and authorize that scope separately; never repurpose the earlier exact-model approval.

No live SQL migration, credentials, grants, OTP, claim, worker activation, or PROD deployment. B001-07 remains OFF.

## Isolated lifecycle continuation

The explicit disposable-registry compatibility seam now validates the reconciler event, receipt digest, historical failure proof, original reservation/claim/fence and chronological boundaries. The ordinary lifecycle and default receiver still reject the event; the alternate reader requires Node test context, development test environment, explicit fixture opt-in, exact scratch database marker and scoped client. The live factory rejects this opt-in. The fixture preserves the original HTTP 409 and failed request time in the reconciliation receipt. Existing coordinator recovery reads the committed proof via preflight, with zero repeated initial failure POST.

Actual local PostgreSQL 17 + TLS integration: expired initial reconciliation, separate observer, one repair, atomic completion and independent fixture final readback PASS. The first three historical/reconciliation events and OTP ledger remain unchanged throughout the continuation. Negative cases deny altered reconciliation payload, default consumers, replay, and untrusted ACK; forced acceptance failure rolls back ACK. Native envelopes and mail/identity remain simulated. 112 focused regression tests PASS. No live route, credential, database or worker change is authorized. A live implementation still needs separately reviewed and authenticated evidence origin, a scoped new transition authority, and consumer compatibility designed for the actual previously approved manifest, without weakening lease or receiver gates.
