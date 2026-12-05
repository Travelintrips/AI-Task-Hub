# B001-06 v2 — signed Owner-issuer and independent custodian precheck

**CST-DEV source-only candidate. Not an endpoint, an Owner approval, a claim, a deployment, or a worker authorization.**

This step implements a root-pinned **Ed25519 verification boundary** for the prospective v2 events 13 and 14. The original 12 events and previously expired approval are preserved and validated by the existing v2 structural verifier before any new signature is considered.

## Trust and source integrity

- The real verification root is fixed at `/etc/ai-task/b00106-v2-consent-trust` and must be independently provisioned by the authorized custodian. Code never generates or installs private signing keys.
- Root-owned `manifest.json` must pin the exact B001-06 bridge, CST-DEV, source commit, and two distinct SPKI SHA-256 fingerprints. The `custodian-public.pem` and `owner-issuer-public.pem` keys must be Ed25519, match the manifest and pass filesystem ownership and symlink checks.
- Two distinct signing domains prevent reusing a custodian signature as an Owner signature. Signatures bind the exact v2 event kind/id and all prospective event payload facts, including frozen native hashes, predecessor receipt IDs, Owner ID, common nonce and bounded timestamps.
- The Owner issuer must additionally sign `custodianReceiptSha256`, the canonical digest of the **entire recorded custodian event** (receipt UUID, kind, event_id, sender, signed payload and `received_at`). A changed database timestamp without a matching new Owner-issuer signature fails closed; this cryptographically binds the issuer to the observed receipt but **does not authenticate the database transport**.
- Cryptographic signature success does **not** prove that an active Owner Google/OTP session actually requested the approval, nor that independently authenticated PostgreSQL/RLS was used to obtain the event history. It gives **zero lease, claim, result or ACK grants**.

## Verification

Temporary ephemeral keypairs are generated in memory only in isolated tests; test trust directories and manifest are removed after tests. The latest source suite covers valid separate signatures plus forged Owner identity, swapped signatures, mismatched nonce, expired proof, non-independent pins and a forbidden production trust-root override.

## Remaining operational gates (no shortcuts)

1. Build an authenticated, one-shot v2 Owner issuance flow based on the existing Owner session policy, with session-bound nonce and an independent signer. Email OTP policy stays unchanged; do not reset credentials.
2. Have the authorized independent custodian provision the two public trust roots and their independently protected private signers.
3. Bind the signed 13/14 receipts to one dedicated TLS/RLS PostgreSQL current-row reader, durable root-owned CAS intent, and one fenced producer commit for event 15. A synthetic superuser fixture is **not** that proof.
4. Only after independent security review, complete CI/DELL/HTTP/PostgreSQL proof, and a fresh explicit Owner action may a distinct release decision be considered. No direct database claim or old 120-second timestamp relaxation. PROD untouched.

Current source verifier returns `NO_GO_V2_OWNER_SESSION_AND_DB_CAS_NOT_BOUND` even with valid synthetic signatures.

## Existing Owner session claim binding — local-only follow-up

The source-only prospective Owner session precheck now binds the v2 issuer's
signed `ownerId`, `ownerAuthSupabaseId`, `ownerAuthVerifiedAt`, custodian receipt
hash and shared nonce to the fields of the **existing** application session.
The existing `hasRecentVerifiedGpt02DevGoogleOperator` DEV gate is reused rather
than creating a new login mechanism or resetting any credentials. A composed
source precheck requires both the Ed25519 event signatures and matching session
claim fields, but the pure function **does not independently validate the JWT
signature or current Google/OTP provider status**. It returns
`ownerJwtSignatureVerifiedByThisModule:false`,
`ownerSessionAuthenticated:false`, `independentDbAuthenticated:false` and
`grantsClaim:false` without any writable endpoint. Binding to `requireAuth`
and checking current database identity remain separate unimplemented gates.
