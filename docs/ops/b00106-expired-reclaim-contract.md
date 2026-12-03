# B001-06 expired claim source-only recovery contract

This source-only helper binds the original claim event, expired fence, independent root no-effect review and separate Owner approval to a frozen bridge and source SHA. All checks are pure, have no I/O, and explicitly return no grant for claim, execution, or ACK. Synthetic tests are not live evidence.

Strings declaring Owner or root identity are only structured data, not proof of authentication. A separate server endpoint must authenticate the two principals using their existing distinct paths before a new lease is considered.

Actual recovery is NOT implemented here. Before enabling a default-disabled DEV-only endpoint, add a PostgreSQL transaction that locks and rechecks the exact original lease and event under concurrency, consumes independently authenticated single-use approvals, mints a unique fenced token and receipt exactly once, and preserves the original journal. Test both rollback and idempotency with disposable PostgreSQL. No replay, PROD action, credentials, RLS relaxation, or worker invocation is authorized by this proposal.
