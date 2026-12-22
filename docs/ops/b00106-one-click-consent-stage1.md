# B001-06 one-click consent V2 — source-only staged design

Master #483 JOB-05. SOP CST Global Development SOP v1.1.0 (Core AI Foundation develop; known SOP blob 49f35f9f6e5efc1dd7de6c808620155b325d828b from existing reviewed record), Hub base `bff145b8e72ac3fcb818149ce6fa92f76e11e1eb`. Sensitive authentication/authorization: human distinct exact-HEAD review required. `docs/ai-kernel-v2.md` absent; no architecture deviation assumed. This draft does not merge/deploy #529 or replace an existing live consent. Scope CST-DEV only, no changes to workers or PROD.

## Stage 1 — dedicated consent review

A dedicated open, unmerged consent-only PR targets exact `develop` and adds exactly one canonical JSON artifact `docs/ops/b00106-replacement-click-consent-v2.json`. Its visible title and body explicitly explain one B001-06 approval. The Owner inspects the single file and clicks Approve; no JSON copy/paste. A read-only GitHub App verifier checks exact canonical bytes, complete added-file diff and Git blob SHA at exact HEAD using existing pull-request read permission (no new contents permission), one added file, Owner account and distinct author, latest review state, objections, PR status, deadline, predecessor ancestry and every scope digest. Statement deadline is no more than four hours from check and no more than four hours from Owner review. V1 review behavior is unchanged. No blank approval on an ordinary code PR or V1 statement can enter V2. The new reader is deliberately source-only and unbound; default OFF, no trust token or runtime grant created. Existing planner/ledger reject V2.

## Stage 2 — blocked until reviewed integration+ledger migration

- Introduce explicit durable V2 protocol domain in the existing consumption ledger via separate exact CST-DEV-only migration after backup and isolated PostgreSQL 17 tests. Preserve V1 constraints and old rows, enforce four-hour V2 maximum in SQL and all readbacks; do not grant additional roles or permit replay. Exact empty-ledger/replacement-absent precondition; rollback before consumption only. No SQL is executed by this draft.
- Version the planner's input, runtime statement hydration, persisted reservation inspector and root checkpoint/reader with exact domain checks. Existing independent observer credentials remain independently bounded; four-hour consent does not widen observer, worker, or execution-lease permissions.
- Fix current checkpoint V1 reconstruction defect (undefined same() and omitted refreshDeployedSha/refreshConsentBaseSha) with targeted regression and compare to trusted runtime pins. 
- After exact CI, human review, safe forward HOLD staging and fresh custody, use the one-time atomic ledger and independent reader. Do not run a parallel ordinary HOLD deployment that invalidates the consent base. The existing original scopes, database fence, OTP history, result, receiver and Final ACK remain required. No prior PASS test manually replayed, no job PASS claimed.

This is not an operational approval PR. Do not apply any schema or runtime change from the draft. JOB-05 remains pending until actual authorized lifecycle, independent ACK and original-scope checks.
