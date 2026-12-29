# B001-06 — Linux event13 direct TLS/SCRAM writer QA

**LOCAL FIRST / SOURCE ONLY / DEFAULT OFF.** This proves *synthetic* credentials and Postgres permissions are sufficient to write exactly one event13 without `SET ROLE`. It does **not** provision a CST-DEV login, private key, systemd unit, nonce ledger, approval, OTP email, or worker.

## Approved replacement direction — 9 December 2026

After tracing the old public pin to the protected DELL/Windows candidate, the Owner approved **source preparation for a new Linux custodian pin**. The reviewed candidate, independent enrollment, V2 host/configuration signature binding, and separate custody nonce proposal are described in [the Linux migration runbook](b00106-linux-custodian-migration-source.md). This decision does not generate live keys, install trust, create database credentials, or authorize event13. The direct TLS/SCRAM fixture below remains valid for its isolated scope.

## Previously verified live read-only facts (9 December 2026)

- CST-DEV reference `xssrfshdrtdfupgqwfdw`; B001-06 has 12 events, V2 OTP issue/consumption ledgers 0/0, and the V2 issue CHECK is already 300 seconds (Supabase migration `20261209113400`). Do not reapply the migration.
- Event13 writer role `ai_task_b00106_v2_custodian_event_writer_dev` is **NOLOGIN**, and only `postgres` is a member. Do not impersonate it with `SET ROLE`, `SET SESSION AUTHORIZATION`, or privileged `postgres` connections in a live flow.
- On VPS `srv1792369`, B001-06 custodian and Owner public trust pins match root-owned manifest and differ. No corresponding B001-06 private-key custodian or active dedicated event13 signing service has been proven. Generic ONEJOB security/reviewer signer units are inactive, and their credentials belong to other purposes. No Windows signer is required.
- Existing V2 Linux Ed25519 attestation verifier (merged PR #417) is source-only and still returns NO_GO without verified host identity, persisted nonce and DB readback.

## New disposable PostgreSQL 17 proof

File: `scripts/dev/b00106-v2-linux-event13-direct-tls-pg17-local.py`. It:

1. Creates an isolated cluster under a temporary directory listening **only** on `127.0.0.1`, self-signed ephemeral server certificate with matching loopback SAN, and `hostssl ... scram-sha-256`; rejects non-TLS connections.
2. Creates ephemeral `b00106_linux_direct_writer_qa` and `b00106_independent_reader_qa` with distinct short-lived synthetic SCRAM passwords, never printed or embedded in command-line SQL arguments. Existing named V2 writer is recreated **NOLOGIN** and never used as a privileged shortcut.
3. Grants writer only INSERT on exactly five event columns. Reader receives scoped SELECT. Both obey FORCE RLS; no UPDATE, DELETE, arbitrary job, event ID, kind, sender, forged signature format or `SET ROLE`.
4. Generates two distinct *synthetic* Ed25519 key pairs, tests authentic versus tampered/wrong-key signatures, and constructs synthetic event13 payload and nonce. This is not the live signed B001-06 event13 authorization contract; existing Node tests separately test that exact signing-byte contract and trust.
5. Makes two directly authenticated, concurrent writer INSERT attempts. Unique event ID permits **one** success; replay raises PostgreSQL `23505`. Independent reader on a different SCRAM/TLS session observes 13 distinct events and no claim.
6. Stops the disposable cluster and removes all synthetic keys, certs, DB passwords and data. There is no connection to hosted Supabase, production or any signer service.

Run locally on DELL only:

```powershell
node --test scripts/dev/b00106-v2-linux-event13-direct-tls-contract.test.mjs
python -B scripts/dev/b00106-v2-linux-event13-direct-tls-pg17-local.py
node --test artifacts/api-server/src/lib/b00106-v2-linux-custody-attestation.test.mjs
pnpm run typecheck
pnpm --filter ./artifacts/api-server run build
```

CI runs the nonauthorizing Node source contract; this fixture requires DELL-local PostgreSQL 17 and Python `cryptography` and deliberately does not run against a GitHub-hosted database.

## Remaining operational gate (still NO_GO)

Independent and separately authorized CST-DEV enrollment must establish a **B001-06-specific Linux service principal**, host-verified UID and signer key custody bound to the *existing* custodian public-key pin, genuine proof-of-possession and durable nonce replay prevention, a separately authenticated scoped direct-TLS PostgreSQL writer without superuser/SET ROLE, and an independently authenticated post-commit reader. Missing private key evidence is **not** permission to generate another key or silently replace trust pins.

Only after independently proving all of those and obtaining source review plus owner approval may one live event13 be issued. The five-minute Owner OTP and event14 still have their own separate gates. **Worker, ACK and PROD remain OFF.**
