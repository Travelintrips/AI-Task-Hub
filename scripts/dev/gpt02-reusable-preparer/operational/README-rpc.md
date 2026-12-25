# Task200 Unix socket RPC candidate (HOLD)

Source-only and default-OFF. Four fixed sockets expose only one operation each:
writer/record, owner/sign, issuer/sign, grant/issue. The host-side Python
socket-activated service checks Linux SO_PEERCRED against a root-owned UID
allowlist, strict request shape, one-line framing, size bounds and an 8s child
timeout. Credentials remain in the individual systemd service credential
directory; the API receives only the socket mount.

Release blockers: socket group gpt02-task-api and allowed peer UID are
placeholders and must be independently reconciled to the deployed API UID/GID.
The current compose has no socket mount. The current decision route still needs
integration with the RPC writer and a human preview/confirmation screen.
Owner/issuer signer and grant-issuer orchestration also needs a reviewed caller.
No unit is enabled, no socket is created, no credentials or UIDs are provisioned.
No live SO_PEERCRED cross-container test is claimed. Do not mount private DSNs
or signing keys into the API container. No migration, deployment, worker or PROD
change is authorized by this candidate.

A separate DEV compose overlay candidate is supplied. It mounts only the socket
folder and adds the exact numeric API group supplied by the release operator;
it never mounts a credential directory. The GID and peer UID are intentionally
required external inputs and are not guessed or provisioned by CI.
