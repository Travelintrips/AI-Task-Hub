-- Disposable role-bound Hub authority. No active role, route or migration.
CREATE ROLE sop_qa_gate_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_gateway NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_assigner NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_verifier NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_receiver NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA ai_task_bridge TO sop_qa_gate_owner,sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
GRANT USAGE ON SCHEMA ai_platform TO sop_qa_gate_owner;
GRANT USAGE ON SCHEMA sop_entry_qa TO sop_qa_gate_owner,sop_qa_gateway;
GRANT SELECT, UPDATE(lease_until) ON ai_task_bridge.jobs TO sop_qa_gate_owner;
GRANT SELECT, INSERT(job_id,event_id,kind,sender,payload) ON ai_task_bridge.job_events TO sop_qa_gate_owner;
GRANT SELECT, UPDATE(metadata_json) ON ai_platform.ai_coding_bridge_commands TO sop_qa_gate_owner;
ALTER TABLE ai_platform.ai_coding_bridge_commands ENABLE ROW LEVEL SECURITY;
CREATE POLICY qa_job_gate_read ON ai_task_bridge.jobs FOR SELECT TO sop_qa_gate_owner
 USING (external_id='sop-job-entry-qa:'||id::text AND idempotency_key=external_id AND source='AI_CORE');
CREATE POLICY qa_job_gate_lock ON ai_task_bridge.jobs FOR UPDATE TO sop_qa_gate_owner
 USING (external_id='sop-job-entry-qa:'||id::text AND idempotency_key=external_id AND source='AI_CORE')
 WITH CHECK (false); -- FOR UPDATE lock needs privilege, actual mutation is denied.
CREATE POLICY qa_event_gate_read ON ai_task_bridge.job_events FOR SELECT TO sop_qa_gate_owner
 USING (EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_event_gate_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_gate_owner
 WITH CHECK (kind='SOP_READ_QA_ENTRY_VERIFIED' AND sender='sop-qa-entry-gate'
   AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_command_gate_read ON ai_platform.ai_coding_bridge_commands FOR SELECT TO sop_qa_gate_owner
 USING (external_command_id='sop-command-entry-qa:'||id::text AND instruction='QA_NOOP_READ_ONLY');
CREATE POLICY qa_command_gate_update ON ai_platform.ai_coding_bridge_commands FOR UPDATE TO sop_qa_gate_owner
 USING (external_command_id='sop-command-entry-qa:'||id::text AND instruction='QA_NOOP_READ_ONLY')
 WITH CHECK (external_command_id='sop-command-entry-qa:'||id::text AND instruction='QA_NOOP_READ_ONLY');
GRANT SELECT(id,external_id,idempotency_key,source) ON ai_task_bridge.jobs TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
CREATE POLICY qa_writer_job_scope ON ai_task_bridge.jobs FOR SELECT TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver
 USING (external_id='sop-job-entry-qa:'||id::text AND idempotency_key=external_id AND source='AI_CORE');
-- Each writer can only append its own evidence category, never update/delete or impersonate another.
GRANT INSERT(job_id,event_id,kind,sender,payload) ON ai_task_bridge.job_events
 TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
CREATE POLICY qa_assignment_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_assigner
 WITH CHECK (kind='SOP_READ_QA_ASSIGNMENT' AND sender='sop-qa-authority' AND event_id LIKE 'sop-read-assignment:qa-role-%' AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_receipt_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_verifier
 WITH CHECK (kind='SOP_READ_QA_VERIFIED' AND sender='sop-qa-authority' AND event_id LIKE 'sop-read-verified:qa-role-%' AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_ack_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_receiver
 WITH CHECK (kind='SOP_READ_QA_INDEPENDENT_ACK' AND sender='sop-qa-independent-receiver' AND event_id LIKE 'sop-read-ack:qa-role-%' AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
GRANT EXECUTE ON FUNCTION sop_entry_qa.record_entry(uuid,jsonb,text),
 sop_entry_qa.release_core_command(uuid,uuid,jsonb,text) TO sop_qa_gate_owner;
-- Gateway can only request an exact event. No caller-defined expected JSON or fingerprint.
-- Dedicated QA gateway is bound to the one synthetic executor; never generalize this role to live workers.
CREATE FUNCTION sop_entry_qa.authority_release(p_job uuid,p_command uuid,p_event text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b jsonb; f text; j uuid;
BEGIN
 IF COALESCE(p_event,'') !~ '^qa-role-[a-z0-9-]{1,50}$' THEN
   RETURN jsonb_build_object('released',false,'reason','AUTHORITY_SCOPE_DENIED'); END IF;
 SELECT id INTO j FROM ai_task_bridge.jobs
  WHERE id=p_job AND owner='qa-executor' AND status='RUNNING' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('released',false,'reason','AUTHORITY_JOB_DENIED'); END IF;
 SELECT payload INTO b FROM ai_task_bridge.job_events
  WHERE job_id=p_job AND event_id='sop-read-assignment:'||p_event
  AND kind='SOP_READ_QA_ASSIGNMENT' AND sender='sop-qa-authority';
 IF b IS NULL OR b->>'executorId' IS DISTINCT FROM 'qa-executor'
  OR b->>'coreCommandId' IS DISTINCT FROM p_command::text
  OR b->>'eventId' IS DISTINCT FROM p_event THEN
  RETURN jsonb_build_object('released',false,'reason','AUTHORITY_ASSIGNMENT_DENIED'); END IF;
 SELECT payload->>'fingerprint' INTO f FROM ai_task_bridge.job_events
  WHERE job_id=p_job AND event_id='sop-read-verified:'||p_event
  AND kind='SOP_READ_QA_VERIFIED' AND sender='sop-qa-authority';
 IF f IS NULL THEN RETURN jsonb_build_object('released',false,'reason','AUTHORITY_RECEIPT_MISSING'); END IF;
 RETURN sop_entry_qa.release_core_command(p_job,p_command,b,f);
END $$;
ALTER FUNCTION sop_entry_qa.authority_release(uuid,uuid,text) OWNER TO sop_qa_gate_owner;
REVOKE ALL ON FUNCTION sop_entry_qa.authority_release(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sop_entry_qa.authority_release(uuid,uuid,text) TO sop_qa_gateway;
