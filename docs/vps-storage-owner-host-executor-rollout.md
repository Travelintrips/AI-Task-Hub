# VPS Storage Owner-confirmed host executor — prerequisite and rollout

## Current state

PR #710 deploys a Google-authenticated Owner confirmation endpoint. The endpoint
consumes a one-use CST-DEV nonce and writes intent/completion simulation receipts.
It explicitly returns `resourceOperations: 0` and `deletionEnabled: false`.
The installed Unix socket is status-only and rejects mutation requests. No host
deletion executor is installed.

## Narrow prerequisite in this change

The host must independently read the exact consumed nonce row before acting.
The existing `ai_task_vps_identity_reader_dev` role can verify the active
Super Admin in `public.users`, but currently cannot access the private nonce
schema. The accompanying source-only migration grants that existing role
USAGE on `vps_storage_private` and SELECT on the nonce ledger, with a
CST-DEV-only SELECT RLS policy. It adds no login, credential, or write grant.

The migration is not applied by this PR. Do not apply it to PROD or an active
database without the isolated CST-DEV migration/review process.

## Required host-executor contract

After the prerequisite is reviewed and applied to isolated CST-DEV, implement
a root-owned Unix-socket executor with these constraints:

1. Accept only the application container's dedicated peer UID and a strict,
   bounded JSON schema. Never accept arbitrary paths, shell commands, Docker
   arguments, or caller-selected roots.
2. Allow only one explicitly pre-cleared DEV artifact at a time. The first
   pilot target is `/opt/sc-sixflow-dev-releases/audit-pr912-635fc985`,
   tied to PR #929 / source commit `4147c09e42c02527524deb272fe9d937b1f32dc3`
   and merge commit `b7b2a4ecbbf27f7dd6c7e32105c2874bb056b9aa`.
3. Independently read the nonce row over TLS using the existing read-only
   identity-reader credential. Match permit ID, nonce, environment,
   preview digest, resource fingerprint, requester subject, approver subject,
   issued/expiry times, and unconsumed local execution state. Re-check the
   Google-linked Super Admin's active role using the same restricted reader.
4. Consume a root-owned local one-use execution marker atomically before any
   filesystem mutation. Replay, concurrent requests, stale permits, changed
   fingerprints, symlinks, mount crossings, hard links, and unknown targets
   must fail closed.
5. Write and fsync an intent receipt before mutation and a completion receipt
   after. Receipts must record the exact path, inode/device, fingerprint,
   Owner subject, permit ID, result, and operation count.
6. Use an atomic same-filesystem quarantine rename, re-check identity after
   rename, and rollback the rename if any pre-delete check fails. Delete only
   the exact quarantined target using symlink-safe traversal. Never touch
   Docker images, volumes, OpenClaw, active services, rollback releases, or PROD.
7. Keep the API confirmation endpoint and host executor disabled until the
   exact implementation has independent review, isolated tests, and explicit
   DEV activation approval.

## Acceptance tests

- Correct consumed Owner permit: one target, one operation, two durable receipts.
- Missing/expired/replayed/mismatched permit: zero operations.
- Wrong Google identity or inactive Super Admin: zero operations.
- Wrong path, symlink, mount crossing, inode/fingerprint drift: zero operations.
- Concurrent replay: at most one operation.
- Failure after quarantine rename: restore original path and record failure.
- Verify only the named synthetic fixture is deleted in isolated tests.
- Verify the real pilot path remains untouched until a separate final UI test.

## Explicit non-goals

No Owner private key, detached signature, uploaded envelope, or repeated
signature ceremony. No broad filesystem cleanup. No Docker socket in the API
container. No automatic migration, deployment, or PROD change.
