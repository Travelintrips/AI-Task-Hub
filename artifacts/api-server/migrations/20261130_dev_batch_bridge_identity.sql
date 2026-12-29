-- DEV-only explicit mapping of autonomous batch jobs to the existing bridge ledger.
-- Do not backfill from titles or batch IDs; only link after a verified bridge registration.
ALTER TABLE autonomous_batch_jobs ADD COLUMN IF NOT EXISTS bridge_job_id UUID;
ALTER TABLE autonomous_batch_jobs ADD COLUMN IF NOT EXISTS bridge_callback_id TEXT;
ALTER TABLE autonomous_batch_jobs ADD CONSTRAINT autonomous_batch_bridge_pair_check
 CHECK ((bridge_job_id IS NULL AND bridge_callback_id IS NULL) OR
        (bridge_job_id IS NOT NULL AND bridge_callback_id IS NOT NULL AND length(bridge_callback_id) BETWEEN 1 AND 180));
CREATE UNIQUE INDEX IF NOT EXISTS autonomous_batch_bridge_job_unique
 ON autonomous_batch_jobs(bridge_job_id) WHERE bridge_job_id IS NOT NULL;
