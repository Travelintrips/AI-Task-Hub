# B001-06 CST-DEV — simplified custody path (source-only decision)

## Stop building a custom Windows signer

The unsigned native C#/.exe experiments are **not** part of the release path. Keep Windows Application Control enabled; do not attempt policy bypass, install an unsigned service, or change PROD.

## Minimum operating workflow

1. **Independent custodian**: a separately authenticated, independently controlled custodian signs the exact B001-06 event13 bytes with its independently protected Ed25519 signing identity; its public SPKI pin must match the existing manifest. This may use an already-approved signing facility rather than a new custom Windows service. OpenClaw review alone is *advisory* and does not replace a real custodian signature.
2. **Owner**: the single Super Admin signs in using the existing verified Google session and purpose-bound email OTP. Sign event14 only after genuine event13 receipt and fresh one-shot nonce have been durably verified. DESIGN_ONLY receipt is forbidden.
3. **Independent DB readback**: read event13/14, immutable links, RLS nonce, and atomic CAS through the existing narrow reader. No claim, lease, worker or ACK until every operational gate passes.

## Simplification of current engineering

- Freeze unsigned Windows native pipe/service prototypes as **offline research only**. Do not build another custom Windows executable.
- Prefer the existing verification code and shared durable PostgreSQL nonce ledger; no new schema, user accounts or microservices.
- Keep Draft PR #350 source-only; do not treat passing CI as signer custody or Owner approval.
- Choose one *existing trusted and independently owned* signing facility for custodian. If none can be proven, stay NO_GO and do not create event13.

## Acceptance proof (not yet satisfied)

- Custodian principal distinct from Owner and runtime, identity independently authenticated.
- Custodian private signing key nonexportable or otherwise access-restricted to custodian only, with signed exact event13 bytes verified against pinned public key.
- Owner Google+email OTP real and tied to specific event13 receipt; exactly-once issue/attempt persistence verified.
- Existing DEV database readback demonstrates exact event13 then event14 with no unauthorized claim/ACK.

Current operational release decision: **NO_GO**. No change to existing service, PROD, X904, trust root, keys or policy.
