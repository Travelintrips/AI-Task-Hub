#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MIGRATION="$ROOT/artifacts/api-server/migrations/20261227_vps_storage_deletion_nonce_ledger.sql"
test -s "$MIGRATION"
command -v docker >/dev/null
umask 077
PASSWORD="$(openssl rand -hex 32)"
CIDFILE="$(mktemp)"
rm -f "$CIDFILE"
cleanup() {
  if [ -s "$CIDFILE" ]; then docker rm -f "$(cat "$CIDFILE")" >/dev/null 2>&1 || true; fi
  rm -f "$CIDFILE"
}
trap cleanup EXIT
docker run --rm -d --cidfile "$CIDFILE" \
  --publish 127.0.0.1::5432 \
  --mount type=bind,src="$MIGRATION",dst=/tmp/migration.sql,readonly \
  --tmpfs /var/lib/postgresql/data:rw \
  --env POSTGRES_PASSWORD="$PASSWORD" \
  --env POSTGRES_USER=postgres --env POSTGRES_DB=postgres \
  postgres:17-alpine >/dev/null
CID="$(cat "$CIDFILE")"
PORT="$(docker port "$CID" 5432/tcp | awk -F: 'NR==1 {print $NF}')"
test -n "$PORT"
export PGPASSWORD="$PASSWORD"
PSQL=(docker exec -i -e PGPASSWORD="$PASSWORD" "$CID" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d postgres)
ready=false
for attempt in $(seq 1 45); do
  if "${PSQL[@]}" -c 'SELECT 1' >/dev/null 2>&1; then ready=true; break; fi
  sleep 2
done
test "$ready" = true
"${PSQL[@]}" -f /tmp/migration.sql
"${PSQL[@]}" <<SQL
CREATE POLICY nonce_owner_test ON vps_storage_private.deletion_permit_nonces
  FOR ALL TO postgres USING (true) WITH CHECK (true);
CREATE ROLE vps_nonce_writer LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '$PASSWORD';
GRANT USAGE ON SCHEMA vps_storage_private TO vps_nonce_writer;
GRANT INSERT ON vps_storage_private.deletion_permit_nonces TO vps_nonce_writer;
CREATE POLICY nonce_insert_only ON vps_storage_private.deletion_permit_nonces
  FOR INSERT TO vps_nonce_writer
  WITH CHECK (environment = 'CST-DEV' AND requester_subject <> approver_subject);
SQL
# Insert exactly one synthetic permit row; the second insert must conflict.
nonce=22222222-2222-4222-8222-222222222222
permit=11111111-1111-4111-8111-111111111111
"${PSQL[@]}" -Atc "SET ROLE vps_nonce_writer; INSERT INTO vps_storage_private.deletion_permit_nonces
(nonce,permit_id,environment,preview_digest,resource_fingerprint,requester_subject,approver_subject,issued_at,expires_at)
VALUES ('$nonce','$permit','CST-DEV',repeat('a',64),repeat('b',64),'requester','approver',now(),now()+interval '2 minutes')
ON CONFLICT DO NOTHING"
second="$("${PSQL[@]}" -Atc "SET ROLE vps_nonce_writer; INSERT INTO vps_storage_private.deletion_permit_nonces
(nonce,permit_id,environment,preview_digest,resource_fingerprint,requester_subject,approver_subject,issued_at,expires_at)
VALUES ('$nonce','$permit','CST-DEV',repeat('a',64),repeat('b',64),'requester','approver',now(),now()+interval '2 minutes')
ON CONFLICT DO NOTHING")"
test -z "$second"
count_after_duplicate="$("${PSQL[@]}" -Atc 'SELECT count(*) FROM vps_storage_private.deletion_permit_nonces')"
test "$count_after_duplicate" = 1
# Role cannot read, update or delete; insert is the only granted operation.
if "${PSQL[@]}" -c "SET ROLE vps_nonce_writer; SELECT * FROM vps_storage_private.deletion_permit_nonces" >/dev/null 2>&1; then
  echo "unexpected SELECT privilege" >&2; exit 1
fi
if "${PSQL[@]}" -c "SET ROLE vps_nonce_writer; UPDATE vps_storage_private.deletion_permit_nonces SET consumed_at=now()" >/dev/null 2>&1; then
  echo "unexpected UPDATE privilege" >&2; exit 1
fi
if "${PSQL[@]}" -c "SET ROLE vps_nonce_writer; DELETE FROM vps_storage_private.deletion_permit_nonces" >/dev/null 2>&1; then
  echo "unexpected DELETE privilege" >&2; exit 1
fi
# DB constraints independently reject PROD, same actor/approver, and >5 minute expiry.
for sql in \
 "INSERT INTO vps_storage_private.deletion_permit_nonces (nonce,permit_id,environment,preview_digest,resource_fingerprint,requester_subject,approver_subject,issued_at,expires_at) VALUES ('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','PROD',repeat('a',64),repeat('b',64),'r','a',now(),now()+interval '1 minute')" \
 "INSERT INTO vps_storage_private.deletion_permit_nonces (nonce,permit_id,environment,preview_digest,resource_fingerprint,requester_subject,approver_subject,issued_at,expires_at) VALUES ('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','CST-DEV',repeat('a',64),repeat('b',64),'same','same',now(),now()+interval '1 minute')" \
 "INSERT INTO vps_storage_private.deletion_permit_nonces (nonce,permit_id,environment,preview_digest,resource_fingerprint,requester_subject,approver_subject,issued_at,expires_at) VALUES ('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','CST-DEV',repeat('a',64),repeat('b',64),'r','a',now(),now()+interval '6 minutes')"; do
  if "${PSQL[@]}" -c "$sql" >/dev/null 2>&1; then echo "constraint unexpectedly accepted invalid row" >&2; exit 1; fi
done
count="$("${PSQL[@]}" -Atc 'SELECT count(*) FROM vps_storage_private.deletion_permit_nonces')"
test "$count" = 1
# Exercise the real JS verifier + PostgreSQL nonce adapter + synthetic receipt path.
export VPS_STORAGE_PG_HOST=127.0.0.1 VPS_STORAGE_PG_PORT="$PORT"
export VPS_STORAGE_PG_USER=vps_nonce_writer VPS_STORAGE_PG_PASSWORD="$PASSWORD" VPS_STORAGE_PG_DATABASE=postgres
node --test "$ROOT/artifacts/api-server/src/lib/vps-storage-nonce-ledger.pg17.test.mjs"
echo "VPS_STORAGE_NONCE_LEDGER_PG17_PASS"
