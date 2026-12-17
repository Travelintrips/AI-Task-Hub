# B001-06 — guarded event13, LOCAL FIRST QA

Scope: `CST-DEV`, Batch 001 / B001-06. Source branch is based on
`dc1bcf8e8e8bcc85007e4e1f8a0ec8076e962db8`. No live event is issued here.

## Implemented

- `b00106-v2-event13-insert-plan.mjs` binds an existing, pinned Ed25519
  signed-custodian source precheck to a fixed, five-column PostgreSQL
  event13 INSERT **candidate**. The source SHA, the twelve older event
  receipts, and signer public-key pin must pass existing checks.
- `b00106-v2-event13-insert-plan.test.mjs` exercises synthetic Ed25519
  signatures, changed source/receipt and readback, exact DML columns, and
  explicitly confirms no authority.
- `b00106-v2-event13-atomic-pg17-isolated.py` boots a disposable
  PostgreSQL 17.12 instance on local loopback using the EXISTING dormant
  `b00106-v2-custodian-event13-dormant-rls.isolated.sql` policy. It
  simulates the no-login writer only inside the disposable database,
  checks five-column INSERT, no SELECT/UPDATE/DELETE, the pinned RLS
  predicate, wrong-scope denial, two simultaneous event13 attempts,
  PostgreSQL unique-key replay rejection, and post-insert readback by a
  separate test administrator.

**Important SQL finding:** `INSERT ... ON CONFLICT DO NOTHING` caused
`permission denied for table job_events` with the deliberately
INSERT-column-only role. Do not broaden permissions to make that query
work. Use an ordinary five-column `INSERT`; rely on the existing
`UNIQUE(event_id)` constraint to reject replay with SQLSTATE 23505.
Handle 23505 as a refusal, not as a success or a receipt.

## Gates NOT satisfied by this QA

The isolated PostgreSQL fixture authenticates neither the Windows
signer's OS principal nor a real signed event13 receipt. The SQL policy
checks the shape/length of the signature, **not Ed25519**. The existing
live writer role remains `NOLOGIN`; it MUST NOT be activated just
because isolated INSERT tests pass.

A future trusted, root-controlled operator must separately prove:
1. Real independently authenticated Windows custodian signer identity
   and new device observation, with signed source/nonce and pinned
   Ed25519 trust root.
2. An authenticated, short-lived direct-TLS PostgreSQL **LOGIN** writer
   with the exact five-column grant and one event13 RLS policy; no
   `SET ROLE`, service-role bypass, or extra SELECT grants.
3. A fresh authoritative 12-event RLS read, one plain INSERT, a
   **different** authenticated read-only PostgreSQL post-COMMIT
   readback, and durable 23505 replay rejection.
4. A separate fresh Owner authorization specifically for event14;
   only then may a separately reviewed, atomically fenced one-shot
   lease/claim flow be considered.

This PR neither authorizes the Owner nor creates event13/14/15,
claim, lease, worker dispatch, result, ACK, or PROD actions.

## Local QA

```powershell
cd $HOME\ai-task-b00106-private-v6-ssh-20261209
node --test artifacts/api-server/src/lib/b00106-v2-event13-insert-plan.test.mjs
python -B scripts/dev/b00106-v2-event13-atomic-pg17-isolated.py
```

The Python QA requires the locally installed PostgreSQL 17 binaries
under `C:\Program Files\PostgreSQL\17\bin`. It creates and
destroys its own temporary data directory and never connects to hosted
Supabase or VPS.
