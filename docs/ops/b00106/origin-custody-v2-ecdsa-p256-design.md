# B001-06 Origin Custody v2 — ECDSA P-256 design proposal

**Status: DESIGN ONLY — NOT IMPLEMENTED, NOT REVIEWED, NOT ENABLED.**  
**Scope:** CST-DEV / Batch 001 / B001-06 only. PROD is excluded.

## 1. Why v2 is proposed

The v1 origin verifier at `artifacts/api-server/src/lib/b00106-postnative-ack-origin-custody.mjs` deliberately accepts only Ed25519. The DELL's Microsoft Software KSP was experimentally shown to create disposable ECDSA P-256 keys with `ExportPolicy=None`, sign and verify, and set/read a per-key DACL on a user-scope key. Microsoft Software KSP does not list Ed25519 among its supported algorithms.

The prior machine-scope P-256 experiment did **not** pass DACL readback and was deleted. Therefore machine-scope custody, collector-SID access and non-Administrator denial are still unproven. This proposal must not be represented as a working signer.

## 2. Immutable v2 algorithm contract

If independently approved, v2 uses exactly:

- Algorithm identifier: `ECDSA_P256_SHA256`.
- Curve: NIST P-256 / secp256r1.
- Digest: SHA-256.
- Signature encoding: IEEE P1363 fixed-width `r || s`, exactly 64 bytes (32-byte big-endian r followed by 32-byte big-endian s).
- Public-key pin input: DER SubjectPublicKeyInfo (SPKI), SHA-256 fingerprint in lowercase hex.
- Wire signature: unpadded base64url of the exact 64-byte P1363 signature.
- No algorithm negotiation, fallback, automatic migration or mixed-algorithm key.

Windows CNG `ECDsaCng.SignData(data, SHA256)` output and Node/OpenSSL `crypto.sign('sha256', data, {key, dsaEncoding:'ieee-p1363'})` must be proven byte-compatible in cross-platform test vectors before any production-like key use. DER-encoded ECDSA signatures are explicitly rejected by v2.

## 3. Domain separation and canonical claims

Use a new, non-overlapping signing domain:

`CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V2_ECDSA_P256_SHA256\n`

The signed bytes are exactly:

`DOMAIN || canonicalJson(claims) || LF`

The v2 claims schema must be exact-key (no unknown or omitted keys) and retain every v1 scope and evidence binding: environment, projectRef, batchId, jobKey, bridgeJobId, generationId, sourceCommit, collectorSid, receiver, resultReceiptId, observedSha256, dbHistorySha256, preflightSha256, observerSignatureSha256, receiverSignatureSha256, solveNativeReceiptSha256, executeNativeReceiptSha256, nonce, issuedAt and expiresAt. Add explicit `algorithm` and `protocolVersion` fields with exact values `ECDSA_P256_SHA256` and `2`.

Do not include caller-provided booleans such as `ownerAccepted`, `grantsAck`, or permission claims. V2 origin verification must continue to return only evidence-verification facts and `releaseDecision: NO_GO`.

## 4. Key custody requirements

Candidate provider: Microsoft Software KSP, machine-scope persistent P-256 key with `ExportPolicy=None`. This is a candidate only.

Before enrollment, an independent custodian must prove all of the following on the actual DELL:
1. Provider, algorithm, machine-scope and export policy are read back from the opened persisted key.
2. The key's own security descriptor is set and read back using NCrypt `Security Descr` with `DACL_SECURITY_INFORMATION`; the exact descriptor contains only SYSTEM, the dedicated collector SID, and a separately approved custodian principal. No broad Administrators, Everyone, Desktop Commander user or remote-management principal is permitted unless an explicit threat-model exception is independently approved.
3. A process running under the actual enabled `CST_B00106_COLLECTOR` token can open/sign with the key.
4. The ordinary Desktop Commander token and an unrelated standard user cannot open/sign with the key.
5. Private export is denied through an independent export attempt.
6. The key survives process restart and can be reopened by its fixed key name under the intended principal.
7. The collector account is least privilege, non-admin, local, and not a remote-logon/management principal.
8. A custodian-controlled cleanup/recovery procedure is tested before the key is enrolled.

A file ACL on the backing key file or parent directory is not a substitute for the CNG key security descriptor. A SID string in a JSON claim is not proof of the process token. Do not use Task Scheduler S4U assumptions for private-key access without a real token test.

## 5. V1/V2 separation and downgrade resistance

- Keep v1 Ed25519 verifier, v1 domain, v1 manifest and v1 trust pins unchanged.
- V1 verifier MUST reject v2 envelopes and ECDSA keys.
- V2 verifier MUST reject v1 envelopes, Ed25519 keys, wrong algorithm identifiers, wrong curve, DER signatures, wrong signature lengths and mixed-version manifests.
- V2 trust manifest has a distinct filename/schema/version and a distinct SPKI pin, independent from observer, receiver and worker keys.
- No `try v1 then v2`, algorithm fallback, verifier auto-detection, or caller-selected verifier.
- The server-side route/caller chooses one protocol version from a server-owned, reviewed deployment configuration; requests cannot choose it.
- The v2 root custody directory and files are separate from v1 and have fixed paths, exact file sets, root ownership, restrictive modes, no symlinks/hardlinks, canonical JSON and freshness/replay protections equivalent to v1.

## 6. Required adversarial tests

Before implementation can be merged:
- CNG-to-Node and Node-to-CNG cross-verification using fixed test vectors.
- P1363 accepted; DER, malformed, truncated, oversized and non-canonical base64url rejected.
- Wrong domain, wrong protocol version, wrong algorithm, wrong curve and altered canonical claims rejected.
- V1 key/envelope presented to v2 and v2 key/envelope presented to v1 both rejected.
- Observer, receiver, worker and origin keys must be pairwise distinct; pin collisions and substituted SPKI rejected.
- Wrong collector SID, wrong receiver, wrong result/generation/lease/nonce, altered DB history, altered preflight, altered native SOLVE/EXECUTE receipt hashes, stale/future timestamps and replay rejected.
- File/root ownership, exact file set, permission, symlink, hardlink and time-of-check/time-of-use tests retained.
- Signature malleability: require canonical low-S ECDSA signatures (or document and test an equivalent canonicalization rule) so a high-S twin cannot create a second encoding of the same mathematical signature.
- No test may grant claim, dispatch, result, ACK or Owner acceptance. Test result remains `NO_GO`.

## 7. Runtime and release gates (not part of this design PR)

Even after source tests pass, the following remain separate gates:
1. Independent security review approves the v2 cryptographic and custody design.
2. Actual machine-scope KSP key/ACL/collector token signing is proven on DELL.
3. Collector independently rereads the fixed native OpenClaw SOLVE and EXECUTE evidence, including stdout, exit codes, source/repaired inputs and custody metadata.
4. Authenticated, immutable DELL-to-VPS transfer is proven.
5. Root-owned v2 public pin and sealed origin evidence are installed in the fixed DEV custody root.
6. Existing independent observer and receiver signatures and direct read-only DB evidence match the same result.
7. Dedicated PostgreSQL writer LOGIN and separate observer LOGIN are independently verified.
8. Fresh custodian and Owner approvals are verified; only then may the existing one-shot receiver/ACK transaction be considered.
9. Owner FUNCTIONAL acceptance remains a separate final action.
10. All deployment and feature flags remain OFF until explicit release approval; PROD remains untouched.

## 8. Current evidence and non-goals

- Disposable user-scope KSP P-256 signing/export-denial test: PASS.
- Disposable user-scope key DACL set/readback: PASS.
- Disposable machine-scope key experiment: DACL readback NO-GO; exact QA key was subsequently deleted and absence verified.
- Ephemeral Node/OpenSSL Ed25519 sign/verify capability: PASS; no persistent key created.
- Collector account: still Disabled.
- Native SOLVE/EXECUTE, real collector signature, authenticated transfer, writer LOGIN, result/ACK and Owner acceptance: not verified.

This document does not authorize account enablement, persistent key creation/enrollment, provider installation, TPM, credential changes, database changes, feature flags, claim, worker dispatch, result/ACK, deployment or PROD mutation.

## References

- Microsoft CNG Key Storage Providers: https://learn.microsoft.com/en-us/windows/win32/seccertenroll/cng-key-storage-providers
- Microsoft CNG algorithm identifiers: https://learn.microsoft.com/en-us/windows/win32/seccng/cng-algorithm-identifiers
- Microsoft NCryptSetProperty: https://learn.microsoft.com/en-us/windows/win32/api/ncrypt/nf-ncrypt-ncryptsetproperty
