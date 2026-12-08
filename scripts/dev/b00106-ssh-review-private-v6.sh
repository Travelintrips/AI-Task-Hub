#!/usr/bin/env bash
# CST-DEV: root SSH receiver network admission on the existing private DB-v6
# bridge. The host's persistent resolver and routes are NEVER changed.
# No new connector, service, credential, model call, Owner OTP or worker.
set -euo pipefail
REPO=/root/apps/ai-task/development
CONTAINER=ai-task-development
DB_NETWORK=b00106-dev-postgres-v6
fail(){ echo 'B00106_PRIVATE_V6_SSH=NO_GO' >&2; exit 2; }
[[ $(id -u) == 0 && $(uname -s) == Linux ]] || fail
[[ $# == 2 || $# == 4 ]] || fail
mode=$1
[[ "$mode" == preflight || "$mode" == receive ]] || fail
sha=$2
[[ "$sha" =~ ^[a-f0-9]{40}$ ]] || fail
[[ $(git -C "$REPO" rev-parse HEAD) == "$sha" ]] || fail
[[ -z $(git -C "$REPO" status --porcelain=v1 --untracked-files=all) ]] || fail
command -v nsenter >/dev/null && command -v unshare >/dev/null || fail
if [[ $# == 2 ]]; then
  # Pin a single running DEV-only container with the existing isolated v6
  # route. The private container is ONLY a network/DNS context: the script,
  # HMAC keys and TLS credentials are always read from the root VPS host.
  [[ $(docker inspect "$CONTAINER" --format '{{.State.Running}}') == true ]] || fail
  docker inspect "$CONTAINER" --format '{{json .NetworkSettings.Networks}}' |
    grep -Fq "\"$DB_NETWORK\"" || fail
  pid=$(docker inspect "$CONTAINER" --format '{{.State.Pid}}')
  [[ "$pid" =~ ^[1-9][0-9]*$ && -e /proc/$pid/ns/net ]] || fail
  [[ $(readlink /proc/$$/ns/net) != $(readlink /proc/$pid/ns/net) ]] || fail
  exec unshare --mount --propagation private -- bash "$0" "$mode" "$sha" "$pid" --inner
fi
# Only callable with a validated network pid in the freshly unshared mount
# namespace. The parent invocation above owns the entrypoint and arguments.
[[ $# == 4 && $4 == --inner ]] || fail
pid=$3
[[ "$pid" =~ ^[1-9][0-9]*$ && -e /proc/$pid/ns/net ]] || fail
[[ $(docker inspect "$CONTAINER" --format '{{.State.Running}}') == true ]] || fail
[[ $(docker inspect "$CONTAINER" --format '{{.State.Pid}}') == "$pid" ]] || fail
# Use the container's DNS stub without editing /etc/resolv.conf on the host.
# This root-only temporary file contains NO secrets and is removed afterward.
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
printf 'nameserver 127.0.0.11\noptions edns0 trust-ad ndots:0\n' > "$tmp"
chmod 0600 "$tmp"
mount --bind "$tmp" "$(readlink -f /etc/resolv.conf)" || fail
cd "$REPO"
if [[ "$mode" == preflight ]]; then
  nsenter -t "$pid" -n node scripts/dev/b00106-ssh-review-host-preflight.mjs "$sha"
else
  nsenter -t "$pid" -n env \
    NODE_ENV=development APP_ENV=development \
    B00106_SINGLE_OPENCLAW_REVIEW_ENABLED=true \
    B00106_CONFIRMED_CONSENT_STAGE_ENABLED=false \
    node scripts/dev/b00106-ssh-review-receiver.mjs "$sha"
fi
