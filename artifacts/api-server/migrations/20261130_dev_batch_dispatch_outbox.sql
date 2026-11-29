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
