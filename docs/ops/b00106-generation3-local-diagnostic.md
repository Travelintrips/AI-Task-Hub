# Local Generation 3 diagnostic (source-only / HOLD)

This tool reads an explicitly supplied local diagnostic input and four adjacent regular files. It compares their SHA-256 digests against the supplied references and checks the format/freshness of the reported observation and reported OS check fields. It is not an independent Windows Administrator audit, does not authenticate any report or timestamp, and does not establish custody acceptance.

Run without elevated privileges, using only a dedicated local diagnostic directory with trusted inputs:

```sh
node scripts/dev/b00106-generation3-local-diagnostic.mjs /path/to/diagnostic-input.json
```

The input format is deliberately separate from any runtime proof. It contains exactly:
- `format`: `generation3-local-diagnostic-input-v1`;
- `observedAtUtc`: ISO UTC observation string;
- `files`: four distinct local file names and their `expectedSha256` hex strings;
- `reportedChecks`: booleans `aclRestricted`, `sourceUnchanged`, `qaFilesAbsent` and numeric counts `relatedProcesses`, `relatedServices`, `relatedTasks`.

The tool checks only the supplied local file bytes, not the authenticity of reference digests or reported OS conditions. It rejects traversal, non-regular files, symbolic links and excessive input sizes. It assumes the local directory is not being changed concurrently by an untrusted writer. Exit 0 means local diagnostics match, not permission to execute. Output clearly identifies `LOCAL_DIAGNOSTIC_ONLY` and must not be submitted as a custody or authorization envelope.

No dependency on runtime verifier, HTTP endpoints, database, signer, issuer, receiver, worker, dispatcher, deployment, or external credentials. No state mutations or output file writes. No configuration flags are enabled. No integration with the runtime, approval reader or ledger. No new consent or Final ACK.

Tests: `node --test scripts/dev/b00106-generation3-local-diagnostic.test.mjs` creates isolated synthetic samples only. The existing AI Task DEV Verify workflow runs the new test file. Existing required CI checks remain unchanged.

Review checkpoint: base `355cc45d345ffa14e01555cc9171b78abdd6f0a1`, master483/JOB-05 source-only diagnostic follow-up. SOP_READ ChatGPT: global SOP 1.2.0, verified blob `8866eb666f74dfa4b5432c8b3abc75a3ac2c8711` at `19eba0f8fcfa042a14c1106becb1fcc557b1151a`, Hub AGENTS at base. Local synthetic tests 9/9; no live DEV runtime acceptance; PROD HOLD.
