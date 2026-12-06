# B001-06 — authentic local PostgreSQL 17 TLS issuer OTP end-to-end QA

**Environment:** isolated DELL worktree, disposable PostgreSQL 17 loopback cluster, synthetic role credentials, local self-signed CA/certificate and in-memory OTP mailbox. No real Owner email, Supabase CST-DEV/PROD connection, live credential provisioning, approval, worker, claim or ACK.

Run `python scripts/dev/b00106-owner-otp-tls-e2e-pg17-isolated.py` from the worktree. It creates a separate PostgreSQL 17 cluster on 127.0.0.1:55464 and generates a fresh one-day test-only RSA certificate with localhost/127.0.0.1 SAN. It requires **TLS with SCRAM-SHA-256 password authentication** for the test issuer, creates the same dormant issue table under `FORCE RLS`, and adds a test-only exact issuer INSERT policy and INSERT-only table privilege. It does **not** grant any persistent production/DEV role.

The companion Node.js script uses real `pg.Client` connections with `ssl: {ca, rejectUnauthorized:true, servername:'localhost'}` and verifies incorrect issuer password rejection. The isolated cluster now also creates the existing B001-06 approval reader as a **separate authenticated TLS/SCRAM login**, with a job-scoped SELECT policy limited to the five OTP-attempt digest fields and no SELECT privilege for the issuer. The source confirmation checks the correct synthetic OTP **after atomic attempt consumption**, then performs a separate reader query with exact row and role/RLS verification. A wrong OTP never opens the independent reader. It calls `issueB00106SingleOwnerOtp` and `makeB00106OwnerIssueReservationPort` **directly**, reaching `inspectB00106IssuerDirectConnection` and a real parameterized INSERT. Two concurrent requests result in exactly one issued source OTP ticket and one denied conflicting request; a third re-issue is rejected. The only delivered OTP is sent to a **synthetic in-memory mailbox callback**, not any SMTP transport. Administrator readback confirms exactly one row, no issuer SELECT/UPDATE/DELETE privilege. The PostgreSQL server is stopped and the temporary directory removed.

Observed: `B00106_PG17_TLS_DIRECT_ISSUER_REAL_E2E` with one issued OTP, one durable consumed attempt, `independentReadbackAuthenticated:true`, replay denied, `otpCodeVerifiedByReader:false`, `realEmailSent:false`, `ownerApprovalRecorded:false`, `grantsClaim:false`, `releaseDecision:NO_GO`. The source OTP matcher—not the reader—checks the 8-digit value. The readback itself is **not** an Owner approval.

**Operational limitations:** This test uses disposable PostgreSQL 17 logins and a local certificate only. Read-only CST-DEV inspection on 6 Dec 2026 found the issuer role is now LOGIN with scoped INSERT policies, but the live container has both OTP flags OFF and lacks the protected issuer/reader/SMTP/CA/review credentials. No real Owner email or OTP is issued. The Google app user, OpenClaw review and HMAC receipt used by Node are synthetic and do not prove real Owner consent or independent reviewer provenance. The test certificate is not the Supabase CA, and the test SMTP callback cannot prove Hostinger delivery.

The end-to-end QA is *local source correctness evidence*, not a DEV activation, Owner approval or release decision. Before live use, bind server-controlled Google and reviewer provenance, a separately authenticated least-privileged PostgreSQL issuer with pinned CA, approved SMTP credentials, an immutable Owner intent/event/readback, and a distinct release gate. Do not reuse `postgres` or the existing Engineering Owner OTP login to bypass this.

## Integrated same-cluster Owner OTP and audit candidate QA

The disposable DELL PostgreSQL 17 suite now exercises OTP issuance, consumption,
independent attempt readback, append-only evidence insertion under a distinct
writer login, and exact evidence readback under the independent reader login
**within one PostgreSQL cluster** for each synthetic test scenario.

Run both cases:
- `python scripts/dev/b00106-owner-otp-tls-e2e-pg17-isolated.py correct`
  expects exactly one issued ticket, one consumed attempt, **one audit candidate
  row**, exact reader verification, and replay denial.
- `python scripts/dev/b00106-owner-otp-tls-e2e-pg17-isolated.py wrong`
  expects one burned attempt, **zero audit candidate rows**, zero independent
  OTP readbacks, and rejection of the same ticket even if the correct code is
  supplied afterwards.

Each run creates its own temporary loopback database, generates test-only TLS
material, authenticates issuer, reader and writer as separate SCRAM logins,
verifies FORCE RLS and rejects excess table privileges, then stops and removes
the cluster. No shared CST-DEV/PROD database is contacted. It is a core-path
integration test, **not a live HTTP Google/SMTP test** and not a single
multi-role PostgreSQL transaction. Both cases always return `NO_GO`, no
Owner approval, no claim, no worker and no ACK. Do not substitute this
synthetic evidence for an independent OpenClaw review or real Owner consent.

## PostgreSQL 17 configuration-drift rejection

The same disposable, loopback-only test cluster supports three additional
negative QA cases without provisioning any live Supabase role or API secret:

- `python scripts/dev/b00106-owner-otp-tls-e2e-pg17-isolated.py scope-drift`:
  widen the exact B001-06 reader SELECT policy to `USING (true)`;
  the independent reader rejects it, one OTP attempt is consumed and
  **zero** audit candidate rows are allowed.
- `python scripts/dev/b00106-owner-otp-tls-e2e-pg17-isolated.py extra-grant`:
  add unwanted DELETE permission to the reader; authenticated admission
  rejects the privilege drift, and no audit candidate is accepted.
- `python scripts/dev/b00106-owner-otp-tls-e2e-pg17-isolated.py rls-disabled`:
  disable row-level security on the attempt table. The **issuer's own
  preflight blocks the attempt reservation before INSERT** (zero attempts),
  so this case does not claim that an attempt was burned or replay-checked.
  Audit candidate rows must remain zero.

All paths still use the real local PostgreSQL TLS/SCRAM identities and
permission checks and **must** assert `ownerApprovalRecorded:false`,
`grantsClaim:false`, `grantsAck:false` and `NO_GO`.
No DEV/PROD schema or credentials are modified. These are negative
source-configuration tests, not proof of live Owner consent, SMTP delivery,
OpenClaw review, or execution authorization.
