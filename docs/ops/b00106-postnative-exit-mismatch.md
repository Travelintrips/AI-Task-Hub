# CST-DEV B001-06 native exit-code mismatch — forensic test and post-native boundary

This is a source-only follow-up to [Issue #299](https://github.com/Travelintrips/AI-Task-Hub/issues/299).
It does not enable any runtime recovery route, grant any claim, launch a worker, repair a historical native report, issue an ACK, or change PROD.

## What the existing proof actually says

The third B001-06 fenced lease expired at **2026-12-03T15:54:57.237Z**. After the first two fully documented reclaim attempts, DELL staged a fresh instruction and ran one initial OpenClaw native turn:

- Native run ID `3974e24f-803f-44d5-8f92-94632e1ed161` with a persisted `initial-native-intent.json`, raw stdout, capture, and projected receipt.
- QA artifact `attempt1.json` is an actual `B00106_QA_FAILURE` with validator exit **65**, `JSON_PARSE_ERROR`.
- The OpenClaw model reported `BLOCKED`, exit **0**, `EXIT_CODE_OBSERVATION_MISMATCH` and omitted mandatory failure report fields `command` and `commandHash`. Its report **must not be edited** or treated as a valid `B00106_FAILED_ATTEMPT`.
- A separate cached QA readback returned process exit **65** without changing files. This is supporting diagnostic evidence, not a native agent result or authorization.
- Root-only protected readback `/etc/ai-task/b00106-reclaimed-retry1-978fd789-c82f-487a-8a6c-ba5039f0bf5c/native-initial-blocked-readback.json` has `releaseDecision=NO_GO`, `grantsClaim=false`, `grantsExecution=false`, and `grantsAck=false`. All original, first successor, and retry1 custody journals remain immutable.
- The last observed DB contains eight original/custodian/Owner/claim events, `PENDING` batch, no genuine worker failure event, result, callback, ACK, or verified completion.

## Windows synthetic reproduction

Using a disposable child process only (not B001-06 or OpenClaw):

| Invocation | Actual host exit |
|---|---:|
| Direct Node `process.exit(65)` | 65 |
| PowerShell launches Node then runs a successful command | 0 |
| PowerShell launches Node then explicitly `exit $LASTEXITCODE` | 65 |

This reproduces **a mechanism capable of masking an exit code**, not proof that OpenClaw used precisely this PowerShell wrapper. The synthetic script `scripts/dev/b00106-windows-exit65-probe.ps1` contains **no** access to the existing B001-06 QA paths or worker, and forwards the OS child exit via `$LASTEXITCODE` before any other native command.

The pure probes `b00106-native-exit-contract.mjs` and `b00106-postnative-proof.mjs` distinguish process, exec-tool, reported model and QA-artifact exits; they deny a masked or conflicting status. An observed consistent exit65 is `PROBE_ONLY`, **not** an authorization to convert the first native `BLOCKED` receipt into `FAILED`.

## Next operational authorization — *not implemented by these probes*

1. Confirm fresh, actual DELL process/files/native capture hashes and source bytes against original protected readback, and DB event lineage, including all prior Owner/custodian receipts. **Never** reset or replay `initial-native-intent.json`.
2. A different post-native recovery generation must explicitly acknowledge that the native worker **already ran**, and prove whether it created any QA effect. Therefore **do not** call `no-effect-reclaim` or `no-effect-retry1-claim`.
3. Require separate, freshly authenticated custodian and Owner approvals specifically authorizing **post-native remediation** of the exact original run/capture, and an atomically fenced new lease that cannot use generic renew/claim or reissue history.
4. Stage into a new, protected root custody and a new DELL operation directory distinct from the one-shot original. Pin source, tool command, shell semantics, manifest and **fresh** root release/lease budget. The new workflow should capture the actual OS child exit status before the shell can mask it; test its OpenClaw tool result against the OS/QA evidence.
5. Only an actual independently observed new native run and valid result contract can advance failure/solver/result; a separate receiver must verify ACK; the signed-in Owner can accept final functional PASS only after all evidence agrees.

Until a separately reviewed, integrated post-native service route and worker generation exist, the correct outcome remains **NO_GO**. Do not post SQL updates, synthetic `WORKER_FAILED`, `RESULT_RECORDED`, ACK, callback or final PASS. Do not make credential, model/provider, scheduler, PROD or deployment changes from this source-only patch.

## Tests

`node --test scripts/dev/b00106-native-exit-contract.test.mjs scripts/dev/b00106-postnative-proof.test.mjs scripts/dev/b00106-windows-exit65-probe.test.mjs`

The Windows-specific process test runs on Windows only; Linux GitHub CI checks the script structure and uses platform-independent child-process behavior tests. Any Windows output must be compared to actual OS status (65) and not only synthetic JSON text.


## Additional raw-byte native capture verification (PR #301)

The existing source-only preflight compares the independent DELL file inventory against the protected root readback. A separate **raw-byte validator**, `scripts/dev/b00106-postnative-native-bytes.mjs`, additionally verifies:

- The exact frozen and newly staged B001-06 instruction SHA-256, the already-recorded native one-shot intent and release hash.
- Raw OpenClaw output hash against `initial-native.capture.json`, and the projected `initial-native.receipt.json` run identity and model message against that unmodified raw output.
- The real `original.json` input hash against the QA `attempt1.json` with genuine parser failure exit 65, its chronology inside the original lease, and the immutable second-successor journal.
- The root `NO_GO` diagnostic and actual model `BLOCKED` exit-0 mismatch remain unchanged; no repaired/solver/output files may be present.

It returns **only** `NO_GO` and a set of byte hashes; no claim, execution, ACK or acceptance is possible. The validator is not an authorization API and does not touch the live CST-DEV database. Fixture tests include 19 tamper/fail-closed cases and the expected exit-65 masking rejection. The fixed original source, existing native intent, and Owner/custodian receipts remain untouched.

```sh
node --test scripts/dev/b00106-postnative-native-bytes.test.mjs
```
