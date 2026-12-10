# B001-06 CST-DEV — pinned SSH source review transport and nonce

This is an **explicit, one-time** technical review transport, not a
background service, API route, Owner consent, worker, result or ACK.

## Scope and trust boundaries

- DELL reviewer: existing `cst-engineering-reviewer`, exact
  `ai-core/ai-core-agent` provider, SHA-pinned OpenClaw executable, Node
  launcher and repository source; one **SOURCE_ONLY** review.
- Transport: existing host-key-verified, BatchMode SSH from DELL to the
  authorized VPS `srv1792369`; pinned existing OpenClaw DEV SSH identity.
  No HTTP listener, arbitrary CLI, second Windows witness or extra DB connector.
- Signing: fresh **gateway HMAC key** restricted to DELL user and the VPS
  root-only directory. A *distinct* server review HMAC key is generated on
  VPS and never exported. Neither key is accepted from the SSH payload.
- Receiver: a separate foreground root-only process reads a bounded exact
  signed envelope from SSH stdin. It checks current DEV Git SHA, server-local
  source bytes, provider receipt and gateway HMAC before consuming nonce via
  existing exact LOGIN/CA/TLS/RLS seventh PostgreSQL connector.
- Output: root-only receipt keyed by `reviewRunId`. Always NO_GO for Owner
  command, claim, worker, ACK and PROD.
- Security: no secrets, raw token or database password printed, persisted
  to source control, injected into application container or sent to model.
  Refuse replay and a mismatching source. No Owner/worker flag changed.

## Steps (only after code review and exact-SHA CI PASS)

1. Confirm both devices refer to the **same merge SHA**; DEV container is
   healthy and all B001-06 command/worker flags remain OFF.
2. Provide the receiver's **host Node runtime** and locked `pg@8.20.0`
   dependency before invoking OpenClaw. Deployment's Docker image alone is
   not sufficient for scripts executed from the VPS checkout. Verify the
   installed host dependency before enrollment. The full read-only VPS
   preflight runs at step 4, after key enrollment in step 3. If the
   dependency is missing, an authorized root custodian
   may run the repository's existing pinned `pnpm install --frozen-lockfile`
   on **DEV host only** (never relaxed TLS or arbitrary npm package).
   The VPS read-only host preflight verifies the actual installed pg version,
   root custody, SHA, pinned CA and dedicated TLS role. A failed preflight
   blocks the review **before any model call**.
3. Run the approved local DELL key-enrolment CLI once with the exact SHA.
   It verifies host-key-pinned root SSH, creates DELL restricted ACL custody,
   initializes a separate VPS-only review secret, sends the gateway key via
   encrypted SSH stdin and compares a non-secret key fingerprint.
   Never paste key contents in a terminal, chat or GitHub.
4. Run the DELL **one-shot** review capture CLI, explicitly using local DEV
   source-only stage variables and the same SHA. It invokes OpenClaw once and
   sends only the signed capture payload over SSH stdin. VPS verifies the
   review, consumes exactly one nonce, writes a root-only source receipt.
   The CLI sends the **same** payload again strictly to prove replay denial;
   it does **not** call OpenClaw a second time.
5. Independently read the CST-DEV Supabase nonce ledger via privileged
   read-only connector: exactly one new entry tied to the reviewed source,
   runId and nonce. Verify the root-only receipt exists and its modes are
   `0600`, without exposing receipt signature or secret.
6. Keep `B00106_SINGLE_OPENCLAW_REVIEW_ENABLED` **unset/OFF in the
   application container**. Explicit CLI flags affect only the foreground
   one-shot process. Never enable Owner OTP, claim, worker, ACK or PROD here.

### Stop conditions

Wrong git SHA, mismatched DELL/VPS source digest, unexpected OAuth/model
provider, bad host key, missing credential or key custody, expired review,
extra payload field, invalid HMAC, a duplicate nonce or any unknown error
means **NO_GO**. There is no fallback to service-role/admin DB, disabled
TLS, `SET ROLE`, weakened RLS, unpinned host or unsigned review.

The resulting HMAC source receipt is short-lived and **not Owner approval**.
A fresh, separately authorized Owner command OTP is required for execution.
