# B001-06 Owner reclaim approval UI (DEV only)

The Batch 001 detail page displays no-effect reclaim status to a signed-in Super Admin for the exact linked B001-06 bridge.

The Owner-only GET endpoint exposes only the immutable original claim receipt ID, custodian receipt ID, and evidence hash when the authenticated custodian receipt is fresh and matches the original bridge. It returns DISABLED with no claim details while the feature flag is off.

The UI never auto-approves, creates a new claim, starts OpenClaw, changes batch status, or issues a callback ACK. An explicit Owner click rechecks the readiness against the server before sending approval via the existing signed-in Owner session. The UI then re-reads server state and only reports success for OWNER_APPROVED.

The server verifies the Owner's role and company on both GET and POST. All producer and custodian actions use their separately authenticated routes.

Tests use synthetic credentials and a disposable PostgreSQL 16 instance. They verify disabled, unauthorized, pending-custodian, custodian-ready, approved, stale/foreign evidence, and one-time lease behaviour. No actual CST-DEV claim is released by this change.

Do not activate live reclaim until fresh independent DELL evidence, root custody, a currently authenticated Owner approval, and a verified new instruction handoff can be completed within the lease budget. PROD remains untouched.
