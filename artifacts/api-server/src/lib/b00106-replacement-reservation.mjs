// Source-only candidate. Reuse the original parent check and reservation SQL
// contract, never reinterpret a V4 confirmation as replacement authority.
import {canonicalJson,evidenceHash} from './b00106-openai-solution.mjs';
import {inspectB00106ReplacementConsent} from './b00106-recovery-consent-readback.mjs';
import {buildReplacementGenerationProposal,replacementIdentity,REPLACEMENT_ACTION} from './b00106-replacement-generation.mjs';
import {inspectSuccessorParentFacts,SUCCESSOR_EVENT_KIND} from './b00106-successor-reservation.mjs';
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
