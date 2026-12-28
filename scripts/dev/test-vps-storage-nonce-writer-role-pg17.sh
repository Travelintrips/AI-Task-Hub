#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASE_MIGRATION="$ROOT/artifacts/api-server/migrations/20261227_vps_storage_deletion_nonce_ledger.sql"
ROLE_MIGRATION="$ROOT/artifacts/api-server/migrations/20261228_vps_storage_nonce_writer_role_dev.sql"
test -s "$BASE_MIGRATION" && test -s "$ROLE_MIGRATION"
command -v docker >/dev/null
umask 077
PASSWORD="$(openssl rand -hex 32)"
CIDFILE="$(mktemp)"; rm -f "$CIDFILE"
cleanup() { if [ -s "$CIDFILE" ]; then docker rm -f "$(cat "$CIDFILE")" >/dev/null 2>&1 || true; fi; rm -f "$CIDFILE"; }
trap cleanup EXIT
docker run --rm -d --cidfile "$CIDFILE" \
  --mount type=bind,src="$BASE_MIGRATION",dst=/tmp/base.sql,readonly \
  --mount type=bind,src="$ROLE_MIGRATION",dst=/tmp/role.sql,readonly \
  --tmpfs /var/lib/postgresql/data:rw \
  --env POSTGRES_PASSWORD="$PASSWORD" --env POSTGRES_USER=postgres --env POSTGRES_DB=postgres \
  postgres:17-alpine >/dev/null
CID="$(cat "$CIDFILE")"
PSQL=(docker exec -i -e PGPASSWORD="$PASSWORD" "$CID" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d postgres)
ready=false
for attempt in $(seq 1 45); do if "${PSQL[@]}" -c 'SELECT 1' >/dev/null 2>&1; then ready=true; break; fi; sleep 2; done
test "$ready" = true
"${PSQL[@]}" -f /tmp/base.sql
"${PSQL[@]}" -f /tmp/role.sql
# Re-applying the role migration must be idempotent.
"${PSQL[@]}" -f /tmp/role.sql
"${PSQL[@]}" <<SQL
CREATE ROLE vps_storage_nonce_test_login LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '$PASSWORD';
GRANT vps_storage_nonce_writer_dev TO vps_storage_nonce_test_login;
SQL
nonce=22222222-2222-4222-8222-222222222222
permit=11111111-1111-4111-8111-111111111111
"${PSQL[@]}" -c "SET ROLE vps_storage_nonce_writer_dev; INSERT INTO vps_storage_private.deletion_permit_nonces (nonce,permit_id,environment,preview_digest,resource_fingerprint,requester_subject,approver_subject,issued_at,expires_at) VALUES ('$nonce','$permit','CST-DEV',repeat('a',64),repeat('b',64),'requester','approver',now(),now()+interval '2 minutes') ON CONFLICT DO NOTHING"
# The delegated writer may INSERT, but must not SELECT, UPDATE, or DELETE.
for sql in \
  'SET ROLE vps_storage_nonce_writer_dev; SELECT * FROM vps_storage_private.deletion_permit_nonces' \
  'SET ROLE vps_storage_nonce_writer_dev; UPDATE vps_storage_private.deletion_permit_nonces SET consumed_at=now()' \
  'SET ROLE vps_storage_nonce_writer_dev; DELETE FROM vps_storage_private.deletion_permit_nonces'; do
  if "${PSQL[@]}" -c "$sql" >/dev/null 2>&1; then echo 'unexpected read/update/delete permission' >&2; exit 1; fi
done
# Verify the role cannot login and cannot escalate privileges.
"${PSQL[@]}" -Atc "SELECT rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname='vps_storage_nonce_writer_dev'" | grep -qx f
count="$("${PSQL[@]}" -Atc 'SELECT count(*) FROM vps_storage_private.deletion_permit_nonces')"
test "$count" = 1
echo VPS_STORAGE_NONCE_WRITER_ROLE_PG17_PASS
