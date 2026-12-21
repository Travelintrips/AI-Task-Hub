# B001-06 active HOLD exclusion-history transition

## Problem

The active independent-HOLD release manifest was created before the separately approved fresh DELL administrative exclusion readback. Its legacyAuthoritySha256.replacement-exclusion.json value therefore pins the exact prior bytes, while the current root-owned file now contains the new read-only audit and independent readback. The prior bytes were preserved before the atomic replacement in a root-owned mode-0400 backup.

Without a narrowly scoped transition, the official forward-HOLD planner would reject the current active manifest before it could install a new forward manifest binding the current exclusion.

## One-time transition contract

The planner may tolerate the prior manifest's replacement-exclusion digest only when all of the following hold:

1. The exception is applied only while reading the already-running prior HOLD manifest. New target manifests remain strict and must match the complete current three-file authority map.
2. plan.json and exclusion.json remain byte-for-byte consistent with the historical operational checkpoint and are independently revalidated.
3. The prior and current authority maps are identical for plan.json and exclusion.json; only replacement-exclusion.json may differ.
4. The fixed root-only backup replacement-exclusion.json.backup.20261221T183354Z is a regular file owned by root, one link, mode 0400, under the existing protected root.
5. The backup SHA-256 must exactly match the prior active HOLD manifest's replacement-exclusion digest.
6. The current replacement-exclusion.json digest is independently recomputed and must match the new forward release manifest.
7. Backup identity and metadata are rechecked after the build before the official planner can return a cutover plan.

Any missing backup, changed bytes, writable mode, symlink, hardlink, changed parent authority, changed current exclusion, or changed file identity remains NO-GO.

## Authority boundaries

This transition is administrative continuity only. It grants no B001-06 reservation, claim, execution, recovery, result, Final ACK, or acceptance. It does not modify the parent job, archived job, operational PR #484 checkpoint, ledger, database schema, role grants, OTP, workers, dispatcher, B001-07, or PROD. The new forward-HOLD release manifest must still carry all grants as false and use the official Hostinger DEV planner.
