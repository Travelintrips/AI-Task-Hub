# B001-06 no-effect reclaim (DEV-only, default-off)

The original B001-06 bridge remains exactly 978fd789-c82f-487a-8a6c-ba5039f0bf5c, with original claim and native intent preserved. The initial lease is expired; the DELL artifact inventory showed only an initial instruction, not a native execution result.

The new source code registers three distinct, nonpublic HTTP paths, each with separate authorization:
1. The independently scoped DEV recovery credential attests fresh no-effect bytes, the original claim receipt and exact original instruction SHA-256, creating a custodian receipt.
2. The signed-in Owner/Super Admin session, scoped to company default, approves that exact custodian receipt, creating an Owner receipt.
3. The existing producer credential calls a guarded reclaim transaction with both receipts. Under the original job and batch row lock, it compares the exact old lease token, checks the two approval receipts and predecessor, issues one new 600-second token, and appends a new JOB_CLAIMED event. A concurrent or repeated call is rejected without a second lease.

The code does NOT change B001-06 batch status, does NOT issue native worker commands, does NOT forge a failure/ACK, and leaves original JOB_CREATED and JOB_CLAIMED events intact.

## Activation boundary

The additional flag AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED is default-off. It also requires an existing exact-source B001-06 DEV admission and the separately scoped recovery credential for this exact batch. Setting only the B001-06 base flag does not activate reclaim.

**DO NOT enable reclaim in live CST-DEV without fresh independently authenticated DELL evidence, actual custodian and Owner receipts, a root-pinned source/release verification, and a dedicated coordinator-adoption adapter that preserves the original journal while issuing a new native handoff.** Evidence names and hashes sent in JSON are assertions from the authenticated custodian, not self-authenticating cryptographic proofs.

## Tests

Synthetic E2E uses only an ephemeral Docker PostgreSQL 16 container and loopback API with synthetic secrets. It verifies default-off, separate custodian credential, signed-in Owner scope, exact instruction hash, concurrent double-reclaim rejection, old lease preservation, and unchanged batch status. No live CST-DEV state, remote workers, or PROD credentials are used.
