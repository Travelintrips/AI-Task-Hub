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
- The live `createB00106OwnerRuntimePorts` intentionally **does not** supply
  this consent port yet. Live B001-06 OTP issue/HTTP flags also remain OFF.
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
only after a reviewed migration; implement a host-authenticated consent port
with verified TLS roles and exact independent database row readback; run full
local HTTP/PG17 regressions. Then separately verify live Google Owner, signed
review, email delivery and one-shot consent in CST-DEV. Keep claim, worker,
ACK and PROD gates denied until their independent approvals are validated.
