# CST-DEV B001-06 — simplifikasi alur Owner dan rencana pemisahan runtime

**Candidate source only / NO-GO.** This change is a presentation and design checkpoint, not authorization to execute, migrate, deploy or release. No changes to the active V4 contract, database, gates, credentials or historical evidence. Existing V4 reservation and approval remain bound to their exact manifest, operation, model, source and exclusion proof; this document is not a substitute for them.

## Normal operator flow

1. OpenClaw performs technical review. Verify an independent, authenticated receipt for the exact reviewed source and action. OpenClaw is not an operational executor.
2. Owner uses one email OTP after fresh Google identity. Reuse the existing V4 stable action, independent Supabase ledger, scoped roles, expiry, one-shot nonce and atomic reservation. No new action version per expired code. A valid confirmed consent is not another OTP request. Reconcile pending reservation from its authenticated producer, never by re-sending the same OTP.
3. AI Core Executor performs only the authorized DEV operation. Preserve exclusivity, claim fencing, current consent, independently authenticated observations, separate result/receiver acceptance and FINAL ACK. Never mark PASS from a successful OTP or UI state.

The normal link opens the existing successor OTP status. Identity-only, historical consent and recovery remain explicitly separate optional actions. They are not interchangeable. The old plain URL and OAuth continuity are preserved. No automatic OTP, claim, worker, ACK or model invocation on page load.

## Proposed runtime policy (future separately reviewed implementation; not active)

- Keep V4 rows, original parent, all historical event digests and exact existing successor reservation immutable. V4 already permits bounded reissue after verified expiry and no confirmation. Do not introduce V5 merely for delivery, network or auth errors.
- For future approvals, bind consent to an immutable reviewed operation manifest containing the tenant/project, environment, job and generation, reviewed source/config, permitted operation and data scope, expiry/one-shot controls, and an explicit reviewed runtime policy digest. Any alternate provider/model/runtime must have been included in that reviewed policy *before* consent and pass actual identity, authorization, availability and capability checks. No silent model rename, unapproved fallback, privilege expansion or reuse of the existing exact-model V4 consent for a different policy. A policy/scope change requires fresh independent review and explicit new consent; credentials repair within the unchanged approved policy does not inherently require new OTP if authoritative consent remains valid. A future stable action/schema change, if needed, is a deliberate independently reviewed migration, not a workaround.
- Keep OpenAI limited to approved difficult work; no routine polling, cron inference or unrelated API consumption. For current GPT-6 Astra, real non-Codex platform request returned 401; availability in a catalog is not proof of authorization. The existing credential blocker is not repaired by this UI change.
- Move execution custody off DELL only after a reviewed DEV VPS executor identity, narrowly scoped permissions, reproducible source/QA environment, durable old-run exclusion, authenticated evidence collection and independent receiver are proven. Do not remove the existing DELL binding or fabricate Windows/native receipts. Preserve old evidence and existing parent quarantine. No Windows signer replacement by self-asserted evidence.
- One Owner-visible workflow; internal release, claim and receiver checks remain machine enforced. A ready UI never grants authority. No B001-07 activation or PROD change.

## Release requirements

1. UI/source changes: isolated tests plus exact-head independent review and CI; existing OTP routes and restrictions unchanged.
2. Separately implement and test the future runtime-policy and VPS-custody changes against actual code and disposable PostgreSQL/TLS. Cover wrong tenant/job/source, policy drift, unapproved provider, expired/replayed OTP, concurrent claim, uncertain response, parent effect exclusion, failed auth, untrusted ACK, and unchanged historical hashes. Do not use test fixtures as live evidence.
3. Only with independently reviewed exact deployment and explicit Owner approval for any changed authority/scope, stage DEV and run the actual authorized operation to a verified independent FINAL ACK. Existing V4 consent is valid only if current authoritative ledger readback and exact manifest match; no migration or dispatch from this checkpoint.

## Deterministic local QA planning checkpoint

The fixed JSON/BOM QA scenario can be diagnosed from actual original and failure-artifact bytes without an AI call. The new pure planner selects only the known safe action and explicitly grants no claim, execution, ACK or authenticated process provenance. A real Linux child-process fixture verifies exit 65, the byte-based diagnosis, exit 0 after repair, preserved original/failure bytes, and no second effect on replay. The adapter to the old QA-plan format exists only inside the disposable test; it is not a model receipt or a live lifecycle path. The old V4 exact-model and Windows proof checks remain unchanged. Do not mount the planner as a writer or submit its output as a legacy OpenAI proof. A reviewed VPS worker identity, actual lease/consent binding, separate independent receiver, authorized runtime-policy manifest and live end-to-end acceptance remain required. No new OTP action or live migration is introduced.
