# Task200 Unix socket RPC candidate (HOLD)

Source-only and default-OFF. Four fixed role sockets expose one operation each:
writer/record, owner/sign, issuer/sign, grant/issue. Host-side socket-activated
Python gates require Linux SO_PEERCRED UID/GID and a socket-bound SO_PEERPIDFD,
with the live peer's exact cgroup v2 Docker scope pinned by a root-owned,
non-group/world writable policy. No UID-only fallback. Both identity and
liveness are checked before reading and again before invoking the child.
Strict request shape, one-line framing, size bounds and an 8s child timeout remain. Each service gets only its own systemd credential directory;
the API receives only the socket mount.

## Host identity evidence (read-only)
The current CST-DEV API container runs as uid/gid 1000:1000 (node). Docker
UsernsMode is empty and no user-namespace remapping is enabled; host uid/gid
1000 resolves to githubrunner. The candidate socket group is therefore
githubrunner; UID/GID alone therefore cannot authenticate the API. The example
is deliberately invalid until the exact full /system.slice/docker-<64 hex>.scope
is independently verified and pinned. During separately authorized staging,
verify the intended container identity and its host-side /proc/<pid>/cgroup;
install the reviewed policy from a root-controlled directory, mode 0644.
Never discover and trust the scope automatically. Container replacement requires
a new verified pin; stale, missing, malformed, inaccessible, dead or unsupported
peer evidence denies access. Linux SO_PEERPIDFD (6.5+) and cgroup v2 are required.
The four candidate units need ProtectProc=default for cross-UID cgroup reads;
this exposes otherwise permitted process metadata, not new privileges. DynamicUser,
ProcSubset=pid, credential isolation, empty capabilities and other sandboxing
remain. Independent review of this visibility trade-off is required before
installation. The policy is public metadata, not a secret. The tmpfiles candidate creates
the parent as root:githubrunner mode 0750. No host files have been created.

## Release blockers
The source now includes a read-only persisted-facts preview/confirmation UI and a sequential HTTP orchestration path: decision writer -> Owner signer -> Issuer signer -> Grant issuer. Each receipt is checked and all responses remain prepared=false, dispatchPermitted=false and finalAckVerified=false. Synthetic operational-flow tests cover the signed chain and revocation behavior; CI runs those tests.

The current app container has no /run/gpt02-prepare mount; it only has existing
read-only mounts. The candidate DEV overlay adds a writable mount of that
socket directory and supplementary GID 1000. This must be tested on an
isolated container before release. The four service units and credentials are
not installed/provisioned. An isolated same-UID host denial and pinned
 disposable container acceptance were demonstrated with a no-effect child on
the DEV host; actual application-container handoff, installed service identity,
real Owner session, live database ledger and end-to-end grant orchestration
remain unverified. No private DSN/key may be mounted into API. No migration,
deployment, worker or PROD change is authorized by this candidate.
