# B001-06 — Keputusan Owner: integrasi skema aplikasi QA

25 Desember 2026 WIB · #483 JOB-05 · CST-DEV target, QA lokal saja · HOLD · 0 percobaan transport tambahan.

**Keputusan yang direkomendasikan:** terima bukti integrasi kontrak skema sebagai PASS teknis terisolasi, bukan izin eksekusi. #599 dan #601 tetap berlaku. Tidak ada replay #587, reservasi baru di DEV, klaim, execution, hasil, ACK, merge, deployment, OTP, worker atau perubahan PROD.

## SOP_READ dan checkpoint

ChatGPT · 25 Desember 2026 WIB · JOB-05 / B001-06 · Travelintrips/AI-Task-Hub · base `d7fcd745ca15a9cf96b25b04a671f14ddc9c74db` · AGENTS.md blob `1d0ea5cd10566adc0b0ca2167edae01543b80ef2` · CST SOP 1.2.0 Core-AI-Foundation@97c80530878f8a625d02fa17ad703f823ff1ca23. Scope: schema QA, advisory Owner, no runtime authority. Protection #601 (HEAD 9372a49f81df58ac769a4679efc3f68e42bc1d5c) APPROVED bizportal, open/unmerged. Prior SQLite 5/5 and model PostgreSQL 6/6 retained; no old assertion suite was executed.

## Source and proof

DELL, CST-B00106-Ubuntu-24.04, Docker existing image postgres:17-alpine, server 17.12. Disposable cluster, network mode `none`, port bindings `{}`, tmpfs data, per-test container, socket-only psql, no supplied database URL. No application server, producer, receiver, or external transport was started. Local log `B00106_APP_SCHEMA_QA_PASS_HOLD_NO_GRANTS`, `QA_DONE`, `QA_EXIT=0`.

The pinned source registry migration `supabase/migrations/20261013154257_ai_task_unified_job_registry.sql` and existing refresh V1/V2 + G3 ledger fixture DDL were applied only inside the disposable cluster; existing setup statements seed earlier synthetic history. No changed DDL or added permanent schema. The application jobs, job_events, sessions and replacement_refresh_consumption tables, FK, deferred matching trigger and forced ledger RLS are used.

- [Test SQL](../../scripts/tests/b00106-self-recovery-app-schema-qa.sql)
- [Reproduction runner](../../scripts/dev/test-b00106-self-recovery-app-schema-pg17.sh)
- [Previous model decision](b00106-self-recovery-pg-owner.md)
- [Archived reconciliation manifest #598](https://github.com/Travelintrips/AI-Task-Hub/blob/c3b44647d958df1f113daa185f050a08af9b8603/docs/ops/b00106-589-reconciliation.json)

The exact existing successor and receipt IDs are copied from #598. The original reservation and archival hash pins remain in #598 and earlier QA; original payload bytes, ledger records, signatures, timestamps, consent and lease token are NOT available in this fixture. The row digest is generated over synthetic application rows, NOT a reconstruction or verification of the historical canonical reservation digest. The old lease is simulated expired. No historical non-commit assertion is made.

| New integration checks | Evidence |
| --- | --- |
| 1. Registry & G3 ledger exact successor/receipt join; real schema constraints and RLS metadata | PASS |
| 2. Unresolved historical evidence | HOLD / PASS |
| 3. Synthetic complete evidence yields repeatable Owner advisory only | READY_FOR_OWNER_SIMULATION / PASS |
| 4. Different source row digest or stale observation | HOLD / PASS |
| 5. Application event-history drift, rolled back after check | HOLD / PASS |
| 6. All baseline jobs, reservation ledger and event rows unchanged (bidirectional set comparison) | PASS |

Observed log excerpt:

```
none {}
17.12
PASS 1 actual registry and G3 ledger constraints bind copied successor and receipt
PASS 2 unresolved historical data remains HOLD
PASS 3 fully synthetic evidence yields repeatable advisory only
PASS 4 row digest and freshness fail closed
PASS 5 application history drift blocks advisory
PASS 6 reservation, job, event history and ledger unchanged
B00106_APP_SCHEMA_QA_PASS_HOLD_NO_GRANTS
QA_DONE
QA_EXIT=0
```

Reproduction: `bash scripts/dev/test-b00106-self-recovery-app-schema-pg17.sh` on a QA-only Docker host with postgres:17-alpine already installed. The executed SQL stream was assembled from the same source/setup statements and executed through a socket in a network-isolated container; the packaged bash runner itself was not run verbatim. Official CI not run for this test-only branch; no broad CI rerun merely for advisory evidence.

## Limits and Owner decision

This is a copy of the relevant **repository-defined** schema, not an authenticated DEV schema dump. The SQL advisory is a pg_temp function, not runtime integration or a persistence/dispatch connector. It makes no application write on either decision. Forced RLS metadata/constraints are checked; no live authenticated role, independent observer/receiver, network-loss/commit proof, or actual E2E/ACK was tested. The old positive simulated data is not a proof that any writer rolled back, external side effect was absent, or pending delivery is fenced. No new live transition is proposed; #601 denies the spent identities.

Accept only the limited QA result. For any later live decision use authenticated evidence specified by #599; do not broaden consent based on synthetic evidence. Master Checklist remains 53/58 (91.4%), execution DEV HOLD and final ACK PENDING. No change to any previously approved path. Rollback of this QA-only candidate: discard the test branch; no runtime changes to revert.
