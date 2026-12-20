-- Explicit DEV-only staging migration; never add to the automatic migration chain.
-- Run by the approved DEV deployment process after independent target verification.
BEGIN;
-- Dedicated server-owned trust. No credentials are stored here: only public
-- verification keys and exact source pins. Default absent/off.
CREATE TABLE ai_task_bridge.uji10_task195_trust (
  task_id integer PRIMARY KEY REFERENCES public.ai_tasks(id) ON DELETE RESTRICT CHECK (task_id=195),
  environment text NOT NULL CHECK (environment='CST-DEV'),
  company_id text NOT NULL CHECK (company_id='default'),
  enabled boolean NOT NULL DEFAULT false,
  session_id uuid NOT NULL, run_id text NOT NULL UNIQUE CHECK (run_id LIKE 'uji10-195-%'),
  result_sha256 text NOT NULL CHECK (result_sha256 ~ '^[0-9a-f]{64}$'),
  source_log_sha256 text NOT NULL CHECK (source_log_sha256 ~ '^[0-9a-f]{64}$'),
  source_public_key text NOT NULL, receiver_public_key text NOT NULL,
  source_fingerprint text NOT NULL CHECK (source_fingerprint ~ '^[0-9a-f]{64}$'),
  receiver_fingerprint text NOT NULL CHECK (receiver_fingerprint ~ '^[0-9a-f]{64}$'),
  CHECK (source_fingerprint<>receiver_fingerprint)
);
ALTER TABLE ai_task_bridge.uji10_task195_trust ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.uji10_task195_trust FROM PUBLIC, anon, authenticated;
CREATE TABLE ai_task_bridge.uji10_task195_reconciliation (
  binding_id uuid PRIMARY KEY,
  task_id integer NOT NULL UNIQUE REFERENCES public.ai_tasks(id) ON DELETE RESTRICT CHECK (task_id = 195),
  company_id text NOT NULL CHECK (company_id = 'default'),
  task_number text NOT NULL CHECK (task_number = 'WA-2612-4116'),
  environment text NOT NULL CHECK (environment = 'CST-DEV'),
  session_id uuid NOT NULL,
  run_id text NOT NULL UNIQUE CHECK (run_id LIKE 'uji10-195-%'),
  source_fingerprint text NOT NULL CHECK (source_fingerprint ~ '^[0-9a-f]{64}$'),
  receiver_fingerprint text NOT NULL CHECK (receiver_fingerprint ~ '^[0-9a-f]{64}$'),
  nonce text NOT NULL UNIQUE CHECK (nonce ~ '^[0-9a-f]{64}$'),
  challenge_issued_at timestamptz NOT NULL,
  challenge_expires_at timestamptz NOT NULL,
  owner_id text NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 180),
  status text NOT NULL CHECK (status IN ('RECONCILIATION_PENDING','WAITING_FOR_ACK','COMPLETED')),
  result_receipt_id uuid UNIQUE,
  result_persisted_at timestamptz,
  source_proof_sha256 text CHECK (source_proof_sha256 ~ '^[0-9a-f]{64}$'),
  source_proof jsonb,
  ack_receipt_id uuid UNIQUE,
  receiver_proof_sha256 text CHECK (receiver_proof_sha256 ~ '^[0-9a-f]{64}$'),
  receiver_proof jsonb,
  ack_persisted_at timestamptz,
  CHECK (challenge_expires_at > challenge_issued_at AND challenge_expires_at <= challenge_issued_at + interval '5 minutes'),
  CHECK (
   (status='RECONCILIATION_PENDING' AND result_receipt_id IS NULL AND result_persisted_at IS NULL AND source_proof_sha256 IS NULL AND source_proof IS NULL AND ack_receipt_id IS NULL AND receiver_proof_sha256 IS NULL AND receiver_proof IS NULL AND ack_persisted_at IS NULL)
   OR (status='WAITING_FOR_ACK' AND result_receipt_id IS NOT NULL AND result_persisted_at IS NOT NULL AND source_proof_sha256 IS NOT NULL AND source_proof IS NOT NULL AND ack_receipt_id IS NULL AND receiver_proof_sha256 IS NULL AND receiver_proof IS NULL AND ack_persisted_at IS NULL)
   OR (status='COMPLETED' AND result_receipt_id IS NOT NULL AND result_persisted_at IS NOT NULL AND source_proof_sha256 IS NOT NULL AND source_proof IS NOT NULL AND ack_receipt_id IS NOT NULL AND receiver_proof_sha256 IS NOT NULL AND receiver_proof IS NOT NULL AND ack_persisted_at >= result_persisted_at)
  )
);
ALTER TABLE ai_task_bridge.uji10_task195_reconciliation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_task_bridge.uji10_task195_reconciliation FROM PUBLIC, anon, authenticated;

-- Both reconciliation reservation and a normal execution insert lock the
-- same exact parent task. This closes the cross-table race without changing
-- any other task or global worker configuration.
CREATE FUNCTION ai_task_bridge.uji10_task195_block_duplicate_execution()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
 IF NEW.task_id=195 AND NEW.company_id='default' THEN
  PERFORM 1 FROM public.ai_tasks WHERE id=195 AND company_id='default' FOR UPDATE;
  IF EXISTS (SELECT 1 FROM ai_task_bridge.uji10_task195_reconciliation WHERE task_id=195) THEN
   RAISE EXCEPTION 'UJI10_TASK195_RECONCILIATION_NO_REDISPATCH' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END
$$;
CREATE TRIGGER uji10_task195_block_duplicate_execution
BEFORE INSERT OR UPDATE OF task_id,company_id ON public.ai_execution_jobs
FOR EACH ROW WHEN (NEW.task_id=195 AND NEW.company_id='default')
EXECUTE FUNCTION ai_task_bridge.uji10_task195_block_duplicate_execution();
COMMIT;
