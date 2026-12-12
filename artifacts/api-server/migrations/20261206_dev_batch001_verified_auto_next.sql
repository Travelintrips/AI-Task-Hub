-- CST-DEV Batch 001 / B001-07: auto-next through the EXISTING outbox.
-- Local-first candidate. DO NOT apply to PROD or live DEV before gate review.
-- No new worker, key, approval, service, lease, result or ACK is created.
-- An actual predecessor PASS must already exist through its guarded path.
-- This only enqueues a next-job INTENT, never grants the next dispatch.
BEGIN;
CREATE OR REPLACE FUNCTION public.autonomous_batch001_verified_auto_next()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $body$
DECLARE
 successor text;
 qualified boolean;
BEGIN
 IF TG_OP <> 'UPDATE' OR NEW.status <> 'PASS'
    OR OLD.status IS NOT DISTINCT FROM NEW.status
    OR NEW.batch_id <> 'cca69bba-0582-474b-aec8-1c478afbf09e'::uuid
    OR NEW.job_key < 'B001-06' OR NEW.job_key > 'B001-11'
 THEN RETURN NEW; END IF;
 successor := 'B001-' || pg_catalog.lpad(
  (pg_catalog.split_part(NEW.job_key,'-',2)::integer + 1)::text,2,'0');
 -- Verify the ORIGINAL bridge, authenticated worker result, and independent
 -- receiver ACK. Batch status/PASS alone, a mutable string, or Owner approval
 -- without completed receipt chain must never enqueue.
 SELECT EXISTS (
  SELECT 1 FROM public.autonomous_batches a
  JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id
  JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
  WHERE a.id=NEW.batch_id AND a.company_id='default'
   AND j.job_key=NEW.job_key AND j.status='PASS'
   -- B001-06 uses its existing dedicated FUNCTIONAL acceptance path.
   -- A fake PASS with plausible bridge receipts must NOT skip that gate.
   AND (j.job_key<>'B001-06'
    OR (j.checkpoint LIKE 'FUNCTIONAL_COMPLETE_B00106 %'
        AND j.assigned_worker='gpt02-dev'))
   AND j.bridge_callback_id IS NOT NULL
   AND b.source='OPENCLAW'
   AND b.external_id=('batch:' || a.id::text || ':job:' || j.job_key)
   AND b.status='COMPLETED'
   AND b.callback_id=j.bridge_callback_id
   AND b.owner IS NOT NULL
   AND b.result_verified_at IS NOT NULL
   AND b.callback_received_at IS NOT NULL
   AND b.result_verified_at<=b.callback_received_at
   AND (SELECT count(*) FROM ai_task_bridge.job_events e
       WHERE e.job_id=b.id AND e.kind='RESULT_RECORDED')=1
   AND (SELECT count(*) FROM ai_task_bridge.job_events e
       WHERE e.job_id=b.id AND e.kind='CALLBACK_ACK')=1
   AND EXISTS (
     SELECT 1 FROM ai_task_bridge.job_events r
     JOIN ai_task_bridge.job_events ack ON ack.job_id=r.job_id
     WHERE r.job_id=b.id
      AND r.kind='RESULT_RECORDED'
      AND r.sender=b.owner
      AND r.payload->>'callbackId'=j.bridge_callback_id
      AND ack.kind='CALLBACK_ACK'
      AND ack.sender<>r.sender
      AND ack.payload->>'callbackId'=j.bridge_callback_id
      AND ack.received_at>=r.received_at
   )
   -- A true, successfully delivered predecessor had a dedicated queue
   -- admission (not an arbitrary hand-edited batch PASS).
   AND EXISTS(
     SELECT 1 FROM public.autonomous_batch_dispatch_outbox o
     WHERE o.batch_id=j.batch_id AND o.job_key=j.job_key
       AND o.status='DELIVERED'
   )
 ) INTO qualified;
 IF NOT qualified THEN RETURN NEW; END IF;
 -- This existing function enforces predecessor PASS evidence, next PENDING,
 -- serial ordering, active/failed-job block, and UNIQUE idempotent enqueue.
 PERFORM public.autonomous_batch_enqueue_verified_successor(
   NEW.batch_id,NEW.job_key,successor);
 RETURN NEW;
END;
$body$;
DROP TRIGGER IF EXISTS autonomous_batch001_verified_next_after_pass
 ON public.autonomous_batch_jobs;
CREATE TRIGGER autonomous_batch001_verified_next_after_pass
 AFTER UPDATE OF status ON public.autonomous_batch_jobs
 FOR EACH ROW
 WHEN (NEW.status='PASS' AND OLD.status IS DISTINCT FROM NEW.status)
 EXECUTE FUNCTION public.autonomous_batch001_verified_auto_next();
COMMIT;
