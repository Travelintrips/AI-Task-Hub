# B001-06 — Supavisor session pooler TLS issuer readiness

## Root cause independently observed — 6 December 2026

The existing CST-DEV VPS database admin URI uses **Supavisor**. A libpq read-only probe verified `sslmode=require` yields **client-side TLS=true**, but `pg_stat_ssl.ssl=false` on the resulting PostgreSQL backend. Supabase explains that `pg_stat_ssl` measures the shared pooler→Postgres hop and does not attest the application's client→pooler TLS connection. `sslmode=verify-full` failed because the **Supabase pooler CA certificate was not present**; the system certificate store was insufficient. No role/password/policy changes were made. The admin connection is not permitted to issue B001-06 OTP.

## Corrected source-level admission

`b00106-issuer-pooler-transport.mjs` classifies only two allowed endpoints:

- **DIRECT**: the exact CST-DEV `db.xssrfshdrtdfupgqwfdw.supabase.co` or disposable loopback, with DB username exactly `ai_task_b00106_v2_owner_issuer_dev`.
- **SUPAVISOR_SESSION**: `*.pooler.supabase.com`, **port 5432 only**, username exactly `ai_task_b00106_v2_owner_issuer_dev.xssrfshdrtdfupgqwfdw`. Port 6543 transaction pooling and other tenants are rejected.

In both modes, the Node `pg.Client` must contain an **actual authenticated Node TLSSocket** (`encrypted`, `authorized`, TLSv1.2/1.3, nonempty real peer certificate), and its SSL configuration must enforce certificate verification and contain a supplied CA. `connectB00106DirectIssuer` already verifies the CA file SHA-256 against a server-owned pin, exact SQL role and matching TLS server hostname (loopback test permits localhost SNI). The live DB SQL continues to require the exact issuer `current_user=session_user`, `LOGIN`, no superuser or BYPASSRLS, FORCE RLS, INSERT-only permission and exactly one matching INSERT policy. The result can never constitute Owner consent/claim or release.

For the pooler only, `pg_stat_ssl.ssl=false` and `version=NULL` are accepted **if the Node client socket was independently authenticated**, rather than incorrectly treated as evidence that the public client hop is unencrypted. The direct mode continues requiring `pg_stat_ssl.ssl=true`.

## Testing and deployment limits

Local Node tests reject fabricated TLS objects, caller-provided JSON proofs outside `NODE_ENV=test`, other tenant accounts, transaction pooler port, missing issuer privileges and wrong TLS server names. The existing **real disposable PostgreSQL17 TLS/SCRAM/RLS E2E** continues proving direct mode with one OTP issuance out of two competing requests and one synthetic email. This does **not** constitute a live session-pooler issuer connection test, nor prove encryption of the pooler→Postgres hop.

CST-DEV's issuer still has `NOLOGIN`, no INSERT privilege, and no RLS INSERT policy. No actual issuer credential is provisioned, no trusted Supabase CA is available on VPS, and no real OTP or Owner approval is generated. **Do not enable SSL enforcement in Supabase or alter live roles merely to make the test pass**: these are separate operational changes with blast radius and need controlled migration/review. Claim, lease, worker, ACK and PROD untouched. **NO_GO.**

Supabase reference: https://supabase.com/kb/troubleshooting/pg_stat_ssl-shows-ssl-false-when-connecting-via-the-connection-pooler-59edc3 and https://supabase.com/docs/guides/database/psql.
