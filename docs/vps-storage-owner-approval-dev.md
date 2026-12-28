# VPS Storage Owner approval (CST-DEV)

This workflow verifies a one-resource Owner signature, consumes its nonce using the
INSERT-only PostgreSQL role, and records two fsynced **synthetic no-op** receipts.
It does not call Docker, a host socket, or any deletion operation.

## Runtime prerequisites

1. Apply the exact reviewed CST-DEV nonce-ledger and INSERT-only role migrations.
2. Keep the trusted-key source at `/etc/ai-task/vps-storage-deletion/trusted-keys.json`.
3. As root, run `scripts/dev/prepare-vps-storage-owner-approval-runtime.sh`. It creates:
   - root-owned `0440` public trust config under `/etc/ai-task/vps-storage-deletion/runtime`, group-readable by container GID 1000;
   - API-owned `0700` receipt directory `/var/lib/cst-dev-vps-storage-api-receipts`.
4. Add `docker-compose.development.vps-storage-owner-approval.yml` as an overlay.
   The feature flag defaults to `false`; enable only in an approved CST-DEV release.
5. Set `VPS_STORAGE_OWNER_APPROVAL_ENABLED=true` only for the approved DEV release.
   Never add this overlay to PROD.

## Panel flow

1. Select exactly one item in the current preview.
2. Click **Buat payload tanda tangan Owner** and save the JSON from Downloads.
3. Run the displayed DELL command. It uses the Owner private key at
   `/home/ubuntu/.config/cst/vps-storage/owner-ed25519.pem` through the WSL UNC path.
   The signer checks UID 1000, mode 0600, single link, Ed25519 type, CST-DEV scope,
   one operation, snapshot digests and a maximum five-minute lifetime.
4. Upload the resulting `*.signed.json` envelope and click **Verifikasi approval & catat receipt**.

The API re-reads the live inventory and requires the same resource fingerprint and
preview digest, verifies the trusted Owner key, binds the signed approver to the
authenticated Google-verified Super Admin, consumes the nonce via
`SET LOCAL ROLE vps_storage_nonce_writer_dev`, and writes intent/completion
receipts. A stale snapshot or replay is rejected.

## Safety boundaries

- The endpoint returns `resourceOperations: 0` and `deletionEnabled: false`.
- No Docker, socket, or delete adapter is imported by the route.
- The private key is never sent to the API.
- The API receipt directory is separate from the existing root-owned manual-test receipts.
- A successful approval simulation does not grant or execute manual deletion.
- No PROD configuration or database is used.
