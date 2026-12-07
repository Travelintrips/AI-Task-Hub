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


## Hybrid OpenClaw / OpenAI one-shot review — opt-in only

`scripts/dev/b00106-paid-review-once.mjs` and `b00106-paid-review-once.ps1` provide a **separate** advisory review path for difficult code questions. Existing `ai-core/ai-core-agent`, local Ollama, cron/monitoring, production credentials and OpenClaw OAuth subscription configuration remain unchanged.

- Default: **OFF**, zero paid API calls. To run intentionally, launch the PowerShell wrapper with `-RunPaidReview` on DELL after the worktree is clean. It prompts for a **dedicated project-scoped OpenAI Platform API key** in the local Windows secure prompt; do not paste the key in chat or GitHub. The key is kept in process memory and deleted from process environment after the invocation. The OpenClaw subprocess receives only a random local-proxy token, not the real API key.
- The review uses `gpt-6.1-sol` through an isolated OpenClaw custom provider and a loopback-only, ephemeral proxy. It is **not** connected to the operational reviewer agent or the existing OAuth account. The only allowed model-visible tool is `read`; files are copied to an isolated workspace.
- One fixed source: `scripts/dev/b00106-oc-bound-review-envelope.mjs`, SHA-256 checked before admission; only a clean Git worktree can be launched through the wrapper. The file contents **will be sent to the OpenAI API** when paid execution is explicitly enabled.
- Hard engineering limits: maximum **2** outbound OpenAI API requests, **24,000** input-body bytes/request, **900** output tokens/request, **150** seconds, no model fallback or unbounded retry. Unapproved endpoints, tools, models, or missing local proxy token are rejected.
- These limits constrain requests but **are not an exact billing cap**: API pricing, token accounting, and provider-side behavior can differ. Set a small project API usage budget/alert in the OpenAI Platform console before executing. Never use the same key for routine monitoring. If there is no dedicated API key, the gate fails closed with `DEDICATED_API_KEY_UNAVAILABLE` and zero requests.
- The advisory report is written under `%LOCALAPPDATA%/AI-Core/b00106-paid-review-results/<run-id>/review-result.json`. It **never** creates a trusted review receipt, Owner consent, lease/claim, worker or ACK authority. Independent host identity, trust pin, and formal GitHub approval remain separately required. **RELEASE NO_GO**.

### B001-06 prompt byte-limit corrective action (7 December 2026)

A prior opt-in attempt saved one outbound API request and then failed on `B00106_PAID_REVIEW_PROMPT_BYTE_LIMIT` (review incomplete; `NO_GO`). The 24 KB limit was being enforced against **raw local OpenClaw payloads before removing verbose bootstrap instructions**, not just the bytes sent to OpenAI.

The one-shot proxy now permits at most **192 KiB locally** for deterministic compaction, replacing OpenClaw's large system/developer instructions with a fixed source-only review instruction, preserving read tool-call history and source output, and narrowing the model-facing `read` tool schema to `review-source.mjs`. The network-facing **24,000-byte/request cap remains unchanged**, as do the maximum two outbound requests, 900 output tokens/request, disabled fallback, and 150-second timeout. If the compacted request is still over 24 KB, it fails closed; no automatic paid retry is performed.

Numeric-only metrics `maxInboundBytes`, `maxForwardedBytes`, and `compactedRequests` are written to the local review report; raw prompts and credentials are not logged. Synthetic tests cover oversized incoming bootstrap, second-turn read call/output continuity, uncompressible payloads, and both Responses and Chat Completions formats. **61/61 focused local tests PASS**. This validates deterministic request transformation, **not** a paid API review. The API credential is only supplied through the user's explicit secure local prompt; no key is stored. Reviewer host trust, formal approval, Owner consent, claim, lease, worker, and ACK remain **NO_GO**.

### Offline HTTP proxy end-to-end verification (7 December 2026)

The opt-in paid-review proxy now accepts an injected **mock upstream transport strictly for the isolated Node test harness**. The test runs its real loopback HTTP listener and verifies two authorized oversized local review turns are compacted before forwarding; the second turn preserves the `read` call ID and exact source-output bytes. The third request and requests lacking the per-run authorization token are denied. It inspects request sizes and transport headers without reaching OpenAI or sending a real API credential. **62/62 focused local regression PASS**. The production/default transport remains the OpenAI HTTPS request and can execute only with explicit enablement and a dedicated API key. No real paid reviewer completion was obtained in this QA.

### Strict replay/tool-history binding after the HTTP proxy QA (7 December 2026)

The one-shot review proxy now validates the forwarded Responses/Chat transcript before any paid transport. It refuses unauthorized previous-response state, streaming/background mode, conversation/file/vector-store references, any prior `exec` or out-of-scope `read` call, duplicated or unpaired `call_id`, fabricated tool outputs, and assistant tool-calls outside the explicitly pinned `read` path. It keeps valid `read` call/output pairing and preserves the **24,000-byte outbound cap** and two-request ceiling. A former oversized-source test fixture was corrected to include the valid preceding `read` call; no security assertions were weakened. **64/64 focused local tests PASS** on DELL. Paid API remains OFF and independent reviewer/custodian trust remains NO_GO.

### Explicit outbound allowlist and no API storage (7 December 2026)

The paid-review proxy now constructs a new outbound JSON request from a minimal list of approved fields rather than forwarding the incoming payload. Unexpected provider parameters, client metadata, external user IDs, remote reference options, and search options are dropped. The proxy sets `store:false` for Responses and Chat Completions. Tool history and fixed source-only review policy remain validated before any outbound request. **65/65 local-focused tests PASS** (17 paid-review tests and 48 earlier provenance tests). OpenAI calls remain default OFF; these tests use local/mocked transport only. Independent host trust, approved review receipt, release and production authorization remain NO_GO.
