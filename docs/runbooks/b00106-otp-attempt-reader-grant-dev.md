# B001-06 — remaining independent OTP-attempt reader grant (CST-DEV)

**Proposed source-only delta, not yet applied to CST-DEV or PROD.**

CST-DEV was re-audited on 7 December 2026 during preparation. Two
independent migrations were already applied to that database:
`b00106_locked_runtime_role_skeletons_20261207` and
`b00106_dormant_scoped_rate_approval_rls_20261207`. Therefore the
three independent roles and the five rate/approval policies **already exist**.
All three roles are **NOLOGIN, NOINHERIT, NOBYPASSRLS**, and audit
writer/reader permissions are distinct. Never reapply the earlier
three-role stage; it fails its preflight as designed.

The one remaining observed database gap is on
`ai_task_bridge.v2_owner_nonce_intents`: the independent
`ai_task_b00106_owner_approval_reader_dev` currently has **zero**
column SELECT privileges and no SELECT RLS policy. The existing
issuer INSERT policy is present and job-scoped. This prevents
authenticated readback of a consumed OTP attempt even if a future
protected LOGIN transition is separately approved.

`scripts/dev/b00106-otp-attempt-reader-grant-dev.sql` is a
single-transaction, narrow additive candidate which:

- Asserts three existing roles remain NOLOGIN and not privileged;
  all four B001-06 tables retain FORCE RLS; existing policy counts and
  issuer's exact job UUID are unchanged
- Refuses unexpected existing reader privileges or policies
- Grants SELECT on ONLY five exact digest columns, hiding `created_at`
- Adds exactly one reader SELECT policy scoped to B001-06 job UUID
- Does **not** create roles, add passwords, change runtime, record approval,
  send OTP, alter existing issuer rights, claim, worker or ACK

**Reproducible LOCAL FIRST QA**

`node --test scripts/dev/b00106-otp-attempt-reader-grant-source.test.mjs`

`python scripts/dev/b00106-otp-attempt-reader-grant-pg17-isolated.py`

The disposable PostgreSQL 17 fixture reproduces the already-present
role/policy baseline using the dormant table schemas, then checks
fail-closed behavior for preexisting SELECT grants, unexpected policy
and disabled RLS; performs the exact delta once, verifies five columns
and one SELECT policy, refuses repeated application and checks all
four tables have zero rows. The test creates a disposable loopback
database only and removes it. This is not a real Owner Google/SMTP test.

**Next gate:** independent review, CI PASS, then separate
CST-DEV-only migration approval through Supabase `apply_migration`
after a fresh catalog comparison. Runtime login credentials and review
signer are **not** included; both OTP HTTP flags stay OFF.
Operational decision remains **NO_GO** for Owner approval,
claim/worker/ACK and release.
