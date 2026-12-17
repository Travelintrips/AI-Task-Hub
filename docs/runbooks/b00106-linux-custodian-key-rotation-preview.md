# B001-06 — Linux custodian key rotation PREVIEW (CST-DEV)

Status: **SOURCE ONLY / DEFAULT OFF / NO_GO**. Related: Issue #416, merged PR #417/#420/#421.

## Decision boundary

The existing public trust manifest still pins the former custodian candidate, originally staged for Windows. The new Linux identity `cst-b00106-custodian` (UID/GID 974, nologin) has been observed on `srv1792369`, but that observation **does not prove possession of a matching private key**. Never reuse the Windows private candidate, generic ONEJOB signer keys, an Owner issuer key, or PostgreSQL credentials as the custodian identity.

## Public-only preview contract

`b00106-v2-linux-trust-rotation-preview.mjs` takes the installed manifest and old public PEMs, plus *separately supplied* new Linux custodian and independent verifier public PEMs. It checks:
- installed public PEM hashes match the specified previously installed manifest and expected baseline hashes;
- all four key identities (old custodian, retained Owner issuer, replacement Linux custodian, independent verifier) are distinct canonical Ed25519 public SPKIs;
- bridge ID and historical source commit stay fixed; the Owner issuer public pin remains unchanged;
- new proposed public manifest can be deterministically constructed using the existing public-candidate helper.

**Limit:** These inputs are not live authenticated filesystem observations. A caller-provided old manifest and expected pins cannot authorize trust rotation. Only an independent root-controlled verifier may compare them against the *actual* on-host trusted files before any separately approved change.

## Mandatory separate release gates

1. Independently authorize rotation scope and baseline public manifest fingerprints, with an explicit rollback and audit record; no active trust file changes during preview.
2. Enroll two separate Linux OS/service principals and keys (custodian and verifier) with least privilege and root-controlled key custody. Private keys never enter Git, ChatGPT, logs or API payloads. Require actual signed challenge/proof of possession and host OS identity; a generated synthetic key is not proof.
3. Persist event13-specific nonce atomically and reject replay, wrong principal, stale proof or cross-purpose attempt. Prior Owner OTP/review nonces are unrelated.
4. Validate shared `job_events` FORCE RLS readiness without bypass or unreviewed shared-table DDL. Use authenticated direct-TLS/SCRAM writer/reader, column-limited INSERT, single winner / replay 23505 and independent post-COMMIT readback.
5. A separately approved DEV-only cutover can rotate trust after exact-SHA CI and independent approval. Then separately authorize actual event13 and, only afterwards, action-bound Google Owner V2 OTP/event14.

No signer unit, systemd credential, keypair, database role or trigger is created by this preview. **No event13/14, OTP email, worker, lease, ACK or PROD.**
