# CST-DEV B001-06 — independent native origin custody gate (source only)

**Status:** reviewed-source candidate, NOT installed or enabled on the live VPS.
Project `xssrfshdrtdfupgqwfdw`, Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`. PROD strictly excluded.

## What the new code does

The signed ACK writer previously refused all non-test calls with `AUTHENTICATED_INDEPENDENT_ORIGIN_READER_NOT_INSTALLED`. The new `b00106-postnative-ack-origin-custody.mjs` introduces a fixed, root-owned, fail-closed **third-signer provenance validation** step, called only after:

1. A dedicated writer principal confirms direct PostgreSQL TLS, narrowly scoped PG17 grants and B001-06 row lock.
2. A different, read-only `ai_task_b00106_observer_dev` connection independently checks the exact 15/17-event result history and B001-06 scope.
3. Both the DELL native observer and the independent receiver provide valid, distinct server-pinned Ed25519 signatures over the identical result, receiver, current database hash, observation and nonce.

The new third key authenticates a distinct **approved DELL OS-origin collector**, not the producer, observer or receiver signers. The server must read exactly the following three root-owned (0700 folder, 0600 files) artifacts from `/etc/ai-task/b00106-postnative-ack-origin`:

- `origin-fingerprints.json`: exact canonical scoped trust manifest, third Ed25519 SPKI fingerprint, independently approved Windows collector SID.
- `origin-public.pem`: public key only; neither private key nor recovery token may be copied to VPS, GitHub or a worker.
- `sealed-origin.json`: canonical signed collector envelope, carrying the same B001-06 generation/result, 15/17-event database digest, preflight digest, both existing signer digests, unique nonce, exact receiver, source SHA, Windows SID and separate solve/execute native receipt hashes.

The verifier demands a fresh signature (30-second issued-age, up to 120-second validity), exact root ownership and file set, distinct third public key, canonical Ed25519 signing domain, pinned scope, and match to the *already* verified independent DB observation. Crucially, both signed `solveNativeReceiptSha256` and `executeNativeReceiptSha256` must equal SHA-256 of the actual canonical projected native receipt bytes (`canonicalJson(projectB006Native(...)) + LF`) independently read from the DELL capture. A valid third-party Ed25519 signature on a different native receipt SHA is rejected. An unknown key, old event, different result, altered nonce, foreign SID, weak permissions, symlink, extra file or forged claim is **NO_GO**. This code cannot register keys, issue a claim, invoke OpenClaw, sign for anyone, post a result or call ACK itself.

## Real collector, key enrollment and transport — not yet installed

A **separate independent custodian** must review/enroll a non-exportable signer tied to the authorized Windows collector SID and prove that signer only attests evidence obtained by `readB00106DellPostnativeNativeEvidence` from its *fixed* DELL source directory. A plain text SID field alone does NOT authenticate the Windows process; the operational enrollment and actual OS principal attestation are required. The collector must genuinely re-read both native SOLVE and EXECUTE file sets, including raw stdout, exit codes, instructions, source/repaired input and OS custody, not just sign any bytes provided by the worker or ChatGPT.

The collector/custodian must also establish an independently authenticated **DELL-to-VPS transfer** into the fixed root custody directory, with an immutable, auditable receipt and exclusive ownership. None of those processes, credentials, keys, services or mounts are installed by this PR. The live enable flag `AI_TASK_DEV_B00106_POSTNATIVE_ORIGIN_ENABLED` remains OFF. It MUST remain OFF while actual roots are empty.

Only after the full chain is deployed, independently reviewed, and the trusted collector actually produced the signed witness may a dedicated root-owned receiver call `recordB00106SignedAckOnce` using **separate** writer and observer DB connections, with the source's existing strict signed-receiver checks. The transaction itself remains the sole owner of one-time CALLBACK_ACK insertion and bridge completion, never of automatic Owner acceptance. The receiving HTTP route remains absent on purpose; a distinct approved internal caller is needed.

## Tests and hard NO_GO

Run `node --test artifacts/api-server/src/lib/b00106-postnative-ack-origin-custody.test.mjs`. Tests generate an ephemeral *test-only* Ed25519 keypair, three files under a disposable directory and synthetic signed ACK/DB objects. They exercise independent key separation, replay and stale timestamps, SID mismatch, altered data, canonical format and file custody. Test keys and files are deleted. This proves source contracts, NOT real Windows identity, real OpenClaw solve/execute, server-owned root custody, role provisioning or actual ACK.

Do not consume a renewed custodian/Owner receipt or claim4 merely because these tests PASS. **B001-06 is PENDING/NO_GO** until the authenticated OS collector, independent transfer, actual writer login, public root pins and genuine functional result/ACK have all been verified. Original BLOCKED history must remain immutable and PROD must not be touched.
