# VPS Storage host permit protocol — DEV only

## Purpose

Define the missing trust boundary between the existing read-only preview and any future destructive host operation. This PR is protocol/design only. It does not install a service, create keys, issue permits, add an API mutation route, or delete resources.

## Observed baseline (27 December 2026)

- DEV application runtime remains healthy on merge SHA `e482925649751ec48da6279aa16014780f2cddde`.
- Inventory contains 2 Docker image rows and 17 DEV artifact rows.
- The live preview reports 0 eligible resources and 0 destructive operations.
- The API remains GET-only.
- No dedicated VPS Storage permit directory, executor socket, or systemd executor unit exists.
- Existing Sport Center release approval and B001-06 issuers are separate authorities and must not be reused.

## Trust model

### Permit issuer

A separate Owner-controlled signing authority, outside the AI Task Hub API container and outside the host executor, must issue a signed, one-use permit. The issuer must authenticate the requester and a distinct approver, record the approval event, and sign a canonical payload using an asymmetric key held outside the VPS.

The VPS receives only the public verification key(s), key ID, and signed permit. No private signing key or shared HMAC secret is installed on the VPS, application container, or repository.

### Signed permit schema

The signed canonical JSON payload must contain exactly:
- `version`: integer protocol version;
- `environment`: exactly `CST-DEV`;
- `permitId`: UUID;
- `nonce`: cryptographically random one-use nonce;
- `keyId`: allowlisted public key identifier;
- `category`: exactly `docker-images` or `dev-artifacts`;
- `resourceId`: immutable image digest or canonical artifact identity;
- `resourceFingerprint`: SHA-256 of the complete host-derived resource identity;
- `previewDigest`: SHA-256 of the fresh preview document;
- `requesterSubject` and `approverSubject`: distinct stable identity subjects;
- `approvalReference`: immutable Owner approval event reference;
- `reason`: bounded non-empty reason;
- `issuedAt` and `expiresAt`: UTC timestamps, maximum five-minute lifetime;
- `maxOperations`: exactly 1.

The signature is detached and covers the canonical UTF-8 payload bytes. Reject duplicate JSON keys, unknown fields, noncanonical encoding, unknown key IDs, invalid signatures, future issue time, expired permits, excessive lifetime, reused nonce, requester/approver equality, or a preview/resource fingerprint mismatch.

A GitHub PR approval is code review evidence, not an operational deletion permit.

## Host executor boundary

- A dedicated root-owned systemd service is the only component allowed to contact the Docker daemon or mutate approved DEV artifact paths.
- API container receives no Docker socket, no host root, no host write mount, and no permit-signing capability.
- Unix socket has a fixed path, root-owned parent directory, dedicated group, mode 0660, and verifies peer UID/GID via kernel credentials. It accepts a bounded fixed JSON schema only; no shell, command string, path from caller, or arbitrary Docker arguments.
- The executor validates the signed permit independently, loads the fresh root-owned inventory and audit snapshot, re-computes all dependencies, and compares the exact preview digest and resource fingerprint immediately before execution.
- Nonce consumption is durable and atomic before the operation. A crash after nonce consumption is treated as indeterminate and cannot be replayed.
- Append-only intent receipt is fsynced before the operation; completion/failure receipt is fsynced after it. Receipts contain no credentials or tokens.
- Each permit authorizes one resource only. Batch deletion is not supported.

## Resource-specific invariants

### Docker Images

Reject if any running, stopped, created, restarting, paused, or dead container references the image. Reject active/previous/retained rollback images, release-manifest images, production or non-DEV images, OpenClaw, database, worker, WhatsApp, Customer Portal and any shared base image. Compare immutable image ID and full inspection fingerprint at final check. Never remove containers, volumes, networks, build cache, tags by wildcard, or invoke prune.

### DEV Artifacts

Only exact canonical children of the two approved DEV release roots can be considered. Reject symlinks, mount points, hardlinks, changed inode/device/owner/mode/digest, active or retained release/rollback references, container mounts, systemd references, deployment references, and any unknown custody state. Never accept a client-supplied filesystem path. No recursive path from request is ever passed to a shell.

## Required implementation gates

1. Owner selects and provisions an external signing authority and publishes public key fingerprint(s).
2. Independent security review approves issuer, canonicalization, signature verification, nonce ledger, socket ACLs, systemd sandbox, and receipt custody.
3. Implement verifier-only service in a non-destructive mode; no delete syscall or Docker remove API is present.
4. E2E invalid-permit tests: forged signature, wrong key, unknown key, expired, future, replay, wrong environment, requester=approver, mismatched preview, changed fingerprint, malformed/duplicate JSON, and socket peer mismatch.
5. Disposable synthetic resources are used to validate the future destructive adapter only after verifier review. The synthetic harness is not evidence that the production host executor is authorized.
6. Only after independent review and a separate Owner operational decision may a destructive adapter be proposed. That later PR must be separate from this protocol PR.

## Explicit HOLD

Until all gates pass:
- no production host executor is installed or started;
- no signing keys or permits are provisioned;
- no DELETE/POST API is added;
- all UI delete controls remain disabled;
- all 19 current inventory rows remain protected;
- PROD, OpenClaw, databases, workers, active DEV image and rollback images remain excluded.
