-- Apply only after DEV review; does not mutate existing ai_tasks.
CREATE TABLE IF NOT EXISTS autonomous_batches (
  id UUID PRIMARY KEY,
  company_id TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id,label)
);
CREATE TABLE IF NOT EXISTS autonomous_batch_jobs (
  batch_id UUID NOT NULL REFERENCES autonomous_batches(id) ON DELETE CASCADE,
  job_key TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','RUNNING','PARTIAL','FAILED','BLOCKED','PASS')),
  assigned_worker TEXT,
  ai_task_id INTEGER REFERENCES ai_tasks(id),
  core_task_id UUID,
  checkpoint TEXT,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence)='array'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(batch_id,job_key),
  CHECK (status <> 'PASS' OR jsonb_array_length(evidence) > 0)
);
CREATE INDEX IF NOT EXISTS autonomous_batch_jobs_status_idx ON autonomous_batch_jobs(batch_id,status);
