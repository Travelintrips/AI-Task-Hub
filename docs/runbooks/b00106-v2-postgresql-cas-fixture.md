# B001-06 v2 — disposable PostgreSQL16 atomic one-shot CAS proof

This PR contains a **test-only** PostgreSQL exercise, not a live claim implementation. It creates a disposable container and synthetic job/receipt rows, runs conditional CTE UPDATE + durable one-shot intent + fourth JOB_CLAIMED insertion, and deletes the container afterward. No hosted database, real Owner, worker, receipt, credentials or PROD.

The test proves that the **synthetic transactional pattern** accepts one fresh 14-event candidate, rejects repeat and fifth claims, rejects absent Owner event and unexpired old lease, preserves a single intent/event, and admits only one winner across two concurrent synthetic producers.

**Critical limits:** synthetic event labels are NOT cryptographic custody/Owner authentication. This fixture does not implement production RLS roles, a real signed Owner confirmation, live row reconciliation, a root publisher, receipt verification, native execution, or receiver ACK. The old direct endpoint remains unchanged and v2 claim activation is not authorized.

To advance, separately review: trust-boundary signature verification, 12 historical immutable event hashes, distinct 13/14 identity and signer pins, current-row RLS role, server-owned CAS, crash-safe durable intent recovery, exact frozen release binder, and DELL independent native/ACK. A reviewer HTTP 429 is BLOCKED, not PASS. Do not deploy this as executable recovery.
