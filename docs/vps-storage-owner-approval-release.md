# CST-DEV VPS Storage Owner approval release lane

This is an extension of the existing, reviewed VPS inventory-only lane. It is
not deletion authority and is not compatible with any B001-06, JOB08, G3,
or other activation lane.

## Manifest

The ordinary independent HOLD manifest must continue to pin the existing
`vpsStorageReadOnly` object unchanged. It may additionally contain exactly
`vpsStorageOwnerApproval`:

- `kind=CST_DEV_VPS_STORAGE_OWNER_APPROVAL_V1`
- `keyId=owner-vps-storage-dell-20261228`
- exact DELL Owner public-key SPKI fingerprint
- SHA-256 of the exact root-owned public trust configuration bytes
- `grantsDeletion=false`

The planner validates the public PEM against its SPKI fingerprint, the trust
file digest, file ownership/mode/link count, trust directory identity, and
the separate API-owned receipt directory identity.

## Runtime scope

Only four additional environment entries are admitted:
`VPS_STORAGE_OWNER_APPROVAL_ENABLED=true`,
`VPS_STORAGE_OWNER_TRUST_PATH`,
`VPS_STORAGE_OWNER_KEY_ID`, and
`VPS_STORAGE_OWNER_RECEIPT_DIR`.

Only two additional mounts are admitted:
- public trust directory: read-only, root:1000, directory mode 0750; file
  root:1000 mode 0440;
- receipt directory: writable only by API UID/GID 1000, mode 0700.

The pre-existing inventory and reader credential mounts remain exactly
unchanged. No Docker socket, host socket, private key, DB credential, or
delete executor is mounted. The feature is simulation-only; deletion stays
manual and no resource operation is introduced.

The owner approval lane can only be added as a forward release from an
already-held runtime with the exact prior inventory-only manifest. Trust
fingerprint or file digest changes require a separate reviewed lane. The
planner rechecks custody before and after the image build and pins the result
in its release fingerprint. Existing workers, B001-06/B001-07 flags,
dispatcher, and production workers remain OFF.

## Build source binding

For an Owner-approval forward release, the planner also binds the Docker build
context to the exact checked-out release tree containing the planner itself.
If the predecessor overlay retained an absolute build context from an older
checkout, the new release may change only that `build.context` field to the
current planner repository root. Dockerfile path and all build args remain
identical. Any other build configuration drift is rejected. This prevents a
new image tag from being built from a stale source checkout.
