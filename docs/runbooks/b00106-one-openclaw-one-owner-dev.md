# B001-06 — One OpenClaw, one Owner, Supabase (DEV-only)

Status: **LOCAL-FIRST source candidate / DEFAULT OFF**. This replaces the
**requirement** for a second Windows witness on the NEW review path. It does
not delete legacy source-only code and does not issue a live release.

## Only three operational actors

1. **OpenClaw** `cst-engineering-reviewer` is the single technical reviewer.
   The existing AI Core gateway invokes the pinned CLI/Node executable,
   requires model `ai-core/ai-core-agent`, `--thinking off`, exactly read-only
   source activity and the six expected SOURCE_ONLY advisory lines.
   No extra Windows signer, cert, S4U task, custodian OS witness or new account.
2. **Owner / Super Admin** alone decides one specific B001-06 DEV action through
   a verified Google session and purpose-bound email OTP. The existing
   identity-only OTP remains separate: identity verification alone never
   approves a job. Existing audited command-approval reader/writer and
   confirmed consent preflights remain mandatory, not bypassed.
3. **Supabase CST-DEV** records the gateway-reviewed one-time nonce and existing
   Owner command consent/attempt evidence. This evidence is not a worker lease,
   a result, or an ACK. AI Core may dispatch only under separately authenticated
   and approved command authorization after the old expired lease is fenced.

## Transport authentication without a Windows witness

- `b00106-one-openclaw-gateway-capture.mjs` executes the existing agent from
  the trusted gateway, hashes source and executables **before and after** review,
  sanitizes secrets from the spawned environment, and observes the CLI exit code.
- Only the **gateway**, not the LLM or browser, HMAC-signs exact SHA-256 of
  source + raw CLI, job ID, agent/model, run ID, server-generated random nonce,
  issue timestamp, and 90-second expiry. The protected gateway HMAC key is
  distinct from the protected existing OpenClaw review receipt HMAC key.
- `b00106-single-openclaw-review.mjs` validates exact fields, SHA pins, MAC
  with constant-time comparison, read-only CLI terminal receipt, source review
  lines, clock/expiry, and **only then** consumes a nonce atomically in Supabase.
  If the nonce is already consumed, no HMAC review receipt is returned.
- Security depends on genuinely authenticated/controlled AI Core gateway
  runtime and key custody. The verifier cannot prove a gateway is uncompromised.
  Gateway key provenance is not accepted from browser, model output, or an
  arbitrary file. Never expose a sign/enroll endpoint to an untrusted caller.

## Supabase-only nonce, no reused command or relay ledger

- `scripts/dev/b00106-single-openclaw-review-nonce-proposal.sql` defines the
  exact-job table with unique nonce and run IDs, database-clock 90-second TTL,
  FORCE RLS and a **NOLOGIN** insert-only writer. Read-only Supabase inspection
  on 2026-12-08 confirmed the table and role already exist in CST-DEV,
  with RLS/FORCE RLS, one insert policy, no public INSERT and zero consumed
  nonces. This does **not** prove a live authenticated gateway writer exists.
- No service role, no public grants, no broad table INSERT, no SELECT/UPDATE,
  no SECURITY DEFINER, no filesystem nonce ledger, no event13 write.
- `b00106-single-openclaw-review-nonce.mjs` only accepts an injected
  authenticated scoped Supabase PostgreSQL connector with TLS peer/CA, RLS
  and column-level permission preflight. It does not create a new runtime
  connector or start a connection when imported.
- PostgreSQL `NOLOGIN` roles cannot authenticate directly. Keep the original
  NOLOGIN writer unchanged. The proposed dedicated LOGIN authenticates via
  pinned TLS and receives only six column-level INSERT grants plus its own
  exact-job FORCE RLS policy. `current_user=session_user`; **no SET ROLE**.
- `b00106-single-openclaw-review-login-proposal.sql` creates this isolated
  LOGIN with a NULL password, NOINHERIT and a connection limit. A real password
  and gateway binding still require a separately approved DEV cutover.
  Do not store passwords in source, SQL, logs, or browser state.
- Runtime binding must use separately reviewed gateway identity and dedicated
  secure DB credentials. The existing legacy writer stays NOLOGIN; the new
  proposed LOGIN remains unusable over password authentication until cutover.

## LOCAL FIRST and actual release barriers

1. Run Node tests for capture, signed source review, and nonce port.
2. Run the isolated PostgreSQL 17 QA script: wrong role, wrong job, expiry,
   future time, replay, and duplicate run MUST deny.
3. Review the exact source SHA with independent technical reviewer and CI,
   then stage only the approved nonce DDL in Supabase **DEV** if authorized.
4. Wire a real protected gateway-runner and narrowly authenticated DB port.
   Validate genuine provenance, atomic nonce receipt and replay denial on DEV,
   with **no approval/claim/worker yet**.
5. Run Owner Google/command OTP and independent DB readback in the valid
   windows; authorize one reviewed action separately. Then test actual worker,
   result, and independent receiver ACK before considering functional PASS.

No release grants in these modules. Runtime flag
`B00106_SINGLE_OPENCLAW_REVIEW_ENABLED` is missing/OFF by default.
Legacy `B00106_OWNER_OTP_ISSUE_ENABLED`,
`B00106_OWNER_OTP_HTTP_BINDING_ENABLED`,
`B00106_CONFIRMED_CONSENT_STAGE_ENABLED`, and
`AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED` remain OFF.
PROD and the current DEV job are unchanged by source-only work.

Owner architecture decision: simplify to ONE OpenClaw reviewer, ONE Owner,
Supabase evidence; explicitly omit an extra Windows witness. This decision
is **not** an in-app signed permission for claim, worker, event13 or PROD.
