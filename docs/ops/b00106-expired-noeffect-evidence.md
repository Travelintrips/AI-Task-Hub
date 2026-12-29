# B001-06 no-effect recovery eligibility

Read-only source-only verifier. The original lease expired and the initial native journal intent remains. Device and database observations must be fresh, independent, exact and consistent. No result or ACK may be inferred from the absence of a local artifact.

This verifier deliberately returns NO_EFFECT_OBSERVED_NO_RECLAIM_AUTHORIZATION even when all checks pass. It does not mutate DEV/PROD, claim, renew, run a worker, or change a journal.

Before an actual claim recovery, implement and independently review a default-disabled DEV endpoint with root-authorized no-effect evidence, atomic original claim fence comparison, exact prior receipt preservation, separate new lease event and durable coordinator transition. Existing B001-06 one-claim guard stays intact until that implementation has PostgreSQL end-to-end security tests.

The unit-test fixtures are synthetic, not live release evidence.
