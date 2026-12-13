# B001-06 #413: recorded event13 vs 5-minute Owner OTP — LOCAL FIRST

Status: **SOURCE ONLY / RUNTIME DEFAULT OFF**. The implementation is only a candidate for technical review. No CST-DEV DDL, runtime route, SMTP, signer, event13, Owner approval, claim, worker, ACK, or PROD mutation.

## Separate clocks and authorities

- Custodian Ed25519 proof remains unchanged and time-limited to its ORIGINAL signed window (up to 90 seconds in the existing signer-source preparer). Never renew or re-sign the original proof merely because Owner needs more time.
- A later OTP issuance may rely on the genuine **database-assigned** event13 `received_at` from an independent direct-TLS, RLS, read-only, repeatable-read 13-event snapshot. `inspectB00106V2RecordedCustodianForOwnerOtp` replays the existing pinned Ed25519 verifier with `now=received_at`. The DB-clock issue observation must be at or after receipt, and no more than 300 seconds later.
- The Owner OTP v2 ticket has a separate HMAC domain/prefix (`b00106-otp-v2`), exact job/action, Google session identity, source commit, trust-root digest, custodian receipt ID/SHA-256, original nonce and ticket ID. Its lifetime must be **at most 300 seconds after OTP issue**, not a grant to reuse an expired signer.
- Confirmation can be up to 600 seconds after original event13 only because issuance can occur up to 300 seconds after event13, followed by at most 300 seconds to enter the code. Confirmation checks issue within 300 seconds of receipt, time now strictly before ticket expiry, and matching recorded signed receipt identity. No historic review or consent is reset or reused.
- The new exact-action ledger source candidate and issuer port cap OTP issuance at 300 seconds. PostgreSQL's `BEFORE INSERT` expiry trigger uses database time to reject late consumption; a unique constraint rejects replay and concurrent duplicate consumption.

## Local proof

- Source contract: `node --test artifacts/api-server/src/lib/b00106-postnative-v2-contract.test.mjs artifacts/api-server/src/lib/b00106-v2-action-ledger-port.test.mjs scripts/dev/b00106-v2-action-ledger-contract.test.mjs`.
- Disposable PostgreSQL 17: `powershell -NoProfile -File scripts/dev/b00106-v2-action-ledger-pg17-local-qa.ps1`. Tests default-OFF DDL, FORCE RLS, insert-only least privilege, 299-second accepted / 301-second rejected, single consumption, replay/wrong scope refusal, and expired consumption; the temporary cluster is removed.
- Existing V1 OTP remains a strict 90-second source-only path. Recorded V2 is deliberately test-only (`NODE_TEST_CONTEXT=child-v8`, `NODE_ENV=test`, `APP_ENV=development`) and not mounted to the active DEV HTTP router.
- OpenClaw source-review evidence or local CI success is **advisory** and is NOT authentication of a Windows custodian's private-key possession, Owner Google session, or an independently authenticated PostgreSQL transport.

## Required before any DEV cutover

1. Independently authenticate the custodian signer identity and the fresh, immutable event13 PostgreSQL commit. Re-read all 13 rows through an authenticated, isolated least-privilege reader; never treat browser-provided timestamps or rows as DB proof.
2. Review the PostgreSQL `SECURITY DEFINER` trigger, database role custody, current binding between reader + issuer, and exact-commit CI. The proposed new action tables are not yet present on CST-DEV.
3. Only after separate authorization should the exact-action migration be reviewed/applied to CST-DEV, the runtime V2 recorded option be considered for activation, and genuine Google session + email OTP evidence be checked from the existing app. A source-only ticket or accepted callback is **not** Owner approval.
4. Event14/lease/worker/result/ACK require their **own** existing authorization and independent readback. PROD remains untouched.

Release decision: **NO_GO** for live event13/event14, migration, Owner OTP runtime, claim, worker, ACK, and PROD.

## 13 December — exhausted event13 reconciliation (SOP v1.1.0)

CST-DEV readback after observer credential renewal verifies exactly 13 events,
three old claims, no result/ACK, and the original event13 Ed25519 signature
at its recorded database receipt time. The OTP V2 issue and consumption
ledgers were empty. The original receipt window is exhausted; the old nonce
and event are never reused. The recorded-signature check does not extend any
expiry. `inspectB00106ExpiredV2RecoveryCheckpoint` verifies the historical
signature and current expired-lease/no-result state and exports only an
explicit source-only checkpoint with a snapshot digest. It neither authenticates
its caller nor reserves a generation, records consent, or grants execution.

Use the existing authenticated read-only observer to collect a current snapshot.
Record the checkpoint separately from historical authority. Do not trigger OTP
from this status. The next implementation must be a separately reviewed recovery
generation with a distinct action, fresh current-state proof, current reviewed
candidate SHA, and one purpose-bound Owner confirmation. Prefer existing
identity, ledger and dispatch components; do not extend the expired V2 window,
repeat event13, overwrite historical receipts, or add an automatic paid AI reviewer.
Before any activation, verify all required downstream claim/worker/result/ACK
paths recognize the authorized generation. Sensitive source changes require
exact-SHA CI and distinct human GitHub review under Core SOP v1.1.0
(`da56059a0da39d2a2fb62cef4ee5012a4049cbea`). This checkpoint does not change
any existing endpoint, RLS policy, deployment, signer or claim authority.

### Separate recovery-action ticket candidate

The existing V2 OTP crypto now has a distinct test-only
`APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1` issue/confirm path.
It uses the expired-event checkpoint for historical reconciliation, not as
fresh custody or consent. A fresh random nonce and separate HMAC domains
bind the exact historical receipt, observed snapshot digest, candidate SHA,
review-evidence digest, existing Owner session and five-minute ticket.
The issue port must reserve once before mail. The confirm port must consume
the attempt before comparing OTP; wrong OTP burns that attempt. A changed
snapshot, review, session, ticket or expired window denies confirmation.

The review claims and database/Owner ports in these isolated tests are
synthetic. No real GitHub review authentication, persisted reservation,
SMTP delivery or live Owner confirmation is asserted. The old V2 paths,
signed event13, old ledger constraints and runtime flags are unchanged.
Do not mount this candidate until the distinct action persistence,
authenticated current-state and exact-SHA review readback, existing Google
Owner middleware, independent consent readback, and authorized downstream
recovery generation are bound and reviewed. The new action is not currently
accepted by the existing production-shaped V2 action ledger. Do not weaken
the legacy action check to make this pass. All outputs remain NO_GO for
claim, execution and ACK. No paid AI reviewer is required by this candidate.

### Recovery-action ledger fixture and port

The existing exact-action database adapter now has fixed, distinct recovery
issue/attempt exports. They are test-only and reject legacy action aliases.
The disposable-only SQL defines two new append-only tables without modifying
the historic V2 ledger. The composite foreign key and freshness trigger bind
every attempt to the reserved snapshot, candidate, historical receipt, review
digest, ticket and fresh nonce. Both tables use FORCE RLS with the existing
issuer/reader role names (synthetic fixture principals). No new live role or
credential is introduced. An attempt row, including an invalid-code attempt,
is NOT proof of successful OTP or Owner authorization.

Local verification:
`python3 -B scripts/dev/b00106-recovery-action-ledger-pg17.py DISPOSABLE_PG17_RECOVERY_LEDGER_ONLY`
runs actual PostgreSQL 17 in a temporary Docker container with no network or
published port. It tests default-off DDL, exact scope, one issue and one
attempt, expiry, six distinct binding mismatches, read-only/insert-only access,
and independent readback. The JavaScript adapter is tested with mock ports;
this does not prove a live TLS connector, authenticated reviewer, HTTP route,
SMTP delivery, successful consent persistence or execution generation.
The fixture SQL deliberately rejects the hosted database name. Do not apply
it to CST-DEV/PROD. A separately reviewed live migration and runtime binding
remain necessary.

### Recovery HTTP composition and confirmation persistence fixture

The unmounted, test-only HTTP handler now composes fresh Owner verification,
session-bound CSRF, explicit recovery action, rate limiting, server-supplied
review and DB snapshot, issue/attempt inserts, independent exact readback, and
mail. The issue insert is read back before mail. The attempt is consumed and
read back before OTP comparison. Only a correct-code branch reaches a distinct
consent writer; a third append-only fixture table binds confirmation to the
exact prior attempt and its expiry. The issuer cannot write the confirmation,
and the consent writer cannot issue or consume OTP. Confirmation readback
remains source-only and grants no actual Owner approval, lease or execution.

The HTTP regression uses synthetic Owner, review, SMTP and DB clients; it
exercises the real composition and port code but does not claim actual browser,
TLS, hosted DB or email evidence. The actual network-none PostgreSQL 17 fixture
now verifies the three tables, role separation, exact foreign keys, duplicate
rejection and readback (41/41). Source regression under NODE_ENV=test and
APP_ENV=development is 98/98. The prior CI failure was a test-environment
assumption in the default-off regression, now explicitly testing non-test mode.
No live SQL, routes, credentials, runtime flags, or historical data changed.
Still required: authenticated live GitHub/DB snapshot ports, reviewed hosted
migration, DEV-only runtime and UI binding, actual Owner consent verification,
and authorized recovery execution/ACK. No additional paid AI review.

### Reviewed CST-DEV migration candidate (separate from fixture-only SQL)

The new CST-DEV review candidate is `scripts/dev/b00106-recovery-action-ledger-cstdev-review-candidate.sql`. It is not part of automated deployment. Before applying, obtain exact-head human review, passing CI and explicit approval for the database operation. Select the exact external DEV project independently; the SQL GUC is not a project-identity proof. The transaction requires postgres role/database, PostgreSQL 17, the three known migration-lineage markers, both pre-existing V2 ledger tables, the three existing scoped roles with their observed connection limits, and absence of partial recovery objects. No historic rows or roles are changed. Default API grants on the new objects are revoked and three FORCE RLS tables and six policies are checked before commit. The consent-writer limit is 2, as independently observed in DEV; issuer and reader limits remain 1.

The network-none PG17 test applies the exact hosted candidate to a synthetic postgres database, with synthetic lineage, API roles and intentionally broad default grants. It tests refused missing gate/wrong project/lineage/reapply, unchanged historic sentinels, API privilege denial, exact binding, separate issuer/confirmation writer, independent readback and expiry. 55/55 local checks passed. CI-equivalent source suite 98/98 passed. No live migration or new credential was used. Runtime OTP remains unmounted and disabled. The existing one-shot protocol still requires a reviewed recovery strategy if an issue is consumed but mail or confirmation fails; do not delete rows or retry by weakening constraints.
