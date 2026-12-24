# B001-06 incident decision after uncertain recovery

The single recovery transport authorized by #587 returned an uncertain outcome. The last independent database observation before #589 showed RUNNING with two events and no commit. The protected recovery journal has no saved claim. The current operational and admission endpoints return HTTP 503 because the observer remains pinned to #586 while develop runs #589. A timeout or 503 does not establish whether the transport committed.

The independent Owner is asked to decide how to reconcile this incident. Keep this PR open and unmerged. Approval of this document alone does not authorize a transport retry, new reservation, claim, execution or ACK.

## Bound evidence

- DEV release #589 merge da85faf950d3a108f9e32ac3c8271ad8ec9d5ee5, healthy and held.
- Recovery #587 approval head fa584f7e9872d888051c17e7c73ff96ac6bf2902, one permitted attempt spent.
- Successor dd5bcc43-1613-4a6d-96af-26b0cd7c6f92.
- Coordinator state SHA-256 f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836.
- Original transport SHA-256 7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17.
- Recovery transport SHA-256 996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0.
- #590 approved preparation and read-only reconciliation. Its conditions retain HOLD for an uncommitted or uncertain outcome.

## Proposed decision

Authorize preparation and independent review of a narrowly scoped read-only reconciliation path for the existing successor and all three immutable journals. Bind the observer to an independently reviewed deployed source and preserve exact historical release and consent evidence. Verify authentication, database scope, timestamp and custody under the existing controls. Do not infer non-commit from an unavailable endpoint.

If readback proves a committed result, independently verify the existing result and final state. If readback proves no commit or remains uncertain, return the evidence for a separate explicit decision specifying whether any additional attempt is authorized and its maximum count. Preserve the spent recovery journal and original reservation in every case. This PR does not itself grant another attempt.

Any implementation requires its own source review, tests and deployment gate. A release-specific consent is required before operational activation. Global workers remain off and production remains unchanged.
