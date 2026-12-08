# B001-06 — controlled DEV Owner consent OTP activation (default OFF)

This is a separate, explicitly authorized DEV-only runtime option. The
existing baseline `compose-otp-disabled-stage.yml` stays unchanged, with
all OTP/consent/claim flags OFF and its root custody preflight unchanged.

## Preconditions

- Exact commit SHA has passed the full DEV Verify workflow.
- Existing root-owned stage and HMAC/SMTP/PG credentials are present.
- Existing reviewer HMAC key matches the Owner OTP verifier key.
- Six distinct approved database roles (issuer, rate, approval reader/writer,
  consent reader/writer) are configured for the existing CST-DEV Supabase host.
- No new database connector, new password, Google identity or SMTP sender
  is provisioned.
- `AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED=false`.

## Explicit operator-controlled activation

Only after separate explicit Owner permission for the OTP **service** (NOT
consent to execute B001-06), a trusted root custodian may set
`B00106_OWNER_CONSENT_ACTIVATION_ENABLED=true` in the protected
`/etc/ai-task/compose.development.env` and run the *existing exact-SHA
verified DEV-only deployment*, not production. This adds the fixed checked-in
`docker-compose.development.b00106-consent.yml` overlay AFTER the pre-existing
baseline OFF-only check, and executes a second root-only activation preflight
BEFORE any image build/container recreation. Failure prevents deployment.

This opt-in DOES NOT issue an OTP, publish a review, approve a command, open
worker/claim/ACK, or authorize PROD. The Owner OTP readiness endpoint still
returns `configured:false` until a valid signed OpenClaw review has been
published via the existing 90-second single-use nonce path, with at least 30
seconds remaining, and dedicated TLS/RLS consent roles are proven ready.

Use the canonical DEV page
`/gpt02/b00106-owner-otp?action=consent` for a fresh Google Owner
step-up, explicit purpose-specific OTP issuance and confirmation. Never
treat an identity-only OTP as an approval. Coordinate fresh review publication
only when the Owner is ready.

## Rollback

A root custodian sets `B00106_OWNER_CONSENT_ACTIVATION_ENABLED=false` in
the protected DEV compose environment and redeploys the same validated DEV
SHA; the baseline stage remains OFF. Do not edit/disable security checks
or replay historical OTP/review receipts. Do not touch PROD.
