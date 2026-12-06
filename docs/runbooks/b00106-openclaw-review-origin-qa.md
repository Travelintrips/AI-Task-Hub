# B001-06 — OpenClaw CLI origin and receipt QA (CST-DEV)

## Scope

Source-only review-origin bridge for the **single Super Admin Owner + OpenClaw reviewer** design. No Windows signer or new authentication account. No production/server deployment, actual review secret provisioning, OTP delivery, authorization event or claim.

`b00106-openclaw-review-origin.mjs` accepts a captured, completed OpenClaw CLI response with a **host-supplied exit code**, source bundle SHA-256, run ID and authenticated host context expected from a future server-only connector. It checks `runId` matches `result.meta.agentMeta.terminalReceipt.runId`, successful read-tool evidence, visible disposition, no abort, and **exact six advisory review lines** with source SHA-256. It rejects substitutions, extra contradictory lines, missing signatures, failed CLI, or invalid source hashes.

If those source checks pass, the module calculates a 90-second, domain-separated HMAC receipt using an independently supplied **server-only** secret and immediately verifies it with the preexisting OTP receipt contract. The key is never accepted from model output or from the receipt. **Crucially: a saved JSON result can be forged, and this function does NOT independently authenticate the CLI process, its host, credentials, source checkout, or OpenClaw itself.** The server connector must supply these proofs before treating it as a trusted review result; source PASS is not GitHub approval.

## Real local test

On DELL, a real `openclaw agent --agent cst-engineering-reviewer --json` invocation reviewed SHA-256 `8e933f7bb351059434cca2e551f1904a671de169aa729800477fd48c351e7b11` of the local source file. Run `4b311293-aef8-432e-827a-a74813b2f18b` returned the six expected advisory statements. The local QA script `scripts/dev/b00106-openclaw-review-origin-local-qa.mjs` parsed the actual CLI result and generated a **new ephemeral test-only HMAC key in memory**; OTP receipt verification PASS, no persisted key or server receipt. Report explicitly retains `sourceAuthenticityProven:false`, `grantsClaim:false`, and `NO_GO`.

**Important:** This hash belongs to that local reviewed source version, not to any later modified version and not to the GitHub SHA-1 commit. New source edits require a new review/hash; the actual CLI payload is not packaged as approval.

## Remaining operational requirements

Authenticated server-hosted OpenClaw invocation and origin capture with pinned source hash, server-owned secret management and durable provenance, fresh verified Google Super Admin session, actual purpose-bound OTP email and restricted PostgreSQL attempt ledger, recovery and new Owner-only event schema, independent database readback and distinct release decision. Never turn a source review or HMAC into a worker/claim/ACK permission. Existing runtime, Supabase DEV and PROD remain unchanged.

## LOCAL FIRST source/host provenance QA (7 December 2026)
The local-only B001-06 review QA tests use OpenClaw `read` and a bounded Ollama loopback bridge. An actual local `qwen2.5:3b` invocation requested `read`; OpenClaw returned source bytes matching SHA-256 `8e933f7bb351059434cca2e551f1904a671de169aa729800477fd48c351e7b11`. This is local forensic QA only, not a trusted host execution or six-line reviewer approval.
Twelve new `scripts/dev/b00106-oc-*` and `b00106-reviewer-host-readiness*` source/test files bind source bytes, bridge log, captured CLI output, child-process facts, Ed25519 QA signatures and release fences. All 48 focused Windows Node tests PASS on clean `develop` base `8b2ba91`. Full root/Linux regression still requires Linux CI; Windows-only broad run failed on `process.getuid` and Unix root permissions. No test expectations were weakened.
DELL custodian staging evidence remains a candidate only. Hardware/token signing, trust-root enrollment, independent host identity, and Owner B001-06 command consent are not proven. This QA code cannot issue trusted review receipts or enable OTP, claim, lease, worker or ACK. Release remains NO_GO; keep DEV feature gates default OFF and PROD untouched.
