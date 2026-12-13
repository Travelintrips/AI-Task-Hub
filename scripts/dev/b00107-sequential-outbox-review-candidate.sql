-- Source-only review candidate; test only in disposable PostgreSQL.
-- Tightens existing enqueue predicate; no privilege, lease, ACK, or data changes.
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
    WHERE j.batch_id=p_batch_id AND (
      (j.job_key<=p_trigger_job_key AND (j.status<>'PASS' OR jsonb_array_length(j.evidence)=0))
      OR (j.job_key>p_trigger_job_key AND j.status<>'PENDING')
    )
  ) AND NOT EXISTS(
    SELECT 1 FROM autonomous_batch_jobs j
    WHERE j.batch_id=p_batch_id AND j.job_key>p_trigger_job_key
      AND j.job_key<p_next_job_key
  ) INTO admitted;
  IF NOT admitted THEN RETURN FALSE; END IF;
  INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key)
    VALUES(p_batch_id,p_next_job_key,p_trigger_job_key)
    ON CONFLICT(batch_id,job_key) DO NOTHING;
  RETURN TRUE;
END;
$$;

