# UJI-10 / AI Task #195 recovered-result verification candidate

Scope: CST-DEV, task 195 (WA-2612-4116), existing OpenClaw reviewer run.
The candidate never dispatches or re-executes the existing work, enables a
worker, changes a business status, or writes production. It is intentionally
not imported by the API server and does not ship a migration.

The existing authenticated gateway history readback observed one request,
one result, no active run and result UJI10-195-SYNTHETIC-15. The observed
receipt explicitly says signedAttestation=false and finalAckVerified=false.
The pinned hashes refer to that historical evidence; they are not signatures.
This candidate does not convert that receipt to a signed receipt on its own.

## Required operational integration (not implemented or enrolled)

1. Server-side DEV-only trust configuration, controlled independently from
   HTTP requests, pins the exact archived run ID, session ID, two evidence hashes and two distinct Ed25519 public keys and fingerprints. The operational session and hashes are kept outside this repository.
   The source signer needs a legitimate scoped authenticated path to the
   OpenClaw gateway history. It must perform a fresh exact run readback,
   compare the archived source log and result hashes, and attest to the
   observation. A general browser session, user note, or manually generated
   signature is not an authorized source custodian.
2. The official AI Task DEV ledger reserves a unique reconciliation binding
   for this existing task and run, after reading the real task, confirming
   Owner authorization and verifying no original official execution or
   existing conflicting result. Persist a random 32-byte challenge with
   an expiry of at most five minutes. The ledger is not an original
   dispatch record, and original job execution IDs must not be fabricated.
3. An authenticated source admission route obtains that trusted ledger
   state under an exclusive lock, invokes verifyRecoveredSource, records
   the exact source envelope and hash and a unique receipt atomically,
   and enters WAITING_FOR_ACK. It must not set finalAckVerified.
4. The existing official receiver or an explicitly enrolled independent
   receiver must independently retrieve the persisted result and matched
   independently validated source, then attest to the exact receipt,
   challenge, and result hash using its own custody key.
5. The receiver route gets trusted persisted state from the ledger under
   a lock, calls verifyRecoveredReceiver, then atomically consumes the
   challenge, stores the independent receiver receipt and commits. Only
   the official persisted receipt + readback can be described as an ACK.
   The validator's eligibleForAtomicAck means eligible for that transaction,
   not that the transaction was performed. All competing generic routes
   must be unable to write or complete this reserved reconciliation.
6. Validate real task binding, receipt visibility and exactly-one ACK on
   the DEV deployment. Do not equate this reconciliation with historical
   dispatch under a previously nonexistent execution ID.

## Local tests

Run `node --test scripts/dev/uji10-task195-reconciliation.test.mjs`.
Ephemeral test keys prove only verifier behavior. Never enroll them or use
them for a live receipt. The verifier is a source-only candidate, not a
released API or a successful live ACK. It explicitly refuses unsigned input,
wrong task/tenant/run/nonce, mismatched evidence, same signing key, stale
challenge, and replayed completed state. Durable uniqueness and atomicity
must be enforced by the official ledger implementation, not this pure module.
