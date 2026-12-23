import test from 'node:test';
import assert from 'node:assert/strict';
import {G3_STATE_SQL,inspectGeneration3ConsumedState,readAuthenticatedGeneration3ConsumedStateAndLedger} from './b00106-generation3-consumed-state-reader.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from '../../artifacts/api-server/src/lib/b00106-generation3-click-review.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const i=generation3Identity(),h='a'.repeat(64),head='1'.repeat(40),merge='2'.repeat(40),consentHead='3'.repeat(40),now=Date.parse('2026-12-22T15:00:00.000Z');
const deadline=new Date(now+3600000).toISOString(),receipt='ec7dd1f7-556d-4acb-abba-6f5dce6255d9';
const payload={...i,kind:'B00106_SUCCESSOR_RESERVED',generation:3,version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',
 refreshProofDomain:CLICK_KIND,priorDispositionSha256:h,priorR11LedgerSha256:'87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe',
 archivedJobSha256:h,archivedHistorySha256:h,priorConfirmationRecordSha256:h,refreshApprovalPr:560,globalWorkers:false,productionChanges:false,
 grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,candidateSha:head,mergeSha:merge,
 priorReservationReceiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',priorRefreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',
 priorDispositionEventId:'ec7dd1f7-556d-4acb-abba-6f5dce6255d8'};
const plan={identity:i,payload,reservationSha256:evidenceHash(payload),receiptId:receipt};
const l={scopePolicyVerified:true,ledgerRlsVerified:true,receiptId:receipt,reservationSha256:plan.reservationSha256,approvalPr:560,approvalHead:consentHead,deadline};
const o={candidateSha:head,mergeSha:merge,consentPr:560,consentHead,deadline};
const blocked={id:i.bridgeJobId,identityCount:1,sessionCount:0,parentStatus:'BLOCKED',nextStatus:'PENDING',batchStatus:'PENDING',status:'BLOCKED',eventCount:1,
 owner:null,hasLease:false,leaseUntil:null,hasResult:false,hasCallback:false,callbackReceived:false,resultVerified:false,observedAt:new Date(now-100).toISOString()};
const row=(status,eventCount)=>({...blocked,status,eventCount,owner:'gpt02-dev',hasLease:true,leaseUntil:new Date(now+60000).toISOString(),
 hasResult:[3,4,5,6,8].includes(eventCount),hasCallback:[6,8].includes(eventCount),callbackReceived:eventCount===8,resultVerified:eventCount===8,batchStatus:eventCount===8?'PASS':'PENDING'});
test('G3 consumed observer checks all exact phase/count states without any grant',()=>{
 for(const r of [blocked,row('RUNNING',2),row('FAILED',3),row('RUNNING',4),row('RUNNING',5),row('WAITING_FOR_ACK',6),row('COMPLETED',8)]){
  const v=inspectGeneration3ConsumedState(r,l,plan,o,r.status==='COMPLETED',now);
  assert.equal(v.independentDbAuthenticated,false);assert.equal(v.grantsAck,false);assert.equal(v.rootCustodyVerified,false);assert.equal(v.eventCount,r.eventCount);
 }
 assert.match(G3_STATE_SQL,/transaction_timestamp/);assert.doesNotMatch(G3_STATE_SQL,/j\.lease_token\s+AS/i);
});
test('G3 consumed observer denies phase, identity, ledger, next intent and stale or expired mutation observation',()=>{
 for(const patch of [{eventCount:2},{sessionCount:1},{identityCount:2},{nextStatus:'PASS'},{parentStatus:'RUNNING'},{hasCallback:true},{observedAt:new Date(now-15001).toISOString()},{observedAt:new Date(now+1).toISOString()}])
  assert.throws(()=>inspectGeneration3ConsumedState({...blocked,...patch},l,plan,o,false,now));
 assert.throws(()=>inspectGeneration3ConsumedState(row('COMPLETED',8),l,plan,o,false,now));
 assert.throws(()=>inspectGeneration3ConsumedState(blocked,{...l,approvalPr:549},plan,o,false,now));
 const expired=new Date(now-1000).toISOString();
 assert.throws(()=>inspectGeneration3ConsumedState(blocked,{...l,deadline:expired},plan,{...o,deadline:expired},false,now));
 assert.throws(()=>inspectGeneration3ConsumedState(row('RUNNING',2),{...l,scopePolicyVerified:false},plan,o,false,now));
});
test('G3 root consumed reader unavailable in test or injected input context',async()=>{
 await assert.rejects(readAuthenticatedGeneration3ConsumedStateAndLedger(),/ROOT_DEFAULT_OFF/);
 await assert.rejects(readAuthenticatedGeneration3ConsumedStateAndLedger({client:{}}),/ROOT_DEFAULT_OFF/);
});

test('G3 nonterminal reader admits measured latency while terminal retains 5s',()=>{
 const observedAt=new Date(now-5793).toISOString();
 assert.equal(inspectGeneration3ConsumedState({...blocked,observedAt},l,plan,o,false,now).grantsClaim,false);
 assert.throws(()=>inspectGeneration3ConsumedState({...row('COMPLETED',8),observedAt},l,plan,o,true,now),/EXACT_BINDING/);
 assert.throws(()=>inspectGeneration3ConsumedState({...blocked,observedAt:new Date(now-15001).toISOString()},l,plan,o,false,now),/EXACT_BINDING/);
});

test('renewal observer cannot select an unrelated reservation or reinterpret the historic ledger deadline',async()=>{
 const {generation3ContinuationRenewalStatement}=await import('../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs');
 const {canonicalJson}=await import('../../artifacts/api-server/src/lib/b00106-openai-solution.mjs');
 const {G3_REPAIR}=await import('../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs');
 const clock=Date.parse('2026-12-23T15:00:00.000Z'),release={prNumber:575,candidateSha:'c'.repeat(40),mergeSha:'d'.repeat(40),baseSha:'9816e9d72b9813dc452719fbd2d628a772f7415e'};
 const statement=generation3ContinuationRenewalStatement({release,deadline:new Date(clock+3600000).toISOString()});
 const core={kind:'B00106_G3_CONTINUATION_RENEWAL_REVIEW_BINDING_ONLY',statement,prNumber:576,approvalHead:'e'.repeat(40),reviewId:'5',reviewedAt:new Date(clock-1000).toISOString(),artifactSha256:evidenceHash(canonicalJson(statement)+'\n')};
 const continuationReview={candidateSha:'9d2e56791cd4286fe483b491f9ebae2f3ad3e084',mergeSha:release.baseSha,deadline:G3_REPAIR.deadline,
 renewal:{...core,proofSha256:evidenceHash(core),githubReadAuthenticated:true,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false}};
 const current={...row('RUNNING',2),observedAt:new Date(clock-100).toISOString()};
 assert.throws(()=>inspectGeneration3ConsumedState(current,l,plan,{...o,continuationReview},false,clock),/RENEWAL_EXACT_RESERVATION/);
 assert.throws(()=>inspectGeneration3ConsumedState(current,{...l,deadline:statement.deadline},plan,o,false,clock),/EXACT_BINDING/);
});
