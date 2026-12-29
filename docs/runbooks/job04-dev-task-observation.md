# JOB-04 — coordination by Task ID, CST-DEV only

Master issue #483, AI Task DEV task #194. SOP Core AI Foundation v1.1.0 (source commit 12e2e74700711e8e8bed8da3e1504475c030d4e6); baseline Hub e73a7fbf70b2665aec46e914910b1cb88390a26f.

## Existing identity and security boundaries

- Work identity: existing company + AI Task ID, canonical external command ID, AI Core job/command/correlation ID, signed checkpoint + next step + idempotency. Use existing job bridge (sessionId optional on registration) and existing lease/owner/expiry/ACK contract; no new storage, API credentials, role, queue, agent or grant.
- Session/Conversation ID is transport/provenance metadata; retain it on historical records and whenever the authorized ChatGPT/GPT02 wake/callback proof requires the actual destination. Do not remove a security binding or use a different session to evade quota/account restrictions.
- Read status using existing authenticated task detail and observation mode below. Reconcile uncertain execution before dispatch. Only AI Core may execute operations; OpenClaw coordinates/reviews. Do not treat status, comments, observation, past PASS or handoff as authority to claim or execute.

## Read-only coordinator observation

Existing endpoint with explicit DEV-only mode:
`GET /api/ai-tasks/194/execution?observeOnly=1&companyId=default`

Use the existing authenticated staff/supervisor/Owner credential and exact authorized company scope. No Conversation ID is required. The mode is restricted to the exact DEV hostname and DEV environment, rejects malformed mode/company/task or foreign company/unsupported role before DB access, verifies task exists, returns a whitelisted persisted task, optional latest AI_TASK execution and the latest verified continuation checkpoint (bounded 100 persisted events). It does not expose raw instructions, metadata, event payloads or session IDs. Explicit absence of checkpoint is not safe resume permission. This observation is not atomic across queries; revalidate ownership and checkpoint with the existing authenticated operation before any mutation.

Observation does not schedule a tracking or ChatGPT dispatch retry, create an execution, contact a provider, acquire a lease, or return a dispatch/resume/authorization grant. Legacy GET without observeOnly remains unchanged; existing recovery schedulers retain their own behavior and gates. No new permission to access task data. PROD is not a target.

The recovered-result ledger for #195 is separate; this mode intentionally does not include it. Read its existing authorized ledger readback; never redispatch #195 merely because there is no normal execution row.

## Verification

New named tests in existing AI Task DEV Verify built-smoke suite exercise exact route handler with synthetic query fixtures only: same result without/with irrelevant Conversation ID, task with no execution, tenant/role/host/environment/malformed denial before DB, verified checkpoint only, DB failure without scheduling, and unchanged legacy branch. Existing built runtime smoke checks unauthenticated observation HTTP 401. Actual authenticated DEV runtime verification after approved release is still required; no new grant/worker/PROD allowed.

For #483 coordination, retain task #194 and Master Checklist #483 as linked durable state/progress; never recreate either. Actual task lifecycle and task execution/ledger states are distinct. Record job/checkpoint/next action, scope, evidence, authorization status and blocker upon handoff. No change to B001-06, B001-07, protected GPT02 wake binding, worker global, or historical records. This scoped mode does not establish autonomous execution or remove the obligation of destination-specific transport attestation.
