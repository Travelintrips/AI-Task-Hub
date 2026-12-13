# B001-07: automatic next intent, source-only candidate

Scope: existing normal B001-06 functional acceptance, to exactly B001-07 in the canonical DEV batch. This does not add another recovery mechanism, authorize a claim, register a bridge, issue OTP, or execute a worker. All existing B001-06 evidence and receipt checks remain mandatory, including rejection of unsupported post-native evidence. The old live job is not accepted by this work.

## Gate and transaction
- Existing authenticated Owner route and complete independent result/ACK proof are required.
- The new branch is disabled unless both APP_ENV and NODE_ENV are development and AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED=true. No deployment configuration enables it.
- The persisted acceptance update must affect exactly one row. Read back the scoped registry and require the accepted predecessor's existing bridge/callback, completed verified ACK, contiguous PASS prefix with evidence, and next pending job exactly B001-07.
- Enqueue only using the existing outbox function, inside the same transaction as acceptance. An SQL error rolls back both. Replay of an already accepted result does not create another intent.
- Review the separate SQL candidate scripts/dev/b00107-sequential-outbox-review-candidate.sql against the actual DEV function before any activation. No schema/role changes are deployed by this PR.

## Local validation
Disposable HTTP/PG16 test runs in both OFF and ON modes. The ON fixture proves a synthetic write failure rolls back, exact verified acceptance yields one PENDING intent, repeat acceptance creates no duplicate, and no successor bridge or worker is created. Other existing source/DB regression tests cover sequential selection, tenant and callback binding, and outbox idempotency.

## Remaining live prerequisites
An actual B001-06 functional PASS through authorized existing mechanisms, independent review of this exact candidate, approval and verification of the SQL candidate in DEV, then an authorized staged runtime test. Existing normal B001-07 registration, dispatch and worker execution are separate steps and are not performed by the new intent hook. Do not claim autonomous worker execution or FINAL PASS from synthetic tests. PROD and PR #433 remain unchanged.
