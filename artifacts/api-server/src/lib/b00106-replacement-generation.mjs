// Source-only generation contract. No database, OTP, lease, signing, or HTTP
// binding. A structurally matching input is NOT an authenticated observation.
import {B006_PROJECT,B006_RETIRED_OPERATION,scopeFor,evidenceHash}
 from './b00106-openai-solution.mjs';

export const REPLACEMENT_ARCHIVED_ID='279452c5-0ba9-4ddc-8666-b4bd6aa58819';
export const REPLACEMENT_ID='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
export const REPLACEMENT_KEY='b00106-successor-replacement-v1:'+REPLACEMENT_ARCHIVED_ID;
export const REPLACEMENT_EVENT_ID='b00106-successor-replacement-reserved-v1:'+REPLACEMENT_ARCHIVED_ID;
export const REPLACEMENT_ACTION='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
export const REPLACEMENT_SCOPE_SHA256='0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae';
const SCOPE_SHA=REPLACEMENT_SCOPE_SHA256;
const POLICY_SHA='50f9fe1e1d07bd4e6cb2b600b6a9382e8d2fda8f07d71af3694f9b9a1c4d3162';
const BASE_SHA='65ffdc029a5f9f4b84eca7759408108943b9f371';
const ARCHIVE_KIND='B00106_ARCHIVED_INITIAL_ADMIN_DISPOSITION';
const ARCHIVE_EVENT='B00106_INITIAL_FAILURE_RECONCILED';
const deny=c=>{throw Error('B00106_REPLACEMENT_'+c)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const commit=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const stamp=x=>{
 if(typeof x!=='string'||!Number.isFinite(Date.parse(x))||new Date(x).toISOString()!==x)deny('CLOCK');
 return Date.parse(x);
};
const oldKey='b00106-successor:'+B006_RETIRED_OPERATION;
export function replacementIdentity(){
 return Object.freeze({...scopeFor(REPLACEMENT_ID),environment:'CST-DEV',projectRef:B006_PROJECT,
  parentBridgeId:B006_RETIRED_OPERATION,archivedSuccessorId:REPLACEMENT_ARCHIVED_ID,
  generation:2,idempotencyKey:REPLACEMENT_KEY,externalId:REPLACEMENT_KEY+':'+REPLACEMENT_ID,
  reservationEventId:REPLACEMENT_EVENT_ID});
}
const receiptFields=[
 'kind','policyProposalSha256','classification','fingerprint','successorId','claimReceiptId',
 'reservationReceiptId','reservationSha256','originalLeaseExpiresAt','leaseFenceHash','bundleSha256',
 'intentHash','archivedArtifactExit','dbFirstTwoEventsSha256','dbOriginalJobSha256','observedAt',
 'recordedAt','fixtureOnly','nativeOriginAuthenticated','independentOriginAuthenticated',
 'independentDbAuthenticated','scopedFixtureObserverReadback','originalConsentVerified',
 'ownerDecisionAuthorized','independentPolicyReviewAccepted','scopeSha256',
 'administrativeApprovalSha256','reviewedSourceSha256','independentEvidenceReviewSha256',
 'evidenceMode','rootAdministrativeCustodyVerified','grantsClaim','grantsExecution','grantsAck',
 'grantsResult','hold'];
const falseFields=['fixtureOnly','nativeOriginAuthenticated','independentOriginAuthenticated',
 'scopedFixtureObserverReadback','grantsClaim','grantsExecution','grantsAck','grantsResult'];
const trueFields=['independentDbAuthenticated','originalConsentVerified','ownerDecisionAuthorized',
 'independentPolicyReviewAccepted','rootAdministrativeCustodyVerified','hold'];

// Only the exact PR464 administrative incident can seed this proposal.
// The projected readback contains digests, not raw lease tokens or OTPs.
// A future independently authenticated DB adapter must construct it inside
// the same read-only transaction and repeat the bindings under mutation locks.
function inspectArchive(scope,a,expectedSessions){
 if(!scope||evidenceHash(scope)!==SCOPE_SHA||scope.successorId!==REPLACEMENT_ARCHIVED_ID||
  scope.environment!=='CST-DEV'||scope.projectRef!==B006_PROJECT)deny('EXACT_ARCHIVE_SCOPE');
 const keys=['id','source','idempotencyKey','externalId','status','owner','leaseFenceSha256',
  'leaseUntil','callbackAbsent','resultUnverified','resultSummary','eventCount','activeSessions',
  'dbJobSha256','dbFirstTwoEventsSha256','dbHistorySha256','reservation','claim','disposition','observedAt'];
 if(!exact(a,keys)||a.id!==REPLACEMENT_ARCHIVED_ID||a.source!=='OPENCLAW'||
  a.idempotencyKey!==oldKey||a.externalId!==oldKey+':'+a.id||a.status!=='FAILED'||
  a.owner!=='gpt02-dev'||a.leaseFenceSha256!==scope.oldLeaseFenceSha256||
  a.leaseUntil!==scope.oldLeaseExpiresAt||a.callbackAbsent!==true||a.resultUnverified!==true||
  a.eventCount!==3||a.activeSessions!==expectedSessions||!sha(a.dbJobSha256)||!sha(a.dbHistorySha256)||
  a.dbFirstTwoEventsSha256!==scope.expectedEventsSha256)deny('ARCHIVED_STATE_CHANGED');
 const b=a.reservation,c=a.claim,d=a.disposition;
 if(!exact(b,['id','kind','eventId','sender','payloadSha256','parentRowSha256','historySha256',
  'oldFenceSha256','predecessorAcceptanceSha256','receivedAt'])||
  b.id!==scope.reservationId||b.kind!=='B00106_SUCCESSOR_RESERVED'||
  b.eventId!=='b00106-successor-reserved:'+B006_RETIRED_OPERATION||
  b.sender!=='cst-dev-successor-producer'||b.payloadSha256!==scope.originalReservationSha256||
  ['parentRowSha256','historySha256','oldFenceSha256','predecessorAcceptanceSha256'].some(k=>!sha(b[k])))
  deny('RESERVATION_BINDING');
 if(!exact(c,['id','kind','sender','reservationReceiptId','reservationSha256','confirmationRecordSha256',
  'candidateSha','leaseFenceHash','initial','receivedAt'])||c.id!==scope.originalClaimId||
  c.kind!=='JOB_CLAIMED'||c.sender!=='gpt02-dev'||c.initial!==true||
  c.reservationReceiptId!==b.id||c.reservationSha256!==b.payloadSha256||
  c.confirmationRecordSha256!==scope.originalConfirmationRecordSha256||
  c.candidateSha!==scope.originalCandidateSha||c.leaseFenceHash!==scope.oldLeaseFenceSha256)
  deny('CLAIM_BINDING');
 if(!exact(d,['id','kind','eventId','sender','payload','receivedAt'])||!uuid(d.id)||
  [b.id,c.id].includes(d.id)||d.kind!==ARCHIVE_EVENT||
  d.eventId!=='b00106-initial-reconciled:'+c.id||d.sender!=='cst-dev-successor-reconciler'||
  !exact(d.payload,['receipt']))deny('DISPOSITION_EVENT');
 const r=d.payload.receipt;
 if(!exact(r,receiptFields)||r.kind!==ARCHIVE_KIND||r.policyProposalSha256!==POLICY_SHA||
  r.scopeSha256!==SCOPE_SHA||r.classification!=='ADMINISTRATIVE_DISPOSITION_NOT_NATIVE_WORKER_RESULT'||
  r.evidenceMode!=='AUTOMATED_V3'||r.successorId!==a.id||r.claimReceiptId!==c.id||
  r.reservationReceiptId!==b.id||r.reservationSha256!==b.payloadSha256||
  r.originalLeaseExpiresAt!==scope.oldLeaseExpiresAt||r.leaseFenceHash!==scope.oldLeaseFenceSha256||
  r.bundleSha256!==scope.initialBundleSha256||r.intentHash!==scope.failureIntentSha256||
  r.archivedArtifactExit!==scope.originalFailureExitCode||
  r.dbFirstTwoEventsSha256!==scope.expectedEventsSha256||r.dbOriginalJobSha256!==scope.expectedJobSha256||
  ['fingerprint','administrativeApprovalSha256','reviewedSourceSha256','independentEvidenceReviewSha256'].some(k=>!sha(r[k]))||
  falseFields.some(k=>r[k]!==false)||trueFields.some(k=>r[k]!==true))
  deny('ARCHIVAL_DISPOSITION_REQUIRED');
 const times=[b.receivedAt,c.receivedAt,a.leaseUntil,r.observedAt,r.recordedAt,d.receivedAt,a.observedAt].map(stamp);
 if(times.some((t,i)=>i>0&&t<times[i-1])||times[2]>=times[3]||times[2]>=times[4])
  deny('ARCHIVAL_CHRONOLOGY');
 if(a.resultSummary!==JSON.stringify({kind:ARCHIVE_KIND,receiptId:d.id,fingerprint:r.fingerprint}))
  deny('ADMIN_SUMMARY_CHANGED');
 return Object.freeze({archivedSuccessorId:a.id,archivalReceiptId:d.id,
  archivalReceiptSha256:evidenceHash(r),archivedJobSha256:a.dbJobSha256,
  archivedHistorySha256:a.dbHistorySha256,originalEventsSha256:a.dbFirstTwoEventsSha256,
  parentRowSha256:b.parentRowSha256,parentHistorySha256:b.historySha256,
  parentFenceSha256:b.oldFenceSha256,predecessorAcceptanceSha256:b.predecessorAcceptanceSha256,
  archivedNativeOriginAuthenticated:false,independentDbAuthenticated:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}

// Current scoped observer can see parent sessions only, not archived-child
// sessions. Its readback is useful history, NOT a complete proposal input.
// Never normalize an RLS-hidden session count into zero.
export function inspectReplacementArchiveReadback(scope,a){
 return Object.freeze({...inspectArchive(scope,a,null),archivedSessionsVerified:false,
  releaseDecision:'NO_GO',grantsReservation:false});
}
export function inspectReplacementArchive(scope,a){
 return inspectArchive(scope,a,0);
}

// A proposal is not OTP issuance or consent. Its digest names one future
// reservation only; the V4 action and earlier code/consent cannot authorize it.
// A new authenticated manifest reader + ledger policy are deliberately required.
export function buildReplacementGenerationProposal({scope,archive,review}={}){
 const a=inspectReplacementArchive(scope,archive);
 const fields=['candidateSha','reviewEvidenceSha256','exclusionSha256'];
 if(!exact(review,fields)||!commit(review.candidateSha)||
  [BASE_SHA,scope.originalCandidateSha,scope.originalMergeSha].includes(review.candidateSha)||
  !sha(review.reviewEvidenceSha256)||!sha(review.exclusionSha256)||
  review.exclusionSha256===scope.originalExclusionSha256)deny('FRESH_REVIEW_AND_EXCLUSION_REQUIRED');
 const manifest=Object.freeze({kind:'B00106_REPLACEMENT_AUTHORIZATION_MANIFEST',
  version:1,...replacementIdentity(),action:REPLACEMENT_ACTION,archiveScopeSha256:SCOPE_SHA,
  archivedSuccessorId:a.archivedSuccessorId,archivedReceiptId:a.archivalReceiptId,
  archivedReceiptSha256:a.archivalReceiptSha256,archivedJobSha256:a.archivedJobSha256,
  archivedHistorySha256:a.archivedHistorySha256,originalEventsSha256:a.originalEventsSha256,
  parentRowSha256:a.parentRowSha256,parentHistorySha256:a.parentHistorySha256,
  parentFenceSha256:a.parentFenceSha256,predecessorAcceptanceSha256:a.predecessorAcceptanceSha256,
  ...review});
 return Object.freeze({manifest,manifestSha256:evidenceHash(manifest),sourceOnly:true,
  authorityAuthenticated:false,independentDbAuthenticated:false,releaseDecision:'NO_GO',
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}

