#!/usr/bin/env bash
set -euo pipefail

TRUST_SOURCE=/etc/ai-task/vps-storage-deletion/trusted-keys.json
TRUST_DIR=/etc/ai-task/vps-storage-deletion/runtime
TRUST_TARGET="$TRUST_DIR/trusted-keys.json"
RECEIPT_DIR=/var/lib/cst-dev-vps-storage-api-receipts
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root" >&2; exit 2
fi
if [[ ! -f "$TRUST_SOURCE" || -L "$TRUST_SOURCE" ]]; then
  echo "Trusted public-key config unavailable" >&2; exit 1
fi
if ! getent group 1000 >/dev/null; then
  echo "Expected API container group 1000 unavailable" >&2; exit 1
fi
install -d -o root -g 1000 -m 0750 "$TRUST_DIR"
install -o root -g 1000 -m 0440 "$TRUST_SOURCE" "$TRUST_TARGET"
install -d -o 1000 -g 1000 -m 0700 "$RECEIPT_DIR"

node --input-type=module - "$TRUST_TARGET" "$ROOT/scripts/vps-storage/trust-config.mjs" <<'NODE'
const { loadVpsStorageTrustConfig } = await import(process.argv[3]);
const config = await loadVpsStorageTrustConfig(process.argv[2], { expectedUid: 0, expectedGid: 1000, allowedModes: [0o440] });
if (config.fingerprints["owner-vps-storage-dell-20261228"] !== "3da1b60de429a6c3ebfccde90004b41dc87a5813505f580437ea26cc79de1233") {
  throw new Error("DELL Owner public-key fingerprint mismatch");
}
console.log("VPS_STORAGE_OWNER_TRUST_RUNTIME_READY");
NODE
stat -c 'trust=%U:%G mode=%a %n' "$TRUST_DIR" "$TRUST_TARGET"
stat -c 'receipt=%U:%G mode=%a %n' "$RECEIPT_DIR"
echo "Runtime files prepared only. No container restart, migration, or feature-flag change performed."
