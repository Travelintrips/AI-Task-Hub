-- DEV-only rollback before any result/ACK is recorded. Never delete history.
BEGIN;
LOCK TABLE ai_task_bridge.uji10_task195_reconciliation IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM ai_task_bridge.uji10_task195_reconciliation) THEN
  RAISE EXCEPTION 'UJI10_LEDGER_HAS_HISTORY_DO_NOT_DROP';
 END IF;
END
$$;
DROP TRIGGER uji10_task195_block_duplicate_execution ON public.ai_execution_jobs;
DROP FUNCTION ai_task_bridge.uji10_task195_block_duplicate_execution();
DROP TABLE ai_task_bridge.uji10_task195_reconciliation;
DROP TABLE ai_task_bridge.uji10_task195_trust;
COMMIT;
