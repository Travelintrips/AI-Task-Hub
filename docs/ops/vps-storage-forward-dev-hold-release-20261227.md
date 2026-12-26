# VPS Storage — forward CST-DEV HOLD release request (27 December 2026)

## Purpose

Request an exact-head Owner review for a forward-only CST-DEV release that carries the VPS Storage inventory fixes from PRs #648 and #649. This document is a release request and evidence index only. It does not provision a host manifest, deploy a container, enable deletion, or grant any B001-06 authority.

## Exact source identities

- Current target branch: `develop`
- Current candidate merge SHA: `563a51f2e4099e9ae66c802a2cf6b223965f8c89`
- PR #648: merged; merge SHA `04d5ee6d996d` (VPS inventory represents absent or tag-mismatched allowlisted images as protected STALE rows).
- PR #649: merged; merge SHA `563a51f2e4099e9ae66c802a2cf6b223965f8c89` (runs the inventory publisher regression suite in DEV Verify).
- PR #508: merged UI changes; merge SHA `4557ee1cf2c198cba77654eeedaf83513e9e858d`. The prior operational checkpoint states that PR #508 has no submitted review; this request does not treat its merge as an Owner approval.

## Evidence and known runtime state

- Exact-source CI for candidate SHA: AI Task DEV Verify #2456 succeeded.
- VPS Storage inventory publisher regression: 9/9 tests passed in CI.
- Host publisher currently runs the installed copy under `/usr/local/lib/cst-dev-vps-storage/`; its installed `inventory.py` differs from the repository source.
- A read-only reproduction on the VPS confirms the publisher fails closed with `Approved exact DEV image missing or tag changed`; no inventory snapshot is published by the failing run.
- The active DEV container remains on build SHA `636ec0b5ca10c18a88fff4edd7d7f07af932a06a`.
- The attempted official deployment stopped at the independent HOLD planner because no exact release manifest exists for candidate SHA `563a51f2e4099e9ae66c802a2cf6b223965f8c89`.
- Public SSH from the PCHP and DELL clients timed out; the authorized Desktop Commander connection to the VPS remains available. No network or firewall rules were changed.

## Requested Owner decision

Please review this exact PR head and explicitly approve or request changes to the following bounded release intent:

1. Permit a new, root-owned independent HOLD release manifest to be provisioned by the authorized host release authority, bound to the exact approved candidate and the actual prior runtime image identity.
2. Permit the official Hostinger DEV deployment entrypoint to deploy only the CST-DEV application and its reviewed HOLD overlays.
3. Permit the VPS Storage publisher to consume the repository inventory implementation through that approved DEV release path, then verify a fresh snapshot and UI rendering.
4. Keep all deletion grants disabled. No Docker image or artifact deletion is included in this release.
5. Keep B001-06 in HOLD; no reservation, claim, execution, recovery, ACK, OTP, worker, or dispatcher activation is included.

## Mandatory invariants

- CST-DEV only. No PROD changes.
- Preserve the prior DEV image and exact rollback identity until runtime health and build-SHA verification pass.
- Preserve all existing Compose overlays, mounts, networks, secrets, environment keys, and protected custody except changes explicitly admitted by the independent HOLD planner.
- All B001-06 claim, execution, ACK, OTP, receiver, coordinator, and worker switches remain OFF; no existing authority is widened.
- VPS Storage remains read-only. `grantsDeletion` remains `false`.
- No direct host file replacement, manual environment toggle, planner bypass, container mutation, or cleanup.
- PR approval is not itself a host manifest, deployment, or permission to delete resources.

## Post-approval sequence

1. The independent host authority provisions the exact release manifest and overlay; the application workflow does not fabricate host authority.
2. Run the official deployment entrypoint for `development` only.
3. Verify exact runtime build SHA, container health, rollback identity, B001-06 flags OFF, and unchanged PROD identity.
4. Install/activate the repository-matched read-only publisher only through the approved release mechanism.
5. Verify a fresh protected inventory snapshot and the DEV UI.
6. Separately propose a deletion feature PR. No deletion endpoint or deletion permission is part of this release request.

## Review status

Owner approval: PENDING. This document records no approval and grants no authority.
