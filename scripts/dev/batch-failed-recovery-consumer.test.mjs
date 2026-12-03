import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {failedRecoveryConfiguration,failedRecoveryPlan,executeFailedRecovery} from './batch-failed-recovery-consumer.mjs';
import {B005_BATCH,B005_JOB,B005_SOURCE,B005_RECOVERY,readB005Proof} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
import {failedFixture,proofFixture,recoveredFixture,nativeFileFixture,SOURCE,NODE,ADMISSION} from './b00105-evidence-fixture.mjs';
const env={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_RECOVERY_EXECUTE:'true',AI_TASK_DEV_RECOVERY_RESULT_APPROVED:'true',
 AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:B005_BATCH,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:B005_RECOVERY,
 AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED:'true',AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID:ADMISSION,
 AI_TASK_DEV_BATCH_RECOVERY_TOKEN:'synthetic-only-dedicated-recovery-credential',AI_TASK_DEV_BRIDGE_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',
 AI_TASK_DEV_RECOVERY_SOURCE_ROOT:B005_SOURCE+SOURCE,AI_TASK_DEV_RECOVERY_SOURCE_COMMIT:SOURCE,OPENCLAW_NODE_BIN:NODE,OPENCLAW_CLI_PATH:'C:\\synthetic\\openclaw.mjs'};
function adapter(){
 const initial=failedFixture(),proof=readB005Proof([JSON.stringify(proofFixture(initial))],initial.scope,ADMISSION),native=recoveredFixture(proof),calls=[];
 const config=failedRecoveryConfiguration(env,B005_BATCH,B005_JOB),task={id:initial.scope.bridgeJobId,owner:B005_RECOVERY,status:'RUNNING',lease_token:randomUUID(),
  lease_until:new Date(Date.now()+600000).toISOString(),batch_id:B005_BATCH,job_key:B005_JOB,expected_callback_id:initial.scope.callbackId,evidence:[JSON.stringify(proofFixture(initial))]};
 // Keep one exact proof, including stable receipt IDs and hash.
 const rawProof={...proof};delete rawProof.report;task.evidence=[JSON.stringify(rawProof)];
 const x={batchId:B005_BATCH,jobKey:B005_JOB,config,initial,proof,native,task,calls,prompt:null,
  request:async(method,path,body,options)=>{
   calls.push({method,path,body,options});
   if(path.endsWith('preflight'))return {scope:'CST-DEV-B00105-FAILED-RECOVERY',batchId:B005_BATCH,jobKey:B005_JOB,workerId:B005_RECOVERY,admissionId:ADMISSION,recoveryEligible:true};
   if(path.endsWith('claim'))return {accepted:true,scope:'CST-DEV-B00105-FAILED-RECOVERY',admissionId:ADMISSION,task};
   return {accepted:true,status:'WAITING_FOR_ACK',receiptId:randomUUID(),callbackId:initial.scope.callbackId};
  },
  runOpenClaw:async args=>{calls.push({kind:args[0]});if(args[0]==='agents')return [{id:'gpt02-dev',model:'openai/fixture'}];x.prompt=JSON.parse(args[args.indexOf('--message')+1]);return x.native;},
  recordNativeReceipt:async native=>{calls.push({kind:'save'});return nativeFileFixture(native);}
 };
 return x;
}
test('new FAILED admission, old submission approval, exact scope and source plan are required before runtime',()=>{
 assert.ok(failedRecoveryConfiguration(env,B005_BATCH,B005_JOB).plan);
 for(const [key,value] of [['AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED','false'],['AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID',''],
 ['AI_TASK_DEV_RECOVERY_RESULT_APPROVED','false'],['AI_TASK_DEV_RECOVERY_SOURCE_ROOT','C:\\unapproved'],['AI_TASK_DEV_RECOVERY_SOURCE_COMMIT','main']])
 assert.throws(()=>failedRecoveryConfiguration({...env,[key]:value},B005_BATCH,B005_JOB));
 assert.throws(()=>failedRecoveryConfiguration(env,B005_BATCH,'B001-04'),/ADMISSION_DISABLED/);
 assert.throws(()=>failedRecoveryPlan({}),/APPROVED_PLAN/);
});
test('consumer performs exactly one claim before actual worker; same approved command and callback; no ACK',async()=>{
 const x=adapter(),result=await executeFailedRecovery(x);assert.equal(result.recorded,true);assert.equal(result.receiverAckRequired,true);
 assert.deepEqual(x.calls.map(c=>c.kind??c.path.split('/').at(-1)),['failed-recovery-preflight','agents','failed-recovery-claim','agent','save','failed-recovery-result']);
 assert.deepEqual(x.prompt.command,x.proof.report.command);assert.equal(x.prompt.scope.callbackId,x.initial.scope.callbackId);
 assert.ok(x.prompt.instructions.some(i=>i.includes('native OpenClaw read/exec')));assert.ok(x.prompt.instructions.some(i=>i.includes('once in this turn')));
 const submission=x.calls.at(-1);assert.equal(submission.body.leaseToken,x.task.lease_token);assert.equal(submission.body.eventId,'b00105-recovery-result:'+x.native.runId);
 assert.deepEqual(submission.options,{retryResult:true});assert.ok(!JSON.stringify(x.prompt).includes(env.AI_TASK_DEV_BATCH_RECOVERY_TOKEN));
});
test('invalid/mutated plan and wrong admission stop before claim or worker execution',async()=>{
 const x=adapter();x.config.plan.sourceRoot='C:\\unapproved';await assert.rejects(()=>executeFailedRecovery(x),/APPROVED_PLAN/);assert.equal(x.calls.length,0);
 const y=adapter();y.config.admissionId='another-admission';await assert.rejects(()=>executeFailedRecovery(y),/NOT_ELIGIBLE/);assert.equal(y.calls.length,1);
});
test('unknown claim delivery never repeats the claim or launches work',async()=>{
 const x=adapter(),original=x.request;x.request=async(...args)=>{if(args[1].endsWith('claim')){x.calls.push({kind:'unknown-claim'});throw Error('transport unknown');}return original(...args);};
 await assert.rejects(()=>executeFailedRecovery(x),/transport unknown/);
 assert.equal(x.calls.filter(c=>c.kind==='unknown-claim').length,1);assert.equal(x.calls.filter(c=>c.kind==='agent').length,0);
});
test('same original source, operation, command and unexpired fence must survive claim',async()=>{
 const x=adapter();x.config.plan.sourceCommit='c'.repeat(40);x.config.plan.sourceRoot=B005_SOURCE+x.config.plan.sourceCommit;
 await assert.rejects(()=>executeFailedRecovery(x),/FAILURE_SOURCE_MISMATCH/);assert.equal(x.calls.filter(c=>c.kind==='agent').length,0);
 const y=adapter();y.task.lease_until=new Date().toISOString();await assert.rejects(()=>executeFailedRecovery(y),/CLAIM_RECEIPT_INVALID/);
});
test('wrong recovery source or narrative success never saves a receipt or submits result',async()=>{
 for(const mutate of [r=>r.sourceCommit='d'.repeat(40),r=>r.checks.attempts=99,r=>r.failureProofHash='f'.repeat(64)]){
  const x=adapter(),p=JSON.parse(x.native.result.payloads[0].text);mutate(p);x.native.result.payloads[0].text=JSON.stringify(p);
  await assert.rejects(()=>executeFailedRecovery(x),/FUNCTIONAL_EVIDENCE/);
  assert.equal(x.calls.filter(c=>c.kind==='save').length,0);assert.equal(x.calls.filter(c=>c.path?.endsWith('result')).length,0);
 }
 const x=adapter();x.native.result.payloads[0].text='Everything succeeded';await assert.rejects(()=>executeFailedRecovery(x));assert.equal(x.calls.filter(c=>c.kind==='save').length,0);
});
test('BLOCKED native outcome stays evidence-only and never creates result or ACK',async()=>{
 const x=adapter();x.native.result.payloads[0].text=JSON.stringify({outcome:'BLOCKED',summary:'Cannot verify the source manifest.',evidence:['Missing fixture manifest']});
 const r=await executeFailedRecovery(x);assert.equal(r.recorded,false);assert.equal(r.workerOutcome,'BLOCKED');assert.equal(x.calls.filter(c=>c.kind==='save').length,0);
});
