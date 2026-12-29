import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {B005_BATCH,B005_JOB,B005_RECOVERY,b005Admission,b005Command,b005FailureReason,parseB005Failure,readB005Proof,parseB005Recovered,buildB005Summary,validateB005Summary} from '../src/lib/b00105-failed-recovery.mjs';
import {failedFixture,proofFixture,recoveredFixture,nativeFileFixture,ADMISSION,NODE} from '../../../scripts/dev/b00105-evidence-fixture.mjs';
const valid={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',
 AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID:ADMISSION,AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:B005_BATCH,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:B005_RECOVERY};
test('FAILED admission is disabled unless the new exact DEV admission and old binding are both present',()=>{
 assert.equal(b005Admission({}),null);assert.equal(b005Admission(valid),ADMISSION);
 for(const [key,value] of [['NODE_ENV','production'],['APP_ENV','production'],['AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED','false'],
 ['AI_TASK_DEV_BATCH_RECOVERY_ENABLED','false'],['AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID',''],['AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID',randomUUID()],
 ['AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID','openclaw-vps-main-recovery']])assert.equal(b005Admission({...valid,[key]:value}),null,key);
});
test('failure requires bounded native proof, exact original identity, fixed real exit75 command and transient classification',()=>{
 const x=failedFixture();assert.equal(parseB005Failure(x.workerRun,x.scope).report.failure.exitCode,75);
 assert.ok(b005FailureReason(x.workerRun,x.scope).length<=1000);
 for(const mutate of [r=>r.failure.exitCode=0,r=>r.failure.classification='PERMISSION',r=>r.operationId=randomUUID(),
  r=>r.command.args.push('--arbitrary'),r=>r.command.cwd='C:\\other',r=>r.commandHash='f'.repeat(64),
  r=>r.evidenceFile.path='C:\\elsewhere.json',r=>r.jobKey='B001-04',r=>r.sourceCommit='main']){
  const w=structuredClone(x.workerRun),r=JSON.parse(w.result.payloads[0].text);mutate(r);w.result.payloads[0].text=JSON.stringify(r);
  assert.throws(()=>parseB005Failure(w,x.scope),/B00105_/);
 }
 const w=structuredClone(x.workerRun);w.result.meta.agentMeta.terminalReceipt.successfulToolNames=[];
 assert.throws(()=>parseB005Failure(w,x.scope),/NATIVE_RECEIPT/);
 assert.throws(()=>b005Command({sourceCommit:'a'.repeat(40),operationId:x.scope.bridgeJobId,node:'node'}),/APPROVED_COMMAND/);
});
test('failure proof preserves previous checkpoint and exactly one official failure receipt; mutation is detected',()=>{
 const x=failedFixture(),p=proofFixture(x);const read=()=>readB005Proof([JSON.stringify(p)],x.scope,ADMISSION);
 assert.equal(read().previousCheckpoint,'Synthetic historical checkpoint.');
 assert.throws(()=>readB005Proof([JSON.stringify(p),JSON.stringify(p)],x.scope,ADMISSION),/PROOF_REQUIRED/);
 assert.throws(()=>readB005Proof([JSON.stringify(p)],x.scope,'another-admission'),/PROOF_INVALID/);
 p.previousCheckpoint='changed';assert.throws(read,/PROOF_INVALID/);
});
test('functional result binds original failure hash, source, command, distinct native run and actual attempt2',()=>{
 const x=failedFixture(),p=readB005Proof([JSON.stringify(proofFixture(x))],x.scope,ADMISSION),raw=recoveredFixture(p);
 const parsed=parseB005Recovered(raw,x.scope,p),summary=buildB005Summary({...parsed,proof:p,nativeReceiptFile:nativeFileFixture(raw)});
 assert.ok(summary.length<=2000);assert.equal(validateB005Summary(summary,p).checks.attempts,2);
 for(const mutate of [r=>r.checks.attempts=3,r=>r.checks.evidencePreserved=false,r=>r.checks.firstFailureSha256='d'.repeat(64),
  r=>r.failureProofHash='e'.repeat(64),r=>r.sourceCommit='b'.repeat(40),r=>r.commandHash='c'.repeat(64),r=>r.checks.classification='AUTH']){
  const r=JSON.parse(summary);mutate(r);assert.throws(()=>validateB005Summary(JSON.stringify(r),p),/B00105_/);
 }
 const same=structuredClone(raw);same.runId=p.workerRun.runId;same.result.meta.agentMeta.terminalReceipt.runId=same.runId;same.result.meta.agentMeta.terminalReceipt.turnId=same.runId;
 assert.throws(()=>parseB005Recovered(same,x.scope,p),/DISTINCT_RECOVERY/);
});
