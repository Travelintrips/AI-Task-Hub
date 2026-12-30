# CST-DEV VPS Storage Owner confirmation and worktree executor release lane

This release lane extends the existing read-only inventory and Google
Super Admin confirmation flow with exactly one fixed DEV Git worktree
operation. It does not create a general storage deletion API.

## Manifest

The independent HOLD manifest retains the existing `vpsStorageReadOnly`,
`vpsStorageOwnerApproval`, and `vpsStorageOwnerHostVerifier` scopes. The host
verifier scope now pins the exact SHA-256 of:
- `inventory.py` (shared live fingerprint implementation);
- `inventory.py` (shared live fingerprint implementation);
- `owner-host-verifier.py`;
- `owner-host-verifier-server.py`;
- `owner-host-executor.py`;
- the systemd service unit.

The host verifier manifest explicitly states `grantsDeletion=false` at the generic planner
layer. The separate `vpsStorageOwnerWorktreeExecutor` manifest must additionally
pin the exact target, branch, HEAD, merge commit, `git-worktree-remove-no-force`
operation, `maxOperations=1`, `requiresGoogleOwnerConfirmation=true`, and
`grantsBatchDeletion=false`. The separate environment flag
`VPS_STORAGE_OWNER_WORKTREE_EXECUTOR_ENABLED=true` is admitted only when that
exact manifest is present. The executor cannot accept arbitrary paths or commands.

## Runtime scope

The API container receives only the Unix socket directory read-only. The
existing approval/simulation release without the executor manifest keeps the
worktree executor flag absent and the destructive route returns 404. It does
not receive the Git repository, target worktree, host root, or Docker socket.

The root service uses `ProtectSystem=strict` and
`NoNewPrivileges=true`. Its writable paths include the one pilot worktree, the common repository's
`.git/worktrees` metadata directory, the private executor StateDirectory and
socket runtime directory. Git also requires the pilot's parent directory
`/opt/sc-sixflow-dev-releases` writable to unlink the child directory. This
parent-level permission is broader than the target, so the executor is fixed
to the one path and accepts no caller-selected path, shell command or batch.
All other filesystem roots remain read-only.

## Operation and audit

A single Google Owner confirmation binds the current preview digest and
resource fingerprint. The host verifies the consumed nonce and active Owner
identity, then removes only the clean merged worktree using
`git worktree remove` without `--force`. The local branch and shared Git
repository are retained. A root-owned one-use marker and fsynced intent,
completion or failure receipts prevent replay and support audit.

## Release requirements

Independent review, complete DEV CI, isolated executor tests, exact root-only
planner custody, systemd verification and separately approved DEV activation
are mandatory. The executor must remain inactive until those gates pass.
No PROD, OpenClaw, database, worker, Docker resource, active release or rollback
changes are permitted.
