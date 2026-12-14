# Issue 1968 DEV recovery hold

Source review only. Nothing here installs a unit, grants database access, starts an OTP window or changes a production system. This is the closure portion of review findings V3-01 and V3-02. The approved application PR and the operational recovery package require separate review.

The proposed hold uses the same quarantine drop-in on all six units enumerated in recovery.py. The impossible path condition blocks service and socket starts even after a reboot or recovery process failure. The drop-in does not stop an already running process. A complete installation would require independent verification of the six effective unit configurations and persistent boot registration. No installation or removal is authorized by this package.

The one-shot closes only four exact start markers, then attempts every socket and service stop, checks all six states and the local TCP listener. Its completed inactive state is expected. A missing or malformed activation record never gates stop attempts. The code assumes trusted root-only writers and Linux directory ownership. There is no claim of protection against a concurrent privileged writer. No historical record, signer evidence, OTP, window or claim is deleted. No database result can be inferred from exit zero.

The independent reader must run dormant.sql on a separately authenticated, verified DEV target. A single true value is necessary but insufficient for release. Missing roles, surviving sessions, prepared transactions, elevated attributes and memberships in either direction fail closed. Treat timeouts, SQL errors and absent output as unknown. PostgreSQL administrative grants can trigger this hold even when INHERIT and SET are disabled. Do not revoke grants automatically. A separately reviewed authority must reconcile the exact grant inventory and perform any required role shutdown.

## Evidence boundaries

* Run python3 -B test_recovery.py for stop and custody faults. The root-only test operates on temporary files. Non-root CI reports that test as skipped.
* Run bash pg-test.sh only on an isolated QA host with the pinned local PostgreSQL 17 image. It creates a disposable networkless instance with no host volume mounts. Its privileged actions apply only to synthetic roles there.
* The VM boot harness is independent of GitHub CI. It uses a guest filesystem, synthetic services and no live credentials.

Activation remains blocked. A durable expiry scheduler for an active window, independent administrator reconciliation, descriptor-safe legacy archival, fresh review and integrated signing evidence remain outside this quarantine change. No retry of ambiguous claims is permitted.
