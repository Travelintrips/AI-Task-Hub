import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectGeneration3OperationalCheckpoint} from './b00106-generation3-operational-checkpoint.mjs';
import {generation3Identity} from './b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {readB00106Generation3OperationalCheckpoint,requireB00106Generation3OperationalCheckpoint,checkpointBodyLimit} from './b00106-successor-checkpoint-client.mjs';
const i=generation3Identity(),h='a'.repeat(64),id='ec7dd1f7-556d-4acb-abba-6f5dce6255d9',receipt='ec7dd1f7-556d-4acb-abba-6f5dce6255da';
const now=Date.parse('2026-12-22T15:00:00.000Z'),iso=t=>new Date(t).toISOString(),deadline=iso(now+3600000);
const settings={review:{prNumber:560,candidateSha:'1'.repeat(40),expectedMergeSha:'2'.repeat(40)},consent:{prNumber:561,approvalHead:'3'.repeat(40),consentBaseSha:'4'.repeat(40),deployedSha:'5'.repeat(40),deadline}};
const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
function specimen(){
 const p={...i,kind:'B00106_SUCCESSOR_RESERVED',generation:3,version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',refreshProofDomain:CLICK_KIND,
 priorDispositionEventId:id,priorDispositionSha256:h,priorR11LedgerSha256:h,archivedJobSha256:h,archivedHistorySha256:h,priorConfirmationRecordSha256:h,
 globalWorkers:false,productionChanges:false,...ng,candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,reviewEvidenceSha256:h,
 refreshApprovalPr:settings.consent.prNumber,refreshApprovalHead:settings.consent.approvalHead,refreshDeadline:deadline,
 refreshReviewedAt:iso(now-1000),refreshConsentBaseSha:settings.consent.consentBaseSha,refreshDeployedSha:settings.consent.deployedSha,authorizationManifestSha256:h,exclusionSha256:h};
 const reservation={identity:i,payload:p,reservationSha256:evidenceHash(p),receiptId:receipt};
 const state={kind:'B00106_GENERATION3_CONSUMED_STATE_V1',environment:'CST-DEV',generation:3,successorId:i.bridgeJobId,reservationSha256:reservation.reservationSha256,receiptId:receipt,
 priorDispositionEventId:id,priorDispositionSha256:h,priorR11LedgerSha256:h,approvalPr:settings.consent.prNumber,approvalHead:settings.consent.approvalHead,deadline,
 eventCount:1,status:'BLOCKED',batchStatus:'PENDING',nextStatus:'PENDING',observedAt:iso(now-100),scopePolicyVerified:true,ledgerRlsVerified:true,independentDbAuthenticated:true,rootCustodyVerified:false,...ng};
 const custody={kind:'B00106_G3_RECOVERY_CUSTODY_READBACK_V1',exclusionSha256:h,currentObservationSha256:h,observedAt:iso(now-1000),expiresAt:iso(now-1000+900000),rootCustodyVerified:true,structuralOnly:false,...ng};
 return {kind:'B00106_GENERATION3_OPERATIONAL_CHECKPOINT_V1',environment:'CST-DEV',generation:3,state,reservation,custody,reviewEvidenceSha256:h,candidateSha:p.candidateSha,mergeSha:p.mergeSha,...ng};
}
test('exact root operational checkpoint binds consumed plan custody review and all nonterminal phases, no grants',()=>{
 for(const [status,eventCount] of [['BLOCKED',1],['RUNNING',2],['FAILED',3],['RUNNING',4],['RUNNING',5],['WAITING_FOR_ACK',6]]){
  const o=specimen();Object.assign(o.state,{status,eventCount});
  const p=inspectGeneration3OperationalCheckpoint(o,settings,h,now);
  assert.equal(p.grantsExecution,false);assert.equal(p.grantsAck,false);assert.ok(Object.isFrozen(p.reservation.payload));assert.notEqual(p,o);
 }
});
test('checkpoint refuses stale and forged scope, unapproved review/custody, phase replay, and terminal claims',()=>{
 for(const change of [
  o=>o.grantsClaim=true,o=>o.environment='PROD',o=>o.reviewEvidenceSha256='b'.repeat(64),
  o=>o.state.observedAt=iso(now-15001),o=>o.state.observedAt=iso(now+1),o=>o.state.eventCount=3,o=>o.state.ledgerRlsVerified=false,
  o=>o.state.independentDbAuthenticated=false,o=>o.state.nextStatus='PASS',o=>o.state.approvalPr=549,
  o=>o.state.status='COMPLETED',o=>o.state.receiptId=id,o=>o.state.leaseToken='should-not-exist',
  o=>o.custody.rootCustodyVerified=false,o=>o.custody.exclusionSha256='b'.repeat(64),o=>o.custody.expiresAt=iso(now),
  o=>o.reservation.payload.refreshApprovalPr=549,o=>o.reservation.payload.refreshDeadline=iso(now-1),o=>o.reservation.payload.scope='other'
 ]){
  const o=specimen();change(o);
  assert.throws(()=>inspectGeneration3OperationalCheckpoint(o,settings,h,now));
 }
});
test('structural proof cannot become API root admission; default-OFF and endpoint bounds',async()=>{
 const p=inspectGeneration3OperationalCheckpoint(specimen(),settings,h,now);
 assert.throws(()=>requireB00106Generation3OperationalCheckpoint(p),/AUTHENTICATED_OPERATIONAL_CHECKPOINT_REQUIRED/);
 await assert.rejects(readB00106Generation3OperationalCheckpoint(),/RUNTIME_DEFAULT_OFF/);
 await assert.rejects(readB00106Generation3OperationalCheckpoint({}),/RUNTIME_DEFAULT_OFF/);
 assert.equal(checkpointBodyLimit('/v1/generation3-operational-checkpoint'),16384);
 assert.equal(checkpointBodyLimit('/v1/generation3-disposition'),8192);
});

test('G3 timing budget admits measured nonterminal latency but strictly expires at 15s',()=>{
 const o=specimen();o.state.observedAt=iso(now-3998);o.custody.observedAt=iso(now-10000);o.custody.expiresAt=iso(now-10000+900000);
 for(const offset of [1795,11002])assert.equal(inspectGeneration3OperationalCheckpoint(o,settings,h,now+offset).grantsClaim,false);
 assert.throws(()=>inspectGeneration3OperationalCheckpoint(o,settings,h,now+11003),/OPERATIONAL_CHECKPOINT_BINDING/);
 o.custody.observedAt=iso(now-900000);o.custody.expiresAt=iso(now);
 assert.throws(()=>inspectGeneration3OperationalCheckpoint(o,settings,h,now),/OPERATIONAL_CHECKPOINT_BINDING/);
});
