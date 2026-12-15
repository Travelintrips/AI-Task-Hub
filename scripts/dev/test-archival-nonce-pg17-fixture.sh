#!/usr/bin/env bash
# Disposable PostgreSQL 17 only. No host port, existing DB, credential, or volume.
set -euo pipefail
umask 077
dir=$(mktemp -d /tmp/cst-b00106-oc-nonce-fixture.XXXXXX)
cid=''
cleanup(){ if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf -- "$dir"; }
trap cleanup EXIT
image=$(docker image inspect postgres:17-alpine --format '{{.Id}}')
[[ "$image" =~ ^sha256:[0-9a-f]{64}$ ]]
cid=$(docker run --pull=never --rm -d --label cst.b00106.fixture=archival-review-nonce-composition-only --network none --memory 256m --cpus 1 --tmpfs /var/lib/postgresql/data:rw,size=200m -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
admin(){ docker exec -i "$cid" psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
writer(){ docker exec -i "$cid" psql -XAt -v ON_ERROR_STOP=1 -U archival_nonce_fixture -d postgres "$@"; }
ready=false
for i in {1..30}; do
 if [ "$(docker exec "$cid" cat /proc/1/comm 2>/dev/null || true)" = postgres ] && admin -c 'select 1' >/dev/null 2>&1; then ready=true; break; fi
 sleep 1
done
test "$ready" = true
admin <<'SQL'
CREATE SCHEMA archival_nonce_fixture;
REVOKE ALL ON SCHEMA archival_nonce_fixture FROM PUBLIC;
CREATE ROLE archival_nonce_fixture LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE TABLE archival_nonce_fixture.consumptions (
 purpose text NOT NULL CHECK(purpose='ARCHIVAL_REVIEW_FIXTURE_ONLY'),
 nonce_sha256 text NOT NULL UNIQUE CHECK(nonce_sha256 ~ '^[a-f0-9]{64}$'),
 run_id uuid NOT NULL UNIQUE,
 receipt_sha256 text NOT NULL UNIQUE CHECK(receipt_sha256 ~ '^[a-f0-9]{64}$'),
 consumed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE archival_nonce_fixture.consumptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE archival_nonce_fixture.consumptions FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA archival_nonce_fixture TO archival_nonce_fixture;
GRANT INSERT(purpose,nonce_sha256,run_id,receipt_sha256) ON archival_nonce_fixture.consumptions TO archival_nonce_fixture;
CREATE POLICY insert_only ON archival_nonce_fixture.consumptions FOR INSERT TO archival_nonce_fixture WITH CHECK(purpose='ARCHIVAL_REVIEW_FIXTURE_ONLY');
SQL
node "$(dirname "$0")/test-archival-review-nonce-composition.mjs" "$cid"
admin -c 'TRUNCATE archival_nonce_fixture.consumptions'
node "$(dirname "$0")/test-archival-evidence-v3-nonce-composition.mjs" "$cid"
admin -c 'TRUNCATE archival_nonce_fixture.consumptions'
a=$(printf 'a%.0s' {1..64}); b=$(printf 'b%.0s' {1..64}); c=$(printf 'c%.0s' {1..64})
run='10000000-0000-4000-8000-000000000001'
insert="INSERT INTO archival_nonce_fixture.consumptions (purpose,nonce_sha256,run_id,receipt_sha256) VALUES ('ARCHIVAL_REVIEW_FIXTURE_ONLY','$a','$run','$b') ON CONFLICT DO NOTHING"
writer -c "$insert" >"$dir/first" & p1=$!
writer -c "$insert" >"$dir/second" & p2=$!
wait "$p1"; wait "$p2"
test "$(cat "$dir/first" "$dir/second" | sort)" = "$(printf 'INSERT 0 0\nINSERT 0 1')"
test "$(admin -c 'SELECT count(*) FROM archival_nonce_fixture.consumptions')" = 1
echo CONCURRENT_ONE_WINNER=PASS
test "$(writer -c "$insert")" = 'INSERT 0 0'
echo SEPARATE_CONNECTION_REPLAY_DENIED=PASS
test "$(writer -c "INSERT INTO archival_nonce_fixture.consumptions (purpose,nonce_sha256,run_id,receipt_sha256) VALUES ('ARCHIVAL_REVIEW_FIXTURE_ONLY','$c','$run','$c') ON CONFLICT DO NOTHING")" = 'INSERT 0 0'
echo RUN_ID_REUSE_DENIED=PASS
for sql in "SELECT * FROM archival_nonce_fixture.consumptions" "UPDATE archival_nonce_fixture.consumptions SET purpose='x'" "DELETE FROM archival_nonce_fixture.consumptions" "TRUNCATE archival_nonce_fixture.consumptions"; do
 if writer -c "$sql" >/dev/null 2>&1; then echo UNEXPECTED_PRIVILEGE; exit 1; fi
done
echo INSERT_ONLY_ROLE=PASS
if writer -c "INSERT INTO archival_nonce_fixture.consumptions (purpose,nonce_sha256,run_id,receipt_sha256) VALUES ('PROD','$c','10000000-0000-4000-8000-000000000002','$c')" >/dev/null 2>&1; then exit 1; fi
echo WRONG_PURPOSE_DENIED=PASS
test "$(admin -c 'SELECT count(*) FROM archival_nonce_fixture.consumptions')" = 1
echo FIXTURE_ROW_COUNT=PASS
docker rm -f "$cid" >/dev/null
cid=''
echo DISPOSABLE_PG17_REMOVED=PASS
