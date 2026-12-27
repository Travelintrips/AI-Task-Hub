# VPS Storage manual deletion — guarded implementation plan

## Current deployed state

- DEV inventory API is GET-only.
- The host publisher emits 19 inventory rows (2 Docker image approvals and 17 DEV artifact rows).
- Every published row is `protected: true`; no row carries a deletion grant.
- The active AI Task Hub DEV image and the previous rollback image are protected.
- The legacy allowlisted image that is absent from Docker is displayed as STALE and is not a deletion candidate.
- No DELETE route, host executor, deletion permit, or deletion receipt exists today.

## Required design before destructive code is enabled

### 1. Eligibility is host-derived, never client-selected

The browser may submit only opaque inventory item IDs. The host must independently resolve each ID against a fresh root-owned inventory and a separately provisioned, short-lived deletion permit. The permit must bind:
- exact environment `CST-DEV`;
- category and canonical resource identity (Docker image digest or artifact canonical path);
- exact resource fingerprint and inventory generation;
- reason, requester identity, independent approver identity and review reference;
- one-time nonce, issued/expiry timestamps and a strict maximum batch size.

A GitHub PR approval, UI checkbox, inventory row, tag, or stale audit row is not a deletion permit.

### 2. Docker image safety

The host executor must fail closed when an image:
- is referenced by any running, stopped, created, or restarting container;
- is the active application image, previous rollback image, any approved rollback, or any image pinned by a release manifest;
- is part of an OpenClaw, database, worker, WhatsApp, Customer Portal, or production service;
- has a mutable/ambiguous reference, missing digest, or changed fingerprint since preview.

Use the immutable image ID/digest for the final compare-and-delete. Never delete containers, volumes, networks, or build cache as a side effect. Never use broad `docker image prune`, `docker system prune`, wildcards, or tag-only deletion.

### 3. Artifact safety

The host executor must restrict paths to the two approved DEV release roots, reject symlinks and mount points, and verify root-owned custody, inode/device identity, exact path, manifest binding and absence of active references. It must reject:
- active release and rollback directories;
- paths referenced by any current/retained manifest, container mount, service, or deployment record;
- production or non-DEV paths;
- any path whose ownership, mode, inode, or digest changed after preview.

No recursive deletion based on client-supplied path. Resolve and compare canonical path and file identity again immediately before action.

### 4. Separate host authority

Do not give the API container the Docker socket, host root, or write access to release roots. A dedicated root-owned host executor should expose a narrow local Unix-socket protocol with fixed request schema, bounded payload, peer-credential verification, no shell, and a dedicated systemd sandbox. The executor must validate the permit itself and append a root-owned audit receipt before and after the action. The application can request a preview but cannot mint permits.

### 5. Two-stage workflow

1. Preview: fresh inventory, independently computed eligible set, exact identities, size and dependency checks; no mutation.
2. Approval: separate approver signs a one-use permit bound to the exact preview digest and a short expiry.
3. Confirm: fresh identity/Google step-up, CSRF, exact confirmation phrase, re-read permit, re-run every safety check, atomically consume nonce, append intent receipt.
4. Execute: exact compare-and-delete of one resource at a time; stop on any mismatch.
5. Verify: confirm only the exact resource is absent, no protected resource changed, publish fresh inventory and append completion/failure receipt.

### 6. Rollback and audit

Deletion is not generally reversible. Therefore rollback means stopping the batch on any error, retaining all unrelated resources, and recording the exact pre/post identities. Do not promise recovery of deleted bytes. The executor must write an append-only audit receipt before and after every action. Receipts include actor, approver, resource fingerprint, permit ID, preview digest, timestamps, result and error class, without secrets.

## Explicit current gate

**No item is eligible. No deletion endpoint or host execution is authorized by this PR.** The deployed UI must keep all checkboxes and delete controls disabled until the host permit authority and executor have been independently reviewed and tested using disposable synthetic resources. Production, OpenClaw, databases, active workers, current DEV application image and rollback images are never candidates.
