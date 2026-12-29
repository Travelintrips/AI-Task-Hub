# CST-DEV DBA review — B001-06 independent read-only PostgreSQL observer

**Review target:** `xssrfshdrtdfupgqwfdw` (CST-DEV), Supabase PostgreSQL **17.6**. Only Batch `cca69bba-0582-474b-aec8-1c478afbf09e`, job `B001-06`, bridge `978fd789-c82f-487a-8a6c-ba5039f0bf5c`. **DEV ONLY; do not change PROD.**

**Status:** SOURCE-ONLY / NOT APPROVED FOR LIVE DDL. The observer role does not yet exist in CST-DEV. No existing password needs changing. This proposal does not create a credential, grant access, modify policies, or run a worker in the hosted DB.

## Verified baseline (3 Dec 2026 ~18:50 UTC)

| Relation | Owner | RLS | Existing policy | Active grants and operational impact |
| --- | --- | --- | --- | --- |
| `public.autonomous_batches` | postgres | OFF | none | `aicore_dev_runtime` and `ai_task_hostinger`: SELECT, INSERT, UPDATE, DELETE; `service_role`: broad grants |
| `public.autonomous_batch_jobs` | postgres | OFF | none | same roles with SELECT/INSERT/UPDATE/DELETE |
| `ai_task_bridge.jobs` | postgres | ON | `aicore_dev_runtime_monitor_read FOR SELECT TO aicore_dev_runtime USING (true)` | `aicore_dev_runtime`: SELECT; not directly granted to `ai_task_hostinger` |
| `ai_task_bridge.job_events` | postgres | ON | none | `postgres` owner; no direct observer grant |

`ai_task_hostinger` is a LOGIN role with `BYPASSRLS`, `aicore_dev_runtime` is LOGIN **without** `BYPASSRLS` and inherits unrelated application roles. `postgres` has `BYPASSRLS` and owns tables. `anon` and `authenticated` do **not** currently have explicit table grants to these four tables. There is one current batch under company `default`, with 12 jobs. The three existing public autonomous-batch functions were confirmed `SECURITY INVOKER`, not `SECURITY DEFINER`. Foreign keys reference the batch and job relations from outbox and bridge events.

**High-risk finding:** switching on batch-table RLS without a compatibility policy would silently deny `aicore_dev_runtime` CRUD, even though its table GRANTs still exist. Disabling the old broad monitor policy on `ai_task_bridge.jobs` would also break its existing read path. Do **not** apply a bare `ALTER TABLE ENABLE ROW LEVEL SECURITY`.

## Synthetic candidate (not a live migration)

File: `docs/ops/b00106/observer-rls-synthetic-only.sql`. A protected synthetic-only setting makes it fail without an explicit disposable-fixture marker. It is deliberately outside deployable migration directories.

1. Stage a role named `ai_task_b00106_observer_dev` with **NOLOGIN**, **NOBYPASSRLS**, **NOINHERIT**, and no CREATEDB/CREATEROLE/SUPERUSER. No secret or credential exists. A later, independently reviewed login/secret handoff is a separate step.
2. Grant this role `USAGE` on only `public` and `ai_task_bridge`, and `SELECT` on the four relations only. Do not grant write, schema CREATE, TRUNCATE, REFERENCES, TRIGGER, or ability to assume any existing role.
3. Add **exact-target SELECT** policies: batch UUID and company `default`; batch job UUID plus key `B001-06`; bridge UUID plus `OPENCLAW` source and canonical external ID; event `job_id` equal to that bridge UUID.
4. Preserve the existing `aicore_dev_runtime_monitor_read` policy on bridge jobs. Add explicit compatibility `ALL` policies **for existing `aicore_dev_runtime` only** on the two batch relations before enabling their RLS. `USING (true)` mirrors this role's pre-existing unrestricted CRUD grants; it grants no new table privilege, but its broad scope must be reviewed against future tenants and other inherited roles. Never apply this compatibility approach to `anon`, `authenticated` or the new observer.
5. Enable RLS on the two batch tables only after all corresponding policies and grants are in place. The two bridge tables already have RLS ON.

## Disposable verification and limits

Run `node scripts/dev/test-b00106-observer-rls-synthetic.mjs` on an isolated Docker PostgreSQL **16** container with **no published ports**, a unique disposable name and synthetic records including foreign batch/job/bridge rows. It tests the synthetic marker denial, RLS and exact policies, NOLOGIN reader, read-only privileges, one-row visibility, denial of writes, unchanged existing core read/write scope, Hostinger bypass behavior, and no anonymous read access. Docker container is removed on success or failure. Tests **do not** contact hosted CST-DEV, and cannot attest PostgreSQL 17 runtime behavior or actual Supavisor/TLS connections.

## Remaining mandatory gates BEFORE any live CST-DEV change

- Independent DBA review of four-table SELECT predicates, actual `pg_policies` permissive/restrictive interactions, role membership/inheritance, schema CREATE privileges, implicit EXECUTE on other functions, and tenant/job separation. No blanket policy for public or authenticated users.
- Validate PostgreSQL 17 with a **disposable** database and exact source/migrations, then compare actual `aicore_dev_runtime` SELECT/INSERT/UPDATE/DELETE behavior, Hostinger behavior, bridge monitor reads, app health, and Owner login against the old baseline. Test expected-denied cross-batch reads and writes. A PostgreSQL16 fixture does not satisfy this gate.
- Design rollback **as a transaction** with pre-change role, table ACL, policy and RLS snapshots. Coordinate with existing services; avoid locks during active jobs. If baseline or grants changed, STOP and re-review.
- Use scoped project ID `xssrfshdrtdfupgqwfdw` and verify server identity independently. The synthetic marker is only an accident guard, **not** authentication; NEVER set it or execute the synthetic SQL on the hosted project.
- Verify RLS against a newly created **direct** read-only login, with `session_user=current_user=ai_task_b00106_observer_dev`, real TLS, `SHOW transaction_read_only=on`, no inherited/writing or SECURITY DEFINER privileges, and database-level results matching the four exact row scopes. The proposed NOLOGIN staging is *intentionally insufficient* for this final gate.
- Do not use the existing `ai_task_hostinger`, `postgres`, `service_role`, `aicore_dev_runtime` or any existing password as a substitute for the independent reader. Do not reset an existing password. Credential custody for any new dedicated login must be separately reviewed and never sent to DELL or printed in logs.
- PR #307 (dedicated-reader guard) must remain NO_GO until role+RLS policy+TLS+provenance are independently verified. No fourth worker claim, no solver/executor, no result, no ACK or Owner acceptance follows automatically from this DBA proposal.

## Rollback design — review only

A future production-independent live rollout must have a reversible, root/DBA-approved migration snapshot. To revert this **candidate only**, and only if no intervening changes have occurred: remove the four named `b00106_observer_*` SELECT policies and the two named `b00106_keep_existing_core_*` compatibility policies; restore the two batch relations' **previous RLS OFF** state; revoke the observer's SELECT/USAGE grants; remove the new role after confirming zero dependencies and no login. Preserve all original policies, ownership, GRANTs, functions, rows, and audit events. Never run this rollback blindly or against PROD.

**Decision:** safe for SOURCE REVIEW / synthetic test. **LIVE RLS CHANGE = NO_GO** until PostgreSQL 17, existing-role compatibility and independent security gates pass. No active services changed by this PR.

## 4 Dec 2026: PostgreSQL 17 synthetic TLS compatibility extension

The fixture now supports an explicit allowlisted `postgres:17-alpine` image. A second CI step runs the same isolation checks and, only inside the disposable `--network none` PostgreSQL 17 container, generates an ephemeral one-day self-signed server certificate with a localhost SAN, enables PostgreSQL TLS, and uses **libpq `sslmode=verify-full`** with the isolated temporary root certificate. The fixture first verifies the observer identity is `NOLOGIN`. Then it changes that *synthetic only* identity to `LOGIN` (there is no real credential and the container is disconnected from any network) and verifies `session_user=current_user=ai_task_b00106_observer_dev`, `pg_stat_ssl.ssl=true`, `transaction_read_only=on`, exact four-table row isolation and refusal of writes. Temporary certificate/key and Docker container are destroyed. No live Supabase password, token, or role is created or contacted.

Updated local PostgreSQL 17 result: **11/11 PASS**, including 9 base checks and 2 TLS/direct-session checks. PostgreSQL16 base regression remains **9/9 PASS**. Both suites explicitly exercise existing `aicore_dev_runtime` SELECT/INSERT/UPDATE/DELETE compatibility on the two batch tables. These tests verify the RLS design on a matching major PostgreSQL version but do **not** prove the hosted CST-DEV authentication path, actual SSL trust chain, production application workflows, actual tenant data drift or SECURITY DEFINER / policy inheritance beyond the tested tables. The existing **LIVE DDL NO_GO** release decision remains unchanged.

To reproduce on an authorized isolated machine:

```bash
node scripts/dev/test-b00106-observer-rls-synthetic.mjs
B00106_RLS_PG_MAJOR=17 B00106_SYNTHETIC_PG17_TLS_TEST=true node scripts/dev/test-b00106-observer-rls-synthetic.mjs
```

### Current CST-DEV role staging (4 Dec 2026)

A separate scoped Supabase migration, `b00106_stage_observer_nologin_dev_20261204`, successfully staged the observer role **NOLOGIN / NOINHERIT / NOBYPASSRLS / CONNECTION LIMIT 0**, without a password, direct table grants, or membership. The role default transaction is read-only. This staging is inert and separate from this fixture-only PR. Existing RLS state is unchanged: the two public batch tables are still RLS OFF; both bridge tables remain RLS ON. Do not assume that the presence of this role authorizes database readback or any worker action.
