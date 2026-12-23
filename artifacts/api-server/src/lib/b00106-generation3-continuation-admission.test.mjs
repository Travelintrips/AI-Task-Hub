import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {G3_CONTINUATION_SCOPE as s,continuationScopeBytes} from './b00106-generation3-continuation-review.mjs';
import {buildGeneration3ContinuationAdmission,inspectGeneration3ContinuationAdmission,assertGeneration3ContinuationLockedAdmission} from './b00106-generation3-continuation-admission.mjs';
import {readB00106Generation3ContinuationAdmission,requireB00106Generation3ContinuationAdmission,checkpointBodyLimit} from './b00106-successor-checkpoint-client.mjs';
import {readAuthenticatedGeneration3ContinuationAdmission} from '../../../../scripts/dev/b00106-generation3-continuation-admission-root.mjs';
const grants={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const now=Date.parse('2026-12-23T12:30:00Z'),stamp=x=>new Date(now+x).toISOString(),h='a'.repeat(64);
function fixture(){
 const review={kind:'B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY',scopeSha256:evidenceHash(continuationScopeBytes()),deadline:s.deadline,
 reviewEvidenceSha256:h,candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),githubReadAuthenticated:true,...grants};
 const priorClaim={kind:'B00106_G3_PRIOR_CLAIM_READBACK_V1',independentDbAuthenticated:true,rootCustodyVerified:false,successorId:s.successorId,
 reservationSha256:s.reservationSha256,receiptId:s.reservationReceiptId,oldClaimReceiptId:'00000000-0000-4000-8000-000000000001',oldLeaseFenceHash:h,
 oldLeaseExpiresAt:'2026-12-23T10:42:23.229Z',eventCount:2,observedAt:stamp(-100),...grants};
 const classification={kind:'B00106_G3_NATIVE_NOEFFECT_READBACK_V1',classification:'REPORTED_PRE_EXECUTION_BLOCKED',independentOriginAuthenticated:false,
 successorId:s.successorId,reservationSha256:s.reservationSha256,runId:'915d4d1b-6276-4bab-9030-cfee6807056c',sessionId:'055280f2-c92a-4dee-9693-493ad01486ca',
 filesSha256:{'initial-native.capture.json':s.nativeCaptureSha256}};
 const forwardSource={kind:'B00106_G3_FORWARD_SOURCE_BINDING_ONLY',reservationSha256:s.reservationSha256,receiptId:s.reservationReceiptId,sourceCommit:s.historicalCandidate,
 sourcePairSha256:s.sourcePairSha256,correctedHead:s.reviewedCorrectedHead,correctedMerge:s.reviewedCorrectedMerge};
 const native={kind:'B00106_G3_NATIVE_NOEFFECT_ROOT_READBACK_V1',rootProtectedBundleVerified:true,independentDbAuthenticated:true,independentOriginAuthenticated:false,
 rootCustodyVerified:false,bundleSha256:s.nativeBundleSha256,priorClaim,classification,forwardSource,...grants};
 const custody={kind:'B00106_G3_RECOVERY_CUSTODY_READBACK_V1',rootCustodyVerified:true,structuralOnly:false,exclusionSha256:h,currentObservationSha256:h,
 observedAt:stamp(-10000),expiresAt:stamp(890000),...grants};
 return {review,native,custody,now};
}
test('exact admission binds existing receipt, expired fence, native bytes and review without any grant; digest stable across fresh custody',()=>{
 const v=fixture(),p=buildGeneration3ContinuationAdmission(v);
 assert.equal(p.receipt.reservationReceiptId,s.reservationReceiptId);assert.equal(p.receipt.commandExecuted,false);assert.equal(p.grantsClaim,false);
 assert.equal(p.receipt.independentOriginAuthenticated,false);assert.deepEqual(inspectGeneration3ContinuationAdmission(p,v.review,now),p);
 const q=buildGeneration3ContinuationAdmission({...v,custody:{...v.custody,currentObservationSha256:'b'.repeat(64),observedAt:stamp(-5000),expiresAt:stamp(895000)}});
 assert.equal(q.receiptSha256,p.receiptSha256);assert.ok(Object.isFrozen(p.native.priorClaim));assert.notDeepEqual(q.custody,p.custody);
});
test('admission rejects stale review/custody/observer, wrong bundle or scope and modified receipt',()=>{
 const v=fixture(),p=buildGeneration3ContinuationAdmission(v);
 for(const patch of [{review:{...v.review,githubReadAuthenticated:false}},{native:{...v.native,bundleSha256:h}},{native:{...v.native,priorClaim:{...v.native.priorClaim,observedAt:stamp(-16000)}}},
 {custody:{...v.custody,observedAt:stamp(-901000),expiresAt:stamp(-1000)}},{native:{...v.native,forwardSource:{...v.native.forwardSource,sourcePairSha256:h}}}])
  assert.throws(()=>buildGeneration3ContinuationAdmission({...v,...patch}),/B00106_/);
 assert.throws(()=>inspectGeneration3ContinuationAdmission({...p,receipt:{...p.receipt,grantsClaim:true}},v.review,now),/PROJECTION_CHANGED/);
});
test('root and IPC entrypoints reject structurally valid injected admission; fixed socket size bound',async()=>{
 const v=fixture(),p=buildGeneration3ContinuationAdmission(v);
 assert.equal(checkpointBodyLimit('/v1/generation3-continuation-admission'),16384);
 await assert.rejects(readAuthenticatedGeneration3ContinuationAdmission(),/DEFAULT_OFF/);
 await assert.rejects(readB00106Generation3ContinuationAdmission(),/DEFAULT_OFF/);
 assert.throws(()=>requireB00106Generation3ContinuationAdmission(p),/AUTHENTICATED_REQUIRED/);
});

test('locked continuation compares the fresh admitted receipt to the exact existing parent/child history and fence',()=>{
 const i=generation3Identity(),token=randomUUID(),receiptId=randomUUID(),claimId=randomUUID(),oldHash=evidenceHash(token);
 const payload={...i,kind:'B00106_SUCCESSOR_RESERVED',generation:3,version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',refreshProofDomain:CLICK_KIND,
 priorDispositionSha256:h,priorR11LedgerSha256:h,archivedJobSha256:h,archivedHistorySha256:h,priorConfirmationRecordSha256:h,refreshApprovalPr:570,globalWorkers:false,productionChanges:false,
 grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,candidateSha:s.historicalCandidate,exclusionSha256:h,refreshReviewedAt:stamp(-3600000),refreshDeadline:s.deadline};
 const plan={identity:i,payload,reservationSha256:evidenceHash(payload),receiptId};
 const r={...buildGeneration3ContinuationAdmission(fixture()).receipt,reservationSha256:plan.reservationSha256,reservationReceiptId:receiptId,
 oldClaimReceiptId:claimId,oldLeaseFenceHash:oldHash,oldLeaseExpiresAt:stamp(-10000)};
 const before={receipt:r,receiptSha256:evidenceHash(r),review:{fixtureOnly:true}},after=structuredClone(before);
 const events=[{id:receiptId,event_id:i.reservationEventId,kind:'B00106_SUCCESSOR_RESERVED',sender:'cst-dev-successor-producer',payload,received_at:stamp(-3500000)},
 {id:claimId,event_id:'claimed:'+token,kind:'JOB_CLAIMED',sender:'gpt02-dev',payload:{initial:true,reservationReceiptId:receiptId,reservationSha256:plan.reservationSha256,
 confirmationRecordSha256:h,candidateSha:payload.candidateSha,leaseFenceHash:oldHash},received_at:stamp(-60000)}];
 const job={id:i.bridgeJobId,status:'RUNNING',owner:'gpt02-dev',lease_token:token,lease_until:r.oldLeaseExpiresAt,result_summary:null,callback_id:null,callback_received_at:null,result_verified_at:null};
 const input={before,after,plan,events,job,at:stamp(0)};
 assert.equal(assertGeneration3ContinuationLockedAdmission(input).oldClaimReceiptId,claimId);
 for(const patch of [{events:[...events,events[1]]},{after:{...after,receiptSha256:'b'.repeat(64)}},{job:{...job,lease_token:randomUUID()}},
 {job:{...job,result_summary:'changed'}},{job:{...job,lease_until:stamp(1000)}},{at:s.deadline}])
  assert.throws(()=>assertGeneration3ContinuationLockedAdmission({...input,...patch}),/B00106_/);
});
