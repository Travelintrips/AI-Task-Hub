-- Durable, fail-closed DEV dispatch intent; no network call in DB transaction.
-- A worker may dispatch only after explicit, verified completion evidence.
CREATE TABLE IF NOT EXISTS autonomous_batch_dispatch_outbox (
  batch_id UUID NOT NULL,
  job_key TEXT NOT NULL,
  trigger_job_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CLAIMED','DELIVERED','FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  PRIMARY KEY(batch_id,job_key),
  FOREIGN KEY(batch_id,job_key) REFERENCES autonomous_batch_jobs(batch_id,job_key),
  FOREIGN KEY(batch_id,trigger_job_key) REFERENCES autonomous_batch_jobs(batch_id,job_key),
  CHECK(job_key<>trigger_job_key)
);
CREATE INDEX IF NOT EXISTS autonomous_batch_dispatch_pending_idx
 ON autonomous_batch_dispatch_outbox(created_at) WHERE status='PENDING';

-- Only a completed predecessor with nonempty evidence can enqueue a successor.
-- The function is deliberately not a worker transport or a completion authority.
CREATE OR REPLACE FUNCTION autonomous_batch_enqueue_verified_successor(
  p_batch_id UUID,p_trigger_job_key TEXT,p_next_job_key TEXT
) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE admitted BOOLEAN;
BEGIN
  IF p_trigger_job_key >= p_next_job_key THEN RETURN FALSE; END IF;
  PERFORM 1 FROM autonomous_batches WHERE id=p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  SELECT EXISTS(
    SELECT 1 FROM autonomous_batch_jobs j
    WHERE j.batch_id=p_batch_id AND j.job_key=p_trigger_job_key
      AND j.status='PASS' AND jsonb_array_length(j.evidence)>0
  ) AND EXISTS(
    SELECT 1 FROM autonomous_batch_jobs j
    WHERE j.batch_id=p_batch_id AND j.job_key=p_next_job_key AND j.status='PENDING'
  ) AND NOT EXISTS(
    SELECT 1 FROM autonomous_batch_jobs j
    WHERE j.batch_id=p_batch_id AND j.status IN ('RUNNING','PARTIAL','FAILED','BLOCKED')
  ) AND NOT EXISTS(
    SELECT 1 FROM autonomous_batch_jobs j
    WHERE j.batch_id=p_batch_id AND j.job_key>p_trigger_job_key
      AND j.job_key<p_next_job_key AND j.status='PENDING'
  ) INTO admitted;
  IF NOT admitted THEN RETURN FALSE; END IF;
  INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key)
    VALUES(p_batch_id,p_next_job_key,p_trigger_job_key)
    ON CONFLICT(batch_id,job_key) DO NOTHING;
  RETURN TRUE;
END;
$$;

-- Atomic worker admission. A recovered worker can reclaim an expired lease;
-- stale workers cannot complete delivery without the matching fencing token.
ALTER TABLE autonomous_batch_dispatch_outbox ADD COLUMN IF NOT EXISTS lease_token UUID;
ALTER TABLE autonomous_batch_dispatch_outbox ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ;
CREATE OR REPLACE FUNCTION autonomous_batch_claim_dispatch(p_batch_id UUID,p_job_key TEXT,p_seconds INTEGER DEFAULT 180)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_token UUID;
BEGIN
 IF p_seconds<30 OR p_seconds>900 THEN RETURN NULL; END IF;
 UPDATE autonomous_batch_dispatch_outbox o SET status='CLAIMED',lease_token=gen_random_uuid(),
   lease_until=now()+make_interval(secs=>p_seconds)
 WHERE o.batch_id=p_batch_id AND o.job_key=p_job_key
   AND (o.status='PENDING' OR (o.status='CLAIMED' AND o.lease_until<now()))
   AND EXISTS(SELECT 1 FROM autonomous_batch_jobs j WHERE j.batch_id=o.batch_id AND j.job_key=o.job_key AND j.status='PENDING')
 RETURNING o.lease_token INTO v_token;
 RETURN v_token;
END;$$;
CREATE OR REPLACE FUNCTION autonomous_batch_confirm_dispatch(p_batch_id UUID,p_job_key TEXT,p_token UUID)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE v_rows INTEGER;
BEGIN
 UPDATE autonomous_batch_dispatch_outbox SET status='DELIVERED',delivered_at=now(),lease_until=NULL
 WHERE batch_id=p_batch_id AND job_key=p_job_key AND status='CLAIMED'
   AND lease_token=p_token AND lease_until>now()
   AND EXISTS(
     SELECT 1 FROM autonomous_batch_jobs j
     JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
     WHERE j.batch_id=p_batch_id AND j.job_key=p_job_key
       AND j.status='PENDING' AND j.bridge_callback_id IS NOT NULL
       AND b.source='OPENCLAW' AND b.status='QUEUED'
       AND b.external_id=('batch:' || j.batch_id::text || ':job:' || j.job_key)
   );
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 RETURN v_rows=1;
END;$$;
