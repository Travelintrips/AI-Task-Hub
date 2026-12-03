import test from 'node:test';
import assert from 'node:assert/strict';
import { controlledFixture,proofFixture,functionalFixture,receiptFixture } from '../../../scripts/dev/b00104-evidence-fixture.mjs';
import { parseControlledCheckpoint,readCheckpointProof,parseFunctionalWorkerRun,buildFunctionalSummary,validateFunctionalSummary } from '../src/lib/b00104-worker-evidence.mjs';
import { executeRecovery,workerEnvironment,DELL_RECOVERY_WORKER,b00104ContinuationPlan } from '../../../scripts/dev/batch-partial-recovery-consumer.mjs';

const copy=x=>JSON.parse(JSON.stringify(x));
const mutatePayload=(native,fn)=>{const payload=JSON.parse(native.result.payloads[0].text);fn(payload);native.result.payloads[0].text=JSON.stringify(payload);};
test('checkpoint binds actual projection, immutable source commit, previous checkpoint and exact callback',()=>{
 const f=proofFixture(),p=readCheckpointProof(['prior evidence',JSON.stringify(f.proof)],f.scope);
 assert.equal(p.workerRun.runId,f.workerRun.runId);assert.equal(p.previousCheckpoint,'historical synthetic checkpoint');
 assert.equal(p.report.sourceCommit,'a'.repeat(40));assert.equal(p.callbackId,f.scope.callbackId);
 assert.throws(()=>readCheckpointProof([JSON.stringify(f.proof)],{...f.scope,callbackId:'wrong'}),/CORRELATION_MISMATCH/);
 assert.throws(()=>readCheckpointProof([JSON.stringify(f.proof),JSON.stringify(f.proof)],f.scope),/PROOF_REQUIRED/);
 const tampered=copy(f.proof);tampered.previousCheckpoint='changed';
 assert.throws(()=>readCheckpointProof([JSON.stringify(tampered)],f.scope),/PROOF_INVALID/);
});
test('no successful native tools, reroute, mismatched run and narrative evidence fail closed',()=>{
 const f=controlledFixture();
 for(const change of [
  n=>n.result.meta.agentMeta.terminalReceipt.successfulToolNames=[],
  n=>n.result.meta.agentMeta.terminalReceipt.rerouted=true,
  n=>n.result.meta.agentMeta.terminalReceipt.runId='00000000-0000-4000-8000-000000000000',
  n=>n.result.payloads[0].text='PARTIAL, claimed as done'
 ]) {const native=copy(f.workerRun);change(native);assert.throws(()=>parseControlledCheckpoint(native,f.scope));}
});
test('checkpoint rejects path traversal, unbounded or unrelated payload fields and empty real steps',()=>{
 const f=controlledFixture();
 for(const change of [
  p=>p.evidenceFile.path=p.evidenceFile.path.replace('synthetic-phase1.json','..\\other.json'),
  p=>p.sourceCommit='future/invented/branch',
  p=>p.completedStep='',
  p=>p.remainingStep='x'.repeat(501),
  p=>p.evidence=['x'.repeat(241)],
  p=>p.authHeader='must never be part of this projection',
  p=>p.bridgeJobId='00000000-0000-4000-8000-000000000000'
 ]) {const native=copy(f.workerRun);mutatePayload(native,change);assert.throws(()=>parseControlledCheckpoint(native,f.scope));}
});
test('functional summary preserves phase1 commit and permits actual different phase2 commit, under 2000 chars',()=>{
 const f=proofFixture(),proof=readCheckpointProof([JSON.stringify(f.proof)],f.scope);
 const native=functionalFixture(proof,f.scope),parsed=parseFunctionalWorkerRun(native,proof,f.scope);
 const summary=buildFunctionalSummary({...parsed,proof,nativeReceiptFile:receiptFixture(native)});
 assert.ok(summary.length<=2000);const result=validateFunctionalSummary(summary,proof);
 assert.equal(result.initialSourceCommit,'a'.repeat(40));assert.equal(result.sourceCommit,'c'.repeat(40));
 assert.equal(result.runId,native.runId);assert.equal(result.checks.failedTests,0);
});
test('functional PASS rejects stale lineage, failed tests, missing measurements, reused phase file/run and malformed native receipt file',()=>{
 const f=proofFixture(),proof=readCheckpointProof([JSON.stringify(f.proof)],f.scope),native=functionalFixture(proof,f.scope);
 for(const change of [
  p=>p.checkpointProofHash='f'.repeat(64),p=>p.initialSourceCommit='f'.repeat(40),
  p=>p.checks.failedTests=1,p=>p.checks.passedTests=0,p=>p.checks.continuationExitCode=1,
  p=>p.checks.priorEvidenceSha256='f'.repeat(64),p=>p.evidenceFile.path=proof.report.evidenceFile.path
 ]) {const value=copy(native);mutatePayload(value,change);assert.throws(()=>parseFunctionalWorkerRun(value,proof,f.scope));}
 const old=copy(native);old.runId=proof.workerRun.runId;old.result.meta.agentMeta.terminalReceipt.runId=old.runId;old.result.meta.agentMeta.terminalReceipt.turnId=old.runId;
 assert.throws(()=>parseFunctionalWorkerRun(old,proof,f.scope),/DISTINCT_RESUME_RUN/);
 const parsed=parseFunctionalWorkerRun(native,proof,f.scope);
 assert.throws(()=>buildFunctionalSummary({...parsed,proof,nativeReceiptFile:{...receiptFixture(native),path:proof.report.evidenceFile.path}}),/NATIVE_RECEIPT_FILE/);
});
test('worker child environment strips application authority while keeping approved OpenClaw profile environment',()=>{
 const actual=workerEnvironment({PATH:'/fixture',AI_TASK_DEV_BATCH_RECOVERY_TOKEN:'synthetic',AI_TASK_BRIDGE_TOKEN:'synthetic2',
  ai_task_bridge_ack_token:'synthetic3',AI_TASK_DEV_BATCH_READ_TOKEN:'synthetic4',SESSION_SECRET:'synthetic5',
  SUPABASE_DATABASE_URL_DEV:'synthetic6',OPENCLAW_STATE_DIR:'fixture-profile',OPENAI_API_KEY:'official-profile-fixture'});
 assert.deepEqual(Object.keys(actual).sort(),['OPENAI_API_KEY','OPENCLAW_STATE_DIR','PATH']);
});
test('B004 consumer resumes exact proof and records actual native projection before sending one result, never ACK',async()=>{
 const f=proofFixture(),scope=f.scope,events=[];let summary;
 const task={id:scope.bridgeJobId,batch_id:scope.batchId,job_key:scope.jobKey,owner:DELL_RECOVERY_WORKER,status:'RUNNING',
  lease_token:'22222222-2222-4222-8222-222222222222',lease_until:new Date(Date.now()+600000).toISOString(),
  expected_callback_id:scope.callbackId,checkpoint:'actual stored fixture checkpoint',evidence:['prior evidence',JSON.stringify(f.proof)]};
 const proof=readCheckpointProof(task.evidence,scope),native=functionalFixture(proof,scope);
 const node='C:\\Program Files\\nodejs\\node.exe',sourceCommit='c'.repeat(40);
 const continuationPlan=b00104ContinuationPlan({...scope,node,sourceCommit,sourceRoot:'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-source\\'+sourceCommit});
 const result=await executeRecovery({batchId:scope.batchId,jobKey:scope.jobKey,config:{owner:DELL_RECOVERY_WORKER,node,continuationPlan},
  request:async(method,path,body)=>{
   if(method==='GET'){events.push('preflight');return {batchId:scope.batchId,scope:'CST-DEV-BATCH-RECOVERY-READ-ONLY',workerId:DELL_RECOVERY_WORKER,jobs:[{jobKey:scope.jobKey,batchStatus:'PARTIAL',recoveryEligible:true}]};}
   if(path.endsWith('/recovery-claim')){events.push('claim');return {accepted:true,scope:'CST-DEV-BATCH-RECOVERY',task};}
   assert.ok(path.endsWith('/recovery-result'));events.push('result');summary=body.resultSummary;
   assert.equal(body.callbackId,scope.callbackId);assert.equal(body.eventId,'recovery-result:'+native.runId);
   return {accepted:true,status:'WAITING_FOR_ACK',callbackId:scope.callbackId,receiptId:'33333333-3333-4333-8333-333333333333'};
  },
  runOpenClaw:async args=>{
   if(args[0]==='agents'){events.push('agents');return [{id:'gpt02-dev',model:'openai/fixture'}];}
   events.push('worker');const prompt=JSON.parse(args[args.indexOf('--message')+1]);
   assert.equal(prompt.functionalResultContract.checkpointProofHash,proof.checkpointProofHash);
   assert.ok(!JSON.stringify(prompt).includes(task.lease_token));return native;
  },
  recordNativeReceipt:async value=>{events.push('native-file');assert.deepEqual(value,native);return receiptFixture(value);}
 });
 assert.deepEqual(events,['preflight','agents','claim','worker','native-file','result']);
 assert.equal(validateFunctionalSummary(summary,proof).runId,native.runId);assert.equal(result.receiverAckRequired,true);
});
