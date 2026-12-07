# B001-06 — Owner confirmed-consent binding (CST-DEV, LOCAL FIRST)

Status: **source-only stage / operational NO_GO**. No change to CST-DEV or PROD.
This builds on the existing Google Owner + OTP + independently read audit path.
It does **not** create a second Owner, signer or OpenClaw approver.

## New separation of responsibilities

1. The existing HTTP Owner route authenticates the current signed application
   session, calls Supabase Auth `getUser(googleAccessToken)`, checks a recent
   Google login, and matches exactly one active Super Admin database profile.
   The server—not browser JSON—passes `googleIdentityProof` to confirmation.
2. The current one-shot OTP attempt is burned before comparing the code.
   Wrong OTP never reaches the independent audit reader.
3. Only a correct OTP, independently read attempt and a separately authenticated
   audit insert/readback can create a prospective confirmed-consent event.
   The new candidate binds job ID, audit event ID, Owner/session digests,
   verified Google subject and login time, review/source/command hashes.
4. A **separate**, authenticated append-only consent writer and an independent
   restricted reader must insert and verify that new event. The port receipt
   must bind the entire candidate SHA-256 plus both event IDs, with exact
   writer/reader authentication and readback. Any missing field or wrong digest
   is rejected.
5. `ownerApprovalRecorded:true` is possible only after that trusted receipt;
   it does **not** grant claim, lease, worker execution, or ACK. Those release
   decisions require distinct authorization.

## Default-off gates and current limits

- `B00106_CONFIRMED_CONSENT_STAGE_ENABLED` defaults to OFF.
- When that flag is ON without `recordConfirmedConsentOnce`, the HTTP route
  returns 503 **before OTP reservation, database writes or SMTP**.
- The source `createB00106OwnerRuntimePorts` can compose this port **only**
  when a separate consent-stage flag is explicitly true and two exact,
  individually scoped PostgreSQL login configurations are provided.
  It supplies no consent port by default. The running CST-DEV container
  does not contain these new source changes and its OTP flags remain OFF.
- `scripts/dev/b00106-owner-confirmed-consent-dormant.sql` is a candidate
  only. No consent table, role or access policy has been applied to CST-DEV.
- Tests with synthetic callbacks demonstrate contract behavior but **do not
  attest actual Google sessions, database consent persistence or review origin**.
- A separate isolated PostgreSQL 17 QA script verifies append-only uniqueness,
  an audit-event foreign key, FORCE RLS, default deny and writer/reader separation.
  It never contacts CST-DEV or PROD.
- Never synthesize an OpenClaw manifest or invent a Google/Owner approval to
  switch the flags ON. Do not substitute the Engineering DESIGN_ONLY OTP.

## Next integration acceptance gate

Provision the dormant consent table and independent writer/reader privileges
only after a reviewed migration; enable the separately authenticated consent port only after protected
role provisioning and independent reviewed migration; run live TLS role
preflights and full HTTP/PG17 regressions. Then separately verify live Google Owner, signed
review, email delivery and one-shot consent in CST-DEV. Keep claim, worker,
ACK and PROD gates denied until their independent approvals are validated.

## Separate PostgreSQL writer/reader adapter — isolated QA added

- `b00106-owner-confirmed-consent-db.mjs` implements distinct connector
  credentials, direct CST-DEV endpoint pin, CA SHA-256 pin, TLS 1.2+,
  current_user=session_user, LOGIN, NOINHERIT, no BYPASSRLS and strict FORCE RLS.
- Exact PostgreSQL policy counts **and exact job-scoped expressions** must match
  one writer INSERT policy and one reader SELECT policy; extra policies or grants
  fail closed. The audit-event foreign key must still exist.
- Both roles must pass read-only catalog preflight **before** inserting anything.
  Writer performs only one parameterized INSERT ON CONFLICT DO NOTHING; reader
  independently SELECTs the same job, event, twelve exact fields and hashes.
  Different or missing rows, duplicate one-shot, or changed timestamps reject.
- `b00106-owner-confirmed-consent-dormant-roles.sql` is a **source-only**
  candidate creating roles as NOLOGIN, NOINHERIT, NOBYPASSRLS; no passwords.
  It has not been applied to CST-DEV. No credentials for these roles exist live.
- Disposable **PostgreSQL 17 + TLS/SCRAM** on DELL has exercised the real Node
  adapter and its exact SQL using test-only loopback role credentials. It proved
  one insert, duplicate rejection, unique audit FK and independent readback;
  writer SELECT and reader INSERT were rejected. Only the hostname check is
  replaced by a test-only fixture; real TLS and database role/RLS readback
  are verified. This is not a live CST-DEV E2E.
- GitHub CI executes deterministic adapter/source checks. The isolated
  Windows PostgreSQL 17 script is a separate LOCAL FIRST gate and remains
  required before any reviewed DB migration.


## Architecture decision — Owner-approved B001-06 SDK exception (7 Dec 2026)

Owner explicitly answered **"boleh"** to the narrow proposal recorded on
PR #355: allow the existing B001-06 server-only direct PostgreSQL `pg`
connectors to communicate **only** with CST-DEV Supabase PostgreSQL.
The policy is now recorded under the strict SDK rule in root AGENTS.md.
It lists five exact source files, pins the CST-DEV project/host/port,
requires dedicated nonprivileged sessions with TLS/CA/RLS verification,
and prohibits admin, service-role, fallback, PROD or new connectors without
another explicit Owner decision.

This is *SDK architecture compatibility approval only*. It is **not**
permission to bypass distinct GitHub code review, turn on OTP or consent
flags, re-enable consent LOGIN while relocked, publish a trusted reviewer
manifest, send real email, approve a release, or claim/execute/ACK a job.

PR #355 GitHub reviewer P1 on `sport_center` namespace is resolved: that
schema directive belongs to the separate Sport Center section of AGENTS.md.
The AI Task `ai_task_bridge` consent table is bound to the existing audit FK.
The global SDK P1 requires re-review of this explicit narrow exception.
The consent roles currently remain **NOLOGIN** on CST-DEV after safety relock;
the table exists with FORCE RLS and zero consent rows. Keep operational NO_GO.


## 7 Dec 2026 — P2: preflight confirmed-consent roles before OTP consumption

Merged PR #355 later received a P2 reviewer finding at
`b00106-owner-runtime-ports.mjs`: the configured consent writer/reader
were previously opened only during confirmation. When either role was
`NOLOGIN` or a password/TLS check failed, the issue route could still
reserve the one-shot issuance and send an email. A valid OTP could then be
burned during confirm without a durable confirmed-consent record, leaving
the single-job issuance reservation unable to be reused.

**Remedy:** the exact dedicated consent writer and reader must each open
a real authenticated PostgreSQL TLS session and prove the existing
`current_user=session_user`, nonprivileged role, scoped INSERT/SELECT,
FORCE RLS and validated audit foreign-key catalog contract. This
read-only preflight is called from both HTTP `/issue` and `/confirm`
*before* the issuer's one-shot reservation or consumed attempt. Any
missing preflight port, `NOLOGIN`, privilege/policy drift, TLS failure,
unexpected result or closed DB session fails closed. A valid preflight
grants neither Owner approval nor claim/ACK.

The preflight is exposed **only** when
`B00106_CONFIRMED_CONSENT_STAGE_ENABLED=true` plus the other two HTTP
issue/binding gates and exact dedicated role credentials. Runtime default
remains OFF, and the running CST-DEV consent roles remain `NOLOGIN`.
No production credentials, Google Owner login, SMTP email, event insert,
claim, worker or ACK is needed to verify this source change.

**LOCAL FIRST:** synthetic HTTP tests assert that failures happen with
zero issue reservations and zero SMTP sends. A later transient consent
outage at confirm leaves the OTP attempt unconsumed so it can be retried
after recovery. Real disposable PostgreSQL 17 TLS/SCRAM QA validates the
read-only pre-issue role check, distinct writer/reader sessions, and the
same precise RLS role contract as confirmed-consent persistence.
