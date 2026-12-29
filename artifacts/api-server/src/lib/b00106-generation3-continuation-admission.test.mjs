import test from 'node:test';
import assert from 'node:assert/strict';
import {generation3ContinuationNamespace} from './b00106-generation3-forward-source.mjs';
import {inspectGeneration3ReceiverCheckpoint,assertGeneration3ReceiverBindsCurrentState} from './b00106-generation3-receiver-checkpoint.mjs';
import {assertGeneration3LockedCheckpoint} from './b00106-successor-lifecycle.mjs';
import {randomUUID} from 'node:crypto';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {G3_CONTINUATION_SCOPE as s,continuationScopeBytes} from './b00106-generation3-continuation-review.mjs';
import {buildGeneration3ContinuationAdmission,inspectGeneration3ContinuationAdmission,assertGeneration3ContinuationLockedAdmission,inspectPersistedGeneration3ContinuationReceipt} from './b00106-generation3-continuation-admission.mjs';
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

test('persisted reviewed receipt selects exact continuation digest; rejects altered scope or substituted review',()=>{
 const v=fixture(),p=buildGeneration3ContinuationAdmission(v);
 const expected=inspectPersistedGeneration3ContinuationReceipt(p.receipt,v.review,v.custody.exclusionSha256);
 assert.equal(expected.noEffectReceiptSha256,p.receiptSha256);
 for(const patch of [{nativeCaptureSha256:'b'.repeat(64)},{reviewedMergeSha:'c'.repeat(40)},{oldLeaseExpiresAt:stamp(-1000)},{grantsExecution:true},{extra:true}])
 assert.throws(()=>inspectPersistedGeneration3ContinuationReceipt({...p.receipt,...patch},v.review,v.custody.exclusionSha256),/PERSISTED_RECEIPT_CHANGED/);
 assert.throws(()=>inspectPersistedGeneration3ContinuationReceipt(p.receipt,{...v.review,reviewEvidenceSha256:'c'.repeat(64)},v.custody.exclusionSha256),/PERSISTED_RECEIPT_CHANGED/);
});
test('receiver binds exact reviewed continuation at 8 physical events, terminal at 10, and lock cannot hide two events',()=>{
 const v=fixture(),a=buildGeneration3ContinuationAdmission(v),i=generation3Identity(),r=a.receipt;
 const context={reservationSha256:r.reservationSha256,receiptId:r.reservationReceiptId,oldClaimReceiptId:r.oldClaimReceiptId,newClaimReceiptId:randomUUID(),
 oldLeaseFenceHash:r.oldLeaseFenceHash,newLeaseFenceHash:'c'.repeat(64),noEffectReceiptSha256:a.receiptSha256};
 const n=generation3ContinuationNamespace(context);
 const settings={review:{candidateSha:'1'.repeat(40),expectedMergeSha:'2'.repeat(40)},consent:{deadline:s.deadline},continuationReview:v.review},config={sourceCommit:settings.review.candidateSha};
 const phaseBundleSha256={initial:h,solve:h,execute:h},priorDispositionEventId=randomUUID(),resultReceiptId=randomUUID();
 const p={kind:'B00106_GENERATION3_RECEIVER_READBACK_V3',generation:3,environment:'CST-DEV',successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,
 candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,configSha256:evidenceHash(config),exclusionSha256:h,reservationSha256:r.reservationSha256,
 priorDispositionEventId,priorDispositionSha256:h,phaseBundleSha256,archiveManifestSha256:evidenceHash(phaseBundleSha256),adminReceiptSha256:h,
 failureProofHash:h,solutionProofHash:h,executionProofHash:h,resultReceiptId,callbackId:i.callbackId,summaryHash:h,observedAt:stamp(-100),
 independentDbAuthenticated:true,rootCustodyVerified:true,nativeAndQaCrossMatched:true,syntheticNativeAllowed:false,
 continuationContext:context,continuationReceipt:r,continuationBindingSha256:n.bindingSha256,physicalEventCount:8,...grants};
 const cp={reservation:{receiptId:context.receiptId,reservationSha256:r.reservationSha256,payload:{priorDispositionEventId,priorDispositionSha256:h,exclusionSha256:h,candidateSha:p.candidateSha,mergeSha:p.mergeSha}},
 state:{status:'WAITING_FOR_ACK',eventCount:6,physicalEventCount:8,continuationReceipt:r,continuationContext:context,continuationBindingSha256:n.bindingSha256},custody:{exclusionSha256:h},reviewEvidenceSha256:h};
 const proof=inspectGeneration3ReceiverCheckpoint(p,settings,config,false,now);
 assert.equal(assertGeneration3ReceiverBindsCurrentState(proof,cp,now),proof);
 const lock={before:cp,after:structuredClone(cp),lockedStatus:'WAITING_FOR_ACK',lockedEventCount:6,lockedPhysicalEventCount:8,lockedReceiptId:context.receiptId,lockedReservationHash:r.reservationSha256};
 assert.equal(assertGeneration3LockedCheckpoint(lock),lock.after);
 assert.throws(()=>assertGeneration3LockedCheckpoint({...lock,lockedPhysicalEventCount:6}),/LOCKED_CHECKPOINT_CHANGED/);
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint({...p,physicalEventCount:6},settings,config,false,now),/B00106_/);
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint(p,{...settings,continuationReview:undefined},config,false,now),/B00106_/);
 assert.throws(()=>assertGeneration3ReceiverBindsCurrentState(proof,{...cp,state:{...cp.state,physicalEventCount:6}},now),/B00106_/);
 const final={...p,kind:'B00106_GENERATION3_FINAL_READBACK_V3',physicalEventCount:10,ackReceiptId:randomUUID(),acceptanceReceiptId:randomUUID(),acceptanceProofHash:h,bridgeStatus:'COMPLETED',logicalStatus:'PASS',eventCount:8};
 assert.equal(inspectGeneration3ReceiverCheckpoint(final,settings,config,true,now).physicalEventCount,10);
});

test('fresh separate renewal binds immutable old receipt and rejects expiry, substitution and forged projection',async()=>{
 const {generation3ContinuationRenewalStatement}=await import('./b00106-generation3-continuation-review.mjs');
 const {canonicalJson}=await import('./b00106-openai-solution.mjs');
 const v=fixture(),clock=Date.parse('2026-12-23T15:00:00.000Z');
 const release={prNumber:575,candidateSha:'c'.repeat(40),mergeSha:'d'.repeat(40),baseSha:'9816e9d72b9813dc452719fbd2d628a772f7415e'};
 const statement=generation3ContinuationRenewalStatement({release,deadline:new Date(clock+3600000).toISOString()});
 // Synthetic independently authenticated projection; not a real GitHub receipt.
 const core={kind:'B00106_G3_CONTINUATION_RENEWAL_REVIEW_BINDING_ONLY',statement,prNumber:576,approvalHead:'e'.repeat(40),
 reviewId:'5',reviewedAt:new Date(clock-1000).toISOString(),artifactSha256:evidenceHash(canonicalJson(statement)+'\n')};
 const renewal={...core,proofSha256:evidenceHash(core),githubReadAuthenticated:true,...grants};
 v.review={...v.review,candidateSha:'9d2e56791cd4286fe483b491f9ebae2f3ad3e084',mergeSha:release.baseSha,renewal};
 const {continuationRenewalBinding}=await import('./b00106-generation3-continuation-admission.mjs');
 for(const [prNumber,baseSha] of [[582,'f52de22839e7a400b0083b05486c42f342602746'],[584,'a4f69db528305b4c148f9e6c184a1195c7db4d2b'],[586,'cb64cb053b516cc3a4b0065386e264f07401a77b']]){
  const src={...release,prNumber,baseSha};
  const st=generation3ContinuationRenewalStatement({release:src,deadline:statement.deadline});
  const data={...core,prNumber:prNumber+1,statement:st,artifactSha256:evidenceHash(canonicalJson(st)+'\n')};
  const proof={...renewal,...data,proofSha256:evidenceHash(data)};
  assert.equal(continuationRenewalBinding({...v.review,renewal:proof},clock).renewalProofSha256,proof.proofSha256);
  assert.throws(()=>generation3ContinuationRenewalStatement({release:{...src,baseSha:st.transportRecovery.priorReleaseMerge},deadline:st.deadline}));
  assert.throws(()=>continuationRenewalBinding({...v.review,renewal:{...proof,artifactSha256:h}},clock));
 }
 v.now=clock;v.native.priorClaim.observedAt=new Date(clock-100).toISOString();
 v.custody.observedAt=new Date(clock-10000).toISOString();v.custody.expiresAt=new Date(clock+890000).toISOString();
 const p=buildGeneration3ContinuationAdmission(v);
 assert.equal(p.receipt.deadline,s.deadline);assert.equal(p.receipt.renewalDeadline,statement.deadline);
 assert.equal(p.receipt.reservationSha256,s.reservationSha256);assert.equal(p.receipt.renewalProofSha256,renewal.proofSha256);
 assert.equal(inspectPersistedGeneration3ContinuationReceipt(p.receipt,v.review,v.custody.exclusionSha256).noEffectReceiptSha256,p.receiptSha256);
 const i=generation3Identity(),r=p.receipt,context={reservationSha256:r.reservationSha256,receiptId:r.reservationReceiptId,
 oldClaimReceiptId:r.oldClaimReceiptId,newClaimReceiptId:randomUUID(),oldLeaseFenceHash:r.oldLeaseFenceHash,
 newLeaseFenceHash:'c'.repeat(64),noEffectReceiptSha256:p.receiptSha256};
 const n=generation3ContinuationNamespace(context),settings={review:{candidateSha:s.historicalCandidate,expectedMergeSha:'2'.repeat(40)},consent:{deadline:s.deadline},continuationReview:v.review};
 const config={sourceCommit:s.historicalCandidate},phaseBundleSha256={initial:h,solve:h,execute:h};
 const receiver={kind:'B00106_GENERATION3_RECEIVER_READBACK_V3',generation:3,environment:'CST-DEV',successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,
 candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,configSha256:evidenceHash(config),exclusionSha256:h,reservationSha256:r.reservationSha256,
 priorDispositionEventId:randomUUID(),priorDispositionSha256:h,phaseBundleSha256,archiveManifestSha256:evidenceHash(phaseBundleSha256),adminReceiptSha256:h,
 failureProofHash:h,solutionProofHash:h,executionProofHash:h,resultReceiptId:randomUUID(),callbackId:i.callbackId,summaryHash:h,
 observedAt:new Date(clock-100).toISOString(),independentDbAuthenticated:true,rootCustodyVerified:true,nativeAndQaCrossMatched:true,syntheticNativeAllowed:false,
 continuationContext:context,continuationReceipt:r,continuationBindingSha256:n.bindingSha256,physicalEventCount:8,...grants};
 assert.equal(inspectGeneration3ReceiverCheckpoint(receiver,settings,config,false,clock).grantsAck,false);
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint(receiver,settings,config,false,Date.parse(statement.deadline)));
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint({...receiver,continuationReceipt:{...r,renewalProofSha256:h}},settings,config,false,clock));
 const {continuationContext,continuationReceipt,continuationBindingSha256,physicalEventCount,...ordinary}=receiver;
 assert.throws(()=>inspectGeneration3ReceiverCheckpoint(ordinary,settings,config,false,clock));

 const {requireContinuationRenewalLeaseWindow}=await import('./b00106-generation3-continuation-admission.mjs');
 const plan={identity:{bridgeJobId:s.successorId},reservationSha256:s.reservationSha256,receiptId:s.reservationReceiptId,
 payload:{candidateSha:s.historicalCandidate,refreshDeadline:s.deadline}};
 const lease={admission:p,plan,at:new Date(clock),leaseUntil:new Date(clock+600000)};
 assert.equal(requireContinuationRenewalLeaseWindow(lease).leaseUntil,lease.leaseUntil.toISOString());
 for(const invalid of [{leaseUntil:new Date(clock+600001)},{leaseUntil:new Date(clock-1)},
  {at:new Date(Date.parse(statement.deadline)-1000),leaseUntil:new Date(Date.parse(statement.deadline)+1)},
  {plan:{...plan,reservationSha256:h}},{plan:{...plan,payload:{...plan.payload,refreshDeadline:statement.deadline}}},
  {admission:{...p,receipt:{...p.receipt,renewalDeadline:new Date(clock+7200000).toISOString()}}}])
  assert.throws(()=>requireContinuationRenewalLeaseWindow({...lease,...invalid}),/B00106_/);
 assert.throws(()=>buildGeneration3ContinuationAdmission({...v,now:Date.parse(statement.deadline)}),/RENEWAL_PROOF/);
 for(const bad of [{githubReadAuthenticated:false},{proofSha256:h},{statement:{...statement,reservationSha256:h}},{statement:{...statement,maxAdditionalReservations:1}}]){
  assert.throws(()=>buildGeneration3ContinuationAdmission({...v,review:{...v.review,renewal:{...renewal,...bad}}}),/B00106_/);
 }
 assert.throws(()=>inspectPersistedGeneration3ContinuationReceipt({...p.receipt,renewalDeadline:new Date(clock+7200000).toISOString()},v.review,v.custody.exclusionSha256),/PERSISTED_RECEIPT_CHANGED/);
 const old={...v.review};delete old.renewal;
 assert.throws(()=>buildGeneration3ContinuationAdmission({...v,review:old}),/REVIEW/);
 assert.throws(()=>inspectPersistedGeneration3ContinuationReceipt(p.receipt,old,v.custody.exclusionSha256),/PERSISTED_RECEIPT_CHANGED/);
});

import {assertGeneration3PairBinding,readB00106Generation3ContinuationPair} from './b00106-successor-checkpoint-client.mjs';
import {readAuthenticatedGeneration3ContinuationPair} from '../../../../scripts/dev/b00106-generation3-continuation-admission-root.mjs';
test('paired IPC is fixed, bounded, default off and refuses injected snapshots',async()=>{
 assert.equal(checkpointBodyLimit('/v1/generation3-continuation-pair'),32768);
 assert.equal(checkpointBodyLimit('/v1/generation3-continuation-pair?x'),8192);
 for(const read of [readAuthenticatedGeneration3ContinuationPair,readB00106Generation3ContinuationPair]){
  await assert.rejects(read(),/DEFAULT_OFF/);
  await assert.rejects(read(fixture()),/DEFAULT_OFF/);
 }
});
test('26.123s refresh keeps only immutable receipt, fresh pair rejects mixed state and custody',()=>{
 const input=fixture(),before=buildGeneration3ContinuationAdmission(input);
 const later=now+26123;
 assert.throws(()=>inspectGeneration3ContinuationAdmission(before,input.review,later),/NATIVE_PRIOR_CLAIM/);
 input.native.priorClaim.observedAt=stamp(26023);
 const after=buildGeneration3ContinuationAdmission({...input,now:later});
 assert.equal(before.receiptSha256,after.receiptSha256);
 const checkpoint={state:{status:'RUNNING',eventCount:2,observedAt:after.observedAt,successorId:s.successorId,
  reservationSha256:s.reservationSha256,receiptId:s.reservationReceiptId},custody:after.custody};
 assertGeneration3PairBinding(checkpoint,inspectGeneration3ContinuationAdmission(after,input.review,later));
 assert.throws(()=>assertGeneration3PairBinding(checkpoint,before),/PAIR_CHANGED/);
 for(const delta of [{eventCount:4},{physicalEventCount:4},{status:'FAILED'},{receiptId:randomUUID()},
  {successorId:randomUUID()},{reservationSha256:h},{observedAt:stamp(26022)}]){
  assert.throws(()=>assertGeneration3PairBinding({...checkpoint,state:{...checkpoint.state,...delta}},after),/PAIR_CHANGED/);
 }
 assert.throws(()=>assertGeneration3PairBinding({...checkpoint,custody:{...after.custody,currentObservationSha256:'b'.repeat(64)}},after),/PAIR_CHANGED/);
 assert.throws(()=>inspectGeneration3ContinuationAdmission(after,input.review,later+15001),/NATIVE_PRIOR_CLAIM/);
});
