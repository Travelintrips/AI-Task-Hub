# Issue #1968 signer evidence-reader protocol (CST-DEV only)

Status: protocol specification; no evidence-reader service, DB connection, migration, signer activation, or OTP is installed.

## Trust boundaries

- The signer holds only the Ed25519 private key and a local one-shot replay ledger.
- The signer has no PostgreSQL, SMTP, HTTP, or worker-dispatch access.
- The evidence reader is a separate process with a distinct PostgreSQL LOGIN principal `issue1968_evidence_reader_login`; it must execute `SET ROLE issue1968_signer_evidence_reader` into the NOLOGIN read-only data role. At runtime `session_user` remains the LOGIN principal and `current_user` is the NOLOGIN role. Exactly one membership is allowed, with SET TRUE, INHERIT FALSE, ADMIN FALSE.
- The NOLOGIN role receives no direct Auth schema usage or Auth-table grants. A narrowly scoped SECURITY DEFINER helper owned by `issue1968_schema_owner`, with fixed `search_path` and RLS enabled, returns only the exact Owner session/profile binding and linked Google identity metadata.
- The signer accepts the reader only over AF_UNIX. The socket parent must be root-owned, group-owned by cst1968-evidences (GID 970), mode 0750; the socket must be owned by the configured reader UID (cst1968-evidence, UID 971), same group, mode 0660. Linux SO_PEERCRED is parsed in (pid, uid, gid) order and UID/GID must match the socket owner/group.
- The reader database role must be issue1968_signer_evidence_reader for both current_user and session_user, PostgreSQL 17+, CST-DEV, read-only, FORCE RLS, no BYPASSRLS/superuser, and no INSERT/UPDATE/DELETE/TRUNCATE privileges.
- The reader must independently verify the reviewer receipt cryptographic signature using its own pinned reviewer trust root. A SHA-256 hash or an OpenClaw narrative alone is not a signed reviewer receipt.
- The API caller is separately pinned by Unix peer UID/GID. No TCP listener is permitted.

## Framing

Both directions use one JSON object per connection with a 4-byte unsigned big-endian length prefix followed by UTF-8 canonical JSON. Signer request maximum is 16 KiB; evidence response maximum is 32 KiB. One request per connection; no retry.

## Native Gateway completed-review discovery

The OpenClaw audit reader also supports a closed, read-only discovery request:

- kind: `ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V1`
- runId: the exact run correlation returned by the Gateway invocation
- reviewerAgentId: `cst-engineering-reviewer`

The reader accepts this request only when exactly one retained
`execution_identity_contexts` row exists for that run id and exactly one
matching `agent.run.started` plus one `agent.run.finished` event exist for
that same run id and reviewer agent. The terminal event must be
`status=succeeded`; duplicate contexts, missing events, duplicate terminal
events, failed/cancelled/timed-out runs, stale rows, and mismatched agent
identity are denied. It returns the exact executionId/contextId, the context
digest, terminal timestamps/status, and a digest of the minimal terminal-event
projection. It never returns event bodies, prompts, tool arguments, or
transcripts.

This is intentionally stricter than treating runId as an execution identity:
runId is only a correlation. If more than one execution context shares it, the
reader refuses rather than selecting the first or latest context.

**Proof limit:** the Gateway audit ledger proves only the recorded execution
identity and terminal lifecycle metadata. It does not store the review response
or prove the semantic contents of a PASS verdict. A future receipt issuer must
obtain the structured review result from the same trusted Gateway invocation
boundary and bind that result to this exact run/execution/context tuple. It
must not accept a caller-supplied JSON claim or infer PASS from
`agent.run.finished` alone. No reviewer key use or receipt signing is enabled
by this discovery interface.

## Signer request

Exact keys:
- kind: ISSUE1968_SIGNER_INDEPENDENT_EVIDENCE_REQUEST_V1
- decisionSha256
- otpAttemptSha256
- otpTicketIdSha256
- ownerSubjectSha256
- reviewReceiptSha256
- baselineSha
- candidateSha
- archiveSha256
- rollbackPlanSha256

All digest fields are lowercase SHA-256 hex. The reader must locate a single consumed OTP reservation, reconstruct the canonical ISSUE1968_ONE_SHOT_ATTEMPT_V1 object from persisted values, and independently recompute otpAttemptSha256, otpTicketIdSha256, and ownerSubjectSha256.

## Evidence response

Exact top-level keys:
- kind: ISSUE1968_SIGNER_INDEPENDENT_EVIDENCE_READBACK_V1
- verifiedAtMs, decisionSha256, otpAttemptSha256
- otpAttemptPersisted, otpAttemptConsumed, otpIssuedAtMs, otpExpiresAtMs, otpConsumedAtMs
- otpTicketIdSha256, ownerSubjectSha256, ownerRole, ownerIdentityVerified, ownerSessionMatched
- reviewReceiptSha256, reviewReceiptPersisted, reviewReceiptSignatureVerified
- reviewerAgent, executorAgent, reviewerDistinctFromExecutor
- reviewedBaselineSha, reviewedCandidateSha, reviewedArchiveSha256, reviewedRollbackPlanSha256
- database

The response must not include the raw OTP attempt, ticket ID, nonce, Google UID, Auth session ID, internal user ID, email digest, or session digest. It returns only the exact attempt, ticket, and Owner-subject SHA-256 digests plus consumed/persisted status and timestamps.

The reader must prove:
- exactly one matching OTP reservation exists and its attempt was consumed before ticket expiry; it recomputes the canonical attempt digest internally but never returns the raw attempt.
- the Owner Auth user ID is exactly linked to one Google provider identity row (provider='google', identities.user_id equals the requested auth.users.id, provider_id is present), the session expiry is non-null and in the future, the role is owner/super_admin and active, and the stored Owner session digest matches the consumed attempt;
- the review receipt is persisted and its signature verifies; reviewer is cst-engineering-reviewer, executor is gpt02-dev, and they are distinct;
- reviewed baseline, candidate, archive, and rollback digests match the pinned Issue #1968 tuple;
- the DB facts prove `current_user=issue1968_signer_evidence_reader`, `session_user=issue1968_evidence_reader_login`, the exact single LOGIN-to-NOLOGIN role membership, exact column grants, no direct Auth-schema/table access by the reader, and least-privilege read-only execution.

No OTP code, bearer ticket, session token, email address, or private key may be returned to the signer or written to logs.

## One-shot behavior

- The activation permit is root-owned mode 0600, expires within five minutes, pins this signer SPKI fingerprint, contains a non-empty Owner approval receipt SHA-256, and sets maxSignatures=1.
- The signer consumes an activation marker at startup and atomically creates both an OTP-attempt marker and a global one-signature.used marker before calling Ed25519. These survive restart in the systemd StateDirectory.
- If evidence is absent, stale, mismatched, unsigned, or reader peer credentials fail, the signer returns a typed error and never signs.
- The API must independently verify the returned Ed25519 signature and persist/read back the decision using distinct writer/reader roles. A signature is evidence only; it never authorizes release or worker dispatch.

## Signer source installation mapping

The signer verifies the SHA-256 of the immutable installed source file at startup against `CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_FILE_SHA256`. This file digest is separate from `CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA`, which remains the reviewed Git commit SHA bound into the signed OpenClaw evidence. Both pins must be populated from the exact reviewed build before activation.



The repository artifact `artifacts/api-server/scripts/security/issue1968-ed25519-signer.py` is installed unchanged as `/opt/cst-issue1968-signer-dev/issue1968-ed25519-signer.py`, owned by `root:root`, mode `0555`, inside a `root:root` parent directory that is not group/other writable. The dormant systemd candidate's `ConditionPathExists=` and `ExecStart=` use that exact target filename; do not rename the source to `signer.py`.

At startup the signer opens the installed artifact with `O_NOFOLLOW`, validates its immutable file custody, hashes the bytes, and requires equality with `CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_FILE_SHA256`. This SHA-256 file pin is separate from `CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA`, which is the reviewed Git commit SHA bound into the OpenClaw evidence. Both pins must be set from the exact reviewed build before activation. This mapping documents the expected path and pins only; it does not install, enable, or authorize the signer.

## Current blockers

No Issue #1968 evidence-reader socket, reader account/group, DB role, receipt trust root, or runtime binding exists. The unit is a candidate only, CST_DEV_ISSUE1968_SIGNING_ENABLED=false, the activation directory is empty, and the private key remains unused. Do not install or enable the candidate until the evidence reader and its independent review are complete and a separate activation approval is recorded.