# B001-06 — issuer connection read-only gate, CST-DEV

## Actual root cause

The intended issuer role `ai_task_b00106_v2_owner_issuer_dev` is **NOLOGIN** on CST-DEV and has **no INSERT permission** or applicable policy on `ai_task_bridge.b00106_owner_otp_issue_reservations`. A direct issuer session therefore cannot yet exist. The available administrative `postgres` session has TLSv1.3, but as a superuser it has broad SELECT/INSERT/UPDATE/DELETE permissions and is **not acceptable** as an OTP issuer. This is observed via read-only SQL in project `xssrfshdrtdfupgqwfdw`, not assumed from mocks.

## Source change

`b00106-issuer-direct-readiness.mjs` runs a single SELECT with `current_user` and `session_user`, checks TLS state/version via `pg_stat_ssl`, requires an unprivileged direct-login issuer, `ENABLE+FORCE RLS`, one INSERT RLS policy, exactly one-table INSERT and **no SELECT/UPDATE/DELETE**. It always returns `NO_GO` regardless of read-only readiness. The existing `reserveB00106OwnerOtpIssueOnce` now **requires that check on the same client before an INSERT**, rejecting postgres, SET ROLE substitution, non-TLS and NOLOGIN even when an injected client reports a successful write.

PostgreSQL-side TLS reporting **does not prove the client has pinned a trusted CA or verified the hostname**. The host must separately establish a direct TLS connection using verified CA and credentials protected outside the source/CLI; `proofFromAuthenticatedClientOnly:false` and `tlsCaPinAuthenticatedByThisModule:false` document that boundary. Source tests use synthetic clients, not a real issuer login.

## Operational gate

No password is generated, no role altered to LOGIN, no GRANT or RLS policy issued, no SMTP or OTP sent, no Owner approval/claim/worker/ACK. **Do not reuse** `postgres`, `engineering_owner_otp_dev_login`, or the broadly connected `aicore_dev_runtime` to bypass the issuer gate. A dedicated runtime credential and independent reviewer/Owner session proof must be provisioned before actual DEV OTP use. Active CST-DEV/PROD unchanged. Decision `NO_GO_DIRECT_ISSUER_LOGIN_TLS_RLS_NOT_READY`.
