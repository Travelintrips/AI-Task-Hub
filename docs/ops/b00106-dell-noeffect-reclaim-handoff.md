# B001-06 — DELL immutable original instruction custody and reclaimed native handoff

This change defines an explicitly opt-in, one-time Windows DELL file custody transition for the original B001-06 operation ID
978fd789-c82f-487a-8a6c-ba5039f0bf5c. It does not claim jobs, authenticate the Owner, issue an ACK, contact providers,
execute a native worker, or alter the original VPS journal.

## Required order before live use

1. The existing B001-06 expired normal lease must be reconciled and independently certified as having no native effects.
   Keep original JOB_CREATED and JOB_CLAIMED receipts and the VPS state.json intact.
2. A signed-in Super Admin and an independently authenticated custodian must provide their original-receipt-bound approvals
   through the already reviewed, default-disabled DEV-only reclaim route. A successful official producer reclaim returns a new fenced lease.
3. Root must stage a separate coordinator successor state and obtain a verified B00106_RECLAIMED_STATE_STAGED_ONLY receipt.
   The protected original coordinator journal and release plan remain unchanged.
4. Only an authenticated independently reconciled root handoff may stage four files in the existing fixed DELL operation directory:
   - initial-instruction.json: exact 6,420-byte original expired instruction, SHA-256 0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c
   - initial-reclaim-instruction.json: new official initial-phase handoff with active lease and fence
   - initial-reclaim-root-release.json: fresh root release binding original and new hashes, both fences, three approval receipt IDs, root custody receipt SHA, short expiry
   - initial-reclaim-root-custody.receipt.json: raw root custody receipt whose hash matches the root release
5. Check there are no other files in the operation directory (including native intent, capture, receipts or QA artifacts),
   no running worker, and sufficient new lease budget. Stop if any native execution evidence appears.
6. On DELL only, after verifying the actual script bytes and fresh release, run the exact command:
   AI_TASK_DEV_B00106_DELL_RECLAIM_HANDOFF_EXECUTE=true node scripts/dev/b00106-dell-reclaim-handoff.mjs stage-approved-once
   The CLI offers no configurable operation ID or file path.
7. After success, retain initial-instruction.expired-original.json, initial-reclaim-handoff.intent.json,
   initial-reclaim-root-release.json, initial-reclaim-root-custody.receipt.json and initial-reclaim-handoff.receipt.json.
   The new initial-instruction.json must exactly match the root-reviewed new instruction.
   The same pinned native worker may then run only under its own separate authenticated authorization and live lease.

## Failure behavior

The script refuses changed identity, SHA, root custody receipt, release expiry, source commit, fence or directory contents.
It writes an immutable once-intent before either rename. If it crashes between renames, do not automatically retry;
inspect intent, archived original, and staged bytes manually and preserve them all.

Unit tests are synthetic, not actual Owner consent or an issued worker lease. No PROD changes.
