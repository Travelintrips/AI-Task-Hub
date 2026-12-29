# CST-DEV B001-06 — root-only one-shot signed ACK host caller

**Status:** source and isolated tests only. NOT deployed, enabled, signed, or authorized. PROD unchanged.

This internal command binds a separately authenticated, root-owned signed receiver transfer to the *existing* `recordB00106SignedAckOnce` transaction. It removes the need for a future operator to paste receipt IDs into a model or HTTP request, but does not bypass any missing credential, signer, or independent native evidence.

## Trust boundaries

The command `scripts/dev/b00106-postnative-ack-host-once.mjs ack-once` is **off by default**, Linux/root-only, with no timer or HTTP route. It requires all six DEV-only flags `AI_TASK_DEV_B00106_POSTNATIVE_ACK_HOST_EXECUTE`, `...SIGNED_ACK_ENABLED`, `...RECEIVER_ENABLED`, `...RECOVERY_ADAPTER_ENABLED`, `...ORIGIN_ENABLED`, and the existing B001-06 admission source pin. No feature flag is set by this source change.

Its input is **only** a canonical `signed-ack-input.json`, root-owned mode 0600, under the fixed mode 0700 directory `/etc/ai-task/b00106-postnative-ack-transfer`. The signed transfer must be newly sealed (within 30 seconds), exactly CST-DEV B001-06, and contain the two independently signed observer/receiver attestations and their native `solve` and `execute` observations. It has no file-path, DSN, source SHA or credential arguments from the worker or API. The third independent DELL origin witness must already be root-enrolled at `/etc/ai-task/b00106-postnative-ack-origin` and separately signed by an authorized Windows collector SID.

Before reserving an attempt, the caller checks the root receiver public-key manifest, the third origin custody directory and all of its files. It then reads **two separately mounted systemd encrypted credentials**: `ai-task-b00106-ack-writer-dev-dsn` and `ai-task-b00106-observer-dev-dsn` from the authorized `CREDENTIALS_DIRECTORY`. Both credentials must point to `db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres`, `sslmode=verify-full` and the pinned root CA; the writer login must be `ai_task_b00106_ack_writer_dev`, while the observer remains strictly read-only `ai_task_b00106_observer_dev`. No pooler, service role or shared connection is accepted. Host-side credentials are never placed in logs, request bodies, DELL evidence or GitHub.

After both clients have connected via verified TLS, the root caller durably reserves a fixed `intent.json` under `/etc/ai-task/b00106-postnative-ack-journal/<B001-06-bridge-id>` (root mode 0700/0600, exclusive creation, fsync). It then invokes the existing atomic ACK transaction once. That transaction verifies the authentic 15/17-event history with the observer, both original Ed25519 signatures, the distinct root-enrolled third origin signer, the real writer role's limited SQL privileges, nonce/result/generation and a bridge-only CAS; only then may it insert CALLBACK_ACK and change bridge to COMPLETED. It leaves the batch job FAILED for a **separate, independently verified functional Owner acceptance**. A network loss after COMMIT is an **UNKNOWN** outcome: preserve the journal, read back independently and never auto-retry.

## What is still missing (hard NO_GO)

1. Independent DBA/Super Admin approval for the reviewed writer NOLOGIN staging and a separately approved transition to each dedicated LOGIN and encrypted credentials. Current live CST-DEV writer roles have NOT been provisioned.
2. Genuine DELL/native SOLVE and EXECUTE receipts, signed by a reviewed OS-bound independent collector; a correctly transferred receiver bundle, root-installed receiver/public origin trust, and independent OS identity proof. Current DELL generation has no new files.
3. A review of the root systemd caller and actual manual DEV-only enrollment/maintenance procedure. This source is NOT a service installation and is never automatically run by CI or deployment.
4. Post-ACK functional review/Owner acceptance as an independent step, not an implicit side effect of bridge completion.

Until all above are complete, `B001-06=PENDING/NO_GO`; do not use renewed custodian/Owner consent or a fourth claim. **No reset of existing passwords, no new cloud provider, no PROD operation.**

## Test evidence

`node --test scripts/dev/b00106-postnative-ack-host-once.test.mjs` checks exact fixed writer DSN and TLS CA, strict identity and 30-second bundle freshness, default OFF, separate writer/observer connection objects, protected durable one-shot intent before transaction, duplicate/retry prevention, uncertain COMMIT retention, absent trust preflight, and refusal to count ACK as Owner PASS. These are disposable source tests; they do NOT contact real PostgreSQL or generate an operational ACK.
