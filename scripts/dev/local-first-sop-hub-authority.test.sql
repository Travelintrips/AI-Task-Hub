-- New role-bound tests only; do not execute #2042/#2043 suites.
DO $$
DECLARE j uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
 h uuid:=gen_random_uuid(); cl uuid:=gen_random_uuid(); e text:='qa-role-new';
 b jsonb; f text:=repeat('b',64); a jsonb; denied boolean;
BEGIN
 b:=jsonb_build_object('scope','SOP_READ_JOB_START_QA','environment','CST-DEV','policyVersion','1.2.2',
 'policyCommit','ba367396384838cf99d226d2b68236f690011170','phase','start','jobId',j::text,'eventId',e,
 'baseSha',repeat('1',40),'projectGuidanceBlob',repeat('2',40),'checkpointRef','qa-role-current',
 'executorId','qa-executor','leaseToken',h::text,'coreCommandId',c::text,'coreClaimToken',cl::text);
 INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until)
 VALUES (j,'AI_CORE','sop-job-entry-qa:'||j::text,'sop-job-entry-qa:'||j::text,'Role QA','RUNNING','qa-executor',h,clock_timestamp()+interval '5 minutes'),
 (r,'AI_CORE','qa-recovery-excluded','qa-recovery-excluded','Excluded synthetic recovery','RUNNING','qa-executor',h,clock_timestamp()+interval '5 minutes');
 INSERT INTO ai_platform.ai_coding_bridge_commands(id,external_command_id,source,command_type,instruction,authority_json,metadata_json,status)
 VALUES(c,'sop-command-entry-qa:'||c::text,'chatgpt','INSTRUCTION','QA_NOOP_READ_ONLY',
 '{"approvedActions":["read"],"scope":"SOP_READ_COMMAND_RELEASE_QA_ONLY"}',
 jsonb_build_object('qaHubJobId',j::text,'assignedClientId','qa-executor','claimedBy','qa-executor',
 'claimToken',cl::text,'claimLeaseExpiresAt',(clock_timestamp()+interval '5 minutes')::text),'PROCESSING');

 SET LOCAL ROLE sop_qa_gateway;
 denied:=false; BEGIN PERFORM id FROM ai_task_bridge.job_events LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'gateway can read raw events'; END IF;
 RAISE NOTICE 'PASS gateway_raw_event_read_denied';
 denied:=false; BEGIN PERFORM sop_entry_qa.release_core_command(j,c,b,f); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'gateway can call underlying transaction'; END IF;
 RAISE NOTICE 'PASS gateway_raw_release_function_denied';
 denied:=false; BEGIN UPDATE ai_platform.ai_coding_bridge_commands SET metadata_json='{}' WHERE id=c; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'gateway can write raw command'; END IF;
 RAISE NOTICE 'PASS gateway_raw_command_write_denied';
 a:=sop_entry_qa.authority_release(r,c,e);
 IF a->>'reason'<>'AUTHORITY_JOB_DENIED' OR a ? 'instruction' THEN RAISE EXCEPTION 'excluded scope leaked'; END IF;
 RAISE NOTICE 'PASS excluded_job_invisible_to_authority';
 RESET ROLE;

 SET LOCAL ROLE sop_qa_assigner;
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES(j,'sop-read-assignment:'||e,'SOP_READ_QA_ASSIGNMENT','sop-qa-authority',b);
 denied:=false; BEGIN
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES(r,'sop-read-assignment:qa-role-excluded','SOP_READ_QA_ASSIGNMENT','sop-qa-authority',b);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'assigner wrote excluded job'; END IF;
 RAISE NOTICE 'PASS assignment_scope_rls_denied';
 RESET ROLE;

 SET LOCAL ROLE sop_qa_verifier;
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES(j,'sop-read-verified:'||e,'SOP_READ_QA_VERIFIED','sop-qa-authority',b||jsonb_build_object('fingerprint',f));
 denied:=false; BEGIN
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES(j,'sop-read-ack:'||e,'SOP_READ_QA_INDEPENDENT_ACK','sop-qa-independent-receiver',b||jsonb_build_object('fingerprint',f));
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'verifier forged receiver ACK'; END IF;
 RAISE NOTICE 'PASS verifier_cannot_forge_ack';
 RESET ROLE;

 SET LOCAL ROLE sop_qa_gateway;
 a:=sop_entry_qa.authority_release(j,c,e);
 IF a->>'released'<>'false' OR a ? 'instruction' THEN RAISE EXCEPTION 'released without independent role'; END IF;
 RAISE NOTICE 'PASS gateway_waits_for_distinct_receiver';
 RESET ROLE;

 SET LOCAL ROLE sop_qa_receiver;
 denied:=false; BEGIN
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES(j,'sop-read-verified:qa-role-fake','SOP_READ_QA_VERIFIED','sop-qa-authority',b);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'receiver can impersonate verifier'; END IF;
 RAISE NOTICE 'PASS receiver_cannot_forge_verified_event';
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
 VALUES(j,'sop-read-ack:'||e,'SOP_READ_QA_INDEPENDENT_ACK','sop-qa-independent-receiver',b||jsonb_build_object('fingerprint',f));
 denied:=false; BEGIN UPDATE ai_task_bridge.job_events SET payload='{}' WHERE job_id=j; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'receiver can alter evidence'; END IF;
 RAISE NOTICE 'PASS append_only_receipt_role';
 RESET ROLE;

 SET LOCAL ROLE sop_qa_gateway;
 a:=sop_entry_qa.authority_release(j,c,e);
 IF a->>'released'<>'true' OR a->>'instruction'<>'QA_NOOP_READ_ONLY' THEN RAISE EXCEPTION 'role scoped release failed: %',a; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=j AND kind='SOP_READ_QA_ENTRY_VERIFIED')<>1
 OR NOT (SELECT metadata_json ? 'sopReadReleaseQa' FROM ai_platform.ai_coding_bridge_commands WHERE id=c)
 THEN RAISE EXCEPTION 'atomic evidence not committed'; END IF;
 RAISE NOTICE 'PASS role_scoped_authority_release';
END $$;
SELECT 'ROLE_BOUND_HUB_AUTHORITY_10_OF_10_PASS';
