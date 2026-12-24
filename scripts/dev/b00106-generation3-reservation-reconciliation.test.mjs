import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {CLICK_KIND} from '../../artifacts/api-server/src/lib/b00106-generation3-click-review.mjs';
import {projectDisposableReconciliation as inspect,reconcileExistingReservationInTransaction as read} from './b00106-generation3-reservation-reconciliation.mjs';
process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const h='a'.repeat(64),now=Date.now(),iso=t=>new Date(t).toISOString();
const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
function sample(count=10){
 const i=generation3Identity(),p={...i,kind:'B00106_SUCCESSOR_RESERVED',generation:3,version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',refreshProofDomain:CLICK_KIND,
  priorDispositionSha256:h,priorR11LedgerSha256:h,archivedJobSha256:h,archivedHistorySha256:h,priorConfirmationRecordSha256:h,refreshApprovalPr:570,
  globalWorkers:false,productionChanges:false,...ng,candidateSha:'1'.repeat(40),refreshReviewedAt:iso(now-3600000),refreshDeadline:iso(now+3600000)};
 const plan={identity:i,payload:p,reservationSha256:evidenceHash(p),receiptId:randomUUID(),fixtureOnly:true,authorityAuthenticated:false};
 const e=(kind,sender,payload,n,event_id=randomUUID(),id=randomUUID())=>({id,event_id,kind,sender,payload,received_at:iso(now-10000+n*100)});
 const reserve=e('B00106_SUCCESSOR_RESERVED','cst-dev-successor-producer',p,0,i.reservationEventId,plan.receiptId);
 const token=randomUUID();
 const old=e('JOB_CLAIMED',B006_WORKER,{initial:true,candidateSha:p.candidateSha,reservationReceiptId:reserve.id,reservationSha256:plan.reservationSha256,confirmationRecordSha256:h,leaseFenceHash:evidenceHash(token)},1,'claimed:'+token);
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
 for(const event of events)event.job_id=i.bridgeJobId;
 Object.assign(row,{observedAt:iso(now-100),parentStatus:'BLOCKED',identityCount:1,sessionCount:0,owner:B006_WORKER,
  hasLease:true,leaseUntil:count===2?receipt.oldLeaseExpiresAt:iso(now+60000)});
 if(count===2)row.status='RUNNING';
 return {plan,events,row,leaseFenceHash:count===2?old.payload.leaseFenceHash:next.payload.leaseFenceHash};
}

test('no live reads in test context, including injected clients',async()=>{
 let calls=0;
 await assert.rejects(read({query(){calls++}}),/DEFAULT_OFF/);
 assert.equal(calls,0);
});
test('a two-event snapshot never clears either prior intent',()=>{
 const input=sample(2),proof=inspect(input);
 assert.equal(proof.reason,'UNRESOLVED_PRIOR_INTENT');
 assert.equal(proof.externalEffectsExcluded,false);
 assert(!JSON.stringify(proof).includes(input.events[1].event_id.slice(8)));
 assert.equal(inspect({...input,incident:'different'}).duplicateKey,proof.duplicateKey);
 assert.equal(inspect(structuredClone(input)).orderedHistorySha256,proof.orderedHistorySha256);
});
test('duplicate key follows original claim through the terminal chain',()=>{
 const input=sample(),terminal=inspect(input);
 const prior=structuredClone(input);
 prior.events.length=2;
 Object.assign(prior.row,{eventCount:2,status:'RUNNING',batchStatus:'PENDING',hasResult:false,hasCallback:false,
  resultVerified:false,callbackReceived:false,leaseUntil:input.events[2].payload.receipt.oldLeaseExpiresAt});
 prior.leaseFenceHash=input.events[1].payload.leaseFenceHash;
 assert.equal(inspect(prior).duplicateKey,terminal.duplicateKey);
});
for(const count of [2,4,5,6,7,8,10])test('no action possible at physical count '+count,()=>{
 const proof=inspect(sample(count));
 assert.equal(proof.physicalEventCount,count);
 assert.equal(proof.logicalEventCount,count===2?2:count-2);
 assert.equal(proof.remainingAttempts,0);
 assert.equal(proof.decision,'HOLD');
 assert.equal(proof.finalAckVerified,false);
 for(const k of Object.keys(ng))assert.equal(proof[k],false);
 if(count===4)assert.equal(proof.reason,'MISSING_DURABLE_HANDOFF');
 if(count===8)assert.equal(proof.reason,'WAITING_FOR_ACK');
 if(count===10)assert.equal(proof.reason,'TERMINAL_CHAIN_REQUIRES_INDEPENDENT_REVIEW');
});
test('late or expired continuation cannot release handoff',()=>{
 const x=sample(4);x.row.leaseUntil=iso(now-5000);
 assert.equal(inspect(x).reason,'EXPIRED_CONTINUATION');
 x.leaseFenceHash=h;assert.throws(()=>inspect(x));
});
test('missing, repeated, substituted and reordered evidence denied',()=>{
 for(const mutate of [
  x=>x.row.identityCount=2,x=>x.row.sessionCount=1,x=>x.row.nextStatus='PASS',
  x=>x.row.observedAt=iso(now-16000),x=>x.row.observedAt=iso(now+60000),
  x=>x.events[2].job_id=randomUUID(),x=>x.events.splice(3,1),x=>x.events.reverse(),
  x=>x.events[2].id=x.events[1].id,x=>x.events[3].event_id=x.events[1].event_id,
  x=>x.events[1].event_id='claimed:'+randomUUID(),x=>x.events[3].payload.leaseFenceHash=x.events[1].payload.leaseFenceHash,
  x=>x.events[2].payload.receipt.commandExecuted=true,x=>x.events[8].payload.physicalEventCount=10,
  x=>x.events[9].payload.proof.resultReceiptId=randomUUID(),x=>x.events[9].payload.proof.ackReceiptId=randomUUID(),
  x=>x.row.resultVerified=false,x=>x.plan.receiptId=randomUUID(),x=>x.plan.fixtureOnly=false
 ]){const x=sample();mutate(x);assert.throws(()=>inspect(x))}
});
