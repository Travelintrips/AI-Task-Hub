# B001-06 CST-DEV: protected one-shot claim and root release

**Scope:** CST-DEV project `xssrfshdrtdfupgqwfdw`, Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`. No PROD operation.

## Separate, default-off trust boundaries

1. `b00106-postnative-approval-reader.mjs` reconstructs the exact **12-event renewed custodian and authenticated Owner receipt pair** through a dedicated direct PostgreSQL TLS/RLS READ ONLY transaction. It reuses the existing `postnativeClaimIntent` fail-closed guard and additionally requires at least three minutes of the five-minute approval window to remain. The live producer caller **rejects manually supplied receipt IDs** and consumes only this independent observation; current 10-event preclaim must be denied. It must also verify the actual serving DEV Docker environment through `b00106-postnative-dev-runtime-gate.mjs` before contacting the producer, with no Docker/environment mutation.
2. `b00106-postnative-producer-transport.mjs` permits exactly one authenticated POST to the pinned DEV loopback claim endpoint. The server must independently verify fresh custodian and Owner receipts; no client retry on timeout.
3. `b00106-postnative-claim-journal.mjs` loads an existing DEV producer credential from a root-owned systemd credential mount. It fsyncs a non-secret `custody-intent.json` **before** the POST, then persists the accepted server claim as `producer-claim.json` (0600, containing sensitive lease data). A fixed operation directory and exclusive files prevent duplicate sends. If the response is missing or uncertain, **stop**; do not delete the intent or retry.
4. `b00106-postnative-direct-reader.mjs` requires CST-DEV direct PostgreSQL 5432 with role `ai_task_b00106_observer_dev`, verified hostname/TLS, pinned root CA, `sslmode=verify-full`, and exact `sslrootcert`. It invokes the existing read-only RLS/principal and 11/13-event lineage checks, not the producer's database role.
5. `b00106-postnative-root-bound-release.mjs` rejects arbitrary claim bytes in live mode, reads only the protected claim journal, checks frozen source, compares an independent direct TLS reader observation, then binds the four canonical root-release files.
6. `b00106-postnative-root-file-publisher.mjs` writes exactly `claim.json`, `db-readback.json`, `root-release.json`, `plan.json` under a fresh root-owned 0700 generation with files 0600 and hash/fence/expiry revalidation. The pre-existing root-stage module creates a separate token-free handoff for DELL. Neither step starts OpenClaw or writes an ACK.

7. `b00106-postnative-host-operator.mjs` has three explicit and separate root entrypoints: `preclaim` (read-only), `claim-approved-once` (default OFF; requires the real DEV claim runtime enabled, independent 12-event approval, protected credentials and durable one-shot journal), and `publish-postclaim-once` (only after a real captured claim). The preclaim command validates the actual frozen plan, three empty root custody parents, two mounted systemd credentials, and independent direct-TLS/RLS **exactly 10 historical events / 3 claims / expired Owner** through `b00106-postnative-preclaim-reader.mjs`. It emits `NO_GO` and performs no server writes. The postclaim operator can stage token-free DELL handoff only when a protected real postclaim journal already exists and all three independent root/operator/publisher flags are expressly enabled; it never creates an Owner approval, claim, worker result or ACK.

**Passing a fixture test or read-only root preclaim does not authorize a real claim, result, ACK, or deployment.** The root release remains non-authorizing. No automatic service invocation is installed by this PR.

## Mandatory checks before one-time Owner renewal

- Verify DEV and PROD health separately; PROD must not restart. Confirm exact reviewed DEV source, pinned DELL tools, clean frozen three-file source and old protected journal readback.
- Verify the root publisher has actually mounted encrypted systemd credentials `ai-task-b00106-producer-token` and `ai-task-b00106-observer-dev-dsn`; never expose plaintext secrets in GitHub, logs, chat or DELL.
- Verify the dedicated reader live TLS/RLS login, one-connection limit, expiry and 0 write grants; independently verify the database state, current server clock and no result/ACK.
- Confirm OpenClaw `gpt02-dev` on DELL, source hash and fresh lease handoff path. Validate claim-to-worker budget including distinct 900-second lease and 90-second root release freshness.
- Only when the full downstream path is feasible: obtain a genuinely fresh independent DELL custodian observation (within 120 seconds), then **new authenticated Owner/Super Admin** reapproval (not historical approval), then a single producer claim (within 300 seconds of receipts).
- After one claim, independently read 13-event lineage and new fence through the dedicated reader, securely publish four root files, stage token-free DELL instruction and invoke exactly one new native worker generation. Verify actual numeric OS exit and independently authenticated receiver result/ACK before declaring B001-06 PASS.

## Absolute NO_GO / stop conditions

Any uncertain producer response, missing or tampered journal, duplicate attempt, expired claim/approval/release, TLS/RLS mismatch, wrong source hash or tool commit, insufficient lease, previous operation mutation, worker uncertainty, or missing ACK requires independent manual reconciliation. Never reset the journal, replay the postnative initial worker, fabricate a receipt or issue a fifth claim. Preserve all evidence.

Protected host artifacts (not GitHub): `/etc/credstore.encrypted/ai-task-b00106-producer-token`, `/etc/credstore.encrypted/ai-task-b00106-observer-dev-dsn`, and `/etc/ai-task/b00106-postnative-claim-custody`. After verified completion, the temporary duplicate producer credential and dedicated reader access should be retired under an authorized separate cleanup.
