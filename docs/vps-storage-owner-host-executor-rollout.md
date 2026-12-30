# VPS Storage Owner-confirmed single DEV worktree removal

## Current implementation scope

This change implements one narrowly fixed operation for the first pilot only:
remove the clean Git worktree at
`/opt/sc-sixflow-dev-releases/audit-pr912-635fc985`, corresponding to
Sport-Center-Admin PR #929, source commit
`4147c09e42c02527524deb272fe9d937b1f32dc3`, merged commit
`b7b2a4ecbbf27f7dd6c7e32105c2874bb056b9aa`.

It uses Git's own `git worktree remove` command without `--force`.
The local branch `fix/audit-pr912-definition-parity-20261213` and the
shared repository remain. It does not delete the branch, Git object store,
other worktrees, Docker images, volumes, or any application release.

## Owner flow

1. The signed-in Google Super Admin selects exactly this one DEV artifact.
2. The API checks the current inventory snapshot and fingerprint.
3. The API consumes a one-use CST-DEV nonce in the existing PostgreSQL ledger.
4. The host independently reads the consumed nonce over TLS, rechecks the
   active Google Super Admin through the least-privilege identity reader, and
   recomputes the live fingerprint.
5. The host executor checks the exact worktree path, branch, HEAD, clean state,
   merged commit ancestry, Git registration, process references, mount/device
   boundaries, and the two known `node_modules` symlinks.
6. The host atomically records a root-owned one-use permit marker and fsynced
   intent receipt, then invokes `git worktree remove` for the fixed path only.
7. The host verifies the directory and worktree registration are absent, the
   branch ref is unchanged, and writes a fsynced completion receipt.

No payload signing, private key, uploaded envelope, or repeated signature
ceremony is used. The API cannot choose a path or issue arbitrary Git commands.

## Replay and failure behavior

- A consumed PostgreSQL nonce must match the exact preview digest, resource
  fingerprint, Owner subject, and short expiry.
- A root-owned `O_EXCL` marker prevents a permit from being executed twice,
  including after a partial failure.
- Intent and completion/failure receipts are separate, root-owned files.
- A dirty worktree, changed HEAD/branch, changed symlink set, nested mount,
  process reference, missing merge ancestry, or any Git error fails closed.
- `git worktree remove` is deliberately called without `--force`; Git refuses
  a dirty worktree rather than discarding uncommitted changes.
- On an ambiguous partial failure, the permit remains consumed and a failure
  receipt is written. The executor never retries automatically.

## Host service sandbox

The root service remains isolated with `ProtectSystem=strict`,
`NoNewPrivileges=true`, and no Docker socket. Its writable paths are limited
to the single target worktree, the shared repository's `.git/worktrees`
administrative directory, its private StateDirectory, and its Unix socket
runtime directory. All other filesystem paths remain read-only.

The API container receives only the read-only Unix socket directory. It does
not receive the target path, Git repository, host root, or Docker socket.

## Required gates

This PR is source-only. Before installing or enabling the executor:
- independent review of the exact PR head;
- all DEV CI and isolated executor tests PASS;
- root-only planner manifest pins exact executor, server, and systemd hashes;
- systemd candidate validates on the VPS's systemd version;
- DEV API deployment and host service activation are separately approved;
- first real operation is performed only by the Owner's explicit Google
  confirmation from the panel.

PROD, OpenClaw, active databases, workers, active releases, rollback images,
other worktrees, and all Docker resources are out of scope.
