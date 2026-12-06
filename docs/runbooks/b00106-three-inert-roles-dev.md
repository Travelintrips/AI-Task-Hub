# B001-06 — stage three NOLOGIN principals safely in CST-DEV

**Candidate migration only. NOT applied to the live CST-DEV project or PROD.**

A read-only SQL inventory on 7 December 2026 confirmed that the four
existing B001-06 OTP/rate/approval tables exist with FORCE RLS. The two
issuer INSERT policies already exist, while the new rate and approval tables
had no policies and the three intended rate/reader/writer runtime roles were
absent.

The one-shot, fail-closed SQL candidate is
`scripts/dev/b00106-three-runtime-roles-nologin-dev.sql`.
It creates exactly three identities with **NOLOGIN, NOINHERIT,
NOBYPASSRLS and no passwords**, only narrowly scoped column/table grants,
and six fixed role-scoped RLS policies. It does not grant permissions to
anonymous/authenticated/service clients, alter existing issuer privileges,
write records, authenticate a real Owner, or enable claim/worker/ACK.
The SQL refuses to apply if target roles/policies already exist, the
baseline issuer policies are changed, or FORCE RLS is not proven.

**Reproducible LOCAL FIRST tests**

- `node --test scripts/dev/b00106-three-runtime-roles-source.test.mjs`
- `python scripts/dev/b00106-three-runtime-roles-nologin-pg17-isolated.py`

The PostgreSQL 17 QA harness creates a disposable loopback cluster on
port 55466 using synthetic tables derived from the existing dormant
schema. It checks rollback when RLS is off or an unexpected policy exists,
then applies the candidate once and verifies all three identities have
NOLOGIN, zero stored password, no superuser/BYPASSRLS, exact policy counts,
column-only rate update, hidden OTP timestamp, and writer/reader separation.
A second migration attempt must be rejected. All temporary rows remain
zero, and the cluster is stopped and deleted.

**Required before any live DEV application:** independent code review,
CI PASS, compare real schema/policy catalog again, and an explicit
controlled additive DEV migration through Supabase `apply_migration`.
The future protected credential/LOGIN transition requires a separate
security approval and live TLS/RLS proof; this migration itself does not
make any role eligible for runtime authentication. The existing HTTP
feature flags must remain OFF. PROD, X904, claim, worker and ACK must
not be touched.

**Decision:** `NO_GO` for operational Owner OTP and release.
