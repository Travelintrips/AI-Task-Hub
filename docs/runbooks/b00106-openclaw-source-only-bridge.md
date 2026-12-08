# B001-06 single OpenClaw reviewer — dormant DEV source-only bridge

The source-only bridge composes the existing **seventh approved** CST-DEV
nonce TLS connector, trusted OpenClaw gateway capture and once-only nonce
admission. It does not create any new database connector, database role,
credential, table, grant, schema or application route.

The bridge is not imported into API startup. The caller must explicitly supply
pinned server-side database settings, gateway executable/source hashes, a
gateway-owned HMAC key and an independent server review HMAC key. With the
review feature unset/OFF, or if Owner confirmed-consent stage is ON, it refuses
to construct the workflow before any model or database work. An invalid
certificate, wrong database role or missing credentials also fail before
OpenClaw is launched.

Execution order when separately authorized:
1. Validate CST-DEV-only configuration, fixed Supabase CA, dedicated nonce
   role and distinct server-owned keys with **no** live database connection.
2. Obtain one pinned OpenClaw review through the existing AI Core gateway.
   A source-only review may consume model capacity and should only be
   requested for a real engineering need; no recurring monitoring.
3. Authenticate the HMAC gateway report and insert exactly one scoped nonce
   using an independently authenticated dedicated LOGIN over pinned TLS.
4. Return a **source-only** receipt; decision remains **NO_GO**. The review
   does not approve a command, Owner OTP, consent, worker, result, ACK or PROD.

**Not yet completed / NOT authorized by this patch:** the dedicated nonce
LOGIN password is NULL in Supabase CST-DEV; no nonce credential is provisioned
in the VPS root-only custody; live gateway key distribution and a real database
nonce replay test are pending. This patch adds no remote credential writes.
Those require the separately authorized administrator provisioning procedure
and DEV end-to-end proof. Owner command OTP and dispatch flags remain OFF.

Regression tests run fully offline with injected synthetic ports only when
NODE_ENV=test. Any actual OpenClaw call requires an explicit separate runtime
binding and source pin verification. Do not add this module to the HTTP router
or automatic startup as a side effect of merging.
