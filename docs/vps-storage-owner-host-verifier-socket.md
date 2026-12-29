# VPS Storage Owner host-verifier socket (read-only)

## Purpose

PR #712 adds a host-side verifier for the already-consumed Google Owner confirmation.
This change connects the DEV API to that verifier over a narrow Unix-domain socket.

The host verifier independently checks:
- exact CST-DEV target and current inventory timestamp;
- current live resource fingerprint and the Owner preview digest;
- the already-consumed one-use nonce in the CST-DEV ledger;
- the matching active Google-linked `super_admin` identity.

The verifier runs a read-only database transaction and returns
`resourceOperations: 0` and `deletionEnabled: false`. It does not delete,
rename, quarantine, move, or change any filesystem, Docker, service, or database
resource.

## Runtime files

- `/usr/local/lib/cst-dev-vps-storage/owner-host-verifier.py` from PR #712
- `/usr/local/lib/cst-dev-vps-storage/owner-host-verifier-server.py` from this PR
- systemd candidate: `deploy/hostinger/vps-storage-owner-verifier.service.candidate`
- socket: `/run/cst-dev-vps-storage-owner-verifier/verifier.sock`
- compose overlay: `deploy/hostinger/docker-compose.development.vps-storage-owner-verifier.yml`

The app container runs as UID/GID 1000. The socket is root-owned, group 1000,
mode 0660. The socket directory is root-owned group `githubrunner` mode 0750 (the host's
existing GID 1000 group). The app receives the
directory read-only. The host service has no filesystem write path except its
runtime socket directory and only CAP_CHOWN to set the socket group.

## Staged activation

1. Merge only after independent review and all CI passes.
2. Install the two verifier source files root-owned and non-writable.
3. Run `systemd-analyze verify` on the candidate unit.
4. Start the verifier service in CST-DEV and confirm its socket ownership/mode.
5. Add the compose overlay and restart only the DEV API container in the normal
   exact-SHA deployment workflow.
6. Test a synthetic request and the Owner-confirmation flow. A valid response
   must say `OWNER_VERIFIED_NOOP`, `resourceOperations: 0`,
   `deletionEnabled: false`.
7. Verify missing socket, wrong peer, wrong identity, stale inventory, expired
   nonce, wrong target, or changed fingerprint all fail closed.

No host executor is installed or enabled by this PR. No resource deletion is
implemented. The current Owner endpoint remains a simulation-only endpoint.

## Explicit exclusions

No private key, signature, uploaded envelope, repeated signature ceremony,
Docker socket, arbitrary command, arbitrary path, resource deletion, Docker
image cleanup, volume cleanup, OpenClaw changes, active database changes,
worker activation, or PROD deployment.
