# Task #200 CST-DEV runtime activation

Target: Supabase project `xssrfshdrtdfupgqwfdw`, database `postgres`, PostgreSQL 17.

## Forward sequence

1. Apply the reviewed migration only to CST-DEV. It creates six NOLOGIN roles and two immutable ledgers. Temporary SET memberships are revoked before commit.
2. Establish at-rest protection for the credential-encryption key before creating any real credential. Host preflight found TPM2 credential encryption unsupported and `/var/lib/systemd/credential.secret` on an unencrypted ext4 root volume. The synthetic host-key encrypt/decrypt probe passed, but is NOT sufficient for real signer/database secrets. Require an encrypted root/credential volume or an approved external hardware-backed KMS before proceeding.
3. Provision four separate short-lived login credentials for Decision Writer, Owner Reader, Issuer Reader and Grant Issuer. Each has connection limit 1, NOINHERIT, no role memberships, no create/super/bypass privileges, and bounded expiry. Store each DSN separately with systemd encrypted credentials.
4. Generate independent Ed25519 Owner and Issuer keys. Encrypt each private key separately. Store only public keys and SHA-256 pins in the signer pin credentials.
5. Install the exact reviewed runtime source snapshot at `/opt/ai-task-hub` from the merged commit. Verify its commit and file hashes. Do not point systemd into `/root` or a mutable checkout. The service units call `/opt/ai-task-hub/scripts/...` and use the pinned PostgreSQL driver at `/opt/gpt02-reader-runtime/node_modules/pg`.
6. Install the four reviewed systemd service/socket pairs. Each socket unit creates `/run/gpt02-prepare` with `DirectoryMode=0750`; verify the directory owner/group and mode after socket activation. Install root-owned peer policy pinned to the exact post-deploy app container cgroup v2 scope, UID 1000 and GID 1000.
7. Deploy the exact reviewed DEV image with the socket-only overlay, preserving all existing B00106/Issue1947 HOLD overlays. Do not enable any worker, dispatcher, OTP or execution path.
8. Start the four sockets and test each RPC through the actual app container. First verify denied/no-effect requests, then verify authenticated Owner decision, dual signature and one-time Grant receipt.
9. Keep existing `gpt02_core_prep_login` NOLOGIN. A separate, one-time <=180-second Core preparer credential and independent relock are a later, separate gate.
10. Only after that separate preparation authorization, prepare Task #200 and verify atomic grant consumption, no command/dispatch, and independent Final ACK.

## Rollback

Rollback is allowed only before any decision, grant, Task #200 preparation or execution evidence exists. It refuses otherwise and never removes the existing generic Core preparer or relock function. Stop all sockets and close all four service logins before running the rollback candidate.
