# VPS Storage Owner-confirmed deletion guardrails

## Fixed first pilot

This implementation is deliberately limited to one clean DEV Git worktree:

- Path: `/opt/sc-sixflow-dev-releases/audit-pr912-635fc985`
- Repository: `Travelintrips/Sport-Center-Admin`
- PR: #929, merged
- Worktree HEAD: `4147c09e42c02527524deb272fe9d937b1f32dc3`
- Merge commit: `b7b2a4ecbbf27f7dd6c7e32105c2874bb056b9aa`
- Branch preserved: `fix/audit-pr912-definition-parity-20261213`

The action is `git worktree remove` without `--force`. It removes only the
worktree directory and its Git worktree registration. It does not delete the
branch, shared repository, Git object database, other worktrees, or Docker
resources. A dirty worktree is rejected by Git and is never force-removed.

## Owner flow

The panel allows exactly one selected item and one Google Super Admin
confirmation. The API checks the current inventory timestamp and fingerprint,
consumes a one-use CST-DEV nonce, then calls the fixed host socket operation.
The host independently verifies the consumed nonce, current Google Super Admin
identity and live resource fingerprint before running the fixed Git command.

No payload signing, private key, uploaded envelope, or repeated signature
ceremony is required. The browser cannot submit arbitrary paths, shell
commands, Docker arguments, batch sizes, or branch names.

## Host-side safety checks

Before execution, the host checks:

- exact target path, root ownership, mode, device and inode;
- exact `.git` worktree pointer, branch, HEAD and clean status;
- the exact merged commit ancestry and unchanged local branch ref;
- exact worktree registration in the shared repository;
- no active process working directory, executable or open descriptor under
  the target;
- no target/nested mount points or device crossings;
- only the two previously observed `node_modules` symlinks, each pointing to
  its exact sibling dependency directory;
- no hard-linked regular files;
- root-owned executor state directory and one-use permit marker.

The service is sandboxed with `ProtectSystem=strict` and
`NoNewPrivileges=true`. Writable paths are restricted to the exact worktree,
the shared repository's `.git/worktrees` metadata directory, its private
StateDirectory, and the Unix socket runtime directory. The API container only
receives the socket directory read-only; it has no Git repository, target
directory, host root, or Docker socket mount.

## Replay, receipts and failure

An atomic root-owned `O_EXCL` marker consumes each permit locally before
mutation. The host writes and fsyncs intent and completion/failure receipts.
A consumed marker is never removed or reused. Any ambiguous partial failure
requires manual reconciliation and cannot be retried with the same Owner
confirmation.

## Explicit non-goals

- No Docker image, container, volume, build cache or network deletion.
- No branch deletion, shared Git object pruning or generic filesystem cleanup.
- No other DEV artifact or worktree is eligible in this first pilot.
- No OpenClaw, database, worker, active release, rollback or PROD changes.
- No automatic retry or force deletion.

## Activation gate

The executor source is not itself an activation. It must pass independent
review, full DEV CI, exact root-only planner custody checks and systemd
validation. Host service installation and API deployment are separate DEV
release actions. The actual worktree is removed only after the Owner presses
the single Google-confirmed action in the deployed panel.
