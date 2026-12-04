# CST-DEV B001-06 — independent origin third-signature algorithm v2 review

**Security-review candidate only. Not deployed, enrolled or enabled.**

## Compatibility result, 5 December 2026

The existing independent DELL observer and independent receiver Ed25519
signatures remain UNCHANGED. Only the **third**, OS-origin collector key
may use a new **v2** algorithm, `ECDSA_P256_SHA256_P1363`, with:

- An exact version 2, root-owned, 0700/0600 public pin manifest identifying
  the approved Windows collector SID and algorithm.
- A distinct pinned P-256 public SPKI (`prime256v1` exactly), separate from
  both Ed25519 observer/receiver pins.
- A version 2 `B00106_POSTNATIVE_INDEPENDENT_OS_ORIGIN_V2` claims object,
  canonical JSON, and an entirely separate V2 domain separator. The wire
  signature is ECDSA/SHA-256 with **64-byte IEEE P1363 r||s** encoding.
- The SAME tightly-scoped CST-DEV source, fresh server DB hash, solver and
  executor canonical native receipts, nonce, result, collector SID, receiver
  and generation. Any mismatch or cross-version substitution denies.

The verifier retains backward-compatible **v1 Ed25519** support only for
version 1 manifest + claims + domain; it will not silently infer algorithms.
No algorithm downgrade is accepted within one signed envelope.

A real Windows 11 DELL test using `System.Security.Cryptography.ECDsaCng`
on the Microsoft Software Key Storage Provider produced a 64-byte P1363
P-256 signature. Independent Linux Node.js `crypto.verify('sha256',...,
dsaEncoding:'ieee-p1363')` verified the actual Windows public-key/vector.
Test key was **ephemeral**, no private key was exported and nothing was
persisted. This establishes cross-runtime format compatibility only.

## Outstanding authorization — HARD NO_GO

The ephemeral CNG key showed a plaintext export-capable default policy.
An operational private key MUST be separately created under the **correct
non-Administrator collector OS token**, with an independently reviewed
non-exportable persistent CNG key policy, provider access control and
attestation/readback. A software KSP export flag by itself is not a
hardware-backed TPM attestation. No persistent key or scheduled task has
been created. The `CST_B00106_COLLECTOR` Windows account remains DISABLED.
The ordinary Desktop Commander process is a DIFFERENT OS SID. Its elevated
Admin PowerShell is only an administration channel, not the collector.

Do NOT assume that Task Scheduler's S4U logon can decrypt DPAPI user files
or access the network. Do NOT activate a task, provision a user password,
install public pins or create a live signer until an independently approved
OS-bound key-custody mechanism is demonstrated. The existing Supabase
writer roles remain NOLOGIN; fresh native SOLVE/EXECUTE receipts and a new
authorized claim are still absent. No Owner acceptance or ACK is implied.

Test: `node --test artifacts/api-server/src/lib/b00106-postnative-ack-origin-custody.test.mjs`.
That suite tests signed P-256 v2 and legacy Ed25519 v1, cross-version
downgrade rejection, wrong curve/algorithm, bad native SHA, canonical
P1363 vs DER, and a real DELL P-256 public test vector. It never touches
an authorized signer or database. PROD unchanged.
