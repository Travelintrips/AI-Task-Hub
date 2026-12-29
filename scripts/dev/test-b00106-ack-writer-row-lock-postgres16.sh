#!/usr/bin/env bash
# B001-06 ACK writer row-lock contract on disposable PostgreSQL 16.
# No hosted Supabase, credentials, real claim, worker, ACK or PROD.
set -euo pipefail
command -v docker >/dev/null
docker image inspect postgres:16-alpine >/dev/null
container="b00106-ack-rowlock-disposable-1735"
cleanup(){ docker rm -f "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
docker run -d --rm --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >/dev/null
ready=false
for _ in $(seq 1 75); do
 if docker exec "$container" psql -X -w -At -h 127.0.0.1 -U postgres -d postgres -c 'SELECT 1' 2>/dev/null | grep -qx 1; then ready=true; break; fi
 sleep 0.2
done
[ "$ready" = true ] || { echo "DISPOSABLE_PG16_UNAVAILABLE" >&2; exit 2; }
psql_admin(){ docker exec "$container" psql -X -w -At -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "$1"; }
psql_writer(){ docker exec "$container" psql -X -w -At -h 127.0.0.1 -U ack_writer -d postgres -v ON_ERROR_STOP=1 -c "$1"; }
psql_admin "CREATE ROLE ack_writer LOGIN;
 CREATE TABLE public.ack_batch(id integer PRIMARY KEY, status text NOT NULL);
 CREATE TABLE public.ack_bridge(id integer PRIMARY KEY, status text NOT NULL);
 INSERT INTO public.ack_batch VALUES(1,'FAILED'),(2,'PASS');
 INSERT INTO public.ack_bridge VALUES(1,'WAITING_FOR_ACK'),(2,'COMPLETED');
 ALTER TABLE public.ack_batch ENABLE ROW LEVEL SECURITY;
 ALTER TABLE public.ack_bridge ENABLE ROW LEVEL SECURITY;
 CREATE POLICY ack_batch_one_read ON public.ack_batch FOR SELECT TO ack_writer USING(id=1);
 CREATE POLICY ack_bridge_one_read ON public.ack_bridge FOR SELECT TO ack_writer USING(id=1);
 CREATE POLICY ack_bridge_one_write ON public.ack_bridge FOR UPDATE TO ack_writer USING(id=1) WITH CHECK(id=1);
 GRANT SELECT ON public.ack_batch,public.ack_bridge TO ack_writer;
 GRANT UPDATE ON public.ack_bridge TO ack_writer;" >/dev/null
visible=$(psql_writer 'SELECT count(*) FROM public.ack_batch;')
[ "$visible" = 1 ] || { echo "ACK_RLS_SCOPING_FAILED" >&2; exit 2; }
if psql_writer "UPDATE public.ack_batch SET status='COMPLETED' WHERE id=1;" >/dev/null 2>&1; then
 echo "ACK_BATCH_UPDATE_WRONGLY_ALLOWED" >&2; exit 2
fi
declare -A works
for mode in UPDATE_BOTH SHARE_BATCH KEY_SHARE_BATCH UPDATE_BRIDGE_ONLY; do
 case "$mode" in
  UPDATE_BOTH) lock='FOR UPDATE OF j,b';;
  SHARE_BATCH) lock='FOR SHARE OF j FOR UPDATE OF b';;
  KEY_SHARE_BATCH) lock='FOR KEY SHARE OF j FOR UPDATE OF b';;
  UPDATE_BRIDGE_ONLY) lock='FOR UPDATE OF b';;
 esac
 if psql_writer "BEGIN; SELECT b.id,j.id FROM public.ack_batch j JOIN public.ack_bridge b ON j.id=b.id WHERE b.id=1 $lock; ROLLBACK;" >/dev/null 2>&1; then
  works["$mode"]=ALLOWED
 else
  works["$mode"]=DENIED
 fi
 printf '%s=%s\n' "$mode" "${works[$mode]}"
done
[ "${works[UPDATE_BOTH]}" = DENIED ] || { echo "ACK_WRITER_BATCH_PRIVILEGE_TOO_BROAD" >&2; exit 2; }
[ "${works[UPDATE_BRIDGE_ONLY]}" = ALLOWED ] || { echo "ACK_WRITER_BRIDGE_LOCK_UNAVAILABLE" >&2; exit 2; }
# Ensure scoped SELECT still sees exactly the B001-06-like batch and bridge.
visible=$(psql_writer 'SELECT count(*) FROM public.ack_batch j JOIN public.ack_bridge b ON b.id=j.id;')
[ "$visible" = 1 ] || { echo "ACK_RLS_JOIN_SCOPE_MISMATCH" >&2; exit 2; }
preserved=$(psql_admin "SELECT status FROM public.ack_batch WHERE id=1;")
[ "$preserved" = FAILED ] || { echo "ACK_BATCH_WAS_MUTATED" >&2; exit 2; }
echo 'B00106_ACK_ROWLOCK_AND_SCOPED_RLS_POSTGRES16_PASS'
