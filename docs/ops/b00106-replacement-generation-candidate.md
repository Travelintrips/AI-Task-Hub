# B001-06 CST-DEV replacement generation — source-only checkpoint

Base: `65ffdc029a5f9f4b84eca7759408108943b9f371` (PR 464).
SOP: CST Global Development SOP 1.1.0 (13 December 2026), Core-AI-Foundation commit
`296a332abe86e60e3e88c3d014c3909a4bfcb257`.
Classification: critical recovery, auth and DB boundary. Human review remains required.

The original parent stays quarantined. The archived successor
`279452c5-0ba9-4ddc-8666-b4bd6aa58819` stays FAILED with its existing three events.
Its third event is an administrative disposition, **not** a native worker proof.
Do not invoke the old lifecycle on that archive. Do not change old receipts or leases.

## Implemented contract

One fixed second-generation DEV operation, `6e65c1b6-1881-4d1d-9804-ad9a188bfe0a`,
has its own idempotency key, external ID, callback, reservation event ID and
reservation action `APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1`.
The identity is a new source-only candidate, not a reserved database row.

The candidate manifest binds the pinned incident scope, original first-two-event
digest, resulting archive history and receipt, parent history/fence, predecessor
acceptance, new source SHA, review digest and new exclusion digest. It is
deterministic and never grants reservation, claim, execution, result or ACK.
The input is structural evidence only, not caller-authenticated authority.

## Remaining gates

1. Independently authenticated read-only DB adapter must build the projected
   archive snapshot from actual fixed queries under the existing scoped role.
   Validate genuine parent and predecessor facts and verify all old workers
   are excluded. Obtain explicit review for any required new RLS/connector scope.
2. Bind a new action and exact manifest to an authenticated Owner session and
   purpose-bound one-shot durable consent (no old V4 OTP/consent reuse).
   Verify exactly one replacement, using existing schema and unique key under
   transaction locks; a conflicting row fails closed. Nothing in this patch
   provides an INSERT endpoint or expands a writer permission.
3. Independently verify persisted reservation, a fresh claim and native
   execution from the existing approved facility. Review origin authentication
   and ensure distinct receiver and signing authority.
4. Verify independent result/ACK and Owner final functional acceptance through
   the correct generation, without mutating historical parent bridge events.
   Keep B001-07, all old worker paths and PROD unchanged until separately approved.

Do not use this proposal as a deployment or runtime authority.
No DB/OTP/worker activation, new schema, key enrollment, Windows policy change,
or service configuration is included.

## Local verification

```sh
node --test artifacts/api-server/src/lib/b00106-replacement-generation.test.mjs
```

The fixture deliberately models only projected archive data. Its passing tests
confirm contract behavior; they are not actual DB readback, CI, native evidence,
or a live release. Release decision: **NO_GO**.

## Archive reader candidate (PR 466 follow-up)

`scripts/dev/b00106-replacement-archive-reader.mjs` adds an unmounted,
default-OFF read-only entrypoint using the existing authenticated observer
connector, exact scoped RLS fingerprint and parent database fence. It reads
only the historical successor, the parent and the B001-05 predecessor inside
one REPEATABLE READ READ ONLY transaction. It verifies the original reservation
and claim, both event-history digests, the terminal administrative receipt,
and the parent and predecessor bindings. It rolls back and closes the
connection before returning a digest-only report.

The entrypoint requires explicit DEV-only admission:
`APP_ENV=development`, `NODE_ENV=development`,
`B00106_REPLACEMENT_ARCHIVE_READ_ENABLED=true` and the existing
`B00106_LINUX_FIXED_DB_ADAPTER_ENABLED=true`, plus the existing independently
provided observer systemd credential and TLS/RLS checks. These are conditions
for future reviewed operation, not authorization to enable them. Test/fixture
contexts and caller-supplied input are refused. No changes to the existing
connector, roles, RLS, credentials or service configuration are included.
The existing restrictive session policies permit only parent sessions. The
archived successor's session count is therefore **unknown**, never zero:
the historical projection uses null, and the report marks archivedSessionsVerified
false. The full proposal contract still requires an actual zero count; it
rejects this partial readback. Absence of a new generation outside the current
RLS scope and OS process exclusion also remain unverified. Obtain separately
approved evidence for these checks; no policy expansion is part of this PR. Release remains NO_GO.

Source QA (no live DB):
```sh
node --test artifacts/api-server/src/lib/b00106-replacement-generation.test.mjs \
  scripts/dev/b00106-replacement-archive-reader.test.mjs
```

This verifies the projection and negative/default-OFF behavior, not the live
authenticated connection or execution of the SQL against CST-DEV. A fresh
independent review and an authorized read-only verification are required before
using the entrypoint on the server. Do not re-run archival apply.
