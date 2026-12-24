#!/bin/sh
# Synthetic model only. No host volumes, database credentials or external network.
set -eu
docker run --rm -i --pull=never --network none --memory=256m --cpus=.5 --pids-limit=70 --user postgres --tmpfs /tmp:rw,nosuid,nodev,mode=1777,size=120m --tmpfs /var/lib/postgresql/data:rw,nosuid,nodev,size=8m --entrypoint sh postgres:17-alpine -s <<'ISOLATED'
set -eu
export PGDATA=/tmp/qa PGHOST=/tmp PGDATABASE=postgres
initdb -D "$PGDATA" --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -o "-c listen_addresses='' -k /tmp -c shared_buffers=16MB" -l /tmp/pg.log -w start >/dev/null
query(){ psql -XqAt -v ON_ERROR_STOP=1 "$@"; }
query <<'SQL'
SHOW server_version;
CREATE TABLE demo_job(reservation int primary key, prior_claim int unique, phase int, fence int, complete_view boolean NOT NULL, prior_fenced boolean NOT NULL);
CREATE TABLE demo_events(reservation int,prior_claim int,kind text,incident text,primary key(reservation,prior_claim,kind));
INSERT INTO demo_job VALUES (1,10,2,7,true,true),(2,20,2,7,true,true),(3,30,2,7,false,true),(4,40,2,7,true,false);
CREATE FUNCTION simulate(r int,old_id int,seen_fence int,request_id text,fail_mid boolean default false) RETURNS text LANGUAGE plpgsql AS $$
DECLARE j demo_job%ROWTYPE;
BEGIN
 SELECT * INTO STRICT j FROM demo_job WHERE reservation=r FOR UPDATE;
 IF NOT j.complete_view OR NOT j.prior_fenced OR j.phase<>2 OR j.prior_claim IS DISTINCT FROM old_id OR j.fence IS DISTINCT FROM seen_fence THEN RETURN 'HOLD'; END IF;
 INSERT INTO demo_events VALUES(r,old_id,'disposition',request_id);
 UPDATE demo_job SET phase=4,fence=fence+1 WHERE reservation=r AND fence=seen_fence AND phase=2;
 IF NOT FOUND OR fail_mid THEN RAISE EXCEPTION 'abort'; END IF;
 INSERT INTO demo_events VALUES(r,old_id,'claim',request_id);
 RETURN 'ONE';
END $$;
SQL
query -c "BEGIN;SELECT simulate(1,10,7,'A');SELECT pg_sleep(0.4);COMMIT" >/tmp/a &
pid=$!
query -c "SELECT simulate(1,10,7,'B')" >/tmp/b &
second=$!
wait "$pid"; wait "$second"
test "$(cat /tmp/a /tmp/b|grep -c '^ONE$')" = 1
test "$(cat /tmp/a /tmp/b|grep -c '^HOLD$')" = 1
echo 'PASS concurrent calls, one winner'
test "$(query -c "SELECT simulate(1,10,7,'delayed')")" = HOLD
echo 'PASS late stale request'
if query -c "SELECT simulate(2,20,7,'abort',true)" 2>/tmp/expected;then exit 1;fi
grep -q 'abort' /tmp/expected
test "$(query -c 'SELECT count(*) FROM demo_events WHERE reservation=2')" = 0
test "$(query -c 'SELECT fence FROM demo_job WHERE reservation=2')" = 7
echo 'PASS rollback'
query -c "SELECT simulate(2,20,7,'lost')" >/dev/null
pg_ctl -m fast -w restart -l /tmp/pg.log >/dev/null
test "$(query -c "SELECT simulate(2,20,7,'new-incident')")" = HOLD
test "$(query -c 'SELECT count(*) FROM demo_events WHERE reservation=2')" = 2
test "$(query -c 'SELECT count(distinct incident) FROM demo_events WHERE reservation=1')" = 1
test "$(query -c 'SELECT count(*) FROM demo_events WHERE reservation=1')" = 2
echo 'PASS lost reply, restart and alternate incident ID'
test "$(query -c "SELECT simulate(3,30,7,'partial')")" = HOLD
echo 'PASS incomplete view'
test "$(query -c "SELECT simulate(4,40,7,'unfenced')")" = HOLD
test "$(query -c 'SELECT count(*) FROM demo_events WHERE reservation IN (3,4)')" = 0
echo 'PASS prior delivery not fenced'
pg_ctl -w -m fast stop >/dev/null
ISOLATED
