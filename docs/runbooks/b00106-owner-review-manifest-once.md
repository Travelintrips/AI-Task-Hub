# B001-06 DEV — optional one-shot active review publication

This operation is **OFF by default**. It does not approve Owner, enable OTP,
claim jobs, start workers, acknowledge results, or deploy PROD.

The existing DELL → VPS signed SSH reviewer now supports an explicit
`B00106_PUBLISH_OWNER_REVIEW_ENABLED=true` operator action. When enabled,
the root VPS preflight verifies the existing protected server signer matches
the Owner OTP verifier secret, root/service-group custody, SHA-pinned source,
and dedicated PostgreSQL TLS/RLS role **before any OpenClaw invocation**.

Only after an actual authenticated source-only review and single-use nonce
INSERT may the VPS write the exact `{review,reviewReceipt}` manifest to
`/etc/ai-task/b00106-owner-otp/review.json`, root:1000 mode 0640.
The write is atomic and guarded by an exclusive root-owned publication lock.
Competing receivers cannot overwrite an active manifest; a stale lock fails
closed and needs separate trusted root inspection before removal. An unexpired
prior manifest blocks replacement, and a second delivery of the same nonce
fails closed. The receipt remains valid
for 90 seconds and Owner OTP status still requires 30 seconds remaining.

**Do not trigger the one-shot review until the Owner has completed the Google
step-up and is ready to request/confirm the purpose-specific approval OTP.**
The DEV-only Owner OTP and consent roles must be independently preflighted.
A signed source-only review is not Owner approval, and no claim/worker/ACK or
PROD gate may be enabled as a side effect. Review and OTP must be separately
verified against the active DEV source, signed application session and DB.

The historic review nonce and receipt are preserved for audit; do not
re-sign them or reuse the old expired receipt. No new HMAC key is generated.
