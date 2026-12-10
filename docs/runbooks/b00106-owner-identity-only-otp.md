# B001-06 CST-DEV: identity-only Owner email OTP (separate from execution approval)

This change **separates authentication from authorization**. The existing
OpenClaw HMAC review, custodian, event13, explicit Owner consent, claim,
worker, ACK and PROD fences stay unchanged. The legacy B001-06 command
approval OTP endpoints and SHA-pinned handler remain intact. The browser
Owner OTP page uses **only** the new identity-only paths.

## Purpose and feature gate

The new endpoints are `/auth/gpt02/b00106-owner-identity-otp/{status,issue,confirm}`.
They require an existing signed application session, the exact canonical
active global Google Super Admin verified through fresh Supabase getUser(),
purpose `VERIFY_OWNER_IDENTITY_B00106_DEV_V1`, session-bound CSRF, and
the existing scoped PostgreSQL TLS/RLS rate writer. Email uses existing
Hostinger SMTP with an **identity verification** subject, not an
approval/consent subject. An eight-digit code is delivered only to the
current verified Owner email. Neither response may authorize a command.

The feature is **default OFF**. Activation must explicitly set
`B00106_OWNER_IDENTITY_OTP_ENABLED=true` in a separately reviewed
DEV-only configuration, while keeping these exactly **false**:
`B00106_OWNER_OTP_ISSUE_ENABLED`,
`B00106_OWNER_OTP_HTTP_BINDING_ENABLED`,
`B00106_CONFIRMED_CONSENT_STAGE_ENABLED`.
The status endpoint never returns an actionable challenge unless all
static required ports are present **and** the existing scoped rate writer
successfully authenticates via TLS/RLS on a read-only preflight. Email
SMTP delivery is independently verified when the Owner explicitly
submits the issue request. No database attempt is consumed by status.

The existing verified Google identity helper is reused. The old
review-dependent Owner OTP router is still disabled unless *both*
legacy feature flags are true. Do not enable both workflows together.

## One-shot and availability

Both issue and confirmation consume the **existing dedicated PostgreSQL
rate-limit counter**; database failure denies the request. A random
256-bit opaque ticket is stored only in a bounded, per-process transient
map with an HMAC of the OTP, Owner ID/email, Google subject and session
digest. It expires in four minutes. A successful or incorrect confirmation
deletes the ticket before code comparison. A restart, another replica or
uncertain response **fails closed**, rather than creating a reusable
approval. Browser validation runs **after the HTTP issue response**, not
at request start; a bounded 60-second server-clock lead is tolerated and
the local countdown is capped at four minutes. The server's expiry is
always authoritative. An uncertain confirmation is never retried. The single pending ticket per Owner is a temporary UX guard.
Do not treat this transient identity-only proof as durable Owner approval.

No new accounts, secrets, database tables, SMTP mailboxes, scheduled
tasks, Windows signing services or permission grants are introduced.
An immutable approval evidence record is neither written nor returned.
Consent, event13, claim, worker, ACK, and PROD remain `NO_GO`.

## LOCAL FIRST verification

- New OTP HTTP unit tests: Google/CSRF/host/tenant validation,
  distinct purpose, rate limits, wrong OTP, replay, restart and expiry,
  SMTP failures, and no authorization or consent in any reply.
- Separate SMTP-template and runtime-port tests.
- Existing legacy owner OTP/HMAC and frontend memory/Google flow
  regression suites kept.
- Generated OpenAPI, React API client and Zod schemas from Orval.
- Frontend and backend typecheck/build are required before any CI PR.
- An end-to-end real email test requires a genuine Google Super Admin
  browser session and Owner entering the OTP **only into the DEV UI**,
  never in an issue/comment/chat.

The functionality is not live until a reviewed DEV deployment,
scoped role LOGIN/TLS/RLS preflight and an explicit DEV-only flag
cutover succeed. Do not deploy from an unreviewed PR.
