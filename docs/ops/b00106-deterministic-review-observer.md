# B001-06 deterministic evidence review (CST-DEV)
 
Uses the existing protected archive reader, exact reconciliation assessment, authenticated scoped observer, PostgreSQL read-only transaction, RLS and parent database fence. No AI inference, model provider, new account, new credential, or writer is needed for the comparison.

## Workflow
1. Independent code review of this exact candidate and required CI PASS.
2. The requested GitHub reviewer `bizportal` (repository write permission verified) reviews the policy and code. GitHub permission is not proof of independent VPS or database access. The reviewer should confirm a separately authorized examiner is ready, not simply copy an author-generated report.
3. Only through an already-authorized observer execution context, with the original bounded observer window and approved credentials in place, run the report-only `deterministic-review` mode of `scripts/dev/b00106-expired-initial-reconcile.mjs`. It is default OFF, requires the explicit DEV review gate and existing observer gates, rejects all six enabled execution flags and enabled administrative gates, and does not renew observer validity or stage credentials. No caller-selected target, injected database client, arbitrary SQL, or raw evidence output.
4. The examiner independently reproduces the factual comparison and checks the current source commit, immutable scope, archive/journal/ledger hashes, original V4 confirmation and report digest. A report is an unsigned comparison, not an attestation of examiner identity. Do not claim independent review solely from a report or GitHub approval. Restore the original observer validity and close sessions within the authorized window.
5. Keep the existing live gates intact. This tool is not the live V3 admission adapter and cannot authorize reconciliation. Separate policy and implementation review, independently authenticated evidence, exact Owner authorization and live transaction safeguards remain required.

## Verified tests and limitations
VPS isolated source test: 16/16 PASS (existing archival/admin regressions and new deterministic report/gate tests). The original live binding retains its exact factual comparison and authorized time-window checks. New read-only mode reuses the existing assessment without manufacturing approval data. It returns HOLD, independentExaminerAuthenticated=false, and no grants. The existing observer must still be independently available and authorized; actual new observer execution has not been performed. The report's checkout commit is informational, not a replacement for the reviewed source-provenance gate.

No observer renewal, credential or role modification, ledger changes, worker/ACK, B001-07 activation, merge, deployment, or PROD action is requested by this candidate.
