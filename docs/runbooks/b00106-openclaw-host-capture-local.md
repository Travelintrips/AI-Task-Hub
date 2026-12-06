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
