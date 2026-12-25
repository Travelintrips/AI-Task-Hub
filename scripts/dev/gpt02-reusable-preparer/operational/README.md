# Task #200 — CST-DEV operational integration candidate (HOLD)
Source only; no live role, credentials, deployment, migration, dispatch, or ACK.
The existing preparation route, signer, relock timer and fixture source remain
unchanged. The new, separate decision API is default-off. It uses the existing
Google session admission, company, same origin, URL/task and confirmed digest.
It cannot prepare or dispatch a task. The service CLI has three bounded modes:
Owner signature, issuer countersignature, and grant issuance; the grant
issuer never loads a private key. Each uses its own protected credential
directory, dedicated verified TLS connection, no role membership, scoped
SQL function allowlist with source pin and serializable transaction. The
atomic decision gate and its fact reader are checked before each operation.
Unknown commits are never retried. No generic signing route or SQL port is
available to HTTP callers.

## Release package and gate
The offline manifest pins the previously independently reviewed migration
and rollback fixture files and their order. It deliberately does not strip
fixture guards or generate runnable hosted DDL. A hosted migration/restore
candidate remains blocked until an authorized owner execution route, exact
baseline function definitions/ACLs and cloned representative schema are
available. Do not temporarily expand existing role membership to make SET
ROLE work. The rollback must preserve all history and must not replay prior
transactions. Disable admission and close all candidate sessions first;
retire the dedicated roles only after active decisions/grants are reconciled.
Restore only exact captured predecessor definitions, verify their hashes,
and seal evidence. Do not drop existing tables, source, signer or timer.

This source does not provision the protected service identities/directories,
production secrets or HSM, invoke new services, or bind a human-facing
decision UI. A separately reviewed Hub writer credential delivery mechanism
and protected CLI handoff are required; the source deliberately fails closed
without them. Signer public-key pins must be provisioned independently and
reviewed, not trusted from request input. Actual authorized role/ACL/TLS checks
and the full application runtime must be validated before activation. The
new route is registered but returns 404 while disabled. Existing owner
approval, command/attempt and lease remain separate.

## Verification
Node tests run with synthetic keys, synthetic session and simulated scoped
database ports: exact digest, fresh Owner, distinct signatures, revoked
decision, wrong key, default-off and wrong environment, cross-role operation,
failed catalog/function/trigger evidence and unknown commit. These are not
hosted connection or live E2E evidence. Previously approved isolated
PostgreSQL fixture migration/rollback checks remain part of the existing CI.
Offline release-manifest verification checks all seven source pins and
retains every fixture guard. No live E2E or Final ACK claim.
