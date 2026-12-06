# B001-06 — server-owned atomic OTP HTTP attempt limiter (source-only)

CST-DEV only; candidate schema is dormant and un-applied. No privileges, deployment, actual OTP mail, Owner approval, claim, lease, worker, ACK or PROD authority.

## Design
- The existing issue/confirm HTTP handler requires `reserveHttpAttemptOnce` as an additional trusted server-only port. Missing port => 503 before provider/database/email; disabled feature => 404.
- A syntactically valid request reserves one rate attempt *before* Google Owner and reviewer verification. A denial returns 429, with no subsequent verification, OTP issuance or SMTP.
- `b00106-owner-otp-http-rate-db.mjs` provides an optional source adapter using PostgreSQL `INSERT .. ON CONFLICT DO UPDATE WHERE attempt_count < limit RETURNING`.
- Buckets are per trusted server-side Owner identity digest and request phase; changing app session does not refresh quota. Limits: issue 3 / 15 min; confirm 5 / 15 min.
- The adapter requires a separate, independently proven dedicated TLS/RLS DB admission callback. Never use an in-memory fallback or a privileged client with `SET ROLE`.
- The staged SQL revokes all grants and turns FORCE RLS on. Before any live deployment, DBA must create appropriate least-privilege scoped INSERT/SELECT/UPDATE role and policies, with independent verification. The existing OTP issuer role remains NOLOGIN.
- This rate limiter is *not* the OTP one-attempt burn ledger or immutable Owner approval log. All remain separate gates.

## Evidence
- Node HTTP and adapter tests: 9/9 PASS at implementation.
- Disposable Windows PostgreSQL 17 test: 12 concurrent issue attempts, exactly 3 accepted and 9 denied; default RLS DENY; issue and confirmation phase isolated.
- PostgreSQL test created ephemeral loopback server, cleaned up after test; CST-DEV and PROD unchanged.
- Linux-only native regression `process.getuid` is not runnable on Windows and remains a separate gate.
- The candidate adapter is not wired into a real runtime host; all feature flags remain OFF.

## Required remaining gates
- Provenance-bound Google Super Admin session; trustworthy OpenClaw review receipt; dedicated authenticated TLS/RLS DB rate writer plus issuer and attempts; server-owned SMTP; immutable Owner approval event with independent readback; Linux regression; complete local tests, then single GitHub push and independent review.
