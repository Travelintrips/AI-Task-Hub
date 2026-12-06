# B001-06 — server-owned atomic OTP HTTP attempt limiter (source-only)

CST-DEV only; candidate schema is dormant and un-applied. No privileges, deployment, actual OTP mail, Owner approval, claim, lease, worker, ACK or PROD authority.

## Design
- The existing issue/confirm HTTP handler requires `reserveHttpAttemptOnce` as an additional trusted server-only port. Missing port => 503 before provider/database/email; disabled feature => 404.
- A syntactically valid request reserves one rate attempt *before* Google Owner and reviewer verification. A denial returns 429, with no subsequent verification, OTP issuance or SMTP.
- `b00106-owner-otp-http-rate-db.mjs` provides an optional source adapter using PostgreSQL `INSERT .. ON CONFLICT DO UPDATE WHERE attempt_count < limit RETURNING`.
- Buckets are per trusted server-side Owner identity digest and request phase; changing app session does not refresh quota. Limits: issue 3 / 15 min; confirm 5 / 15 min.
- The rate writer uses its own role, `ai_task_b00106_owner_rate_dev`, distinct from the OTP issuer. Built-in read-only admission verifies actual `current_user = session_user`, authenticated TLS, `FORCE RLS`, three role-specific policies and minimal column grants; a callback that blindly returns `true` is permitted only in local test mode.
- PostgreSQL 17 confirmed `ON CONFLICT` needs SELECT on the three conflict-key columns and `attempt_count`. The rate writer needs INSERT on four columns, SELECT on four columns, UPDATE only on `attempt_count`, and must have no DELETE/TRUNCATE/TRIGGER, schema CREATE, broad table privileges, or permission to update Owner identity. Do not grant these permissions to the existing OTP issuer.
- No in-memory fallback or privileged `SET ROLE` impersonation is accepted. The read-only SQL credential check is separate from an independently verified TLS CA pin and from actual Owner authentication.
- The staged SQL revokes all grants and turns FORCE RLS on. Before any live deployment, DBA must create appropriate least-privilege scoped INSERT/SELECT/UPDATE role and policies, with independent verification. The existing OTP issuer role remains NOLOGIN.
- This rate limiter is *not* the OTP one-attempt burn ledger or immutable Owner approval log. All remain separate gates.

## Evidence
- Node HTTP and adapter tests: 9/9 PASS at implementation.
- Disposable Windows PostgreSQL 17 test: 12 concurrent issue attempts, exactly 3 accepted and 9 denied; default RLS DENY; issue and confirmation phase isolated.
- PostgreSQL test created ephemeral loopback server, cleaned up after test; CST-DEV and PROD unchanged.
- Linux-only native regression `process.getuid` is not runnable on Windows and remains a separate gate.
- The candidate adapter is now composed into the existing HTTP auth router through a default-disabled, server-only runtime factory. When protected DEV secrets are missing, the factory returns no ports and the HTTP router remains fail-closed. Both live feature flags are OFF.

## Required remaining gates
- Provenance-bound Google Super Admin session; trustworthy OpenClaw review receipt; dedicated authenticated TLS/RLS DB rate writer plus issuer and attempts; server-owned SMTP; immutable Owner approval event with independent readback; Linux regression; complete local tests, then single GitHub push and independent review.
