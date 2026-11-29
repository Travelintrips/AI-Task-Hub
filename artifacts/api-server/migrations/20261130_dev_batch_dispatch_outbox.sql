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
