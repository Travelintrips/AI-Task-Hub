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


## Independent observer after a future actual native turn (new source, NO_GO)

A separate, default-inert DELL observer is supplied by the next source-only change:

- `scripts/dev/b00106-postnative-initial-observer.mjs` validates the exact nine new-generation files: root-sealed instruction + handoff seal; distinct `initial-native-intent.json`; native raw stdout, capture and projected receipt; frozen QA initial intent, original BOM input and `attempt1.json`. The observer independently calls the existing native projection contract and compares every byte hash, release ID, model provenance, new session/run ID, original old run ID, actual failure chronology and exact model JSON schema.
- `scripts/dev/b00106-postnative-initial-observer-cli.mjs` is **disabled** unless `AI_TASK_DEV_B00106_INDEPENDENT_OBSERVER_EXECUTE=true` is set for an authorized one-shot DELL invocation. It first requires all nine native/QA files to exist. Only then may it execute a distinct **pinned frozen Node v24** child `b00106-postnative-cached-qa-probe.mjs` in **cached QA mode** as a separate OS process and check its true direct child exit 65. This child is not the OpenClaw native QA command and does not use a PowerShell wrapper. It is gated by a separate child-only flag `AI_TASK_DEV_B00106_POSTNATIVE_CACHED_QA_OBSERVE=true`. It verifies the pre-existing nine files before importing the exact original frozen `runB006Qa`; the cached path must create no files. The reviewer may run this forensic measurement AFTER the old lease/root release expiry because it never authorizes a new effect, although the original QA artifact must show it was created inside the valid original release window. It compares before/after file hashes and names, proving the diagnostic process did not rewrite any native or QA file. It never invokes OpenClaw, queries live Postgres, or sends ACK.
- Only one new `B00106_POSTNATIVE_INITIAL_EVIDENCE_OBSERVED` JSON observation may be created outside the generation's operation directory, beneath the dedicated DELL observation folder. On DELL Windows the observation directory and file are explicitly ACL-sealed with inheritance removed, granting only the authenticated Windows user and SYSTEM; a POSIX `0600` mode alone is not treated as sufficient Windows protection. It contains source/file hashes and disposition `NO_GO`, not a producer token. An existing observation, malformed or changing file, stale lease, masked wrapper exit 0, mismatched model hash, missing independent process measurement, wrong old native hash, or unexpected solver/repair output fails closed.
- The model's `B00106_POSTNATIVE_INITIAL_REPORT` **must have exact fields** for new generation ID, old native run, new OpenClaw session, root release SHA, fixed QA command SHA, actual attempt1 SHA and exit code. A model-report `BLOCKED` remains `BLOCKED` even if a separate cached QA process returns exit 65. A model report `FAILED` is still only a **provisional** candidate: the native tool's own OS child exit is marked `nativeToolChildExitVerified:false`, and the independent observer **never** grants server result, a lease, ACK or functional acceptance.

The observation is not a worker-result authorization. A later distinct, reviewed **server-side verifier and independent receiver** must validate the observation against its own DB lease/receipt fence and native tool provenance, then accept only genuine worker/result and ACK proof. All prior source/QA/native bytes remain immutable.

```sh
node --test scripts/dev/b00106-postnative-initial-observer.test.mjs              scripts/dev/b00106-postnative-initial-observer-cli.test.mjs \
             scripts/dev/b00106-postnative-cached-qa-probe.test.mjs
```


## Dedicated DB reader identity gate (future; no credentials created)

Before the post-native server can consume independent DB facts, its PostgreSQL
connection must be an actual distinct `session_user` and `current_user`
`ai_task_b00106_observer_dev`. The new reader rejects a service or pooler
connection with `SET ROLE` impersonation, a superuser or `BYPASSRLS` role,
any mutation privileges on `public.autonomous_batches`,
`public.autonomous_batch_jobs`, `ai_task_bridge.jobs`, and
`ai_task_bridge.job_events`, missing `SELECT`/schema usage, plaintext
connection or a non-read-only transaction.

**This is a source-level prerequisite, not proof that the role is provisioned.**
On 4 December 2026, a separate scoped read-only inventory of existing CST-DEV
reader roles did not find a candidate with `SELECT` across all four required
tables. PR source must remain inert until the DBA independently provisions the
dedicated role and reviews its grants, SECURITY DEFINER functions, database
identity, and read-only transaction behavior. Do not reuse the privileged
Hostinger service role, issue credentials to DELL, reset a password, or toggle
any worker/claim flags to bypass missing role privileges.

The internal `claimEventId` in an independent server DB readback embeds a
lease token. It must remain in root/server custody only; never send the
readback to the web client, agent, DELL, or application logs. The independent
reader cannot authenticate a native tool child exit, act as a custodian
receipt, or authorize a result or ACK. Actual B001-06 remains `NO_GO`.


### Independent CST-DEV RLS inventory — 4 Dec 2026, read-only

The database catalog readback showed:

| Table | RLS enabled | Policy situation |
|---|---|---|
| `public.autonomous_batches` | No | 0 |
| `public.autonomous_batch_jobs` | No | 0 |
| `ai_task_bridge.jobs` | Yes | One existing `aicore_dev_runtime` read policy, `USING true`, **not** assigned to the proposed B001-06 reader |
| `ai_task_bridge.job_events` | Yes | 0 |

The dedicated `ai_task_b00106_observer_dev` role is **absent**. As a
consequence, adding `GRANT SELECT` now would either expose unscoped batch
rows on non-RLS tables or return no bridge-event rows. **Do not provision
the login, grant base-table SELECT, copy privileged credentials, or
enable existing code without a separate DBA migration/review.** Do not
enable broad RLS changes on active DEV tables without assessing all
existing application roles and regressions.

The source-only principal gate now requires all four base tables to have
RLS enabled and at least one role-specific nontrivial SELECT policy,
in addition to the dedicated TLS login and no CREATE/INSERT/UPDATE/
DELETE/TRUNCATE/REFERENCES/TRIGGER. Presence of a nontrivial policy
alone **does not prove correct tenant/job scoping**. A DBA must confirm
the exact predicates, effective role inheritance, permissive PUBLIC
policies, SECURITY DEFINER paths and that the reader sees only the
intended B001-06 rows. This source change **will deny** on the current
CST-DEV database state by design; it does not change any live policy.

Real operational state remains 8 events, 3 claims and zero result/ACK;
a future 11-event test fixture is not a new live claim.


### PR #307 review fix — column-scoped grants (4 Dec 2026)

Security review identified that `has_table_privilege(...,'UPDATE')` alone
does not detect an isolated `GRANT UPDATE (payload)`. PostgreSQL 17 provides
`has_any_column_privilege`, which returns true for table-level **or any
column-level** `INSERT`, `UPDATE` and `REFERENCES`. The DEV reader gate
now explicitly rejects these three privileges on all four base tables,
even when table-wide checks return false. It also denies `MAINTAIN`
and any role membership. Synthetic fail-closed regressions cover isolated
column grants, positive write privileges and otherwise valid reader facts.

This is only a **source-level safeguard**: the table RLS inventory remains
unresolved, the dedicated principal is absent, and no grant/password/DDL
is authorized by this PR. Do not treat a simulated green regression
as an authenticated live database observer.


## Direct PowerShell child exit witness (new source; NO_GO)

A future fresh and independently authorized generation may run the existing
pinned `b00106-postnative-exit-wrapper.ps1`. After the frozen QA child exits,
the wrapper captures `$LASTEXITCODE` **immediately**. Only exact exit `65`
may proceed to one independent, create-new JSON witness beneath
`C:\Users\user\AppData\Local\AI-Core\b00106-postnative-exit-witnesses\<bridgeId>\<generationId>.json`.
The script denies duplicate witnesses and seals the directory/file ACL to
the current Windows SID and SYSTEM. It preserves the child status using
`exit $actualChildExit` after all witness I/O; unexpected child status or
witness failures exit `70`.

The witness carries the generation/session/old-native identity, frozen
source commit, root-release hash, real QA artifact/original/instruction
SHA-256, and directly observed child exit. It intentionally lives
**outside** the immutable nine-file generation directory and never alters
historical DELL files. The pure `b00106-postnative-exit-witness.mjs` verifies
these fields against separately supplied bytes and ALWAYS returns
`nativeToolExecExitVerified:false`, `releaseDecision:NO_GO`, and no claim,
worker result, or ACK authority.

This is a prerequisite for actual OpenClaw native-tool exit attribution,
not proof of the native tool's reported exit. A future independent observer
must still corroborate native-tool receipt provenance and server lease before
using any witness operationally. **Do not run the pinned wrapper against the
old B001-06 operation**, and do not stage or invoke a new generation without
the required fresh Owner/custodian release. No existing password/role/provider
changes are needed to review or merge this source-only code.


## OpenClaw exec status vs numeric exit code (4 December 2026)

A **read-only inspection of the installed OpenClaw 2026.11.13 runtime**
on DELL found `buildExecExitOutcome` in
`dist/bash-tools.exec-output-Ci2XRgYO.mjs`. In a disposable synthetic
test of the ACTUAL installed function:

| Child process exit | OpenClaw tool status | Structured `exitCode` |
|---|---|---|
| 0 | `completed` | 0 |
| 65 | `completed` | 65 |
| 126 | `failed` | 126 |
| 127 | `failed` | 127 |

**Therefore `status: completed` is not evidence of exit 0.** The
existing frozen QA returns 65 for `JSON_PARSE_ERROR`, but historical
native model output reported tool exit 0. The synthetic result is a
plausible explanation of that mismatch, NOT proof about the original
run's tool transcript; never rewrite its immutable BLOCKED evidence.

New post-native instructions must read the structured numeric tool
`exitCode` independently of `status`. A missing numeric code must be
represented as `outcome: BLOCKED, exitCode: null,
failureCode: NATIVE_TOOL_EXIT_UNAVAILABLE`, not silently assumed to be
zero. An explicit code 0 versus QA 65 remains a mismatch, and a
structured code 65 remains only a **provisional** failure pending
independently authenticated tool provenance and server-side acceptance.

The new pure `classifyPostnativeOpenClawExec` classifies these
structured tool results. It never grants claim, worker result, execution,
ACK, or Owner approval. OpenClaw source/runtime on DELL was **not**
patched or invoked; no fourth lease, live QA, database mutation, or
PROD deployment followed from the forensic test.


## Passive native OpenClaw SQLite tool event readback (source only, NO_GO)

An independent investigation on DELL's installed OpenClaw 2026.11.13 confirmed
that the agent-local SQLite database contains trajectory_runtime_events
for genuine tool calls. In the existing unrelated main agent store, 67
exec tool calls paired 1:1 with results by sessionId, runId, and toolCallId;
61 contained a numeric exit code in data.result.details.exitCode.
Nonzero exit may still have status "completed". The original B001-06
run was not found in any available agent store and must remain BLOCKED.

The DEV-only Python standard-library reader
scripts/dev/b00106_native_exec_trajectory_reader.py uses SQLite
mode=ro, PRAGMA query_only=ON, and a bounded exact session/run query.
It requires a future distinct generation UUID, a separately pinned
session ID/key, distinct OpenClaw run ID, and SHA-256 of the already
sealed fixed QA command. It accepts exactly one exec tool call whose
argument command hashes to that QA command, followed by exactly one
correlated tool result in the same runtime trace, with an explicit
numeric exitCode 65, exitReason "exit", exitSignal null and status
"completed". Missing or duplicate events, model text saying "65"
while numeric code is 0, wrong tool call ID, wrong run or session,
reordered events, and unknown/running status deny.

For a future properly approved generation only, an independent
observer can run the reader as a separate read-only process on DELL
using the exact owner-reviewed pinned parameters:

    python scripts/dev/b00106_native_exec_trajectory_reader.py \
      --store "<DELL path to gpt02-dev/agent/openclaw-agent.sqlite>" \
      --generation-id "<new approved generation UUID>" \
      --session-id "<independently captured OpenClaw session UUID>" \
      --session-key "<sealed new-generation OpenClaw session key>" \
      --run-id "<new independently captured OpenClaw run UUID>" \
      --qa-command-sha256 "<SHA-256 of sealed QA command>"

The output contains only source event hashes, a hashed toolCallId, and a
non-authorizing classification. No raw tool arguments, stdout, credentials
or lease tokens are included. The reader does not launch OpenClaw,
make a fourth claim, create new session events, post a result, or issue
ACK. It must not be run against the historical original run as a way
to reclassify the old BLOCKED receipt.

Important trust limit: A SQLite record read as a local OS user is not
itself a cryptographically authenticated producer or custodian
attestation. The output explicitly has
nativeToolReceiptAuthenticated:false,
nativeToolChildExitVerified:false, and releaseDecision:NO_GO.
Independently sealed OS exit witness and immutable event-hash custody,
matching the actual authorized lease, dedicated TLS read-only database
observer, a fresh independent custodian decision, and explicit Owner
approval remain separate mandatory gates. Neither the code's presence
nor a passing disposable regression test enables any post-native
feature flag.

Run regressions with:

    python3 -m unittest discover -s scripts/dev -p "test_b00106_native_exec_trajectory_reader.py" -v

## Cross-binding native SQLite trace and OS/DB evidence (source-only)

The `b00106_native_exec_trajectory_reader.py` read-only SQLite reader now
rejects any extra native `exec` call or `exec` result, even if the pinned QA
command also exited 65. Its successful response includes only SHA-256 hashes of
the bound session ID, session key, run ID, tool call ID and raw event records,
plus the numeric exit code. It does not disclose raw SQL, lease tokens,
shell contents or the session key.

The pure `scripts/dev/b00106-postnative-evidence-binding.mjs` requires:

1. The frozen, canonical 11/13-event independent DB snapshot whose exact
   bytes were hashed into the root release, and a fresh second DB readback
   with matching claim/event/fence/custodian/Owner identifiers. The fresh
   database readback must come from the independently authenticated
   `ai_task_b00106_observer_dev` role over TLS; the pure function itself
   cannot authenticate that connection and must not be exposed as a route.
2. A new-generation DELL observer bound to the same instruction, QA artifact,
   immutable original input, and new native run. Both observations must
   remain unprivileged and preserve the original BLOCKED evidence.
3. The separate Windows exit witness with actual child/wrapper code 65, and
   one SQLite native tool-call/result pair returning numeric 65, matching
   SHA-256 of the independently observed run/session and sealed session key.
4. The tool command must be exactly the deterministic PowerShell invocation
   constructed from the sealed `qaCommand` by
   `pinnedPostnativeQaExecCommand`. Different quotes, wrappers or extra
   shell actions are not accepted; the model cannot supply a substitute hash.

This is a strict prospective contract for a future fresh generation.
Do not call native OpenClaw merely to try command variations. The existing
BLOCKED generation is immutable. A properly authorized future generation
must execute precisely the pinned command or fail closed; never fabricate
a missing trace.

Even with every structural check passing, the cross-binding result is always
`releaseDecision:NO_GO`, `dbReadbackAuthenticated:false`,
`nativeToolReceiptAuthenticated:false`, `workerFailureAccepted:false`,
`receiverAckVerified:false` and all grants false. SQLite is not an
authenticated custodian, the OS witness is not the OpenClaw tool receipt,
and this change does not implement a server result route, producer signature,
receiver ACK, new claim or lease. Finish those separate authorizations first.

Pure regression commands (no DEV database or model invocation):

    python3 -m unittest discover -s scripts/dev -p test_b00106_native_exec_trajectory_reader.py -v
    node --test scripts/dev/b00106-postnative-evidence-binding.test.mjs

## Two independently pinned Ed25519 provenance signatures (source-only)

The pure `scripts/dev/b00106-postnative-signed-provenance.mjs` verifier now
recomputes the complete B001-06 native/QA/OS/DB cross-binding before validating
two distinct Ed25519 signatures: one from a future independent DELL native
observer, and another from a separately authorized database custodian.

Signatures are domain-separated, schema-exact, and bound to the same new
generation UUID, native run ID, original BLOCKED run ID, fourth claim receipt,
lease-fence hash, root-release hash, frozen database readback SHA-256,
independent fresh DB observation, nine-file observer hash, native SQLite
trajectory hash, Windows exit-65 witness hash, signed nonce, and timestamp
window (at most 120 seconds). Both signer key fingerprints are required
to be distinct SHA-256 SPKI pins from trusted server configuration.

No live signing keys, secret credential, new provider, or trust anchor are
created in this change; unit tests generate disposable Ed25519 keys only.
Evidence-supplied public keys cannot replace the trusted pins. A signed
MODEL BLOCKED outcome cannot become FAILED, and expired/new-leaseless
evidence cannot be replayed as a new worker result.

**Important remaining trust boundaries:** The new verifier is not imported
by a live route. The caller must still prove that public key fingerprints
were loaded from independent server-owned, reviewed files; that the database
facts came directly from the dedicated TLS/RLS read-only PostgreSQL principal;
and that the signed nonce was atomically consumed exactly once by an
authorized server write transaction. No DEV signer has been activated.
An independent receiver must separately verify a genuine later result and
ACK; the two provenance signatures cannot substitute for an ACK.

Even when both synthetic signatures verify, the result deliberately says
`serverDedicatedDbPrincipalVerified:false`, `nonceAtomicallyConsumed:false`,
`workerFailureAccepted:false`, `receiverAckVerified:false`, all grants false
and `releaseDecision:NO_GO`. Do not enable claim/worker flags or request
another Owner approval before these distinct operational gates are complete.

Pure tests (no live database, OpenClaw, worker or network):

    node --test scripts/dev/b00106-postnative-signed-provenance.test.mjs

## Server-owned trust + dedicated read-only PostgreSQL integration

The source-only server modules `artifacts/api-server/src/lib/
b00106-postnative-server-trust.mjs` and
`b00106-postnative-server-admission.mjs` connect the previously isolated
signature checks to the exact dedicated B001-06 DB reader contract.

**No live route, key provisioning, signing or dispatch is installed.**
The public Ed25519 trust manifest path is pinned to
`/etc/ai-task/b00106-postnative-trust/fingerprints.json`, with exactly two
distinct SHA-256 SPKI fingerprints in a root-owned, non-writable manifest.
The two public keys must be independently provisioned and reviewed at
`native-observer-public.pem` and `db-custodian-public.pem` beneath that
same fixed root. The module rejects wrong owner, symlinks, hardlinks,
writable files, wrong algorithms, swapped keys and mismatched fingerprints.
Missing trust files fail closed. This module does NOT reuse GPT02 Owner
signing/issuer keys or install any private key.

The server-only preflight opens `BEGIN READ ONLY`, calls
`readB00106PostnativeDbFacts` (which verifies current_user == session_user
== ai_task_b00106_observer_dev, TLS, RLS, no DML privilege, and exactly
one fourth claim with 11/13 total events), and closes with `ROLLBACK`.
It does not trust a database readback included in the model/worker payload.
No SQL UPDATE/INSERT/COMMIT is possible through this call.

The signed claim-facts digest deliberately excludes the volatile
`observedAt` clock value. A new independent PostgreSQL read must still
be fresh (within 30 seconds), and ALL remaining signed claim fields
must match the originally approved fourth claim. Signature expiry is
limited to 120 seconds, before lease expiration.

The output remains nonauthorizing: `releaseDecision:NO_GO`,
`grantWorkerFailure:false`, `receiverAckVerified:false`,
`signedNonceValidatedButNotConsumed:true`, and all grants false.
No real signer keys or deployment file have been provisioned for this
change. A future independently reviewed, one-shot server writer must
atomically consume the signed nonce, authenticate the producer and
verify durable native tool provenance before recording WORKER_FAILED.
The separate receiver must check a later execution proof before ACK.
Neither the current expired third lease nor the historical BLOCKED
native receipt can be rewritten or promoted.

Regression tests:

    node --test artifacts/api-server/src/lib/b00106-postnative-server-trust.test.mjs artifacts/api-server/src/lib/b00106-postnative-server-admission.test.mjs
    node --test scripts/dev/b00106-postnative-signed-provenance.test.mjs

## Dormant atomic post-native failure writer — not runtime-authorized

The source-only module artifacts/api-server/src/lib/b00106-postnative-failure-once.mjs
defines a prospective transaction to record a genuinely observed QA failure.
It is not mounted on HTTP and cannot be called by the live worker.
DO NOT enable AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED yet.

The helper requires two independent PostgreSQL sessions and a complete,
cryptographically validated B001-06 native/OS/DB preflight from PR #319.
A future trusted caller must use the existing authenticated bridge-producer
middleware and a dedicated, direct-TLS, least-privilege writer login named
ai_task_b00106_failure_writer_dev. The currently installed aicore_dev_runtime
and dedicated observer roles DO NOT hold the needed bridge DML privileges.
Never substitute postgres or supabase_admin. The writer role is not
provisioned here; no password or signing key is created or rotated.

Under BEGIN, the helper checks writer role, row-locks exact bridge and batch
job, rechecks signed fourth claim, lease, frozen expiry and 11/13-event
history. It inserts a globally unique nonce event, then exactly one
WORKER_FAILED event, then changes bridge and batch job to FAILED atomically.
The already existing job_events.event_id UNIQUE constraint prevents nonce
replay. On a stale lease, duplicate nonce, wrong role, or missing receipt,
the transaction ROLLBACKs, without status or history changes.
There is no ACK, no PASS and no Owner acceptance.

Compatibility blocker: the existing openai-solution recovery route
expects B00106_FAILURE_PROOF from parseInitialFailure; the post-native
worker emits a different B00106_POSTNATIVE_INITIAL_REPORT signed receipt.
Do not activate the writer until a separately reviewed adapter accepts
these distinct formats without falsifying native run IDs, original bytes,
lease epochs or source/nonce signatures. Prematurely changing the job to
FAILED would strand B001-06 before solve, execute, and receiver ACK.

The third lease expired; the prior Owner/custodian approval is insufficient
for a fourth claim. Do not issue new claims until renewed signed approvals,
a complete compatible solver adapter and independent receiver are ready.
This source change made no live nonce event, DB write, native model call,
new credentials or PROD deployment.

Synthetic-only regression:
    node --test artifacts/api-server/src/lib/b00106-postnative-failure-once.test.mjs

## Genuine post-native failure -> existing OpenAI solver compatibility (DEV source-only)

The original post-native failure writer stores its receipt as a **distinct**
sealed B00106_POSTNATIVE_FAILURE_PROOF. It never fabricates a legacy
B00106_FAILURE_PROOF, a legacy workerRun, a native terminal tool receipt, or
a second initial QA result. The sealed proof contains the measured initial
source file SHA-256, the actual new native run reference, the original blocked
run ID, the fourth-claim receipt, the separate nonce and failure receipts,
independent signature fingerprints, and a canonical signed anchor digest.

The genuine original 83-byte UTF-8-BOM input file has the identical
SHA-256 as B006_INPUT from the frozen QA validator. A different input is
rejected before any WRITE/nonce consumption. This is how the recovery
solver can use the *same* original QA input without manufacturing an
initial report in the legacy layout.

The pure server validator b00106-postnative-failure-adapter.mjs verifies:
the sealed post-native proof's exact format and scope, its hash, the original
run and new generation IDs, original input SHA-256, the signed anchor,
distinct custodian and Owner receipt IDs, the active fourth claim's
lease-fence digest, globally unique nonce receipt, WORKER_FAILED event and
ordered event chronology. It rejects any mixture of original legacy and
post-native failure proofs.

The existing B001-06 OpenAI-solution route now has a **separate,
default-OFF** DEV gate AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED.
Only when that gate and the older normal B001-06 admission are explicitly
enabled may the route use this new proof as failure context. The old
B00106_FAILURE_PROOF path remains untouched. The solver and executor
receive a real signed native-run ID reference with its proof hash and
the original input digest; they do NOT receive a reconstructed/forged
legacy workerRun. The new solver/execute session keys include the unique
post-native generationId to avoid reusing the old initial session key.

For the signed failure path, Owner acceptance is further default-BLOCKED
until the separate AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED flag
and a genuine independent receiver validation are ready. This PR does not
implement the native receiver's actual callback approval or change
an existing ACK into a result. No new fourth claim is issued.

**Do NOT enable any of these flags yet.** The existing frozen DELL
operational checkout has not been updated, live public trust files and
the dedicated minimal writer DB principal are not provisioned, and the
independent new-generation receiver flow still needs end-to-end DEV proof.
No live database, nonce, lease, OpenClaw worker, ACK, or PROD is mutated
by this source change.

Tests cover the exact proof produced by the synthetic atomic writer,
its usage by the existing bounded solver/executor contracts, and rejection
of forged receipts, signature references, claim fences, duplicated nonce,
wrong Owner/custodian, stale chronology and mixed legacy/post-native proof.

## Independent post-native receiver cross-review + generic ACK bypass closure

The source-only module
artifacts/api-server/src/lib/b00106-postnative-independent-receiver.mjs
cross-matches a persisted genuine B00106_POSTNATIVE_FAILURE_PROOF,
the exact fourth-claim/custodian/Owner/nonce/WORKER_FAILED history, separately
observed OpenAI solver and native executor receipts, native run IDs, original
83-byte BOM input hash, new output hash, remedy claim fence, RESULT_RECORDED
event, execution proof, summary hash and callback ID. The original blocked
run is preserved; the initial FAILED event is **not replayed** as a legacy
native workerRun. No legacy B00106_FAILURE_PROOF can replace the signed
post-native proof. PostgreSQL TIMESTAMPTZ Date values and canonical ISO
strings are supported. Malformed or extra ACKs, duplicate result receipts,
changed source/nonce/Owner/callback and observation mismatches fail closed.

Crucially, matching raw values alone does NOT establish receiver identity,
independent DELL file custody, TLS/RLS database readback provenance or
a signed receiver receipt. The pure cross-review explicitly returns
releaseDecision:NO_GO, receiverCredentialAuthenticated:false,
nativeObservationOriginAuthenticated:false,
databaseReadbackAuthenticated:false,
receiverSignatureVerified:false, ackIssued:false, ownerAccepted:false and
all grants false. It never returns a callable ACK payload. The legacy
receiverAck function refuses post-native failure proof input.

The generic /bridge/jobs/:id/ack endpoint previously checked only
a receiver credential, callback ID and WAITING_FOR_ACK. For the exact
B001-06 OPENCLAW bridge, it now first locks the job row, then uses
a second read-committed query to check for a
B00106_POSTNATIVE_NONCE_USED event. If the event exists, it returns HTTP 409
B00106_POSTNATIVE_INDEPENDENT_ACK_REQUIRED *before checking duplicate
ACK event IDs*. This removes both new and replayed generic ACK bypass
paths. The original B001-06 legacy ACK remains untouched when no
post-native nonce exists; other bridge jobs behave as before. The
13/13 synthetic HTTP tests were run against isolated PostgreSQL 16
with a new API build, including the nonce-marker denial and a normal
legacy ACK after the synthetic marker is deleted.

For post-native Owner functional acceptance, toggling the existing
AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED flag no longer bypasses
the missing authenticated receipt: source rejects with
B00106_POSTNATIVE_SIGNED_RECEIVER_RECEIPT_REQUIRED until a distinct
receiver authorization and durable signed ACK channel are implemented,
tested and reviewed. Do not infer B001-06 PASS from cross-review tests.

No production keys, writer role, receiver key, live PostgreSQL readback,
new generation, lease, model invocation, result/ACK event, or PROD deploy
was created by this change. Keep all post-native flags OFF.

Synthetic source regression:
    node --test artifacts/api-server/src/lib/b00106-postnative-independent-receiver.test.mjs
Disposable HTTP:
    node scripts/dev/test-b00106-openai-solution-http-postgres16.mjs

## Two-party signed receiver proof and dormant atomic ACK (source only)

CST-DEV B001-06 now has a **separate source-only ACK signing protocol**:
b00106-postnative-signed-receiver.mjs signs two domain-separated
Ed25519 receipts, one from the independent native observation custodian,
another from the independent receiver. They must use DISTINCT keys and
agree on the same exact generation, batch, bridge/job identity, original
failure, solver and execution proof hashes, result receipt UUID, callback,
independent observed native/file bytes digest, complete database event
history digest, result summary, one common nonce, and expiring timestamps.
Changing any claim, signature, event, source, native run, output file,
result or callback denies the receipt. No signature private key is in this
repository or generated in production.

The receiver trust root is a separately reviewed, root-owned path:
  /etc/ai-task/b00106-postnative-receiver-trust
Expected exact files:
  receiver-fingerprints.json
  ack-native-observer-public.pem
  ack-receiver-public.pem
The signed manifest fixes two different Ed25519 SPKI SHA-256 pins and
CST-DEV scope. No signer identity is accepted from a worker payload or
an HTTP request. The trust loader rejects absent, writable, symlinked,
hardlinked, wrongly owned, swapped or non-Ed25519 public key files.

The **dormant** recordB00106SignedAckOnce helper defines a single
PostgreSQL transaction with exact batch/bridge row locks, fresh database
time, exact server-persisted post-native failure/solution/execution proofs,
the complete 15/17-event chain, two independent cryptographic receipts,
and an explicit receiver role check. The future role is
ai_task_b00106_ack_writer_dev (distinct from worker and observer roles);
it must have TLS, no BYPASSRLS, no schema create, minimal read and
bridge jobs UPDATE + immutable job_events INSERT, no UPDATE or DELETE
of events. The role is NOT provisioned here.

Inside the transaction, one unique event ID derived from the actual
result receipt is inserted as CALLBACK_ACK, then an exact CAS updates only
the bridge from WAITING_FOR_ACK to COMPLETED. On failure or duplicate,
ROLLBACK restores all changes. The batch row remains FAILED pending
separate Owner acceptance. Generic /bridge/jobs/:id/ack stays blocked
for every B001-06 post-native nonce; the legacy job ACK path is intact.

Important fail-closed boundary: a *matching* pair of signatures does not
by itself prove that native/file readback and database evidence came from
the independent host principal. The source-only cross-review says
independentDataOriginVerified:false. For that reason the ACK writer
still rejects every real runtime call with
B00106_POSTNATIVE_ACK_ONCE_AUTHENTICATED_INDEPENDENT_ORIGIN_READER_NOT_INSTALLED.
A synthetic-only origin verifier exercises the atomic transaction in
CI; it is forbidden outside NODE_ENV=test. Installing the separately
authenticated independent native/DB readback channel is a remaining
prerequisite to activating this logic.

No route imports this writer, and
AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED,
AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED and
AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED all default OFF.
No signed keys, receiver database role, native DELL command, lease,
new-generation artifact, callback, Owner acceptance, or PROD deployment
were issued by this source change. Do not activate any flags yet.

Source regression:
  node --test artifacts/api-server/src/lib/b00106-postnative-signed-receiver.test.mjs
  node --test artifacts/api-server/src/lib/b00106-postnative-receiver-trust.test.mjs
  node --test artifacts/api-server/src/lib/b00106-postnative-ack-once.test.mjs

## Dedicated ACK-stage read-only DB snapshot (follow-on to PR #323)

The new server-internal module
artifacts/api-server/src/lib/b00106-postnative-ack-db-reader.mjs
reuses the existing ai_task_b00106_observer_dev PostgreSQL principal. This
role already has narrow SELECT access under four existing RLS policies,
scoped to the exact CST-DEV batch and bridge job. Its RLS predicates are
based on immutable identifiers, NOT on PENDING status, so readback
continues after FAILED / WAITING_FOR_ACK. The required columns were
verified from the real CST-DEV PostgreSQL catalog using READ ONLY queries;
no additional database grants, new user, password or connection were made.

The module begins a PostgreSQL READ ONLY transaction on a SEPARATE client,
requires the current_user and session_user to equal the dedicated role
through the existing strict TLS/RLS principal checker, and reconstructs
the exact B001-06 failure, solver, and execution proof from server-stored
batch evidence. It checks fourth claim custody and fresh renewed Owner/
custodian receipts, one nonce, one WORKER_FAILED, one remedy claim,
one RESULT_RECORDED, the precise callback and result summary, and
exactly 15 or 17 chronological pre-ACK events. A malformed renewal
pair, wrong Owner/claim, altered event payload, earlier ACK, wrong source,
stale DB clock, missing proof, insufficient role or non-read-only
transaction fails closed. The transaction ALWAYS ROLLBACKs.

The dormant signed ACK writer now requires TWO DIFFERENT PostgreSQL
connections: its own dedicated minimal write role and the existing
TLS/RLS observer read role. It takes its B001-06 job lock, obtains an
independent readback, verifies the cryptographic digest of the entire
15/17-event history and the exact preflight proofs against its locked
writer snapshot, and only then proceeds to signed ACK checks. The
source-only two-party signer checks and synthetic atomic transaction
test continue to pass.

This change does not authenticate the independent DELL native/file
observation. It does not weaken the existing hard runtime block
AUTHENTICATED_INDEPENDENT_ORIGIN_READER_NOT_INSTALLED. No route imports
the writer; all B001-06 post-native flags remain OFF. There are no
live ACKs, result writes, claims, worker runs or PROD changes.

Operational maintenance staging on DEV-only paths (no credentials):
  /etc/ai-task/b00106-postnative-trust
  /etc/ai-task/b00106-postnative-receiver-trust
Both roots were created empty on VPS srv1792369 with root:root, mode
0700. They are not mounted or referenced by the current runtime;
no trust manifest or public/private signing keys have been provisioned.
Do not enable release flags because these empty roots are NOT trust
credentials and no native witness signer has been authenticated.

Test:
  node --test artifacts/api-server/src/lib/b00106-postnative-ack-db-reader.test.mjs
  node --test artifacts/api-server/src/lib/b00106-postnative-ack-once.test.mjs

Additional isolated PostgreSQL 16 test (never connects to a hosted DB):

    bash scripts/dev/test-b00106-ack-reader-rls-postgres16.sh

This test creates a temporary container, a synthetic direct-login
ai_task_b00106_observer_dev user and four narrow RLS policies, changes
the synthetic B001-06 job to FAILED / WAITING_FOR_ACK, and proves the
observer can still SELECT that exact job while it cannot SELECT B001-07
or perform UPDATE/INSERT. The container and all synthetic credentials
are automatically deleted when the test ends. This does not assert
that a live receiver connection is established; live direct TLS
principal checks and independent DELL/native source authentication
remain mandatory.

## B001-06 post-native solve/execute worker session contract and DELL file provenance

The previous DEV coordinator already emits generation-specific sessions
for signed post-native failure recovery:
  batch-<batch>-B001-06-solve-signed-postnative-<generation UUID>
  batch-<batch>-B001-06-execute-signed-postnative-<generation UUID>

The native worker validator had continued to enforce ONLY the legacy
solve/execute session names, so a future real worker would reject its
own newly generated instruction. The revised validator accepts those
sessions ONLY when the failure proof is the *complete server-sealed*
B00106_POSTNATIVE_FAILURE_PROOF (not a self-reported model run). It
verifies the pinned post-native source, original run, original input
hash, generation ID, canonical proofHash, custodian/Owner references
and, for EXECUTE, the sealed solver proof referring to that exact
failure. Existing legacy phase session keys are unchanged.

The new independent DELL read-only module
scripts/dev/b00106-postnative-dell-receiver-readback.mjs reads fixed
filenames ONLY under the existing B001-06 evidence directory.
It reads actual solve/execute instructions, once-only intents, raw
OpenClaw stdout, capture and native terminal receipts, plus solution,
original (83-byte UTF-8 BOM), repaired and attempt2 artifact files.
It performs bounded stable-handle reads, rejects symlinks/hardlinks,
checks canonical bytes, release and source scope, generation-specific
session keys, distinct native run IDs, exact solution hash, original
BOM input hash, repaired output hash, recorded QA success and actual
executor receipt linkage. No model request, native worker launch,
database query, credential load, result write, ACK or file edit occurs.
The pure evidence result remains NO_GO and marks the OS principal,
native source and signature origin NOT AUTHENTICATED.

The original SQLite read-only tool trajectory reader was specific to
the failed INITIAL exec exit 65. A new, separately scoped reader
scripts/dev/b00106_postnative_solve_execute_trajectory.py uses
mode=ro and PRAGMA query_only=ON on the existing OpenClaw SQLite
trajectory_runtime_events table. SOLVE must have no exec tool calls.
EXECUTE must have exactly one pinned native exec call and one matching
actual numeric exitCode=0, correlated by session/run, trace, source
sequence, command SHA-256 and timestamp. It rejects missing, duplicate
or out-of-order events and never accepts narrative text as a tool
exit. It never grants result or ACK. This is STRUCTURAL provenance:
the authenticated DELL observer principal and trusted server signature
remain prerequisites.

A read-only inspection on the connected DELL found ZERO B001-06
post-native generation subdirectories and ZERO independent observation
receipts. No new native results have therefore been claimed. The
operational DELL OpenClaw checkout was left unchanged.

**Frozen source warning — still NO_GO:** This patch edits
scripts/dev/b00106-openai-solution-worker.mjs. The existing frozen
manifest pins the PREVIOUS worker SHA-256
8598737684d02b0534785f8efa62aace572fbb2048c1de9a7b65d976da5261da.
The revised source bytes do not match that frozen digest. We have
deliberately NOT rewritten the frozen source manifest, original
post-native root release, pinned source commit or Owner authorization.
Before any real new-generation worker launch, a separately reviewed
source-generation manifest and fresh release must be produced with
the new worker SHA and verified DEV-only. Never copy the changed
source into the existing operational DELL source directory to evade
the old immutable manifest. No existing lease, failed run, or Owner
approval can be silently reused.

Tests:
  node --test scripts/dev/b00106-openai-solution-worker.test.mjs scripts/dev/b00106-postnative-dell-receiver-readback.test.mjs
  python3 -m unittest discover -s scripts/dev -p 'test_b00106_postnative_solve_execute_trajectory.py' -v
