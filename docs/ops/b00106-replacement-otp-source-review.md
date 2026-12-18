# B001-06 replacement OTP binding — source-only review

Base develop: `72d6995fd0307ebfe272fd188f8d66fac4ea52c4` (PR #470; full DEV CI passed; Hostinger deployments skipped). Owner authorized source-only preparation, isolated tests and PR. No merge, deployment, active DB change, observer renewal or worker activation is authorized. PR #469 remains on HOLD.

## Narrow change

- Reuse the existing three-row OTP ledger lineage verifier for `APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1`. Rebuild the fixed replacement manifest from the exact archive projection, review digest and new exclusion digest; require same candidate, archival receipt, snapshot, nonce, ticket, attempt and confirmation, five-minute OTP chronology, independent review, CI success and fresh archive observation. Old V4 cannot authorize the replacement. The proof contains the existing operation and callback identities but is deliberately structural only, no execution intent or grants. Existing V4 reservation and ACK contracts stay unchanged.
- The SQL experiment is **disposable only** (no hosted branch), extends three existing CHECK constraints and six RLS predicates to the single new action under the existing parent ledger key and principals. Retain exact V4 guards, existing grants, unique indexes and FKs. The replacement is one-shot; no retry/reissue policy has been designed. The PG fixture executes synthetic rows under existing role scopes in a transaction and rolls it all back, before returning to the existing lifecycle. It checks old row digests, wrong parent/nonce, duplicate issue and reader visibility. This is not an independent authenticated TLS replacement test or live RLS migration.
- Existing executor, receiver, HTTP OTP routes, live runtime gates and production/DEV deployment remain unchanged. No new service, table, role, credential, trigger or writer permission.

## Evidence and limits

Local Node 24: existing consent-readback and replacement-generation suites 72/72 PASS (including 19 new replacement tests); source syntax checks. No local PostgreSQL executable or Docker is available in this session. The existing CI disposable PG registry suite now includes the rollback experiment; its exact-head result must be reviewed before advancing. A source-only unit-test success is not a live replacement consent or ACK.

Still required: independently authenticated readback of complete archive and exclusion; reviewed live-ledger change with an explicit rollback/reissue decision; authenticated Owner OTP issue/confirm and exact replacement reservation adapter using existing ports; one-shot native execution and independent receiver ACK. No existing V4 consent, archived receipt, structural proof, or chat approval may substitute for actual purpose-bound Owner confirmation. No live reservation adapter is mounted by this patch. The replacement proof cannot be passed as a V4 reservation intent. Release decision remains **NO_GO** and B001-06 PENDING; B001-07 unchanged.
