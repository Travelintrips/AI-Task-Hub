# B001-05 exact DEV boot and transport proposal

Status: **source-only; not installed, included, activated or approved**.
This follows completed B001-04 and PR281. B001-04 approval does not authorize
this additional FAILED recovery scope.

## Concrete proposed delta

The proposed vhost adds exactly 73 bytes immediately after the existing B004
include, in the same existing DEV HTTPS server:

```nginx
    include /etc/nginx/snippets/ai-task-dev-b00105-failed-recovery.conf;
```

The whole-file pin includes that line's placement. Both B004 and B005 snippets
must pass their independent exact byte and metadata checks. Unknown changes,
relocated/duplicated includes, or an untrusted/missing snippet remain denied.
The protected Owner Ledger location remains closed. Its source block, the
original backup, systemd drop-in and all earlier approved snapshot branches
are unchanged.

| Artifact | Baseline/current SHA256 | Proposed SHA256 |
|---|---|---|
| Installed boot precheck | a1c5d978e7dd73175141c0ab9dd9d7406ad65393b20ffc7d1182e502d043d899 | 39d8f353ea24ed54a45178cc698d32aacc6ab37415d2ea3e070a6edecbe51457 |
| DEV vhost | bdefed9bf4f35c6dc12a5c1bcb0d51dc7960c22fa02f843603fef6396a97ba60 | 65279449b8db413e3ff2f23c33290a87d4d47077235cdf1375cf119ed98e3e1c |
| B004 include | dbdd62263288ad8e7738924a7f8097cf43910ed1e9e7657de70a9fc88c9fd6e7 | unchanged |
| B005 include | absent from active config | f79c2640e992f44dc94d3860232ed8d8943a968f5e3eb2d3d6185a9bf92b4f95 |

The existing vhost is 50,740 bytes; the proposed vhost is 50,813 bytes.
B004's include is 3,268 bytes; B005's is 3,348 bytes.
Exact pins are also machine-readable in
`scripts/dev/b00105-boot-admission/admission-manifest.PROPOSED.json`.


## Exact proposed public paths

All three are under the existing DEV host and original Batch001
`cca69bba-0582-474b-aec8-1c478afbf09e`.


| Method | Path |
|---|---|
| GET | /api/bridge/dev/batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-05/failed-recovery-preflight |
| POST | /api/bridge/dev/batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-05/failed-recovery-claim |
| POST | /api/bridge/dev/batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-05/failed-recovery-result |

The snippet forwards the existing dedicated recovery header to the canonical
API at 127.0.0.1:18181; Authorization and Cookie are cleared. Wrong methods
return 405. It exposes no normal producer registration/claim/fail route and no
independent ACK route. The normal producer remains internal to the VPS.
Registration, Owner linking and guarded outbox dispatch are separately required.

The backend remains disabled unless the additional B005 flag and real admission
reference are set, alongside the existing exact DEV/batch/DELL binding.
Changing an admission reference is not a substitute for obtaining authorization.

## Review and validation

The candidate starts from the exact installed PR281 precheck. The reviewed
source change adds one closed snapshot branch that requires both exact includes,
and factors the existing descriptor/metadata check into a shared private helper.
The B004 wrapper keeps its original pins and semantics.

Fourteen policy tests cover the proposed pair, missing/mutated include bytes,
symlink/hardlink/FIFO rejection, root ownership and file modes, file replacement
and observed metadata changes during reads, unknown vhost edits, closed-gate
restoration rules, previous snapshots and all sixteen upstream-transition
combinations. Fixtures write only temporary files. Metadata checks establish
a stable observed file identity; they do not claim an atomic Nginx consumption
transaction or protection against an administrator changing root-owned files.

The same fourteen tests pass with synthetic fixtures and read-only copies of
the exact proposed DEV pair. These are fourteen distinct tests, not twenty-eight.
The same-inode fixture explicitly advances mtime by one millisecond to avoid
depending on host timestamp resolution. The candidate's policy was not changed
to satisfy that fixture.

An isolated Nginx configuration including both committed snippets passed
`nginx -t` with no service start, stop or reload.


Run the repository policy suite:

```bash
python3 -B scripts/dev/b00105-boot-admission/test_boot_admission.py
```


A reviewer can independently reconstruct the proposed vhost from a read-only
copy with the pinned B004 SHA, by inserting one newline and the fixed B005
include immediately after the unique B004 include. Verify the proposed SHA
before passing both copies as `--baseline` and `--reviewed-vhost`.

Never execute this candidate against live default paths merely as a fixture test.

## Activation sequence after exact Owner approval

The final approval package must identify the reviewed source commit/PR, the
four pins above, the added FAILED scenario, and the real initial/recovery/ACK
procedure. Source preparation and tests do not activate it.

1. Re-read the exact installed gate, active DEV vhost, B004 include, unchanged
   trusted backup and systemd drop-in. If any expected byte or protected block
   differs, stop and reconcile; do not normalize or widen the pin.
2. Merge only the reviewed source after its required CI and independent review.
   Deploy the reviewed app revision using the existing DEV workflow. Pin the
   actual DELL source manifest to that revision and verify health/readiness.
3. Record the Owner approval reference in the existing protected DEV runtime
   configuration when enabling the exact B005 scope. Do not rotate the existing
   recovery token or distribute producer/ACK credentials to DELL.
4. Save the current installed gate and current B004 vhost as exact private
   rollback copies. Install the proposed gate atomically, root:root mode0700.
   Run its direct check while the old B004 vhost is still active; require
   PASS_GATE_CLOSED. This does not require a service restart.
5. Install only the reviewed B005 snippet bytes at the fixed path,
   root:root mode0644, regular file with one link. Construct the proposed vhost
   from the pinned current B004 bytes, verify its full digest and closed protected
   block, then atomically replace only the DEV vhost, preserving root:root0600.
6. Require direct gate PASS_GATE_CLOSED and `nginx -t` before one normal reload.

   Preserve the trusted backup and drop-in. Verify Nginx active, public health200,
   readiness200/databaseok, and protected Owner Ledger503.
7. From DELL, verify authenticated exact B005 preflight, unauthenticated401,
   wrong-method405, and the unchanged denial of broad worker routes. A preflight
   must not claim a job. Reconcile real batch state before starting phase1.
8. Follow the separate initial orchestration runbook: real registration, Owner
   linking, guarded enqueue/dispatch, actual native failure evidence and official
   failure receipt. Wait for natural normal lease expiry. Then allow one recovery,
   independently verify its evidence and ACK, and use functional Owner acceptance.
   Do not rerun B004.

If a check fails before reload, restore the exact B004 vhost and gate from the
sealed copies and leave the additional scope inactive. If this activation has
already reloaded, restore the exact previous bytes, validate, and perform only
the necessary rollback reload. Never replace the pinned backup to make a failing
candidate pass.

## Authorization boundaries

This proposal changes only the existing DEV AI Task service and the existing
B001-05 lifecycle. It requests no new database role or grant, no production
change, no new job, no external provider and no live outbound message.
The service's current database role does not replace the Owner, producer,
recovery-worker or independent-receiver checks.
