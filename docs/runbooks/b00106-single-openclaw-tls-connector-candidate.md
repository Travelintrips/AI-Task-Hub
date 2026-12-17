# B001-06 scoped TLS nonce writer — source-only candidate (CST-DEV)

This candidate does **not** activate OpenClaw, OTP, Supabase writes, claims,
worker or ACK. Production is out of scope. The new module is not registered
on the application router or server startup.

## Source contract

- `b00106-single-review-tls-connector.mjs` creates an opt-in nonce consumer
  using a separate exact-identity LOGIN role in the CST-DEV project.
- Connection parameters are exact and explicit; **no connectionString** (it
  can silently override client TLS settings), no fallback host/pooler, no
  service role and no global env scanning for secrets.
- An independently pinned Supabase Root 2021 CA DER fingerprint (shared with
  the reviewed event13 connector) is required, **not merely a matching
  caller-supplied CA + digest**. The certificate must be a valid self-signed
  CA, in its validity window, and the live TLS peer chain must terminate at
  that pinned root. Verified TLS server name and minimum TLS version are
  required. The nonce port also checks the real socket and
  current_user/session_user, FORCE RLS and column-level grants.
- Invalid stage rejects before connection. Errors redact credential text.
  Tests substitute a synthetic client **only under NODE_ENV=test**.
- This role may INSERT exactly six nonce columns through RLS; the nonce and
  run ID are unique; replay fails closed. A receipt does not authorize work.

## Remaining release gates (not completed by source code)

1. Owner explicitly approved the seventh source-only connector on 8 Dec 2026.
   AGENTS.md now lists exactly seven named PostgreSQL connectors; the first
   six remain unchanged. This authorization is **only for source and review**,
   not for provisioning, runtime binding, OTP or dispatch. CI must enforce the
   exact seven-entry list with no wildcard.
2. A secure privileged path must provision the dedicated LOGIN password
   without printing/storing it in logs, chat, PR or application source.
3. Independent security review of the exact source SHA and CI must PASS.
4. Bind the actual trusted AI Core/OpenClaw capture gateway with server-held
   distinct signing keys and an approved private database connection.
5. Verify real nonce once/replay, then separate Google Super Admin + email
   OTP command consent and result/independent ACK on DEV.
6. Preserve default OFF for all Owner command OTP and worker dispatch flags.
   No PROD deployment or automatic paid-model reviewer invocation.

Expected state until all gates pass: **NO_GO**.
