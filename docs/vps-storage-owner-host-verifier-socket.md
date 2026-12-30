# VPS Storage Owner-confirmed Git worktree socket

## Purpose

The Unix-domain socket accepts one bounded request from API UID 1000. It
independently verifies the consumed CST-DEV Owner nonce, live resource
fingerprint and active Google Super Admin identity, then calls the fixed
worktree executor. It is no longer a read-only no-op verifier in the proposed
executor release.

The only permitted operation is removal of
`/opt/sc-sixflow-dev-releases/audit-pr912-635fc985`, a clean merged Git
worktree associated with Sport-Center-Admin PR #929. The branch and shared
repository remain. The executor does not use `--force`.

## Runtime files

- `/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py`
- `/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py`
- `/usr/local/lib/cst-dev-vps-storage/owner-host-executor.py`
- `/etc/systemd/system/cst-dev-vps-storage-owner-verifier.service`
- `/run/cst-dev-vps-storage-owner-verifier/verifier.sock`

The app container runs as UID/GID 1000 and receives only the socket directory
read-only. The socket is root-owned, group 1000, mode 0660. The root service is
sandboxed and has no Docker socket.

## Executor safeguards

The executor verifies the exact path, inode/device, Git pointer, branch, HEAD,
clean status, merged commit ancestry, Git registration, known symlinks,
process references and nested mount boundaries. It creates an atomic
root-owned one-use marker, fsyncs an intent receipt, runs the fixed Git
worktree-removal command, verifies the branch remains, then fsyncs a completion
receipt. Ambiguous failures remain consumed and require manual reconciliation.

## Staged activation

1. Merge only after independent review and all CI pass.
2. Install the exact pinned source files root-owned and non-writable.
3. Verify the service unit with `systemd-analyze verify`.
4. Activate the service only through the approved CST-DEV release planner.
5. Deploy only the DEV API image with the read-only socket mount.
6. Verify health, peer UID and fail-closed denial cases.
7. The first real operation occurs only after the Owner's explicit Google
   confirmation in the panel.

No private key, signature, uploaded envelope, arbitrary command, arbitrary
path, Docker cleanup, broad filesystem cleanup, OpenClaw, active database,
worker or PROD change is included.
