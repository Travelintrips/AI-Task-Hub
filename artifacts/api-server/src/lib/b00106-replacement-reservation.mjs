// Source-only candidate. Reuse the original parent check and reservation SQL
// contract, never reinterpret a V4 confirmation as replacement authority.
import {canonicalJson,evidenceHash} from './b00106-openai-solution.mjs';
import {inspectB00106ReplacementConsent} from './b00106-recovery-consent-readback.mjs';
import {buildReplacementGenerationProposal,replacementIdentity,REPLACEMENT_ACTION} from './b00106-replacement-generation.mjs';
import {inspectSuccessorParentFacts,SUCCESSOR_EVENT_KIND} from './b00106-successor-reservation.mjs';
import {validRefreshDomain,matchesRefreshLedgerDomain,validRefreshConsumptionWindow,maxReservationDeadlineMs} from './b00106-refresh-domain.mjs';
const deny=x=>{throw Error('B00106_REPLACEMENT_RESERVATION_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
// The independently read ledger is revalidated, not treated as a bearer token.
// This is a pure binding; neither review nor database origin is authenticated.
export function inspectReplacementReservationCandidate({scope,archive,reviewEvidence,exclusionSha256,
 dbObservedAt,issue,attempt,confirmation,readback,parentFacts,predecessorAcceptanceSha256,visibility}={}){
 const proof=inspectB00106ReplacementConsent({scope,archive,reviewEvidence,exclusionSha256,dbObservedAt,issue,attempt,confirmation});
 const {readerPrincipalAndLedgerGrantsChecked,...reported}=readback??{};
 if(readerPrincipalAndLedgerGrantsChecked!==true||!same(proof,reported))deny('EXACT_INDEPENDENT_LEDGER_READBACK_REQUIRED');
 const proposal=buildReplacementGenerationProposal({scope,archive,review:{
  candidateSha:reviewEvidence.headSha,reviewEvidenceSha256:evidenceHash(reviewEvidence),exclusionSha256}});
 const m=proposal.manifest;
 const parentBindings={parentRowSha256:m.parentRowSha256,historySha256:m.parentHistorySha256,oldFenceSha256:m.parentFenceSha256};
 inspectSuccessorParentFacts(parentFacts,{payload:parentBindings});
 if(predecessorAcceptanceSha256!==m.predecessorAcceptanceSha256)deny('PREDECESSOR_CHANGED');
 if(!visibility||!same(visibility,{archived_sessions:0,replacement_sessions:0,replacement_jobs:0,replacement_reservations:0}))
  deny('REPLACEMENT_COLLISION_OR_SESSION');
 if(Math.abs(Date.parse(parentFacts.dbObservedAt)-Date.parse(dbObservedAt))>5000||
  !Number.isFinite(Date.parse(parentFacts.dbObservedAt)))deny('PARENT_CLOCK_CHANGED');
 const identity=replacementIdentity();
 const payload=Object.freeze({...m,...identity,kind:SUCCESSOR_EVENT_KIND,version:1,scope:'CST-DEV-B00106-REPLACEMENT',
  authorizationManifestSha256:proposal.manifestSha256,confirmationRecordSha256:proof.confirmationRecordSha256,
  consentSha256:confirmation.consent_sha256,issueNonceSha256:issue.issue_nonce_sha256,
  issuedAt:new Date(issue.issued_at).toISOString(),confirmedAt:new Date(confirmation.confirmed_at).toISOString(),
  expiresAt:new Date(issue.expires_at).toISOString(),...parentBindings,
  grantsClaim:false,grantsExecution:false,grantsAck:false});
 return Object.freeze({identity,payload,reservationSha256:evidenceHash(payload),sourceOnly:true,
  authorityAuthenticated:false,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO'});
}

// Pure exact persisted-event binding shared by the real root readback.
// This is not a ledger proof or an admission capability.
export function inspectPersistedReplacementRefreshReservation({manifest,manifestSha256,event,refreshConsumption}={}){
 const identity=replacementIdentity(),p=event?.payload;
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
 const scope={authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
  maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false};
 if(manifest?.kind!=='B00106_REPLACEMENT_AUTHORIZATION_MANIFEST'||manifest.action!==REPLACEMENT_ACTION||
  !Object.entries(identity).every(([k,v])=>manifest[k]===v)||evidenceHash(manifest)!==manifestSha256||
  !p||event.kind!==SUCCESSOR_EVENT_KIND||event.eventId!==identity.reservationEventId||event.sender!=='cst-dev-successor-producer'||
  !/^[0-9a-f-]{36}$/.test(event.id??'')||!stamp(event.receivedAt)||p.version!==2||p.scope!=='CST-DEV-B00106-REPLACEMENT-REFRESH'||
  !validRefreshDomain(p.refreshProofDomain)||!hex(p.refreshProofSha256)||
  !/^[a-f0-9]{40}$/.test(p.refreshDeployedSha??'')||!/^[a-f0-9]{40}$/.test(p.refreshConsentBaseSha??'')||
  p.authorizationManifestSha256!==manifestSha256||p.priorConfirmationRecordSha256!=='ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db'||
  p.candidateSha!==manifest.candidateSha||p.exclusionSha256!==manifest.exclusionSha256||!/^([a-f0-9]{40})$/.test(p.mergeSha??'')||
  p.refreshApprovalHead===p.candidateSha||p.refreshApprovalHead===p.mergeSha||!Number.isSafeInteger(p.refreshApprovalPr)||p.refreshApprovalPr<1||
  !Number.isSafeInteger(p.refreshReviewId)||p.refreshReviewId<1||p.refreshOwnerId!==343134351||
  !stamp(p.refreshReviewedAt)||!stamp(p.refreshDeadline)||Date.parse(p.refreshDeadline)<=Date.parse(p.refreshReviewedAt)||
  Date.parse(p.refreshDeadline)>Date.parse(p.refreshReviewedAt)+maxReservationDeadlineMs(p.refreshProofDomain)||Date.parse(event.receivedAt)<Date.parse(p.refreshReviewedAt)||
  Date.parse(event.receivedAt)>=Date.parse(p.refreshDeadline)||Object.entries(scope).some(([k,v])=>p[k]!==v)||
  p.grantsClaim!==false||p.grantsExecution!==false||p.grantsAck!==false||p.parentRowSha256!==manifest.parentRowSha256||
  p.historySha256!==manifest.parentHistorySha256||p.oldFenceSha256!==manifest.parentFenceSha256)deny('PERSISTED_REFRESH_RESERVATION_REQUIRED');
 const expected={...manifest,...identity,kind:SUCCESSOR_EVENT_KIND,version:2,scope:'CST-DEV-B00106-REPLACEMENT-REFRESH',
  refreshProofDomain:p.refreshProofDomain,refreshProofSha256:p.refreshProofSha256,refreshReviewedAt:p.refreshReviewedAt,refreshDeadline:p.refreshDeadline,
  refreshDeployedSha:p.refreshDeployedSha,refreshConsentBaseSha:p.refreshConsentBaseSha,
  refreshApprovalHead:p.refreshApprovalHead,refreshApprovalPr:p.refreshApprovalPr,refreshReviewId:p.refreshReviewId,refreshOwnerId:p.refreshOwnerId,
  mergeSha:p.mergeSha,authorizationManifestSha256:manifestSha256,priorConfirmationRecordSha256:p.priorConfirmationRecordSha256,
  ...scope,parentRowSha256:manifest.parentRowSha256,historySha256:manifest.parentHistorySha256,oldFenceSha256:manifest.parentFenceSha256,
  grantsClaim:false,grantsExecution:false,grantsAck:false};
 if(!same(expected,p))deny('PERSISTED_REFRESH_MANIFEST_CHANGED');
 const c=refreshConsumption;
 if(!c||!matchesRefreshLedgerDomain(p.refreshProofDomain,c.proofDomain)||c.replacementId!==identity.bridgeJobId||c.receiptId!==event.id||c.proofSha256!==p.refreshProofSha256||
  c.manifestSha256!==manifestSha256||c.priorConfirmationRecordSha256!==p.priorConfirmationRecordSha256||c.candidateSha!==p.candidateSha||
  c.mergeSha!==p.mergeSha||c.approvalHead!==p.refreshApprovalHead||c.approvalPr!==p.refreshApprovalPr||String(c.reviewId)!==String(p.refreshReviewId)||
  c.ownerId!==p.refreshOwnerId||new Date(c.reviewedAt).toISOString()!==p.refreshReviewedAt||new Date(c.deadline).toISOString()!==p.refreshDeadline||
  Object.entries(scope).some(([k,v])=>c[k]!==v)||c.independentReadback!==true||
  !validRefreshConsumptionWindow(p.refreshProofDomain,p.refreshReviewedAt,p.refreshDeadline,c.consumedAt)||
  Math.abs(Date.parse(event.receivedAt)-Date.parse(c.consumedAt))>5000||c.grantsClaim!==false||c.grantsExecution!==false||c.grantsAck!==false)
  deny('INDEPENDENT_REFRESH_LEDGER_READBACK_REQUIRED');
 return Object.freeze({identity,payload:Object.freeze(expected),reservationSha256:evidenceHash(expected),receiptId:event.id,
  refreshConsumption,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}

export function inspectPersistedReplacementReservation({manifest,manifestSha256,event}={}){
 const identity=replacementIdentity(),p=event?.payload;
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
 if(!mValid()||!p||event.kind!==SUCCESSOR_EVENT_KIND||event.eventId!==identity.reservationEventId||
  event.sender!=='cst-dev-successor-producer'||!/^[0-9a-f-]{36}$/.test(event.id??'')||
  !stamp(event.receivedAt)||!stamp(p.issuedAt)||!stamp(p.confirmedAt)||!stamp(p.expiresAt)||
  Date.parse(p.confirmedAt)<Date.parse(p.issuedAt)||Date.parse(p.confirmedAt)>=Date.parse(p.expiresAt)||
  Date.parse(p.expiresAt)-Date.parse(p.issuedAt)>300000||Date.parse(event.receivedAt)<Date.parse(p.confirmedAt)||
  [p.confirmationRecordSha256,p.consentSha256,p.issueNonceSha256].some(x=>!hex(x)))deny('PERSISTED_REPLACEMENT_EVENT_REQUIRED');
 function mValid(){return manifest?.kind==='B00106_REPLACEMENT_AUTHORIZATION_MANIFEST'&&manifest.action===REPLACEMENT_ACTION&&
  Object.entries(identity).every(([k,v])=>manifest[k]===v)&&evidenceHash(manifest)===manifestSha256;}
 const expected={...manifest,...identity,kind:SUCCESSOR_EVENT_KIND,version:1,scope:'CST-DEV-B00106-REPLACEMENT',
  authorizationManifestSha256:manifestSha256,confirmationRecordSha256:p.confirmationRecordSha256,
  consentSha256:p.consentSha256,issueNonceSha256:p.issueNonceSha256,issuedAt:p.issuedAt,confirmedAt:p.confirmedAt,
  expiresAt:p.expiresAt,parentRowSha256:manifest.parentRowSha256,historySha256:manifest.parentHistorySha256,
  oldFenceSha256:manifest.parentFenceSha256,grantsClaim:false,grantsExecution:false,grantsAck:false};
 if(!same(expected,p))deny('PERSISTED_REPLACEMENT_MANIFEST_CHANGED');
 return Object.freeze({identity,payload:Object.freeze(expected),reservationSha256:evidenceHash(expected),
  receiptId:event.id,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
