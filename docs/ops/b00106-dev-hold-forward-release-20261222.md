# CST-DEV B001-06 — forward HOLD release checkpoint (22 December 2026)

## Purpose

This document records the exact forward-only DEV release gate required before a separate one-time B001-06 consent PR can be created and accepted. It does not grant consent, admission, reservation, claim, execution, recovery, result, Final ACK, or Owner acceptance.

## Existing reviewed application and operational identities

- Existing B001-06 application release PR #509 and follow-up #510 are merged.
- Existing live CST-DEV image is ai-task-hub:dev-hold-6c7e13cce3a2, build SHA 6c7e13cce3a2b86c42eb9ec5ffcd8f1601aac980.
- PR #508 is merged into develop as 4557ee1cf2c198cba77654eeedaf83513e9e858d. Its UI-only scope preserves B001-06 HOLD, global workers OFF, and PROD unchanged. Exact-SHA DEV CI completed successfully: AI Task DEV 204/204 and Linux/PostgreSQL 17 22/22.
- PR #508 currently has no submitted GitHub review. Therefore it is not independently admissible to the existing HOLD release planner.
- The operational B001-06 checkpoint remains independently pinned to PR #484: candidate 48bc5c8ed817c1b44bf28226c0f99fedd574a093, merge e73a7fbf70b2665aec46e914910b1cb88390a26f. These are not the application SHA.

## Current administrative evidence

- Root-only replacement-exclusion.json was atomically updated after the fresh DELL Administrator read-only audit and independent observer readback.
- New exclusion SHA-256: 16199c5385c558e112dced5dc48a9dd04a0a099389bad78ce506f2879a4da1c8.
- Exact prior file bytes are preserved in the root-only backup.
- Parent remains BLOCKED; archived job remains FAILED; replacement job, replacement event, and refresh-consumption rows remain zero.
- No reservation, claim, recovery, result, or Final ACK has been created.

## Required forward release gate

1. Obtain an exact-head Owner APPROVED review for the forward release candidate PR.
2. Require successful CI on the exact candidate SHA and exact merge SHA.
3. Provision a new root-only independent-HOLD release manifest and overlay with the updated three-file legacy authority digest map. Keep all B001-06 execution, lifecycle, receiver, OTP, B001-07, dispatcher, safe-worker, production-worker, and PROD switches OFF.
4. Use only the official Hostinger DEV planner and deployment entrypoint. Verify exact deployed build SHA, readiness, worker flags, unchanged database/history, and unchanged PROD container identity.
5. Only after that deployment, create a distinct open/unmerged consent-only PR whose base is develop at the exact deployed application SHA. Its exact JSON statement must separately bind the unchanged PR #484 operational checkpoint, current replacement manifest/exclusion/history digests, the one-reservation/one-recovery scope, and a short UTC deadline.
6. The fresh canonical Owner approval on that consent PR is required before any bounded activation manifest is provisioned. That approval is not a merge approval and does not itself create a reservation or grant execution authority.

## Non-negotiable boundaries

- CST-DEV only.
- Parent and archive histories remain immutable.
- Worker global, dispatcher, DEV safe workers, and production workers remain OFF.
- No OTP reuse, no password reset, no database password rotation, no schema/role/network broadening.
- No direct container mutation, manual environment toggles, or bypass of the official planner.
- No PROD changes.
- No PASS or Final ACK claim without actual independently verified lifecycle evidence.
