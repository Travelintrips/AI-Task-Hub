# CST-DEV B001-06 — distinct post-native native generation (Issue #299)

**Source-only, default inert. NEVER treat this as a successful job, new claim, Owner approval or ACK.** The original third lease expired and the only prior DELL native initial run is truly `BLOCKED` because model-reported exit 0 did not match the QA artifact's real exit 65. No previous native report, raw capture, Owner/custodian event, root journal or original DELL operation directory may be overwritten, cleared, renamed or replayed.

## Exact immutable lineage

- Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, job `B001-06`, bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`.
- Exactly 8 previous database events / 3 claims, no genuine `WORKER_FAILED`, `RESULT_RECORDED` or `CALLBACK_ACK`. The original OpenClaw run ID `3974e24f-803f-44d5-8f92-94632e1ed161` is preserved and must be independently observed in any future generation.
- The exact old protected `native-initial-blocked-readback.json` SHA-256, third-generation custody journal SHA-256 and 7 DELL raw/QA hashes are pinned in `b00106-postnative-recovery.mjs`.
- Frozen original source is `3f4fd7d8bdfd9254e987b462eb93dc56da718299` with original model `gpt-6-astra`, provider `openai`, fixed Node v24.22.1 executable, release ID `b00106-dev-20261203-pr286`, and exact three source hashes. **Reuse the frozen `runB006Qa` implementation; never rebuild or modify the original source.**

## Generational flow after a FUTURE real fourth claim

This code does not create the fourth claim. A separate DEV-only endpoint, introduced by PR #302, stays behind two independently OFF flags. The new claim may only exist after a fresh independent custodian receipt and **new explicit Owner in-app click** bound to the real native BLOCKED state. The route can atomically issue one 900-second fenced fourth lease but must remain disabled until the new native and independent observer/receiver contracts are approved.

1. **Root custody, not DELL:** After a genuinely approved claim, read a token-bearing producer receipt (private, 0600), separately query PostgreSQL for all **11 immutable event IDs** and exact fourth fence, and write a canonical token-free `B00106_POSTNATIVE_INDEPENDENT_DB_READBACK` plus newly reviewed `B00106_POSTNATIVE_ROOT_RELEASE` in a root-owned 0700 authorized directory. Do not invent receipt IDs, dates or a new generation UUID. Root release must bind the independent readback, custodian and Owner receipts, the exact prior native run, last protected journal hash, reviewed tool commit and frozen source manifest; expires within 120 seconds. At least **600 seconds of fourth lease** must remain.
2. **Root generation only:** With the separate `AI_TASK_DEV_B00106_POSTNATIVE_ROOT_STAGE_EXECUTE=true` launch flag and a real root-only approved directory, `b00106-postnative-root-stage.mjs stage-approved-once <authorized-dir>` may create exactly one new `/etc/ai-task/b00106-postnative-generations/<generationId>` directory. It writes only `initial-instruction.json` and `handoff-seal.json`, both 0600; the claim token, database credential and producer/receiver auth are **never copied to DELL**. It checks previous readback and journal before and after staging. No duplicate target or automatic retry.
3. **DELL staging only:** Transfer precisely those two token-free files to a distinct temporary incoming folder. The previously approved original B001-06 evidence must remain present and unchanged (all 7 hashes), with no unexpected repair/solution/output effect or matching native process. `b00106-postnative-dell-stage.mjs stage-approved-once <incoming-dir>`, under explicit `AI_TASK_DEV_B00106_POSTNATIVE_DELL_STAGE_EXECUTE=true`, creates only `C:\Users\user\AppData\Local\AI-Core\b00106-postnative-generations\<bridgeId>\<generationId>`. A duplicate target, source mismatch, stale release or lease remaining below 600 seconds is NO_GO. This script does not invoke OpenClaw.
4. **New one-shot native OpenClaw:** Use a clean tool checkout at `C:\Users\user\ai-task-b00106-postnative-tools` pinned to the root-reviewed tool merge SHA. Only with `AI_TASK_DEV_B00106_POSTNATIVE_WORKER_EXECUTE=true`, a fresh release, and at least 360 seconds of lease remaining, `node scripts/dev/b00106-postnative-worker.mjs initial <generationId>` may check the existing `gpt02-dev` OpenAI model and invoke native agent with a **new unique session key** containing the generation ID. `captureNativeOnce` writes the distinct `initial-native-intent.json` via `wx` BEFORE calling OpenClaw and seals raw stdout/capture/receipt without touching old directories. A replay or ambiguous/partial capture fails closed, never re-invokes the native agent.
5. **New QA child, not the old folder:** The model may only execute the fixed `qaCommand` using `b00106-postnative-exit-wrapper.ps1` pinned in the instruction. That PowerShell wrapper sets a child-only flag, invokes `b00106-postnative-qa-child.mjs`, captures `$LASTEXITCODE` immediately and **exits with it**. The QA child verifies the same new-generation native intent, active lease and release, actual old DELL hashes, clean reviewed tool checkout and all three frozen source SHA-256s. It imports the original frozen `runB006Qa` and explicitly selects the NEW operation root; the expected parser output is exit **65** / `JSON_PARSE_ERROR`, with no repair or solver on this stage. The command is never synthesized from model text.

## Authority / missing handoff

The new worker's output is only `B00106_POSTNATIVE_NATIVE_CAPTURE_READY` with raw source and a **provisional** report disposition. It never posts a result, failure, callback, ACK, or Owner acceptance. **Not yet implemented:** an independent verifier that checks the new native receipt, real QA OS child exit, immutable new generation ID/lease and chronology; an authenticated server `WORKER_FAILED` (post-native) endpoint that recognizes this new receipt without rewriting the original `BLOCKED`; the existing bounded OpenAI solver/execute phase adjusted to new generation proof; and a separate receiver/verifier for genuine ACK. These must be completed and tested in subsequent source changes *before either live post-native flag is enabled or the fourth lease is requested*.

## Tests and safety

```sh
node --test \
  scripts/dev/b00106-postnative-generation-contract.test.mjs \
  scripts/dev/b00106-postnative-root-stage.test.mjs \
  scripts/dev/b00106-postnative-dell-stage.test.mjs \
  scripts/dev/b00106-postnative-qa-child.test.mjs \
  scripts/dev/b00106-postnative-worker.test.mjs
```

Disposable tests use fake root/DELL directories and a stubbed OpenClaw runner, plus the unchanged original QA function running inside a **new** temporary operation directory (no live B001-06 invocation). The test checks a genuine parser exit 65, cached QA invariance, sealed one-shot native intent, rejected duplicate native call, source and release mismatches, and token-free cross-device handoff.

No PROD, no schema migration, no new model/provider, no credential exchange, no password reset, no automatic scheduling and no direct DB mutation. Release decision for actual B001-06 remains **NO_GO** until the missing independent proof/receiver stages and new two-party approvals are complete.
