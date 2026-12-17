# B001-04 closed Nginx boot admission — source-only candidate

**Prepared and tested for review; not installed or activated.** A source PR, CI result, or merge does not authorize installation. Use the test harness below, not the captured/candidate program entrypoints: their inherited `guarded()` function contains the existing exact-match restoration behavior.

## Scope and provenance

The reviewed PR280 recovery routes add exactly 69 bytes to the DEV vhost: one blank line and one fixed include. The installed boot hook rejects the new whole-file digest although the protected Owner Ledger location remains byte-identical and HTTP503-closed. Restoring the PR254 vhost recovered public service; the recovery include is currently inactive.

This candidate recognizes only the exact reviewed vhost/include pair. It pins the include's bytes and safe metadata as well as the vhost digest; it does not accept caller-provided hashes or normalize arbitrary edits. Include-check failure returns false directly. Original, PR252 and PR254 snapshots, all four upstream-transition rules, backup checks and exact gate-comment restoration remain intact. Old accepted snapshots do not depend on the new snippet.

Application/recovery-source baseline: [PR280](https://github.com/Travelintrips/AI-Task-Hub/pull/280), merge `3bc328c07c1084d8c222b2debfabf83d17fd56e1`. This gate-only proposal does not redeploy the app or replace DELL continuation source. SOP read: CST Global Development SOP v1.0.0, source `231636835d4d24af0f7216ce7727875c3f498f3b`.

| Object | SHA-256 |
| --- | --- |
| Captured installed precheck, `installed-precheck.baseline.py` | `b6ed317c77234a12ab2d598ce795e162ea73750d321353dac12ab8f5125718d3` |
| Proposed `gpt02-1782-failclosed-boot-precheck.candidate.py` | `a1c5d978e7dd73175141c0ab9dd9d7406ad65393b20ffc7d1182e502d043d899` |
| Trusted PR254 vhost, 50,671 bytes | `c374469b7acfc95ed63179a184d10bd0503bd48e8da4e43dae0d08d3f2d51d06` |
| Reviewed B001-04 vhost, 50,740 bytes | `bdefed9bf4f35c6dc12a5c1bcb0d51dc7960c22fa02f843603fef6396a97ba60` |
| Fixed recovery snippet, 3,268 bytes | `dbdd62263288ad8e7738924a7f8097cf43910ed1e9e7657de70a9fc88c9fd6e7` |
| Unchanged protected Owner Ledger block | `b86eeb1f21e2f89c3913565b84bb020edaf83e03a05ab7ea1c34c7c1961d11ac` |
| Unchanged systemd drop-in | `f3ecc13865f84f37f40412939e291cc52a88972481843f53e7f9e5ef2a72d226` |

Target: `/usr/local/sbin/gpt02-1782-failclosed-boot-precheck.py`. Fixed include: `/etc/nginx/snippets/ai-task-dev-batch001-recovery.conf`. Trusted backup remains `/etc/nginx/dev-ai-task.gpt02-1782-guard-backup.conf`. `review.patch` is the exact installed-to-candidate diff. No real vhost/configuration fixture or credential is committed.

The snippet has exactly three Batch001 routes: GET recovery preflight, POST B001-04 recovery claim, and POST B001-04 recovery result; no nested include. Existing dedicated-token authentication remains in force. No general bridge prefix, Owner Ledger opening, role/password/timer/signer/dispatch authority, app code or PROD configuration is changed.

## File policy

The new helper uses `O_NOFOLLOW`, `O_NONBLOCK` and `O_CLOEXEC`; requires a regular root:root file, mode0600/0644, one hard link, exact size/hash; and compares descriptor/path identity and metadata around a bounded read. Missing files, unsafe metadata/types, changed bytes, during-read replacement/mutation and relevant I/O errors reject admission.

`O_NOFOLLOW` covers the final component, not ancestors. This check is not atomic with Nginx's later open. An authorized operator must preserve trusted root-owned, non-writable ancestor directories and serialize configuration updates. The unit and trusted backup are unchanged.

## Isolated validation

CI-safe command, using synthetic closed vhosts and the committed PR280 snippet:

```sh
python3 -B scripts/dev/b00104-boot-admission/test_boot_admission.py
```

Synthetic digests and root UID/GID are fixtures in imported test modules, allowing unprivileged CI. Separate assertions pin production constants; negative tests inject unsafe owners/groups. All writes and restoration occur in temporary directories.

Optional verification reads the exact known DEV pair, verifies both hashes and the 69-byte delta, then copies bytes into temporary fixtures:

```sh
python3 -B scripts/dev/b00104-boot-admission/test_boot_admission.py \
  --baseline /etc/nginx/dev-ai-task.gpt02-1782-guard-backup.conf \
  --reviewed-vhost /etc/ai-task/recovery-handover-20261203-dell/nginx-site.with-recovery-include.bdefed9b.conf
```

Results on 2026-12-03 UTC: **14/14 synthetic groups PASS; the same14/14 using the exact read-only DEV pair PASS**. Coverage includes paired admission, unsafe/missing/changed snippets, symlink/hardlink/directory/FIFO refusal, during-read changes, unknown vhost/gate edits, old snapshots/all16 upstream combinations, backup rejection and legacy restoration. Independent source review found no blocker. Installed precheck, drop-in, trusted baseline, active DEV vhost and stored snippet hashes stayed unchanged. No service/API/DB/job operation occurred. DEV Verify runs only the CI-safe command.

## Operational authorization remains separate

The [merged Core PR1848 boot-pin repair runbook](https://github.com/Travelintrips/Core-AI-Foundation/blob/73a3f7a59b1b11584eabf72b721db41963f7bc31/docs/dev/gpt02-1782-nginx-boot-pin-repair-20261127.md) requires **new, explicit, exact-scope Owner approval** before an authorized root operator replaces this shared precheck. Generic deployment permission and silent re-pinning are insufficient.

Current Owner approval names Batch001 DELL recovery/PARTIAL/report binding. It supports this proposal and reviewed route work, but this package does not claim the separate boot-replacement approval. Final approval must identify the exact target, old/candidate hashes, reviewed source commit and closed B001-04 vhost/include pair. PR review, CI and merge are not activation.

The runbook prescribes no new cryptographic Nginx-admission signature/API. Specific GPT02_RELOCK_CST_DEV, custody and Task189 grants from [Core #1782](https://github.com/Travelintrips/Core-AI-Foundation/issues/1782) / [Hub #208](https://github.com/Travelintrips/AI-Task-Hub/issues/208) must not be reused or invented for this change.

After exact approval, follow the runbook: recheck hashes, retain exact rollback copy, install root-owned mode0700 by atomic replacement/fsync, verify closed-state precheck, `nginx -t` and protected-route HTTP503. Do not restart/reload Nginx merely to test hook installation. Keep trusted baseline and unit unchanged. Reactivating the three reviewed recovery routes is a separately identified operation using only this approved pair and the normal guarded service workflow. Until exact approval is recorded, this package remains source-only.
