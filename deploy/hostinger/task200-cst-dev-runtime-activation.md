# Task #200 CST-DEV runtime activation

Target: Supabase project `xssrfshdrtdfupgqwfdw`, database `postgres`, PostgreSQL 17.

## Forward sequence

1. Verify the reviewed hosted CST-DEV migration is recorded and the existing scoped roles and immutable ledgers match the reviewed contract. Do not replay an already applied migration or replace the existing roles.
2. Resolve and independently review the WIF bootstrap handoff described below before any live credential creation. The existing temporary bootstrap artifacts are not an approved runtime delivery mechanism. Do not place client private keys on the unencrypted root filesystem.
3. After a supported administrator provisioning operation and exact release authorization are independently verified, provision four separate bounded login credentials for Decision Writer, Owner Reader, Issuer Reader and Grant Issuer. Each has connection limit 1, NOINHERIT, no role memberships, no create/super/bypass privileges, and bounded expiry. The four existing role-specific Secret Manager containers are the only proposed DSN stores; the candidate has no local DSN fallback. No live password operation is performed or authorized by this source proposal.
4. After approval of the same protected handoff, use independent Ed25519 Owner and Issuer private material in their respective CMEK-protected Secret Manager containers. Independently provision public-key pins; the runtime checks the remote pins against the local public pins, not the reverse.
5. Install the exact reviewed runtime source snapshot at `/opt/ai-task-hub` from the merged commit. Verify its commit and file hashes. Do not point systemd into `/root` or a mutable checkout. The service units call `/opt/ai-task-hub/scripts/...` and use the pinned PostgreSQL driver at `/opt/gpt02-reader-runtime/node_modules/pg`.
6. Install the four reviewed systemd service/socket pairs. Each socket unit creates `/run/gpt02-prepare` with `DirectoryMode=0750`; verify the directory owner/group and mode after socket activation. Install root-owned peer policy pinned to the exact post-deploy app container cgroup v2 scope, UID 1000 and GID 1000.
7. Deploy the exact reviewed DEV image with the socket-only overlay, preserving all existing B00106/Issue1947 HOLD overlays. Do not enable any worker, dispatcher, OTP or execution path.
8. Start the four sockets and test each RPC through the actual app container. First verify denied/no-effect requests, then verify authenticated Owner decision, dual signature and one-time Grant receipt.
9. Keep existing `gpt02_core_prep_login` NOLOGIN. A separate, one-time <=180-second Core preparer credential and independent relock are a later, separate gate.
10. Only after that separate preparation authorization, prepare Task #200 and verify atomic grant consumption, no command/dispatch, and independent Final ACK.

## WIF handoff review contract (proposal, not activation)

The candidate uses the existing role-specific X.509 workload identities, HSM-backed CA and CMEK-protected Secret Manager. The four service templates select Secret Manager; only Owner and Issuer select the PEM signer implementation, which obtains the private material from their own Secret Manager bundle (not a local signer key).

- A separately approved, authenticated operator handoff must deliver the short-lived role-specific X.509 certificate and matching client key to a dedicated transient runtime credential source. The proposed source paths in the unit candidates are not an implemented or authorized delivery mechanism. Confirm the source filesystem is volatile memory, the parent and role directories are protected from untrusted users, files are exclusively owned by the trusted delivery operator with private-key permissions restricted, and there are no links, persistent copies, or cross-role access. Never reuse the previous bootstrap files.
- The independent reviewer must verify the delivery actor and issuer, exact role identity and key/certificate binding, certificate validity for the approved bounded window, the intended service-account and secret scope, the approved source revision, and that the protected path is available to systemd without exposing secret values. Test absence, invalid identity/expiry, permission denial and cleanup using disposable synthetic material; no actual credential or secret version is required to review the source candidate.
- Only an explicitly authorized supported administrator provisioning operation may synchronize each database credential with its role-specific protected secret. The earlier denied provisioning operation must not be retried through an alternate SQL, API or CLI path. Verify direct CST-DEV database identity and TLS, role scope, independent signer pins, and runtime handoff before any release activation. No credential payload is recorded in review evidence.
- Define and independently verify the cleanup/relock path before any preparation: stop access at the end of the approved window, remove transient delivery material, close the service sessions and verify their closure and the existing preparation relock. Fail closed on missing input, expired credential, role mismatch or unknown result; no retry of an unknown preparation outcome.
- Review must record the exact proposed configuration and delivery procedure, the authorized operator and the actual protected delivery mechanism. A source/CI PASS is not evidence of live delivery or release approval. The release manifest remains HOLD. No credentials, secret versions, role activation, service start, preparation, dispatch, worker or PROD change is included in this proposal.

## Rollback

Rollback is allowed only before any decision, grant, Task #200 preparation or execution evidence exists. It refuses otherwise and never removes the existing generic Core preparer or relock function. Stop all sockets and close all four service logins before running the rollback candidate.
