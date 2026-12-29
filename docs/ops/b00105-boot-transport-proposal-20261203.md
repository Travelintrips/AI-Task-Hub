# B001-05 exact DEV boot and transport compatibility

Status: **source compatibility repair for the approved B001-05 scope; not installed**.
The app and DELL worker release remain
44c9620153b81aac73670fc5566b427047e22490 from PR282. This follow-up changes only
the B005 boot candidate, captured baseline, policy fixtures, manifest and docs.

## Why the candidate must follow the installed window policy

At preparation, the installed precheck had SHA256
83adf6d6cb94eab7598b9d885614b8eeaebd35d2f7e019e447ec85a10a8e08a7 (9,873 bytes).
It uses the current-window snapshot at
/etc/nginx/dev-ai-task.gpt02-1782-window-backup.conf while preserving the
historical PR254 backup. The former PR282 candidate 39d8f353... was based on
the older a1c5d978... script and would replace those installed window rules.
That former candidate is superseded and must not be installed.

The exact installed source is captured without normalization in
scripts/dev/b00105-boot-admission/installed-precheck.window-baseline.py.
The new candidate starts from this behavior and adds only the already-reviewed
B005 closed vhost and its second exact snippet check. The shared snippet reader
keeps the installed descriptor, metadata and byte validation.

The installed window rules are preserved:

- A reviewed closed active vhost passes without a window file only when
  os.path.lexists(window) is false.
- A present window file must be a trusted root-owned regular file, one link,
  mode 0600, bounded size, and a reviewed closed snapshot.
- If either closed snapshot includes B004, the active and window bytes must
  match exactly. Every admitted B005 snapshot also contains the B004 include,
  so this rule protects B004/B005 upgrades and downgrades in both directions.
- An open marker is restored only from the exact matching current closed window.
  A mismatched, invalid or missing window remains denied.
- The historical PR254 backup and the close-only/negative-window utilities are
  untouched. This source repair neither creates nor removes a live window file.

## Concrete configuration pins

The proposed DEV HTTPS vhost adds exactly 73 bytes immediately after the existing
B004 include, preserving the placement of every other byte:

~~~nginx
    include /etc/nginx/snippets/ai-task-dev-b00105-failed-recovery.conf;
~~~

| Artifact | Baseline/current SHA256 | Proposed SHA256 |
|---|---|---|
| Installed boot precheck | 83adf6d6cb94eab7598b9d885614b8eeaebd35d2f7e019e447ec85a10a8e08a7 | c1b854f64e35f6024316c280ddaa115a7bdfd48e7a392da0cf34f786b8dd852a |
| DEV vhost | bdefed9bf4f35c6dc12a5c1bcb0d51dc7960c22fa02f843603fef6396a97ba60 | 65279449b8db413e3ff2f23c33290a87d4d47077235cdf1375cf119ed98e3e1c |
| B004 include | dbdd62263288ad8e7738924a7f8097cf43910ed1e9e7657de70a9fc88c9fd6e7 | unchanged |
| B005 include | absent from active config | f79c2640e992f44dc94d3860232ed8d8943a968f5e3eb2d3d6185a9bf92b4f95 |
| Historical PR254 backup | c374469b7acfc95ed63179a184d10bd0503bd48e8da4e43dae0d08d3f2d51d06 | unchanged |

The candidate is 11,184 bytes. The active vhost is 50,740 bytes; the proposed
vhost is 50,813 bytes. B004's include is 3,268 bytes and B005's is 3,348 bytes.
Machine-readable pins are in
scripts/dev/b00105-boot-admission/admission-manifest.PROPOSED.json.

Both include files must independently pass their exact byte and metadata
checks. Unknown edits, relocated/duplicated includes, changed Owner Ledger gate
or an untrusted/missing snippet remain denied.

## Exact proposed public paths

All three are on the existing DEV host and existing Batch001:

| Method | Path |
|---|---|
| GET | /api/bridge/dev/batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-05/failed-recovery-preflight |
| POST | /api/bridge/dev/batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-05/failed-recovery-claim |
| POST | /api/bridge/dev/batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-05/failed-recovery-result |

The unchanged proposed snippet forwards only the dedicated recovery header to
127.0.0.1:18181, clears Authorization/Cookie, and denies wrong methods with 405.
It exposes no normal producer or independent ACK route. The additional B005
runtime flag and real admission reference are still required. This follow-up
does not change those API/worker admission rules, credentials or database grants.

## Verification

Seventeen distinct policy tests pass with synthetic fixtures and again with
read-only copies of the exact current B004/proposed B005 vhost pair. These are
the same 17 tests in two modes, not 34 independent tests. All writes occur in
temporary directories; no test invokes the candidate against live default paths.

Coverage includes both pinned snippets, byte/metadata/link/FIFO changes, stable
observed identities, unknown vhost edits, earlier snapshot/upstream branches,
current B004 without a window, all legacy/B004/B005 window mismatch directions,
matching closed/open snapshot restoration, and rejection of present invalid,
untrusted or broken-symlink windows. The same-inode test explicitly advances
mtime 1 ms to avoid depending on host clock resolution. Metadata stability is an
observed identity check, not an atomic transaction with later Nginx reads.

~~~bash
python3 -B scripts/dev/b00105-boot-admission/test_boot_admission.py
~~~

The exact-pair mode additionally takes --baseline and --reviewed-vhost files,
checks both full hashes and reconstructs the exact 73-byte adjacent include delta.
The two Nginx snippets are unchanged from PR282, whose isolated Nginx syntax
check passed. No extra service action is needed to test this Python policy.

## Installation sequence under the existing B001-05 approval

1. Finish deploying the reviewed app 44c9620 before merging this boot-only
   follow-up, so the DELL manifest and app remain pinned to 44c9620. Require the
   follow-up's independent review and CI before installing its candidate.
2. Immediately re-read the installed gate, active vhost, both snippet sources,
   historical backup, systemd drop-in and protected Owner Ledger block. Require
   the exact pins above. If the installed 83ad source changes again, stop and
   reconcile that source instead of overwriting its rules.
3. Verify no active bounded window and no present current-window backup before
   the vhost transition. If a window file appears, coordinate with its existing
   lifecycle owner. Do not remove, replace or rewrite it to force B005 admission.
4. Save exact 83ad gate and B004 vhost as private rollback copies, distinct from
   the historical and current-window backups. Atomically install the new candidate
   root:root 0700. While B004 remains active and no window exists, require the
   direct gate result PASS_GATE_CLOSED; no service restart is required.
5. Install the unchanged B005 snippet at its fixed path, root:root 0644, regular
   file with one link. Recheck gate/window/vhost prerequisites, reconstruct the
   exact proposed vhost, verify full hash and unchanged protected block, then
   atomically replace only the DEV vhost, root:root 0600.
6. Require direct gate PASS_GATE_CLOSED and nginx -t before one normal reload.
   Preserve the historical backup, window lifecycle and systemd drop-in. Verify
   Nginx active, public health 200 and expected app 44c SHA, readiness 200/databaseok,
   protected Owner Ledger 503, and scoped DELL preflight/method/auth denials.
7. Use the existing initial orchestration runbook and actual worker evidence.
   A preflight never claims. Normal producer/ACK authority stays on VPS; no B004
   rerun, new job, new provider or outward message is introduced.

If this transition fails, restore only this operation's sealed gate/vhost copies
after reconciling any concurrent window activity. Validate the restored config;
reload only if required to undo this operation's reload. Do not alter the
historical/current-window snapshots, close-only tools or timers as a workaround.
