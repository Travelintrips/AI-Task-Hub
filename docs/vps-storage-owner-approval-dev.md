# VPS Storage Owner confirmation (CST-DEV)

The current panel flow is one Google Super Admin confirmation for one selected
resource. It does not create a signing payload, request a private key, upload an
envelope, or require a repeated signature ceremony. The destructive worktree
executor is separately disabled unless the root-only release manifest pins its
exact one-target operation and the explicit DEV executor flag is enabled.

## Current first-pilot scope

The only source-authorized destructive candidate in this change is the clean
Git worktree:

- `/opt/sc-sixflow-dev-releases/audit-pr912-635fc985`
- Sport-Center-Admin PR #929
- HEAD `4147c09e42c02527524deb272fe9d937b1f32dc3`
- merged commit `b7b2a4ecbbf27f7dd6c7e32105c2874bb056b9aa`

The operation is `git worktree remove` without `--force`. It preserves the
local branch and shared repository. No Docker image, container, volume, other
worktree, active release, rollback, OpenClaw, database, worker, or PROD resource
is a candidate.

## Panel flow

1. Sign in with the active Google Super Admin account.
2. Mark the exact pilot worktree for preview.
3. Check its current fingerprint and inventory timestamp.
4. Click **Konfirmasi Owner & Hapus** once.

The API consumes a one-use CST-DEV nonce. The host independently checks the
nonce, Google identity, fingerprint, worktree cleanliness, exact branch/HEAD,
merge ancestry, mount/process references and symlink set. It then writes
root-owned intent/completion receipts and invokes the fixed Git worktree
operation.

## Runtime gates

The executor source in the current PR is not active merely because the source
exists. Independent review, CI, root-only planner custody checks, systemd
validation and a separately approved DEV deployment are required first.
PROD must never receive this overlay or service.
