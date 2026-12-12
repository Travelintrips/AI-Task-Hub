# Issue #1968 — current CST-DEV schema adoption record

**Environment:** CST-DEV project `xssrfshdrtdfupgqwfdw`, PostgreSQL 17.6.1.121.

## Current live state

The current CST-DEV database already contains the complete Issue #1968 schema and roles:

- Four tables under `ai_platform`: review receipts, receipt revocations, Owner OTP reservations, and signed Owner decisions.
- All four tables are owned by `issue1968_schema_owner` and have RLS plus FORCE RLS enabled.
- The dedicated NOLOGIN roles already exist for schema ownership, OTP issue, receipt write/revoke, evidence read, and Owner decision write/read.
- The LOGIN principal `issue1968_evidence_reader_login` already exists with NOINHERIT/NOBYPASSRLS/NOSUPERUSER and only CONNECT plus SET ROLE membership into `issue1968_signer_evidence_reader`.
- The evidence-reader role has column-scoped SELECT grants only for the required evidence fields; it has no write grants.
- The Owner binding helper exists, is owned by postgres, is SECURITY DEFINER with fixed `search_path=pg_catalog`, and is executable by the evidence-reader role.
- Current live catalog inspection confirms the evidence-reader role has no AUTH schema USAGE and no direct SELECT privilege on `auth.users`, `auth.sessions`, or `auth.identities`.

## Migration decision

No schema migration is required to activate the current CST-DEV evidence-reader path.

The former file `artifacts/api-server/migrations/20261212_issue1968_evidence_reader_roles.sql` was removed because it contained plain `CREATE TABLE` statements for these already-existing live relations. It was not safe to apply to the current CST-DEV database and must not be reintroduced as an automatically applied migration.

The full schema DDL remains in `issue1968-cstdev-schema-candidate-v2.sql` strictly as a disposable PostgreSQL 17 bootstrap/QA candidate. The PG17 QA script applies that candidate only to a loopback disposable database. It must never be applied to the live CST-DEV database or PROD.

## Operational gate

This adoption record does not provision a DB password, activate the Evidence Reader service/socket, issue Owner OTP, sign a receipt, dispatch a worker, deploy, or authorize PROD.
