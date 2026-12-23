import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {evidenceHash,B006_WORKER} from './b00106-openai-solution.mjs';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {inspectGeneration3ContinuationHistory,inspectGeneration3ContinuationHistoryFixture,assertContinuationLockedState} from './b00106-generation3-continuation-history.mjs';
const h='a'.repeat(64),now=Date.now(),iso=t=>new Date(t).toISOString();
const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
function sample(count=10){
 const i=generation3Identity(),p={...i,kind:'B00106_SUCCESSOR_RESERVED',generation:3,version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',refreshProofDomain:CLICK_KIND,
  priorDispositionSha256:h,priorR11LedgerSha256:h,archivedJobSha256:h,archivedHistorySha256:h,priorConfirmationRecordSha256:h,refreshApprovalPr:570,
  globalWorkers:false,productionChanges:false,...ng,candidateSha:'1'.repeat(40),refreshReviewedAt:iso(now-3600000),refreshDeadline:iso(now+3600000)};
 const plan={identity:i,payload:p,reservationSha256:evidenceHash(p),receiptId:randomUUID(),fixtureOnly:true,authorityAuthenticated:false};
 const e=(kind,sender,payload,n,event_id=randomUUID(),id=randomUUID())=>({id,event_id,kind,sender,payload,received_at:iso(now-10000+n*100)});
 const reserve=e('B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',p,0,i.reservationEventId,plan.receiptId);
 const old=e('JOB_CLAIMED',B006_WORKER,{initial:true,candidateSha:p.candidateSha,reservationReceiptId:reserve.id,reservationSha256:plan.reservationSha256,confirmationRecordSha256:h,leaseFenceHash:'b'.repeat(64)},1);
 const receipt={kind:'B00106_G3_NATIVE_NOEFFECT_DISPOSITION_FIXTURE',fixtureOnly:true,commandExecuted:false,qaArtifactAbsent:true,successorId:i.bridgeJobId,
  reservationReceiptId:reserve.id,reservationSha256:plan.reservationSha256,oldClaimReceiptId:old.id,oldLeaseFenceHash:old.payload.leaseFenceHash,
  nativeCaptureSha256:h,sourcePairSha256:h,oldLeaseExpiresAt:iso(now-9850),sourceCommit:p.candidateSha,...ng};
 const noEffectReceiptSha256=evidenceHash(receipt),disposition=e('B00106_G3_INITIAL_NO_EFFECT_DISPOSITION','cst-dev-successor-reconciler',{receipt,receiptSha256:noEffectReceiptSha256},2,'b00106-g3-noeffect:'+old.id);
 const next=e('JOB_CLAIMED',B006_WORKER,{...old.payload,leaseFenceHash:'c'.repeat(64),noEffectDispositionId:disposition.id,noEffectReceiptSha256},3,'b00106-g3-noeffect-claimed:'+old.id);
 const fail=e('WORKER_FAILED',B006_WORKER,{proof:{normalClaimReceiptId:next.id,leaseFenceHash:next.payload.leaseFenceHash,proofHash:'d'.repeat(64)}},4);
 const solveClaim=e('JOB_CLAIMED',B006_WORKER,{failureProofHash:fail.payload.proof.proofHash},5);
 const solve=e('B00106_SUCCESSOR_SOLUTION',B006_WORKER,{proof:{claimReceiptId:solveClaim.id,failureProofHash:fail.payload.proof.proofHash,proofHash:'e'.repeat(64)}},6);
 const result=e('RESULT_RECORDED',B006_WORKER,{proof:{claimReceiptId:solveClaim.id,solutionProofHash:solve.payload.proof.proofHash}},7);
 const context={reservationSha256:plan.reservationSha256,receiptId:reserve.id,oldClaimReceiptId:old.id,newClaimReceiptId:next.id,oldLeaseFenceHash:old.payload.leaseFenceHash,newLeaseFenceHash:next.payload.leaseFenceHash,noEffectReceiptSha256};
 const ack=e('CALLBACK_ACK','cst-dev-successor-receiver',{continuationBindingSha256:evidenceHash(context),physicalEventCount:8},8);
 const accept=e('B00106_SUCCESSOR_ACCEPTED','cst-dev-successor-owner',{proof:{ackReceiptId:ack.id,resultReceiptId:result.id}},9);
 const events=[reserve,old,disposition,next,fail,solveClaim,solve,result,ack,accept].slice(0,count);
 const n=count-2,row={id:i.bridgeJobId,eventCount:count,status:({4:'RUNNING',5:'FAILED',6:'RUNNING',7:'RUNNING',8:'WAITING_FOR_ACK',10:'COMPLETED'})[count],
  batchStatus:count===10?'PASS':'PENDING',nextStatus:'PENDING',hasResult:[3,4,5,6,8].includes(n),hasCallback:[6,8].includes(n),callbackReceived:n===8,resultVerified:n===8};
 return {plan,events,row,noEffectReceiptSha256};
}
test('new continuation physical observer history projects exact stages without granting authority',()=>{
 for(const n of [4,5,6,7,8,10]){
  const input=sample(n),r=inspectGeneration3ContinuationHistoryFixture(input);
  assert.equal(r.physicalEventCount,n);assert.equal(r.eventCount,n-2);
  assert.equal(r.independentDbAuthenticated,false);assert.equal(r.rootCustodyVerified,false);assert.equal(r.grantsAck,false);
  assert.throws(()=>inspectGeneration3ContinuationHistory(input),/EXACT_HISTORY/);
  assert.deepEqual(assertContinuationLockedState(r,structuredClone(r),r),r);
 }
});
test('new continuation physical history denies duplicate, old claim, stale receipt, mismatched ACK, and drift',()=>{
 for(const change of [
  v=>v.events[3].id=v.events[1].id,v=>v.events[3].payload.leaseFenceHash=v.events[1].payload.leaseFenceHash,
  v=>v.events[4].payload.proof.normalClaimReceiptId=v.events[1].id,v=>v.events[2].payload.receipt.commandExecuted=true,
  v=>v.events[3].payload.noEffectReceiptSha256='f'.repeat(64),v=>v.events[8].payload.physicalEventCount=6,
  v=>v.row.eventCount=8,v=>v.row.nextStatus='PASS',v=>v.events.splice(2,1)
 ]){const v=sample();change(v);assert.throws(()=>inspectGeneration3ContinuationHistoryFixture(v),/B00106_/)}
 const r=inspectGeneration3ContinuationHistoryFixture(sample());
 assert.throws(()=>assertContinuationLockedState(r,{...r,status:'RUNNING'},r),/LOCKED_STATE_CHANGED/);
 assert.throws(()=>assertContinuationLockedState(r,r,{...r,physicalEventCount:8}),/LOCKED_STATE_CHANGED/);
});
