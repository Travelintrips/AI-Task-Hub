# UJI-10 / AI Task #195 recovered-result reconciliation (CST-DEV only)

This candidate extends the original proof validator with a durable, exact-task
ledger in the existing `ai_task_bridge` schema, a normal-execution fence,
Owner-authenticated reservation and readback, signed source intake, and an
official receiver route. It never dispatches or re-executes the work, changes a
business task status, or enables a global worker. The source history is not a
historical AI Core dispatch.

## Release and activation

- Follow docs/DEV_FIRST_RELEASE_POLICY.md; merge and deploy the exact verified
  DEV commit only. The standalone SQL migration is deliberately not in the
  automatic/PROD migration chain. Apply via the official DEV release process
  only after verifying DEV DB identity, backup and rollback. The rollback
  refuses to delete any reconciliation history, including a reserved record.
- Source and receiver keys are separately generated and held only on DELL and
  the VPS respectively. Only public keys/fingerprints are pinned by the
  server. Do not use ephemeral test keys or upload operational private keys,
  session IDs, hashes or tokens to GitHub.
- No new shared runtime environment variables are required. The separate
  private-schema trust table is absent/off until the approved DEV migration
  and explicit scoped public-key enrollment. Populate only the exact task,
  run, session, hashes and public keys/fingerprints in that table via the
  authorized DEV deployment operator; enable that row only after verifying
  the release and signatures. The source and receiver load their separately
  staged public-only trust configuration. The existing server must already
  have distinct configured `AI_TASK_BRIDGE_TOKEN` and
  `AI_TASK_BRIDGE_ACK_TOKEN`; neither token is changed. Unknown/prod host or
  absent/disabled trust row fails closed. Private keys never enter the API
  container. No protected shared B001-06 runtime configuration is modified.
- Deploy the exact candidate to DEV and verify authenticated Owner login,
  task/tenant identity, DEV route scope, reject unauthenticated read/receiver,
  and verify exact SHA. In the existing DEV task #195 detail the verified Google
  Super Admin can reserve the scoped binding. The owner-only challenge details
  are passed directly to the DELL adapter. No original execution may exist.
- On DELL, `attestFromDell` uses the existing authenticated loopback OpenClaw
  gateway RPC, validates the exact original archived log **and fresh history**,
  requires one request/result, last run complete, no queued/active work,
  signs a new scoped attestation (not a historical signature), and sends it to
  the DEV source endpoint. It requires the dedicated local private key and
  approved trust configuration. It does not invoke GPT or a new agent run.
- On the VPS, `receiveOnce` asks the official local DEV route for the persisted
  envelope using the pre-existing ACK service principal inside the existing DEV
  container. It verifies the source signature and exact receipt independently,
  signs with its separately held key, then submits the ACK to the dedicated
  endpoint. The existing token never appears in output or in the DELL process.
- The API atomically records one source and one receiver receipt. The owner
  readback reports PASS only when the committed ledger contains both. Normal
  execution insertion for this exact reserved task is rejected by a scoped
  database trigger; unrelated tasks and production are unaffected. The task
  business status is intentionally left unchanged.

## Evidence and limitations

Local verifier and history parser tests use ephemeral keys. A disposable
PostgreSQL 16 integration test exercises SQL, concurrent reservation, concurrent
source delivery, independent receiver, concurrent ACK, exact task uniqueness,
no change to another task, no original execution, and no deletion of history.
These tests do not prove actual DEV deployment or a live final ACK.
A prior real authenticated history readback was unsigned and had
`finalAckVerified=false`. No synthetic fixture may be substituted for it.

Run unit tests:
`node --test scripts/dev/uji10-task195-reconciliation.test.mjs scripts/dev/uji10-task195-source-attester.test.mjs`.

For the database test, use a disposable internal Docker network with a
PostgreSQL container alias `uji10-ledger-pg`, DB/user `uji10_fixture`, and
per-run fixture password. Apply fixture then DEV-only DDL; mount repo into a
Node container on the same internal network. Set `UJI10_DISPOSABLE_DB=true`,
`PGHOST=uji10-ledger-pg`, `PGDATABASE=uji10_fixture`, `PGUSER=uji10_fixture`,
`PGPASSWORD` to the fixture password and optional
`UJI10_PG_PACKAGE_PATH` to the installed API package.json. Run
`node --test scripts/dev/uji10-task195-ledger.pg.test.mjs`. Remove all
disposable containers/networks. Never target a live database.

The HTTP fixture (`scripts/dev/uji10-task195-http.fixture.mjs`) is run only in
an isolated Docker network, with synthetic Owner JWT and bridge tokens, a
disposable DB, and the exact built API bundle. It verifies 14 HTTP cases:
wrong host, absent Owner auth, wrong receiver credential, missing trust,
invalid source signature, persisted source, independent signed receiver,
wrong signer, wrong credential at ACK, exactly one committed ACK, replay
rejection and Owner readback. The local receiver uses native HTTP on the
fixed loopback address because Node fetch rewrites the Host header. The
synthetic HTTP result is never a live task ACK.
