# CST-DEV least-privilege release transport — review proposal (#679)

## Boundary and migration decision

GitHub is a CI/source evidence producer, not the VPS release principal. The
current authenticated private route uses an unrestricted root key; prior
successful deployment does not prove least privilege. This proposal removes
the DEV deployment job's root SSH, key use, and remote shell entirely. The
only GitHub-side output after the existing exact-SHA full-CI gate is a
non-authorizing request bound to the develop SHA. A successful request job
is deliberately **not** a deployed or healthy runtime.

The existing manual Tailscale diagnostic remains network/host-identity only.
Its GitHub OIDC identity cannot authenticate a shell via this workflow.
Production workflow, vars, credential references, release gates, and
diagnostic text are unchanged. There is no paid AI or OpenClaw dispatch.

A separate authorized host custodian, not CI, may use the already-reviewed
official `deploy/hostinger/deploy.sh development` entrypoint with a fixed
DEV root and exact SHA. No generic shell or Docker/sudo privilege is added
for a CI or OpenClaw account. The request is not a release ticket; it does
not create a manifest, authorize a release, or grant lifecycle permissions.
Keep existing B001-06 HOLD and active image until all gates pass.

## Required acceptance before cutover

- Independently review the source change and exact CI results. Do not
  transfer the previous approved candidate to a new merge SHA. Obtain a
  fresh exact-SHA Owner decision; independent security reviewer is bizportal.
- Separately inventory the previously used root key on the host and its
  authorized uses. Confirm the environment secret is DEV-specific and not
  used by PROD or any other service; never print/copy keys. The custodian
  must retire/restrict the legacy DEV authentication route after approved
  impact/rollback review. If the key is shared, do **not** change it:
  keep HOLD and coordinate a separately approved credential migration.
  This source change alone does not revoke an old key or prove host policy.
- Confirm tailnet policy still restricts the probe identity to the approved
  diagnostic scope. No account, port, firewall, SSH option, sudo rule or
  credential change is performed by this source proposal. The existing
  nonprivileged DEV account stays disabled/no-login.
- Revalidate current active image, exact legacy authority and current VPS
  Storage read-only scope (no secret output). The authorized host custodian
  alone provisions protected exact-SHA manifest and overlay with new Owner
  decision reference, all grants false, unchanged read-only lane, and
  immutable rollback. No copying prior authorization. Follow
  `scripts/dev/hostinger-dev-compose.md` for the existing planner.
- Use the official entrypoint with clean worktree, exact develop SHA,
  authenticated review, before/after planner and health readback.
  No direct container recreation, alternate script, or GitHub root access.
  If the candidate changes, any stale request has no authority; stop.
- Demonstrate on the actual approved deployment that a GitHub request
  performs no host mutation and cannot provide a shell; separately record
  authenticated operator/custodian receipt, image and rollback identity.
  A developer request never constitutes a deployment receipt.
- Defer B001-06 recovery and receiver Final ACK to its independently
  authorized one-shot lifecycle. No #587 replay, PROD change or fallback.

## Negative acceptance cases

An incorrect repository/ref, failed CI, invalid SHA, unavailable Owner
decision, missing/invalid manifest, changed develop SHA, duplicate/stale
attempt, PROD target, or altered host identity must never cause host
deployment via the request job. Verify that no SSH/key/token, remote
command, arbitrary path, Docker, sudo, or workload identity permission
exists in the request job; the separate probe may only observe identity.

The two-step handoff intentionally removes automatic DEV deployment until
the custodian completes the formal review. Release automation requiring
privileged host access would be a separate design and not part of this
proposal. No live installation by merge alone.
