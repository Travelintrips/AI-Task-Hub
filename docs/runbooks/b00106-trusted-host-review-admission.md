# B001-06: legacy trusted host-review admission (DEV, LOCAL FIRST)

Status: **LEGACY SOURCE-ONLY OPTIONAL PATH, default OFF**. This old
two-signature Windows host witness is NOT required by the new Owner-approved
ONE OpenClaw / ONE Owner / Supabase design.
See [simpler DEV design](b00106-one-openclaw-one-owner-dev.md).
The legacy code remains inert for regression compatibility until independently
reviewed cutover; do not interpret it as a mandatory live release gate.
The new path itself is also OFF until its authenticated gateway, Supabase nonce,
and Owner-specific consent evidence have been independently validated.

The new module in artifacts/api-server/src/lib/b00106-trusted-host-review-admission.mjs
provides an admission boundary around the existing source-only HMAC issuer.
It reuses inspectCliReview and issueB00106ReviewReceiptFromCliSource. No
new account, key, endpoint, SMTP service or database role was added.

## Required evidence

- Actual captured OpenClaw CLI output and exact reviewed source bytes,
  bound to pre-approved source SHA-256 and the exact six-line SOURCE_ONLY verdict.
- Independently issued 256-bit nonce, Windows PID, process creation time,
  executable SHA-256, OS-observed process SID and captured stdout SHA-256.
- Two different Ed25519 signing authorities, each producing a domain-separated
  signature on the exact canonical claims. The witness and custodian public
  SPKI pins, Windows SIDs and executable hash must be supplied by protected
  independently reviewed host policy, never from the evidence body.
- A persistent, atomic consume-once operation for the issued nonce. The
  test fixture uses an in-memory stand-in and does NOT establish a live
  PostgreSQL nonce ledger.
- The witness may live at most 90 seconds and must retain 30 seconds; the
  original source-only HMAC retains its 90-second validity.

**Security boundary:** verifying signatures alone does not prove that the
host auditor really inspected the OS token, nor that a witness key is outside
the OpenClaw reviewer's control. The module therefore reports
osWitnessImplementationAuditedByThisModule=false. A trusted host witness
must be independently reviewed and its key custody established before any
live issuer may use the code. The signed boolean claiming token observation
is not accepted as a substitute for that independent review.

## Why live activation remains blocked

- DELL signer proof for the existing cstdev_sign_security Windows identity
  reports independentOsHostAttestationProven=false.
- That Windows challenge refers to a 40-hex Git commit. The OTP router
  requires exact 64-hex source SHA-256. They cannot be substituted.
- The existing scheduled task CST-B00106-CUSTODY-DEV-AUDIT publishes
  inventory only, not an OS host witness.
- The existing AI-Core-DEV-DELL CurrentUser device certificate is RSA, is
  accessible to the reviewer's account and returned a partial certificate
  chain, so it cannot stand in for an independently protected Ed25519 key.
- There is **no local filesystem nonce ledger**. Persistent one-shot
  admission must use an independently reviewed, authorized CST-DEV Supabase
  port; none is bound in the active runtime. The earlier filesystem candidate
  was removed after a P1 architecture finding (AGENTS.md).
- No independently authenticated host witness signature exists; keep
  review.json absent and both legacy approval-OTP gates OFF.

## Local verification

Run Node tests for trusted-host-review-admission,
openclaw-review-origin, openclaw-review-receipt, owner-review-file, and
simple-owner-review-policy in artifacts/api-server/src/lib. The tests
use ephemeral Ed25519 keys and test-only nonce callback fixtures.
No new filesystem/SQL ledger is introduced, and the fixtures cannot prove
real Supabase custody or an independent host process.

## Exact next admission gate

1. Reuse a genuinely independently controlled host custody facility to
   observe a fresh OpenClaw process and actual Windows OS token.
2. Bind the same exact reviewed SHA-256, stdout, PID, nonce and process SID
   to domain-separated host and custodian signatures. The public pins must
   be approved out of band, not promoted from self-reported test JSON.
3. Use an Owner-approved Supabase persistence pathway for a one-shot nonce
   consume port (with independent scoped reader/writer evidence) and perform
   DEV-only dry runs with actual host evidence. Do not reuse the command
   approval nonce ledger or substitute a filesystem ledger. Prove expiry,
   replay and revocation fail-closed; do not call OpenAI for routine checks.
4. After a full local gate, independent review and exact-SHA CI, consider
   narrowly connecting the already-existing DEV root-owned HMAC issuer to
   the read-only mount. Coordinate genuine Owner Google login + OTP inside
   the valid review window.

Current release decision remains NO_GO. No event13, owner consent,
claim, worker, ACK or production authorization is granted.
