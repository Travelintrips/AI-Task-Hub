#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
image='sha256:69bacad2d537e24ac7f3e54cf875c3f0c2e8a985a40db3f63d27ab777748cd67'
sha256sum dormant.sql pg-test.sh
echo "$image"
cid=$(docker run -d --rm --pull=never --network none --memory 320m --cpus 1 --tmpfs /var/lib/postgresql/data:rw,size=240m -e POSTGRES_USER=qa_admin -e POSTGRES_DB=postgres -e POSTGRES_HOST_AUTH_METHOD=trust "$image" -c listen_addresses='')
trap 'docker rm -f "$cid" >/dev/null 2>&1 || true' EXIT
query(){ docker exec -i "$cid" psql -XqAt -v ON_ERROR_STOP=1 -U "$1" -d postgres "${@:2}"; }
for i in {1..30}; do
  if [ "$(docker exec "$cid" cat /proc/1/comm)" = postgres ] && query qa_admin -c 'SELECT 1' >/dev/null; then break; fi
  sleep 1
done
query qa_admin -c "CREATE ROLE qa_read LOGIN; GRANT pg_read_all_stats TO qa_read"
verify(){ test "$(query qa_read <dormant.sql)" = "$1"; echo "$2"; }
verify f MISSING_ROLES_DENIED
roles=(issue1968_owner_otp_issuer issue1968_owner_decision_reader issue1968_owner_decision_writer issue1968_owner_sign_claim_login issue1968_owner_window_reader_login)
for role in "${roles[@]}"; do
  query qa_admin -c "CREATE ROLE $role LOGIN NOINHERIT CONNECTION LIMIT 1"
  docker exec -d "$cid" psql -X -U "$role" -d postgres -c "SELECT pg_sleep(90)"
done
for i in {1..20};do
  n=$(query qa_read -c "SELECT count(*) FROM pg_stat_activity WHERE usename LIKE 'issue1968_%'")
  if [ "$n" = 5 ];then break;fi
  sleep 1
done
test "$n" = 5
verify f LOGINS_DENIED
for role in "${roles[@]}";do
  query qa_admin -c "ALTER ROLE $role NOLOGIN VALID UNTIL '2000-01-01 00:00:00+00'"
done
verify f LINGERING_SESSIONS_DENIED
for role in "${roles[@]}";do
  test "$(query qa_admin -c "SELECT pg_terminate_backend(pid,3000) FROM pg_stat_activity WHERE usename='$role'")" = t
done
verify t DORMANT_OBSERVED
query qa_admin -c "GRANT issue1968_owner_sign_claim_login TO qa_read"
verify f MEMBERSHIP_DENIED
query qa_admin -c "REVOKE issue1968_owner_sign_claim_login FROM qa_read"
verify t DORMANT_RECHECK
