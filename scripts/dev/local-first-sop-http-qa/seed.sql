CREATE TABLE sop_entry_qa.http_seed(binding jsonb NOT NULL);
INSERT INTO sop_entry_qa.http_seed VALUES (
 jsonb_build_object('scope','SOP_READ_JOB_START_QA','environment','CST-DEV','policyVersion','1.2.2',
 'policyCommit','ba367396384838cf99d226d2b68236f690011170','phase','start','jobId','a1000000-0000-4000-8000-000000000001',
 'eventId','qa-role-http-boundary','baseSha',repeat('1',40),'projectGuidanceBlob',repeat('2',40),'checkpointRef','qa-http-current',
 'executorId','qa-executor','leaseToken','a1000000-0000-4000-8000-000000000003','coreCommandId','a1000000-0000-4000-8000-000000000002',
 'coreClaimToken','a1000000-0000-4000-8000-000000000004'));
INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until)
SELECT (binding->>'jobId')::uuid,'AI_CORE','sop-job-entry-qa:'||(binding->>'jobId'),'sop-job-entry-qa:'||(binding->>'jobId'),
'HTTP QA','RUNNING','qa-executor',(binding->>'leaseToken')::uuid,clock_timestamp()+interval '10 minutes' FROM sop_entry_qa.http_seed;
INSERT INTO ai_platform.ai_coding_bridge_commands(id,external_command_id,source,command_type,instruction,authority_json,metadata_json,status)
SELECT (binding->>'coreCommandId')::uuid,'sop-command-entry-qa:'||(binding->>'coreCommandId'),'chatgpt','INSTRUCTION','QA_NOOP_READ_ONLY',
'{"approvedActions":["read"],"scope":"SOP_READ_COMMAND_RELEASE_QA_ONLY"}',
jsonb_build_object('qaHubJobId',binding->>'jobId','assignedClientId','qa-executor','claimedBy','qa-executor',
'claimToken',binding->>'coreClaimToken','claimLeaseExpiresAt',(clock_timestamp()+interval '10 minutes')::text),'PROCESSING'
FROM sop_entry_qa.http_seed;
GRANT USAGE ON SCHEMA sop_entry_qa TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
GRANT SELECT ON sop_entry_qa.http_seed TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
