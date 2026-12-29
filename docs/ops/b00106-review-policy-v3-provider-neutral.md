# B001-06 — Revised review policy V3 (provider-neutral)

**Scope:** CST-DEV only, Issue #299, PR #449. This is a policy revision candidate, not a runtime admission, independent evidence attestation, or authorization to change the database. The V1 policy and original V4 consent and ledger are preserved verbatim. Current live gates remain unchanged and default-OFF until an implemented, independently reviewed replacement passes CI and is authorized for this exact policy.

## 1. Separate the three decisions

| Decision | Required evidence | Responsible party |
| --- | --- | --- |
| Technical readiness | Exact current commit, documented code review, successful required GitHub CI checks | ChatGPT as primary coder/reviewer; OpenClaw or other qualified reviewer optional |
| Independent factual verification | Authentic, fresh, scoped read-only observations of the protected archive and actual database; independently verifiable evidence, not author assertion | Authorized automated verifier or qualified independent human with the same evidence boundary |
| Authorization and execution | Explicit Owner authorization for the exact policy, original durable V4 OTP consent and scope, one-shot transaction and verified readback | Owner and AI Core sole executor |

A source review is advisory. It neither establishes actual archive/ledger examination nor grants execution authority. ChatGPT may review its own implementation as technical QA, but cannot claim that work is an independent review. Independent review of the changed security policy and implementation remains required before enabling a replacement live adapter.

## 2. Remove single-reviewer operational dependency

- No mandated GitHub username, human-only attestation, OpenClaw invocation, AI provider, or model for the proposed B001-06 operational evidence path.
- OpenClaw is optional as an advisory reviewer. If it is unavailable, report that accurately; do not repeatedly invoke it or change security controls to obtain a result.
- Prefer deterministic verification over AI-generated attestations of factual data. An eligible automated verifier must have separately authenticated custody and genuine authorized read-only access, with an independently reviewed implementation; a diagnostic executed under the author's application authority or model-generated JSON alone is insufficient.
- Any eligible verifier must be enrolled through the approved security configuration, with a verifiable principal, pinned implementation, bounded scope and trusted transport. Never accept caller-supplied claims of identity, verification, or self-issued authority.
- Use the existing reviewed observer, archive validation, CI and transaction modules wherever applicable. Do not introduce additional accounts, providers, credentials or services without demonstrated need and separate authorization.
- Do not change repository branch protection or dismiss objections. If existing GitHub merge protection requires a review, satisfy it normally; this policy does not override it.

## 3. Minimal live execution gate

Require all of the following, separately recorded:

1. TECHNICAL_PASS: exact source/merge binding, documented review and current required CI PASS; independent review of the new policy and security-sensitive adapter.
2. EVIDENCE_PASS: authenticated independent examiner reads the actual eight archive files, coordinator journal and current scoped CST-DEV ledger, under verified TLS/RLS/database fence and an authorized read-only path; match protected archive, journal, job and event digests, original V4 confirmation, exact successor, policy and scope. Preserve run provenance and freshness. An old diagnostic, synthetic test or generic approval is not EVIDENCE_PASS.
3. OWNER_AUTHORIZED: explicit approval for this revised evidence mechanism and exact transition, binding the immutable policy and original V4 consent. Preserve original OTP records, do not reissue OTP merely for technical review, and never substitute an AI verdict for Owner consent.
4. EXECUTION_READY: existing six execution flags OFF, B001-07 OFF, separate default-OFF administrative one-shot gate, authentic current evidence, atomic nonce/replay protection, locked fingerprint compare-and-append and independent postcommit readback. Restore the observer's original validity and close sessions; maximum 15-minute observer window only after an authorized examiner is ready.

An unavailable or unauthenticated required evidence source is HOLD, not PASS. Alternative authorized examiners may be used only if they satisfy the same requirements. No security control, sandbox, tool restriction, access policy or runtime check may be bypassed. Do not retry an ambiguous commit.

## 4. Exact administrative scope preserved

- Previous immutable policy SHA256: `50f9fe1e1d07bd4e6cb2b600b6a9382e8d2fda8f07d71af3694f9b9a1c4d3162`.
- Original scope SHA256: `0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae`.
- Successor: `279452c5-0ba9-4ddc-8666-b4bd6aa58819`.
- Only the previously scoped administrative RUNNING -> FAILED transition and one append-only administrative event (2 -> 3), after all gates above, are contemplated. Preserve original job/event history, lease, credentials, V1-V4 ledger and original OTP V4 confirmation. No native DELL authentication is inferred.
- No claim, worker/receiver execution, result, callback, native WORKER_FAILED event, FINAL ACK, B001-06 native PASS, B001-07 activation, or PROD change.
- Any future operational admission must implement and test this exact policy, including provider-independent evidence binding, wrong-identity rejection, stale evidence, replay, wrong scope, missing independent observation, no-grants flags, transaction atomicity and readback. Keep old path intact until the replacement is reviewed and authorized.

## 5. Status on adoption as a policy candidate

Owner requested a policy revision in the 15 December 2026 conversation. This records the requested design direction, not approval to execute a live mutation. Do not backdate an approval, manufacture an examiner attestation, or claim actual review PASS. The PR #449 V2 code and fixture results are development evidence only. Until a compatible live adapter and authentic independent evidence are verified and separately authorized, retain HOLD. No deployment or observer activation is requested by this document.
