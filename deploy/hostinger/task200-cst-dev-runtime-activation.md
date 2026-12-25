# Task #200 CST-DEV runtime activation
Target: Supabase project `xssrfshdrtdfupgqwfdw`, database `postgres`, PostgreSQL 17.

1. Apply the reviewed migration only to CST-DEV. It creates six NOLOGIN roles and two immutable ledgers. Temporary SET memberships are revoked before commit.
2. Provision four separate short-lived login credentials for decision writer, Owner reader, Issuer reader and Grant issuer. Each is connection limit 1, NOINHERIT, no memberships, no create/super/bypass privileges, and bounded expiry. Store each DSN separately with systemd encrypted credentials.
3. Generate independent Ed25519 Owner and Issuer keys. Encrypt each private key separately. Store only public keys and SHA-256 pins in the signer pin credentials.
4. Install four reviewed systemd service/socket pairs. Install root-owned peer policy pinned to the exact current app container cgroup v2, UID 1000, GID 1000.
5. Deploy exact reviewed DEV image with socket-only mount and preserve all existing B00106/Issue1947 HOLD overlays. No worker, OTP, or dispatcher activation.
6. Verify denied/no-effect RPC first, then authenticated Owner decision, dual signature and one-time grant receipt.
8. Keep existing `gpt02_core_prep_login` NOLOGIN. A separate, <=180-second one-time Core preparer lease is a distinct later gate.
9. Only after separate Core preparation authorization, prepare Task #200 and verify atomic grant consumption, no dispatch, and independent Final ACK.

Rollback is allowed only before any decision/grant/preparation evidence exists. It refuses otherwise and never removes the existing generic Core preparer or relock function.
