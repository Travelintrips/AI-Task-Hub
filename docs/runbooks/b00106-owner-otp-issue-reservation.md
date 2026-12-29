# B001-06 — atomic OTP issue reservation (CST-DEV)

## Behavior

The current `issueB00106SingleOwnerOtp` issues an OTP only after its `reserveIssueOnce` callback reports exactly one atomic reservation. This new candidate maps that callback to an append-only PostgreSQL issue ledger before SMTP is called. The table `ai_task_bridge.b00106_owner_otp_issue_reservations` accepts only **one row for B001-06**, with per-ticket and nonce uniqueness, a 90-second expiry constraint, immutable digests for the Owner, session, review, ticket and nonce, and `FORCE RLS`.

The adapter uses parameterized `INSERT ... ON CONFLICT DO NOTHING`, returns `accepted=false` for duplicates, and requires `current_user=session_user=ai_task_b00106_v2_owner_issuer_dev`. This exact role is currently **NOLOGIN in real CST-DEV**; no role is activated, no password or connector provided and no `SET ROLE` shortcut is allowed. The bridge hashes the random ticket ID and Owner ID before PostgreSQL, rejecting extra input, a wrong job, invalid digests and expired or overlong tickets.

**Important tradeoff:** One job-level issuance reservation is consumed even if SMTP delivery fails; no delete/update/reset is allowed to recycle it. A properly authenticated Owner recovery generation must be implemented separately, or the request stays blocked with an auditable failure. This protects against sending multiple competing OTPs.

## Evidence and restrictions

`scripts/dev/b00106-owner-otp-issue-pg17-isolated.py` creates a disposable local PostgreSQL 17 database with the same schema and `FORCE RLS`. The default role has no INSERT permission, and two concurrent clients under **test-only** permission produce exactly one inserted row and one conflict. A third issuance with a fresh ticket also fails due to the job PK. The temporary server stops and is deleted. The role and RLS policy used to exercise INSERT exist only in this isolated test database.

**The SQL schema migration is dormant.** It creates the table without any role GRANT or permissive policy. It must not be used as an active sender/approval gate without real Google Owner authentication, OpenClaw provenance, server-held SMTP credentials, restricted issuer connection, a durable rate limiter, and independent DB readback. No live OTP email or approval, no claim/lease/worker/ACK. PROD unchanged. Operational `NO_GO`.

## Actual locked CST-DEV staging — 6 December 2026

Migration `b00106_owner_otp_issue_reservations_dormant_dev_20261206` was applied to Supabase project `xssrfshdrtdfupgqwfdw` after isolated PostgreSQL 17 QA and scoped OpenClaw review. Extra explicit `REVOKE` statements deny INSERT to `anon`, `authenticated`, `service_role`, `aicore_dev_runtime` and the existing `ai_task_b00106_v2_owner_issuer_dev`. No RLS INSERT policy was added.

Direct readback verified `relrowsecurity=true`, `relforcerowsecurity=true`, policy count 0, issued rows 0, all named application roles without INSERT, issuer still `NOLOGIN`, original OTP attempt rows 0, recovery rows 0. **Do not enable the issuer role or grant permissions based on this schema check.** The migration has staged an inert relation only, with no live email, Owner consent or release.
