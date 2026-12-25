# Task200 Unix socket RPC candidate (HOLD)

Source-only and default-OFF. Four fixed role sockets expose one operation each:
writer/record, owner/sign, issuer/sign, grant/issue. Host-side socket-activated
Python gates check Linux SO_PEERCRED against a root-owned, non-group/world
writable UID allowlist, strict request shape, one-line framing, size bounds and
an 8s child timeout. Each service gets only its own systemd credential directory;
the API receives only the socket mount.

## Host identity evidence (read-only)
The current CST-DEV API container runs as uid/gid 1000:1000 (node). Docker
UsernsMode is empty and no user-namespace remapping is enabled; host uid/gid
1000 resolves to githubrunner. The candidate socket group is therefore
githubrunner and the peer allowlist example contains UID 1000. Reconfirm this
mapping after every container image/user change. The policy file is public
metadata, root-owned mode 0644, not a secret. The tmpfiles candidate creates
the parent as root:githubrunner mode 0750. No host files have been created.

## Release blockers
The current app container has no /run/gpt02-prepare mount; it only has existing
read-only mounts. The candidate DEV overlay adds a writable mount of that
socket directory and supplementary GID 1000. This must be tested on an
isolated container before release. Current HTTP decision route still records
only through writer RPC; it does not orchestrate Owner signer, issuer signer,
and grant issuer, and no human-facing persisted-facts preview/confirmation UI
exists. The four service units and credentials are not installed/provisioned.
No live cross-container SO_PEERCRED test, Owner UI acceptance, or end-to-end
grant orchestration is claimed. No private DSN/key may be mounted into API.
No migration, deployment, worker or PROD change is authorized by this candidate.
