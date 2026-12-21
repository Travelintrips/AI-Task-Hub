# JOB-08 CST-DEV expired reservation #196 — one renewal only

SOP CST Global Development v1.1.0, Core source `5d6ed39a4e7fc531c74f12d6d36b56dbc82b5453`, prior Hub release `80d664d09f103aa241cd68e6f447616d2b764abd`, Master #483, JOB-08. Security/migration change: exact human review and official DEV CI required. Previous runtime PASS evidence retained; no automatic rerun.

Current reservation: job `a8faaa0d-a9ec-4425-b9eb-b222f2984061`, Hub task 196, old GitHub owner proof `aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e`, expired with zero admission. Core has been returned to dormant via the official reviewed release. Dedicated login roles are NOLOGIN. PROD, B001-06, generic dispatch and worker are excluded.

This PR is a **dormant forward HOLD release first**. Do not enable JOB08 in its release manifest. The existing compose transition rule still rejects active-to-active reactivation. Deploy this forward SHA with no JOB08 scope and with all existing HOLD guards, then verify exact runtime SHA, health, no PROD change and no JOB08 env. Separate future reviewed activation release is required; never mutate previously released manifest to reopen it.

The supplementary SQL may be applied to the exact CST-DEV project only after backup/authority, distinct GitHub review and merged SHA CI. It guards cluster fingerprint and all three logins NOLOGIN. It adds one RLS audit relation with no app/table grants and one function ONLY executable by existing dedicated Hub role; the function requires exact session login, original job/task/proof/release, expiration, zero source/command/event/ack, no generic execution, unchanged quarantined task, and a new bounded ref/proof/release. Renewal atomically retains hashes and original tuple in audit and changes only the existing singleton approval tuple. No deletion, second task, worker dispatch, claim, or ACK. The audit PK and previous-proof checks forbid a second renewal, even if later expired. Never manually update the reservation.

Prepare a separate open consent-only PR (do not merge) containing this exact renewal statement after the activation implementation SHA and CI are green:
- kind: CST_DEV_JOB08_GITHUB_RENEWAL_CONSENT_V1
- purpose: master483-job08-v1
- intent: RENEW_EXPIRED_JOB08_DEV_196_NO_MODEL
- jobId: a8faaa0d-a9ec-4425-b9eb-b222f2984061
- hubTaskId: 196
- priorProofSha256: aee1cbdd511834e48e47b508b146d3c29996e3cb4afccc0b8ef69a479e491a3e
- coreReleaseSha / hubReleaseSha: exact reviewed live commits
- deadline: bounded UTC deadline (<=30 min), sufficient time for actual fresh approval

The canonical Owner @bizportal (numeric ID 343134351) must submit APPROVED review with the exact JSON at exact consent PR head. A blank review, original registration intent, changed job or task, old-proof mismatch, stale/objection/self-review, wrong head, or merged PR cannot authorize anything. Use root-owned mode0400 `/etc/job08-dev-supervisor/github-renewal-consent.json`, distinct from original manifest. `job08-github-renewal-evidence.mjs` is read-only and never registers anything. Pin proof hash in exact reviewed activation release; activate the three dedicated login roles only until shared deadline. Build/deploy through official Core/Hub paths; no generic worker, no model and no PROD. Preserve prior registration files and private reference. The renewal registrar requires original result/proof, no launch marker, exact live profiles and reverified fresh review. It writes exclusive renewal marker before SQL. No retry if uncertain; reconcile canonical ledger. New root-only ref file is `github-renewal-196-ref`; use the existing secure clipboard handoff, never output raw reference to chat/GitHub/logs. Verify actual Owner login is fresh **after** release deployment, before reference handoff/admission; use exact same Job ID, Core Owner explicit admission, and launch existing supervisor once only after ledger confirms.

After the independent receipt, close roles and release flags through official HOLD release; keep prior and renewal evidence. If expired before admission, close again and stop; this one-time renewal is not an automatic retry mechanism. All tests here are targeted code/isolated disposable fixture evidence, not live JOB-08 PASS.
