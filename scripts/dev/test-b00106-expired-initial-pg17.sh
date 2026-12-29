#!/usr/bin/env bash
# Disposable PostgreSQL 17 fixture only. No existing database or credentials.
set -euo pipefail
cd "$(dirname "$0")/../.."
archival=false
replacement=false
case "$#" in
  0) ;;
  1) case "$1" in --archival-only) archival=true ;; --replacement-ack) archival=true; replacement=true ;; *) exit 2 ;; esac ;;
  *) exit 2 ;;
esac
node_bin=$(command -v node)
test -x "$node_bin"
image=$(docker image inspect postgres:17-alpine --format '{{.Id}}')
[[ "$image" =~ ^sha256:[0-9a-f]{64}$ ]]
tls=$(mktemp -d "${TMPDIR:-/tmp}/b00106-reconcile-tls.XXXXXX")
container=''
cleanup(){ if [ -n "$container" ]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi; rm -rf -- "$tls"; }
trap cleanup EXIT
container=$(docker run --pull=never --rm -d --memory 320m --cpus 1 -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,size=240m -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
sql(){ docker exec -i "$container" psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
ready=false
for i in {1..40}; do
 if [ "$(docker exec "$container" cat /proc/1/comm 2>/dev/null)" = postgres ] && sql -c 'select 1' >/dev/null 2>&1; then ready=true; break; fi
 sleep 1
done
test "$ready" = true
port=$(docker port "$container" 5432/tcp | sed -n 's/^127\.0\.0\.1:\([0-9][0-9]*\)$/\1/p')
[[ "$port" =~ ^[0-9]+$ ]]
sql -c 'CREATE DATABASE b00106_successor_registry_qa'
sql -c "ALTER DATABASE b00106_successor_registry_qa SET cst.b00106_successor_fixture='DISPOSABLE_REGISTRY_ONLY'"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1 -keyout "$tls/server.key" -out "$tls/server.crt" >/dev/null 2>&1
chmod 600 "$tls/server.key"
docker cp "$tls/server.key" "$container":/var/lib/postgresql/server.key >/dev/null
docker cp "$tls/server.crt" "$container":/var/lib/postgresql/server.crt >/dev/null
docker exec -u root "$container" sh -c 'chmod 600 /var/lib/postgresql/server.key; chown postgres:postgres /var/lib/postgresql/server.key /var/lib/postgresql/server.crt'
sql -c "ALTER SYSTEM SET ssl='on'"
sql -c "ALTER SYSTEM SET ssl_cert_file='/var/lib/postgresql/server.crt'"
sql -c "ALTER SYSTEM SET ssl_key_file='/var/lib/postgresql/server.key'"
sql -c 'SELECT pg_reload_conf()'
for n in {1..30}; do
 if [ "$(sql -c 'SHOW ssl')" = on ]; then break; fi
 sleep 0.2
done
test "$(sql -c 'SHOW ssl')" = on
echo DISPOSABLE_PG17_TLS_READY
env -i PATH="$PATH" HOME=/tmp NODE_ENV=test APP_ENV=development \
 B00106_SUCCESSOR_DISPOSABLE_REGISTRY=true B00106_INITIAL_RECONCILE_FIXTURE=true B00106_ARCHIVAL_DISPOSITION_FIXTURE="$archival" B00106_REPLACEMENT_E2E_FIXTURE="$replacement" \
 B00106_SUCCESSOR_TEST_CA_PEM="$(cat "$tls/server.crt")" \
 B00106_SUCCESSOR_TEST_DSN="postgres://postgres@127.0.0.1:$port/b00106_successor_registry_qa" \
 timeout 110 "$node_bin" --test scripts/dev/b00106-successor-registry-pg.qa.mjs

