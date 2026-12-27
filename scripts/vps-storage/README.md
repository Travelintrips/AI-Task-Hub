# DEV VPS storage metadata

The inventory remains GET-only and every item is protected. Commit metadata
is informational: a GitHub match is not deployment evidence, repository
ownership proof, Final ACK, a deletion permit, or an AI Task job ID.

The host-side proposal generator reads the validated root-owned audit
snapshot and queries the official GitHub API for full SHAs in
Travelintrips/Sport-Center-Admin. Only an unambiguous PR association for
that repository is displayed. No artifact repository config is executed.
A separate, least-privilege read-only GitHub credential is recommended for
routine operation; never mount a GitHub credential into the application.

From a reviewed source checkout on the authorized DEV host, an operator
can generate a proposal with:

    umask 077
    proposal="$(mktemp)"
    python3 -I -B scripts/vps-storage/github-metadata.py > "$proposal"

The generator only emits a proposal, and does not install anything.
After review and explicit DEV activation, the trusted host operator may
publish it atomically as root:root mode 0600 in the existing root:root
0700 audit directory, using filename verified-metadata-v1.json. Keep the
original audit and authorization controls unchanged. Refresh metadata
before its 24-hour freshness limit; stale, absent, malformed, ambiguous,
wrong-path or wrong-SHA metadata falls back to unknown. Do not use legacy
SHA-only verified-pr-map.json as provenance.

The application must not gain a GitHub token, deletion permission, or a
new runtime network dependency as part of this change.

## Scheduled publisher proposal (not an installation)

The four `deploy/hostinger/vps-storage-*.candidate` templates deliberately
are not installed/enabled service units. The publisher reads the existing
audit and refreshes the protected display snapshot every 30 minutes
without network access. The separate metadata refresher is proposed
every 12 hours, with its own GitHub credential; it never grants cleanup.
A missing image allowlist means no Docker enumeration. An invalid
approval, audit, or output custody fails closed. An old snapshot is not
made fresh by publication: the existing API's three-hour age gate still
applies. Absent/stale metadata is reported as unknown.

Before any persistent activation, independently review the exact DEV
release and integration under the official release planner and owner
approval, preserving B001-06 HOLD and all existing security gates:

- Host source scripts must be reviewed and installed under
  `/usr/local/lib/cst-dev-vps-storage` with root custody and no untrusted
  write access. Keep the existing root-only audit unchanged.
- Proposed output directory: `/var/lib/cst-dev-vps-storage-published`
  root:1000 mode 0750; `inventory.json` root:1000 mode 0640. Confirm the
  authorized DEV container's reader GID before approving. Propose a
  read-only directory bind mount to `/run/cst-dev-vps-storage` and set
  `VPS_STORAGE_INVENTORY_PATH=/run/cst-dev-vps-storage/inventory.json`
  only through separately approved release configuration. Do not bind a
  single file: atomic replacement would leave a pinned inode.
- Provision the metadata token only through the authorized operator,
  in `/etc/ai-task/dev-storage` (root:root 0700), with
  `github-metadata-token` root:root 0600. Verify the fine-grained token
  is limited to Travelintrips/Sport-Center-Admin with read-only
  Contents/Pull requests access and an expiry; token format alone cannot
  verify scope. The metadata service uses systemd LoadCredential and
  does not inherit the host's GitHub authentication. Never send the
  credential to the app or print it in logs. Leave this timer disabled
  if no dedicated credential is authorized.
- Before enabling timers, verify unit isolation on DEV, the output
  ownership and size, and the consumer's inability to write. Verify
  canonical Google Super Admin, live scoped DEV identity reader and
  fresh snapshot through the existing gated endpoint. Review rollback
  of the approved release and timer disablement.
- No mount, env, unit installation, credential provisioning, Docker
  removal, production change, task dispatch, release grant, or deletion
  permission is included in this source-only change.

## Owner-local Ed25519 public key export

The Owner can derive the public key and its SHA-256 SPKI fingerprint locally
without transferring or printing the private key. Run this command in Linux
or WSL2, not directly in Windows PowerShell. Keep the private key inside the
WSL Linux filesystem, not under `/mnt/c`, so POSIX ownership and mode 0600
can be enforced. Keep the private key on
the Owner-controlled workstation, as a regular single-link file owned by
the invoking Owner with mode 0600. Symlink paths are rejected.

    VPS_STORAGE_OWNER_PRIVATE_KEY_FILE=/absolute/local/owner-ed25519.pem \
      node scripts/vps-storage/owner-sign-permit-cli.mjs --export-public-key

The command emits only a JSON object containing `algorithm`,
`publicKeyPem`, and `fingerprintSha256`. The Owner should independently
verify the fingerprint through the approved out-of-band channel before
the public key is provisioned root-owned on the DEV host. Do not send,
upload, commit, or copy the private key to the VPS or GitHub.

The existing CLI signing mode accepts a reviewed permit payload file and
uses the same Owner-local key custody checks. Public-key export does not
issue a permit, activate the host verifier, or authorize resource deletion.
