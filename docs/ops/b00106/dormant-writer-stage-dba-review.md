# CST-DEV B001-06 — DBA review for dormant failure and ACK writers

**Proposed staging only; not deployed.** This is a change-control package for CST-DEV Supabase project `xssrfshdrtdfupgqwfdw`, Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, B001-06 bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`. Never use on PROD.

## Scope and why

The existing failure and signed ACK writers have source-level PostgreSQL 17 TLS/RLS admission guards, but the dedicated roles `ai_task_b00106_failure_writer_dev` and `ai_task_b00106_ack_writer_dev` are absent from CST-DEV. The existing `ai_task_b00106_observer_dev` is a separate, scoped read-only identity, and MUST NOT be reused for writing.

The review-only SQL file is [stage-writer-roles-no-login-dev-review.sql](stage-writer-roles-no-login-dev-review.sql). It is deliberately **not** in `supabase/migrations` or application startup. No automation runs it against a hosted database.

The script prepares exactly two `NOLOGIN`, `NOINHERIT`, `CONNECTION LIMIT 0` roles with **no passwords**, along with the thirteen policies and the necessary table grants, after verifying the current B001-06 10-event/3-claim expired-lease state and B001-05 PASS. It leaves the existing aicore DEV policies in place and grants no permissions to `PUBLIC`, `anon`, `authenticated`, or PROD.

The failure writer may read only the B001-06 batch job, bridge and events, transition `PENDING → FAILED` and `RUNNING → FAILED`, and insert only the nonce/WORKER_FAILED events for B001-06. The ACK writer may read only the same job and events, lock/update only the bridge `WAITING_FOR_ACK → COMPLETED`, and insert only a B001-06 CALLBACK_ACK event. Both roles receive **column-only UPDATE** rights, never table-wide UPDATE: the failure writer can update only `status,checkpoint,evidence,updated_at` on the batch job and `status,result_summary,updated_at` on the bridge; the ACK writer only `status,callback_received_at,result_verified_at,updated_at` on the bridge. Neither role may update identities, lease tokens, callback IDs, or other B001-06 fields even when the row matches RLS. It cannot change any other job or operate on B001-05, B001-07, or other tenants.

## Required independent review

The CST-DEV DBA/Super Admin reviewer must verify all of the following before a **separate** approval to stage the roles:

- Exact Supabase project ref, private database endpoint, PostgreSQL version 17, existing observer policies and schema owner. The marker GUC in the SQL is an error-prevention mechanism, **not proof of authorization**.
- Current B001-06 and B001-05 status, immutable event counts, zero new result/ACK, and the unchanged deployed DEV/PROD hashes.
- All RLS `USING` / `WITH CHECK` predicates and the existing aicore role's inherited/remaining permissions; no `BYPASSRLS`, membership, table `MAINTAIN`/extra DML, or schema CREATE for the new roles.
- Owner's one-use renewal has **not** yet been consumed. There is no active worker, receiver, final ACK or signed trust anchor. Neither NOLOGIN role may be activated before the independently signed end-to-end workflow is ready.

## Reproducible disposable evidence

On a machine with Docker and `postgres:17-alpine`, execute:

```sh
node scripts/dev/test-b00106-stage-nologin-writers-pg17.mjs
```

This creates a throwaway PostgreSQL 17 database using `writer-roles-no-login-fixture-pg17.sql`. It first verifies the migration fails without DBA marker, fails if the event count is changed, and fails if B001-05 is not PASS. Only then it enables the marker in the **disposable** session and tests NOLOGIN role definitions, 13 RLS policies, B001-06-only visibility, prevented B5/B7 changes, correct nonce/ACK inserts, ACK bridge-only row lock, and duplicate-stage refusal. A failing check must abort before staging live.

Latest isolated evidence: `B00106_STAGED_NOLOGIN_WRITERS_PG17_PASS` — **12/12 checks** (including scoped dual-row locking, the existing aicore runtime, and rejection of identity/lease/callback column mutations). Direct TLS writer-principal PG17 test — **8/8 PASS**. Combined **20/20 PostgreSQL 17 integration checks PASS**, with no hosted database contact. The staging SQL verifies the exact effective UPDATE column allowlists before COMMIT.

## Still required after staging (NOT part of this SQL)

Separate approved custody is required to provision fresh independent writer credentials and transition each role to `LOGIN` with connection limit 1; no reset of existing passwords. Credential material must be encrypted and inaccessible to the DELL worker/producer, with direct TLS and independent issuer/receiver identities.

Independently reviewed public Ed25519 trust pins must be installed into the existing root-owned server and receiver trust directories. The native observer and receiver must prove provenance via actual authenticated DELL/OS/database collection; the current source-only ACK guard deliberately returns `AUTHENTICATED_INDEPENDENT_ORIGIN_READER_NOT_INSTALLED` outside tests. Do not change that guard to accept synthetic evidence.

Only after this path is operationally proven with genuine native solve → execute → result → independent ACK should the new custodian attestation and authenticated Owner reapproval be obtained, immediately followed by exactly one claim4. Preserve all previous BLOCKED and NO_GO history. No PROD mutation, new provider or automatic retries.
