# B001-06 replacement integration — source-only draft, NO GO

This is a continuation of #471, not a deployment or a new executor. The already
archived V4 successor and original parent must remain untouched. #469 stays HOLD.

Implemented in this slice:
* Existing issue/attempt OTP cryptography, Owner claim shape, one-shot attempt
  and five-minute ticket functions are reused with one fixed replacement action,
  distinct ticket prefix/domain, exact reviewed archive manifest, and fresh clock.
  There is no HTTP mount or live OTP endpoint.
* Existing three ledger tables, roles and TLS/transaction validation are reused
  through replacement-specific fixture adapters. These adapters refuse the
  hosted database name even if test flags are present.
* Existing fixture-only additive SQL and its new exact inverse preserve historic
  rows, indexes, grants and role membership. The inverse refuses if any
  replacement ledger row exists; it is not an instruction to delete history.
  The PG fixture tests apply -> inverse -> reapply and refusal after insertion.
* Local Node tests exercise real OTP crypto with synthetic delivery and ledger
  ports, exact three-row projection, cross-generation rejection, replay denial,
  and rejection of the ordinary postgres database even with fixture flags.
* Added a CI PostgreSQL fixture that commits replacement-only DDL in the
  disposable registry, uses real OTP HMAC and three existing TLS roles to
  issue/attempt/confirm, and independently reads the three persisted rows
  in one read-only snapshot. Archive projection, identity, review and delivery
  are synthetic. Historic ledger digest is checked unchanged.
* Added a source-only reservation binding and rollback-only atomic transaction
  candidate reusing the V4 parent fence, predecessor probe, archive SQL,
  collision probe, exact ledger rows and existing INSERT statement. It does
  not commit. CI tests rejection when the exact pinned archive is absent.
  The fixed scope, manifest, confirmation digest and replacement key are not
  substituted by the random V4 fixture child.

Still required in this same draft before READY FOR REVIEW:
* Verify the newly added real TLS ledger test in CI (local environment has no
  PostgreSQL/Docker).
* Positive atomic replacement reservation test with a valid isolated archived
  successor snapshot; current archive pins are real incident digests and cannot
  be replaced by a synthetic archive without a separately scoped fixture
  contract. The rollback-only candidate must not be treated as a live writer.
  Existing V4 producer/registry remain action/key-pinned.
* Reuse existing executor and independent root receiver with the replacement
  reservation hash, operation and callback; test the actual registry transition
  WAITING_FOR_ACK -> atomic CALLBACK_ACK + acceptance -> COMPLETED/PASS in the
  disposable database. Prove old records unchanged and replay/different identity
  rejected. Existing V4 end-to-end test is regression coverage only; not evidence
  of replacement end-to-end completion.
* Verify full CI and separately review an exact CST-DEV apply/rollback candidate
  before any future operational approval. Current SQL is fixture-only and rejects
  hosted application. Host authentication and observer renewal are not part of
  this source-only draft.

NO deployment, merge, active database change, observer renewal, role activation,
worker activation, or live ACK. B001-06 remains PENDING until real independent ACK.
