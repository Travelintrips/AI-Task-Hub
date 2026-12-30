# B001-06 OpenClaw DENY-only identity gate v1

Status: source-only candidate; not installed; no runtime action authorized.
Base: OpenClaw 2026.12.21 pinned source fixtures on AI-Task-Hub `develop` at PR #716 merge commit `a4330f3c68accf22ec7176e9e28791e33b52d18c`.

## Purpose
Contain the dedicated `pr699-native-e2e` agent until a separately reviewed host-issued one-shot ALLOW grant exists. This v1 adds no ALLOW path and cannot run native QA, recovery, claim, or ACK.

## DENY-only behavior
- `/bash` requires a non-empty session key and unconditionally calls `resolveSessionAgentId({sessionKey, config, agentId})`; explicit/session mismatch, unresolved identity, or persisted shared-store owner mismatch returns a typed DENY.
- `createExecTool` derives agent identity from parsed agent session key when available and rejects target-related explicit/session mismatch. At execute entry, it checks host `GatewayToolCallerIdentity` ALS identity plus resolved S; missing both is `EXEC_IDENTITY_REQUIRED`; target agent is denied before gateway/node/sandbox/approval routing.
- `runExecProcess` independently checks caller ALS identity, session-derived identity, and host `agentId`; missing all identity is DENY; target or target-related mismatch is DENY. This covers normal spawn and approval-resume paths.
- `prepareHostExecSpawn` retains the PR #716 `$LASTEXITCODE` source transform, then adds a final target-agent DENY before shell preparation.
- Non-target identity mismatch behavior is intentionally unchanged by the new mismatch checks. This is a B001-06-specific containment candidate, not global identity hardening.

## Evidence and tests
- Exact source fixtures and baseline/candidate SHA pins for OpenClaw 2026.12.21.
- Pinned callsite audit covers lazy model `exec`, three `createExecTool` constructors, normal/placement/approval `runExecProcess` calls, node-host route, and the single `prepareHostExecSpawn` callsite.
- Host caller identity source fixture verifies admitted-run context and AsyncLocalStorage propagation.
- Regression tests cover explicit/session mismatch, target deny, identity missing, approval resume, node route, exact source pins, duplicate anchors, non-target NOT_APPLICABLE, and preservation of PR #716 transformation.

## Explicit non-goals
- No runtime installation, Gateway restart, or port 19331 access.
- No native B001-06 command, no-effect retry, #587 replay, claim, recovery generation, or receiver ACK.
- No DB mutation, worker/dispatcher activation, deployment, or PROD change.
- Controlled ALLOW v2 remains a separate future design and requires explicit Owner approval plus proof of a host-held one-shot grant.

Issue #299 remains OPEN / HOLD. Preserve the original native BLOCKED report, raw captures, journals, hashes, and chronology unchanged.
