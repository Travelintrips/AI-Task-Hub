# B001-06 one-click consent V2 — source-only staged design

Master #483 JOB-05. SOP CST Global Development SOP v1.1.0 (Core AI Foundation develop; known SOP blob 49f35f9f6e5efc1dd7de6c808620155b325d828b from existing reviewed record), Hub base `bff145b8e72ac3fcb818149ce6fa92f76e11e1eb`. Sensitive authentication/authorization: human distinct exact-HEAD review required. `docs/ai-kernel-v2.md` absent; no architecture deviation assumed. This draft does not merge/deploy #529 or replace an existing live consent. Scope CST-DEV only, no changes to workers or PROD.

## Stage 1 — dedicated consent review

A dedicated open, unmerged consent-only PR targets exact `develop` and adds exactly one canonical JSON artifact `docs/ops/b00106-replacement-click-consent-v2.json`. Its visible title and body explicitly explain one B001-06 approval. The Owner inspects the single file and clicks Approve; no JSON copy/paste. A read-only GitHub App verifier checks exact canonical bytes, complete added-file diff and Git blob SHA at exact HEAD using existing pull-request read permission (no new contents permission), one added file, Owner account and distinct author, latest review state, objections, PR status, deadline, predecessor ancestry and every scope digest. Statement deadline is no more than four hours from check and no more than four hours from Owner review. V1 review behavior is unchanged. No blank approval on an ordinary code PR or V1 statement can enter V2. The new reader is deliberately source-only and unbound; default OFF, no trust token or runtime grant created. Existing planner/ledger reject V2.

## Stage 2 — blocked until reviewed integration+ledger migration

- Introduce explicit durable V2 protocol domain in the existing consumption ledger via separate exact CST-DEV-only migration after backup and isolated PostgreSQL 17 tests. Preserve V1 constraints and old rows, enforce four-hour V2 maximum in SQL and all readbacks; do not grant additional roles or permit replay. Exact empty-ledger/replacement-absent precondition; rollback before consumption only. No SQL is executed by this draft.
- Version the planner's input, runtime statement hydration, persisted reservation inspector and root checkpoint/reader with exact domain checks. Existing independent observer credentials remain independently bounded; four-hour consent does not widen observer, worker, or execution-lease permissions.
- The current checkpoint V1 reconstruction defect (undefined same() and omitted refreshDeployedSha/refreshConsentBaseSha) is corrected in this staged candidate, with exact event reconstruction, additional trusted manifest merge SHA and independently pinned runtime SHA/PR/head/deadline validation on the authenticated socket paths. Focused synthetic checkpoint regression is included; local syntax check only for this test pending repository CI.
- After exact CI, human review, safe forward HOLD staging and fresh custody, use the one-time atomic ledger and independent reader. Do not run a parallel ordinary HOLD deployment that invalidates the consent base. The existing original scopes, database fence, OTP history, result, receiver and Final ACK remain required. No prior PASS test manually replayed, no job PASS claimed.

This is not an operational approval PR. Do not apply any schema or runtime change from the draft. JOB-05 remains pending until actual authorized lifecycle, independent ACK and original-scope checks.

### Versioned migration proposal (not executable DDL)

A separate reviewed migration must guard CST-DEV PostgreSQL 17, backup plus independent zero-consumption and absent replacement preflight, exact current schema, and lock the scoped ledger during transition. Add an explicit persisted proof_domain with V1 default; preserve exact V1 old window and immutable history, permit V2 only under domain-specific maximum four-hour review-to-deadline/consumption policy. Replace only the relevant named/verified CHECK and deferred trigger comparison so event.refreshProofDomain must equal the ledger row, retaining every RLS, FK, uniqueness, immutable-row and no-extra-grants rule. The independent root/approval readback must verify this persisted domain and enforce the matching policy. Rollback before any V2 consumption only, never mutate historical receipt. Use isolated PG17 to prove V1 unchanged, V2 expiry, atomic unpaired-event rejection, both directions of domain mismatch, duplicate rejection, and rollback denial after consumption. Retain observer and lease validity constraints; four-hour consent is not four-hour credentials or worker grants. This draft contains no migration or executable runtime binding yet.
## Stage 2 source candidate — runtime integration (no operational authorization)

PR #530 includes the V2 apply/rollback scripts and isolated PG17 fixture, explicit
V2 selector `B00106_REPLACEMENT_CLICK_REVIEW_ENABLED=true` bound to the exact
consent manifest and official planner, authenticated dispatch on the reservation
boundary, explicit V2 ledger INSERT and independent readback, and checkpoint
domain/time/runtime pin checks. V1 remains default; no active flag is changed.
Legacy V1 readback can recognize the old pre-migration schema, but V2 requires
the persisted domain and cannot fall back. V2 observer readback checks the
existing role's actual validity at read time; no role, credential, lease or
execution grant is extended by the consent deadline. The disable-only V2
manifest requires all nine exact flags (the original eight plus the click
selector) to transition OFF with a separate reviewed release.
The new CI step exercises the new domain, one-click review, checkpoint and
versioned PG17 fixture. Operational sequencing remains: exact HEAD CI and
distinct Owner code review, verified backup/schema and reviewed DEV-only
migration, fresh custody, one **separate unmerged** consent PR with canonical
JSON at its exact HEAD, independently verified approval, gated reservation,
recovery and final ACK. No active migration or release is performed by code.

### Observed historical trigger compatibility

Read-only CST-DEV preflight identified the exact installed legacy function body
MD5 `b6534ec892b03d35dff36b93e520b26f`, before the six SHA pin checks.
The migration permits only this exact historical fingerprint or the reviewed
strengthened V1 fingerprint; unknown or absent functions fail closed. The V2
apply installs the reviewed strengthened domain-bound trigger. Rollback before
consumption restores the V1 window and retains the stronger SHA checks rather
than reinstating the historical missing checks. The disposable legacy fixture
reconstructs the exact observed body and verifies both directions. Database
identity, empty ledger, history, RLS, locks and review gates remain unchanged.

### Operational follow-up: refresh-only port composition

The reviewed #533 release deployed with all legacy OTP issue, HTTP binding and confirmed-consent stage switches OFF. The #534 V2 Owner approval was authenticated, but the first reservation request returned HTTP 409 before opening the writer: `createB00106OwnerRuntimePorts()` returned no ports because legacy OTP was disabled. An independent root checkpoint established replacement absence and the authenticated existing approval reader reported zero consumption rows. #534 was closed unmerged, with no consumption. Do not enable legacy OTP, retry the rejected journal intent or delete/overwrite that journal. The dedicated refresh-only port surface requires exact reviewed image/runtime gating and the existing scoped DEV TLS approval reader; it cannot expose OTP issue, mail, rate, or legacy consent writer methods. No database schema or role change is needed for this correction. Four focused synthetic cases and a network-none actual image composition check with synthetic values verify that legacy OFF exposes only the six expected ports, whereas legacy ON or PROD exposes none. No writer or native worker was invoked by these checks. The next reviewed release must be disable-only (nine flags OFF) and retain the immutable #534 evidence. A separate forward release, fresh consent and explicitly reviewed resolution of the failed coordinator intent are required before any new reservation. Do not reset or blindly retry the journal.

### Exact rejected-intent disposition and V2 receiver continuation (2026-12-22)

The only failed coordinator state has hash `1cc74ee9fbaeff8fb419bdbd143c86b39684b436e42f9f21cd52701322380565` and solely a rejected reservation intent (HTTP 409). The new `scripts/dev/b00106-rejected-intent-disposition.py` is incident-bound, fails closed unless its own source is separately merged/reviewed, the #535 V2 disable-only release is actually running with nine and all other action flags OFF, old #534 is authenticated closed/unmerged, historical evidence hashes match, the existing scoped reader shows zero consumption, and the fresh independent root socket confirms absent replacement. It takes the existing coordinator lock, writes a root-only disposition receipt and renames the original bytes to a new hash-addressed immutable archive. No deletion, reset, retry, database write, lease, worker, dispatcher or recovery call. An interrupted/ambiguous disposition fails closed. Use the exact reviewed forward merge only, before creating fresh custody/consent. Never run the old consent again.

The V2 root receiver adapter `scripts/dev/b00106-v2-receiver-cli.mjs` addresses the old operational candidate CLI's V1-only archive reader. The original producer and DELL worker remain pinned to the original candidate. The receiver runs only from the exact running reviewed forward merge, reads the actual V2 app checkpoint with its existing authenticated root observation and checks consumed consent, scope and current independent ledger. It uses the existing distinct receiver token and immutable completion journal; the server still independently verifies receiver evidence and performs ACK/acceptance atomically. A completed state permits only final readback; an uncertain POST is never retried. This source change grants no authority and does not perform any operational action at merge. Five new targeted synthetic cases passed; no live execution. The next merge is reserved for a separately approved activation, not ordinary HOLD UI deployment.

### R7 retirement and forward R8 release boundary (2026-12-22)

R7 consent PR #537 was closed unmerged after independent preflight measured
7,027 ms since the blocked-reservation checkpoint, exceeding the unchanged
5,000 ms limit. The reservation was **not invoked**; authenticated approval
reader count remained zero and the replacement remained absent. The temporary
DELL `gpt02-dev` model was restored to the original configuration hash. PR
#538 (`0a770601aef1487760f24f2681213e407fd484f0`) implements refreshed independent
root observations at write boundaries, with immutable pin matching and no
extension to the freshness window. Its final source checks include the new
isolated PG17 lock/observer/rollback regression. No schema change is involved.

This documentation-only forward release candidate exists because the reviewed
planner disallows reactivation at the same disable-only merge SHA. It does
not authorize any operational change. Merge it only after #538 exact-merge CI
and independently verified nine-switch disable-only DEV deployment. Before
any activation, verify this candidate's distinct human exact-HEAD review,
official CI at HEAD and merged SHA, current custody and independent absence /
zero consumption, a fresh unmerged V2 consent PR whose exact base is this
forward merge and whose deployed SHA is the verified #538 HOLD, and a valid
four-hour deadline. Retain global worker/dispatcher OFF, fixed original
producer scope, immutable histories, no retry after uncertain write, and no
PROD changes. Do not treat this source review as Owner recovery consent.
The runtime proof, independent result and Final ACK remain required; no
JOB-05 pass is inferred from this candidate.

### R8 reservation transport uncertainty: disable-only HOLD (2026-12-22)

SOP 1.1.0, Core AI Foundation source `5d6ed39a4e7fc531c74f12d6d36b56dbc82b5453`.
R8 consent PR #540, exact HEAD `53d3d1d3ef846d6ca4b2a7673e7f16ceb76b04d0`,
was approved and both official CI jobs passed. DEV forward merge
`dacd10dc0d78c9cfbfa7bc99c1acabe60f4125e7` deployed; scoped nine flags ON,
worker/dispatcher OFF, health and database readiness HTTP 200; PROD unchanged.
Read-only runtime preflight passed before the producer request. The initial
local CLI invocation failed before any intent because its checkpoint-service
process gate was OFF; the read-only journal inspection confirmed no steps.
The subsequent authorized invocation durably recorded exactly one reserve
intent, then reported `B00106_SUCCESSOR_COORDINATOR_TRANSPORT_UNCERTAIN_RECONCILE`.
The protected journal SHA-256 is
`ca9f38ce969044820ef057fbafed28fe5c80df2f4d8157d6bfe449bbccd1ea1c`.
There is no completed reservation receipt or claim intent. Independent TLS
approval reader returned consumption count zero; root read-only blocked
reservation checkpoint returned authenticated replacement absence with all
claim/execution/ACK grants false. This is an observed no-effect checkpoint,
not proof that a timed-out HTTP handler can never complete later. No retry.
PR #540 was closed unmerged. The DELL agent configuration has been restored
byte-for-byte to its original hash. No model invocation was made.

This documentation-only candidate permits **only a forward disable-only HOLD**
under the existing official planner after distinct human exact-HEAD review,
official candidate and merge CI, and verified DEV scope. Nine action switches
must be OFF, global workers and dispatcher OFF, and PROD unchanged. Do not
reuse #540 or rewrite the original journal. After container replacement,
repeat only the necessary independent absence/zero-consumption reconciliation
and preserve the exact unresolved intent with an independently reviewed,
incident-specific append-only disposition before any future reservation.
Do not infer that transport timeout is proven to be caused by database latency:
inspect the bounded request and independent checkpoint/transaction timing in
an isolated regression before a fresh recovery consent is requested. No
recovery, claim, execution, ACK, migration or database change is authorized
by this source review; JOB-05 remains incomplete. Retain all previous PASS
evidence, without rerunning previously passing tests except mandatory CI
on the new release SHA.

### R8 forward transport correction and uncertain-intent disposition

Source-only review, not a recovery consent. The actual pinned producer's
45-second wait is shorter than the aggregate possible time of five
independent 10-second checkpoint calls, before GitHub and SQL latency. A
synthetic five-checkpoint route (9.2 seconds each) reproduced timeout at
45,005 ms and completion at 46,029 ms with one simulated write. This is a
reproduction of the budget defect, not a finding of the unique actual R8
cause. No real database, network request or OpenClaw model was involved.

The new forward initial adapter uses the existing coordinator and its
immutable one-shot intent, checks byte identity of the pinned producer and
three DELL source files against the original operational candidate, binds
the exact current reviewed forward release and independently observed
absence, and allows one **120-second maximum reserve HTTP wait**. It does
not extend the five-second freshness policy, the four-hour consent window,
transaction/SQL timeouts, any lease, or preflight/claim transport budgets.
Other operations remain on the original pinned producer. An uncertain or
rejected outcome is never retried; the adapter rejects an existing intent.
The runtime still independently verifies the exact open V2 Owner review,
checks the current checkpoint and writes the single ledger consumption
atomically. No credential, database schema or PROD change.

The incident-specific R8 disposition script may only run after #541's
exact merged-CI disable-only deployment is independently verified,
a separate exact-HEAD human review and merged CI for this source, #540
closed unmerged, the old writer image no longer running, exact protected
journal and prior #534 archive bytes, fresh independent absence and two
zero-consumption readbacks while retaining the durable lock. Archive the
old bytes and receipt; do not erase or replay them. Only then may current
custody and a fresh V2 consent be considered. No JOB-05 pass or Final ACK
is implied by this review.

### R9 rejected reservation: disable-only HOLD (2026-12-22)

SOP_READ: ChatGPT; 2026-12-22T09:30Z; JOB-05 / B001-06;
Travelintrips/AI-Task-Hub CST-DEV; global SOP 1.2.0, Core AI Foundation
`19eba0f8fcfa042a14c1106becb1fcc557b1151a`; AGENTS.md and this runbook at
base `25fa9dec273106352420869ae8e9eb3401d15902` read. Referenced
`docs/ai-kernel-v2.md` is absent at this base; retain existing stricter
reviewed runtime authority, no expansion or speculative runtime change.
R9 consent PR #543 (HEAD `d729a9735aa7de779e4b79ff78ff6c133039c814`)
was human-approved and both official CI jobs passed. DEV forward merge
`25fa9dec273106352420869ae8e9eb3401d15902` deployed with nine scoped flags
ON; health and database readiness HTTP 200, global worker/dispatcher OFF,
PROD unchanged. Read-only runtime preflight PASS. DELL connectivity restored,
exact model config set; observer role covered the required lease.
Exactly one durable reserve intent returned `B00106_SUCCESSOR_COORDINATOR_HTTP_409`
via the reviewed 120-second reservation transport, not the R8 timeout.
Journal SHA-256 `bca39ff77607ccdfef1cb8ff6da886602014bfdf92f12521965ac4110989d450`.
There is no reservation result, claim intent or native model invocation.
Root checkpoint at 2026-12-22T09:27:35.717Z verified replacement absence,
claim/execution/ACK false. Independent dedicated TLS approval reader returned
consumption count 0. DELL original model/config SHA-256 restored exactly.
PR #543 closed unmerged; do not retry, reuse consent or rewrite the journal.
HTTP 409 establishes a rejected response, not the precise server guard reason.

This documentation-only candidate authorizes only the forward disable-only
HOLD through the existing reviewed planner, after distinct human exact-HEAD
review and official candidate and merge CI. Verify nine action switches OFF,
global worker/dispatcher OFF, DEV health/readiness, unchanged PROD and old
writer stopped. Reconcile independent replacement absence and ledger zero
and preserve the exact intent via separately reviewed incident-specific
append-only disposition. Diagnose the exact server denial locally and add
focused positive/negative regression evidence before fresh consent. No claim,
execution, ACK, migration, database change, broader dispatch or PROD change
is authorized by this source review. Preserve all prior applicable PASS
results; only mandatory exact-SHA CI and necessary new live readback.

### R9 LOCAL FIRST review freshness correction (not recovery consent)

The actual R9 HTTP 409 label was generic; the specific denied server guard
was not retained. Source audit identified a reproducible defect: the technical
GitHub review admission expires after 30 seconds, while the composed reserve
operation can exceed 45 seconds. The same stale review was used during both
locked checkpoints and the independent reservation readback. Do not infer
that this is conclusively the historical denial without a captured guard.

The correction re-fetches the exact same independent human review, SHA and
CI evidence before refreshing fixed-socket absence and before post-write or
uncertainty readback. It rejects changed, dismissed, fabricated or unavailable
review, and does not extend the existing 30-second review, five-second DB
freshness, four-hour Owner window, scope, or 120-second reserve budget.
The forward V2 adapter retains only allowlisted static reserve-denial labels;
no raw body, secret, new transport or second write. Pinned worker/coordinator
source unchanged. No schema or database change.

Local focused evidence: 3 review tests (including virtual 46-second
one-write/readback), 3 impacted adapter tests (static label, no retry, exact
reserve budget / sync action rejection), 3 disposition tests, syntax and
`git diff --check` PASS. These are synthetic tests, not live reservation.
Incident-specific R9 disposition is root-only after #544 disable-only actual
readback, separately reviewed exact forward merge, retired #543 and independent
zero-consumption/absence checks. Existing two prior journal archives are pinned.
No replay or new consent until all gates; no JOB-05 completion inferred.

### R10 rejected reservation: forward disable-only HOLD (2026-12-22)

SOP_READ: ChatGPT; 2026-12-22T10:20Z; JOB-05 / B001-06; CST-DEV.
Retain global SOP 1.2.0 at Core AI Foundation
`19eba0f8fcfa042a14c1106becb1fcc557b1151a`, AGENTS.md and reviewed
runbook at base `9b99744faa953b08c898b59bde066b62205ff63a` (referenced
docs/ai-kernel-v2.md absent). PR #546 consent-only HEAD
`d64eb17089d0bea3b55efd774bacb9a7f266e110` human-reviewed and both CI
jobs PASS. Independently authenticated current custody; deployment and
read-only preflight PASS. Nine scoped switches activated, global worker
and dispatcher OFF, PROD image and start unchanged, readiness 200.

One reserve intent at 2026-12-22T10:17:16.786Z returned
`B00106_SUCCESSOR_COORDINATOR_HTTP_409`, without a diagnostic suffix.
Journal SHA-256 `2962c725115c90ea65c749505c2df91acff0656df32f49396da35e62d88de828`.
No claim intent or native invocation. Dedicated TLS approval reader
count 0 and read-only checkpoint at 10:18:59.190Z confirm replacement
absent; claim, execution and ACK false. DELL exact original model
configuration restored. PR #546 closed unmerged; do not retry/reuse.
The exact server rejection is not proven by this generic response.

This documentation-only forward release permits only disable-only HOLD
through the existing planner after distinct exact-HEAD human review and
official CI for candidate and merge. Verify nine flags OFF, global
worker/dispatcher OFF, health/readiness and unchanged PROD. Preserve
journal and historical evidence. Before any fresh consent, require
focused local integration of the actual HTTP response path, non-mutating
diagnostic proof and reviewed no-effect disposition; do not repeat
previous PASS tests except mandatory exact-SHA CI. No claim, execution,
ACK, database modification, migration or PROD change authorized here.

### R10 PostgreSQL binding diagnosis and atomic V2 pair (2026-12-22)

Independent CST-DEV PostgreSQL log readback at 10:17:56.868Z reports
`B00106 refresh: reservation binding mismatch`. At 10:17:57.100Z
PostgreSQL reports no transaction in progress. Independent read-only
catalog observation: event received_at default now(); ledger consumed_at
default clock_timestamp(); installed reviewed V2 trigger fingerprint
84e7aaf2e3115020321b04ac27f4fc14. Historical immutable OTP SELECT returns
one exact digest-matching row. The trigger demands a maximum five-second
event/consumption distance. The disposable legacy fixture used
clock_timestamp() for the event and immediate inserts, unlike actual DEV.
With the actual now() default and a six-second pre-insert delay, the same
trigger exception reproduces and all three rows roll back. The exact
historical failing subexpression cannot be recovered from the generic
exception; the reproducible timestamp defect suffices to reject the old path.

V2 now validates authenticated review, fresh checkpoint, immutable OTP
history, writer identity and all original locks before a single SQL CTE
that inserts the fixed BLOCKED job, event with explicit clock_timestamp(),
and consumption with its existing wall-time default. The same statement
returns the paired receipt only. Trigger, five-second limit, four-hour
consent, immutable historical evidence and role/RLS constraints are
unchanged. No schema migration or default change. Old V1 path retained;
legacy append must reject V2. Never retry uncertain outcomes; independently
verify reservation and ledger before claim. Local socket-only PG17
fixture with actual now() default reproduces denial; new pair after
six-second delay passes; mismatch/expiry roll back all rows, duplicate
produces no new rows. Fixture uses actual runtime SQL and parameter
builder, not a reimplemented insert. No active database writes in QA.

R10 journal remains immutable until reviewed exact merge and verified
PR #547 disable-only runtime; the incident-specific disposition checks
closed consent, exact journal, all three historical archives, root
absence and dedicated TLS zero consumption before one-time archive.
This code review is not consent for a new reservation. PROD unchanged; global
workers/dispatcher remain OFF. No JOB-05 or Final ACK claim.

### R11 committed reservation with post-commit HTTP 503

Consent-only PR #549 exact HEAD ef05f8ad97ce44c5ba7362e3304a5413d4d02b01,
authenticated Owner review and both required CI jobs PASS. Exact release
a3195ca885d0408ff6f5fa3597463c710c4828ab deployed with nine narrow switches
ON, global workers/dispatcher OFF, readiness 200, PROD unchanged.
One reservation intent at 10:58:23.266Z returned HTTP 503. The independent
blocked-reservation and state sockets returned HTTP 200, replacement BLOCKED,
receipt 7699bebd-b27e-4a11-96bd-37bc9094021f and reservation digest
7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63.
The dedicated TLS approval reader reports exactly one consumption; the
independently authenticated V2 proof matches #549 and all grants remain false.
No native call or claim. DELL original model restored and exact original
configuration digest verified. DO NOT retry reserve, archive as absent, or
request a second consent for this committed operation.

Read-only app-path diagnostic captured SyntaxError at the checkpoint client's
JSON.parse. The actual reserved V2 response is 8389 bytes, the state response
8377, exceeding the legacy 8192-byte cap. Only these two fixed paths now
allow 16384 bytes; all other caps, schema validation, fixed socket/authentication,
5-second freshness, proof and consent checks remain unchanged. Overflow,
incomplete response and invalid JSON fail with static denials.

The incident-specific forward continuation requires the same already-active
R11 flags and same consent, exact prior image, an immutable journal digest,
independently verified BLOCKED reservation+consumption from root socket,
separate exact human review and required CI. No transition from OFF to ON,
no new reservation, no schema change, no credentials or PROD changes.
The reserve endpoint rejects this forward runtime (source differs from the
consumed consent base); all other scopes remain unchanged. The reviewed root
readback-only reconciliation preserves the original 503 journal byte-for-byte
and adds only the verified receipt to the existing reserve intent. It may
then resume the original candidate producer with its existing one-shot
claim/failure/solution/result/ACK sequence. The consent window and custody
remain unchanged. Final ACK still requires real independent acceptance.

## 2026-12-22 R11 claim committed; native initial BLOCKED — disable-only HOLD

PR #552 exact merge 80cebc1d passed full DEV CI and PG17; DEV health and
readiness HTTP 200, global workers and dispatcher OFF, PROD unchanged.
Actual scoped preflight returned 200 in 25,529 ms with the existing exact
R11 reservation (one event) and initial observer window ready. One initial
claim committed for successor 6e65c1b6-1881-4d1d-9804-ad9a188bfe0a;
lease deadline 2026-12-22T12:16:17.265Z. The existing reservation was not replayed.

The DELL handoff hash 2fbc5736906594105728df912490623cbcf34950abb295c8593bd35a2756dcc8
matched byte-for-byte. The single native invocation exited 0 at the transport
layer, but its actual report was B00106_BLOCKED, commandExecuted=false,
requiresReconciliation=true. The agent read manifest and source text but could
not verify raw file hashes with its available read tool; the single-command
restriction disallowed an additional verification command. The worker rejected
the missing release proof as B00106_NATIVE_RELEASE_MISMATCH and exited 2.
No original/attempt1/repaired artifact, no authenticated failure proof, result,
acceptance or ACK. Do not treat transport exit 0 as a successful QA execution.

Protected read-only archive retains exact native intent SHA-256
15a9d65e7e50e252e77a1c2a39f063c286f29b610d2b1ddb1389763502d756ae,
capture SHA-256 768a77500129ce4be0055b3dd1d72bbd35e343ee6d82c91a9a309a339ec97dc8,
and stdout SHA-256 61202ee65aeafdd86269b3172a79ee8f99eee53d7655f09971de4412093050e7.
GPT02 model restored to its original exact configuration digest. Keep the
committed claim and native intent immutable; do not retry initial, claim
remedial without a verified failure, fake a report, or reuse consent R11.

This change is a documentation-only forward HOLD release to disable all nine
scoped B001-06 switches using the existing disable-only manifest and planner.
No reservation, lifecycle write, database/credential change, PROD activity,
global worker or dispatcher enablement. A later recovery requires a separately
reviewed exact generation and safe reconciliation after the lease expires,
with a native plan that permits hash verification without exceeding scope.
