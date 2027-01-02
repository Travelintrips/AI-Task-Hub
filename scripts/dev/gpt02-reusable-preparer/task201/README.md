# Task #201 — source-only prepare admission candidate

Job SC-X904-956-COM-EVIDENCE; DEV only; Sport Center Admin PR #956 and #1002.
This is a read-only isolated source candidate, not the native issuer, preparation
transaction, hardware witness, or official release. The task identity and target are
pinned independently of callers. Both entry points delegate the reviewed signed
claims/PIC/instruction/ledger/relock checks to the existing reusable contract.
The target object is a scope assertion, not a signed binding or proof of provenance.

Policy source: CST Global Development SOP 1.2.0, Core-AI-Foundation commit
055bd275a7e3a6b907576e2a505274a26874a888; AI-Task-Hub base
9ee691a4b53f635124ddb4d28ea847eddc795c00. The missing local Kernel reference
was located in Sport-Center-Admin, original commit
98dd54b2e0dd9ef155317b6fb96144002105900a, blob
2ca3d9587a1cb51d4bab7607bbdfcc52edc08ed0 (same blob on develop).
The original document explicitly governs Sport Center; do not transplant its
application database/schema rules to Hub or assume a new Hub architecture.
No architecture, schema, endpoint, credentials, database access, deployment
unit, or runtime binding is changed by this candidate.

Verify only the new source tests:
`node --test scripts/dev/gpt02-reusable-preparer/task201/task201-prepare-only.test.mjs`.

Remaining mandatory live steps: separately reviewed Task201-specific
native release/authorized role and service scope; verify independent owner
and issuer decision and custody, exact task/PIC/instruction, one bounded lease,
atomic preparation/consumption with independent readback and relock. Role remains
NOLOGIN until the official gate. Do not adapt Task200 SQL or login at runtime,
reuse its credential, or treat the source test as authorization. The existing
official X904 observer/receiver policy and independent runtime custody are
required for actual signatures, six-path acceptance and Final ACK; never
derive any of these from this source candidate. No physical dispatch.

## Advisory review (OpenClaw isolated DeepSeek, 2 Jan 2027)

Two actual request/reply rounds in the replacement dedicated Sport Center chat
were verified. The original chat redirected to the home page. Initial
blockchain/proxy advice was rejected; the correction explicitly used existing
Supabase PostgreSQL. Accepted principles: re-read actual decision/grant and
scope at the consumption transaction, enforce native current lease fencing,
atomically consume at most once (including unknown-commit reconciliation),
and require independently verified receiver evidence. Explicitly mark both
runtime authority and target binding unverified in the read-only candidate.
Use the existing audited schema, lifecycle and role boundaries; do not
invent the suggested column names, receipt table, blockchain, or a new lease
architecture. Independent Final ACK occurs via the existing authorized
receiver lifecycle after the real result, not a self-certified preparer
transaction. Every live permission and release remains separately gated.
