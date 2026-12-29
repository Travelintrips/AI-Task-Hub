#!/usr/bin/env bash
set -euo pipefail
c="b00106-freshness-qa-$$-$RANDOM"
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --detach --name "$c" --network none --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=256m -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=b00106_freshness_qa postgres:17-alpine >/dev/null
# The image runs a temporary socket server during init. Wait for the
# final postgres process as PID 1 and a working connection to our database.
ready=false
for i in $(seq 1 40); do
 if docker exec "$c" sh -ec '
  test "$(cat /proc/1/comm)" = postgres
  exec psql -X -w -U postgres -d b00106_freshness_qa -v ON_ERROR_STOP=1 -Atqc "SELECT 1"
 ' >/dev/null 2>&1; then
  ready=true
  break
 fi
 sleep 1
done
if [[ "$ready" != true ]]; then
 echo "PG17 QA final server unavailable after 40 checks" >&2
 docker logs --tail 25 "$c" >&2 || true
 exit 2
fi
docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_freshness_qa -c 'CREATE TABLE jobs(id int PRIMARY KEY); CREATE TABLE events(id int PRIMARY KEY REFERENCES jobs(id)); CREATE ROLE observer LOGIN; GRANT SELECT ON jobs,events TO observer; INSERT INTO jobs VALUES(1);'
docker exec -i "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_freshness_qa <<'SQL' &
BEGIN ISOLATION LEVEL READ COMMITTED;
LOCK TABLE jobs,events IN SHARE ROW EXCLUSIVE MODE;
SELECT id FROM jobs WHERE id=1 FOR UPDATE;
INSERT INTO jobs VALUES(2);
INSERT INTO events VALUES(2);
\! touch /tmp/writer-ready
\! for i in $(seq 1 20); do test -e /tmp/observer-done && exit 0; sleep 1; done; exit 1
ROLLBACK;
SQL
writer=$!
for i in $(seq 1 20); do
 if docker exec "$c" test -e /tmp/writer-ready; then break; fi
 sleep 1
done
docker exec "$c" test -e /tmp/writer-ready
out=$(docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U observer -d b00106_freshness_qa -Atqc "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='2s'; SELECT (SELECT count(*) FROM jobs WHERE id=2)||(SELECT count(*) FROM events WHERE id=2)::text; COMMIT;")
test "$out" = '00'
docker exec "$c" touch /tmp/observer-done
wait "$writer"
test "$(docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d b00106_freshness_qa -Atqc 'SELECT count(*) FROM jobs WHERE id=2')" = 0
echo 'PASS read-only observer sees absence under writer lock and uncommitted insert; rollback retains absence'
