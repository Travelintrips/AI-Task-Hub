# B001-06 — Host-launched OpenClaw review QA (CST-DEV)

## Why this replaces the earlier JSON-only QA

The source-only module `b00106-openclaw-host-capture.mjs` runs a narrowly pinned OpenClaw CLI command **directly from the existing DELL host**, using Node `execFile` with `shell:false` and a fixed reviewer agent. It accepts only host-controlled absolute executable/entrypoint/source paths and an exact SHA-256 source pin. Files must be regular, not symlinks. It verifies source bytes both before and after the CLI process, then validates the actual JSON response, run IDs, read tool evidence, and exact review statements before constructing the 90-second HMAC advisory receipt.

No HTTP endpoint, Windows Service, new OS account, or new signing certificate is introduced. The local QA script `scripts/dev/b00106-openclaw-host-local-qa.mjs` creates a fresh ephemeral HMAC secret in the QA Node process; **it never persists, prints, sends, or enrolls that secret into DEV**. It does not issue OTPs, change database permissions, approve work, or launch the B001-06 worker.

## Actual DELL evidence — 6 December 2026

Source SHA-256: `0422ed102cb8b90de81c760a18ec4ca38a8ac64c19c1675b81e4e3618cc7e6e1`.

Direct host invocation yielded OpenClaw run ID `bc3ae7e8-2912-4ebf-9f3d-cd0589823950`, `HOST_QA_EXIT=0`, and `localProcessInvocationCompleted=true`. The model's six advisory statements matched the exact current local source hash; source hash was checked before and after. **Host trust, independent reviewer custody and authorization have NOT been attested by these checks.** No privileged reviewer signature or formal GitHub approval exists.

## Operational boundary

A real production-capable integration must bind source checkout provenance, **actual trusted host/process identity**, server-owned HMAC secret lifecycle and durable authenticated review provenance, verified Google Super Admin identity and purpose-specific OTP, restricted PostgreSQL atomic nonce/approval event, and independent readback. The helper is not a safe authorization gate by itself. It returns `hostExecutableProvenTrustedByOs:false`, `independentReviewerProven:false`, `ownerApproved:false` and `releaseDecision:NO_GO_HOST_OS_AND_OWNER_NOT_ATTESTED` even when a real review subprocess succeeds.

The active `ai-task-development` service, owner issuer role, claim flag, worker, ACK and PROD are unchanged.

## Hardening host executable pin — 6 December 2026

The host-capture contract now also demands exact SHA-256 pins for the **Node executable** and **OpenClaw entrypoint JavaScript**. It checks all three pinned files (review source, Node binary, OpenClaw entrypoint) both before and after invoking OpenClaw, and denies missing or changed pins. The local QA launcher computes those pins from the actual installed files. Unit regression tests exercise wrong executable pins and in-flight executable/entrypoint substitution.

Actual DELL invocation after this change: run `90544ca3-cdb7-40c2-bd6b-2de215dfa7f8`, source SHA-256 `7953927e70f5652ffe4c5e83339bd69d3906a66002218ef31d68ea7db442aa6c`, `HOST_QA_EXIT=0`, `releaseDecision:NO_GO`. This strengthens integrity checking but **is not an atomic Windows execution-handle verification**; file checks can still be separated from process image loading, and a host-controlled pinned binary alone does not prove a separate reviewer's identity. Production-grade host custody and real Owner OTP/DB approval remain blocked.

## Exact real CLI response bridge — 7 December 2026

A preserved DELL OpenClaw invocation used `agent --local --json` and produced
a **raw** JSON result with exactly `payloads` and `meta`, not the previously
mocked `{status, summary, runId, result}` server envelope. The merged
`captureB00106ReviewFromHost` previously asked for `agent` without
`--local` and parsed the raw JSON as if it were the mock envelope. Consequently,
a real successful filesystem-tool review could still be rejected before its
source-only receipt was constructed.

The adapter now invokes `agent --local` explicitly, requires exact raw
`{payloads,meta}` structure, one successful `read` tool and zero tool failures,
and constructs host-controlled `status=ok`, `summary=completed` and the
terminal run ID only after the pinned executable returned successfully.
It still validates executable/entrypoint/source hashes before and after the
invocation. Saved JSON delivered by a caller is **never** accepted as
authenticated host provenance.

Evidence:
- Canonical deployed `b00106-owner-otp-http-router.mjs` source SHA-256:
  `52704cec6d658f827c00793805bd12d60e06060cc14804d3ae607c04c7a5b76c`.
- Existing DELL OpenClaw run `d2f2cc5e-1848-4092-b121-455565cc1960`
  recorded `read`, six exact review lines and `aborted=false`.
- An in-memory **redacted projection** of the already-captured real CLI JSON
  was replayed through the adapter in a disposable VPS worktree with a
  generated, non-persistent **test-only** HMAC key; compatibility PASS.
  This does not count as a fresh host-authenticated review.
- Five isolated test files passed 39/39 with no active DEV changes or
  external OpenAI call.

**Remain NO_GO:** The ephemeral HMAC test cannot create
`/etc/ai-task/b00106-owner-otp/review.json`. No independent host
attestation, live server-only MAC issuance, Owner OTP, event13, claim, worker,
ACK or PROD authorization has been established. Keep all three DEV gates OFF.
