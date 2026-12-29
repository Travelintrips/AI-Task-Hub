// CST-DEV B001-06: source-only binding of independently read OTP audit
// to a distinct confirmed Owner consent record. NEVER grants claim/worker/ACK.
// Real issuer, Google, audit writer, consent writer and reader must be distinct,
// server-authenticated ports; this module does not authenticate their origins.
import {createHash,randomUUID} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const deny=reason=>{throw Error('B00106_CONFIRMED_CONSENT_'+reason)};
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const auditFields=['job_id','event_id','owner_id_sha256','owner_session_sha256',
 'review_sha256','source_sha256','command_sha256','otp_attempt_sha256'];
const googleFields=['verifiedGoogleOwner','googleSubjectId','googleVerifiedAtMs'];
const eventFields=['job_id','consent_event_id','audit_event_id','owner_id_sha256',
 'owner_session_sha256','google_subject_sha256','review_sha256','source_sha256',
 'command_sha256','otp_attempt_sha256','google_verified_at','confirmed_at'];
const receiptFields=['kind','consentSha256','consentEventId','auditEventId',
 'inserted','independentReadback','writerAuthenticated','readerAuthenticated',
 'grantsClaim','grantsAck','releaseDecision'];
export function prepareB00106ConfirmedOwnerConsent({
 user,sessionToken,googleIdentityProof,auditEvidence,nowMs,env=process.env
}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    env?.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='true')
  deny('DEFAULT_OFF');
 if(!Number.isSafeInteger(nowMs)||nowMs<=0||
    !user||user.role!=='super_admin'||!String(user.id??'').trim()||
    typeof sessionToken!=='string'||sessionToken.length<48||
    sessionToken.length>8192||!exact(googleIdentityProof,googleFields)||
    googleIdentityProof.verifiedGoogleOwner!==true||
    !uuid(googleIdentityProof.googleSubjectId)||
    typeof user.authSupabaseId!=='string'||
    user.authSupabaseId.toLowerCase()!==googleIdentityProof.googleSubjectId.toLowerCase()||
    !Number.isSafeInteger(googleIdentityProof.googleVerifiedAtMs)||
    !Number.isSafeInteger(user.authVerifiedAt)||
    Math.abs(user.authVerifiedAt-googleIdentityProof.googleVerifiedAtMs)>90000||
    googleIdentityProof.googleVerifiedAtMs>nowMs+5000||
    nowMs-googleIdentityProof.googleVerifiedAtMs>600000)
  deny('VERIFIED_FRESH_GOOGLE_OWNER_REQUIRED');
 if(!exact(auditEvidence,auditFields)||
    auditEvidence.job_id!==B006_RECLAIM_BRIDGE||
    !uuid(auditEvidence.event_id)||
    auditFields.slice(2).some(k=>!hex(auditEvidence[k]))||
    auditEvidence.owner_id_sha256!==hash(String(user.id))||
    auditEvidence.owner_session_sha256!==hash(sessionToken))
  deny('INDEPENDENT_OTP_AUDIT_MUST_MATCH_OWNER');
 const consent=Object.freeze({
  job_id:B006_RECLAIM_BRIDGE,
  consent_event_id:randomUUID(),
  audit_event_id:auditEvidence.event_id,
  owner_id_sha256:auditEvidence.owner_id_sha256,
  owner_session_sha256:auditEvidence.owner_session_sha256,
  google_subject_sha256:hash(googleIdentityProof.googleSubjectId.toLowerCase()),
  review_sha256:auditEvidence.review_sha256,
  source_sha256:auditEvidence.source_sha256,
  command_sha256:auditEvidence.command_sha256,
  otp_attempt_sha256:auditEvidence.otp_attempt_sha256,
  google_verified_at:new Date(googleIdentityProof.googleVerifiedAtMs).toISOString(),
  confirmed_at:new Date(nowMs).toISOString()
 });
 if(!exact(consent,eventFields))deny('CONSENT_SHAPE_INVALID');
 return consent;
}
export function inspectB00106ConfirmedConsentReadback({consent,receipt}={}){
 if(!exact(consent,eventFields)||!exact(receipt,receiptFields)||
   receipt.kind!=='B00106_CONFIRMED_OWNER_CONSENT_INDEPENDENT_DB_READBACK'||
   receipt.consentSha256!==hash(canonicalJson(consent))||
   receipt.consentEventId!==consent.consent_event_id||
   receipt.auditEventId!==consent.audit_event_id||
   receipt.inserted!==true||receipt.independentReadback!==true||
   receipt.writerAuthenticated!==true||receipt.readerAuthenticated!==true||
   receipt.grantsClaim!==false||receipt.grantsAck!==false||
   receipt.releaseDecision!=='NO_GO_RELEASE_SEPARATELY_AUTHORIZED')
  deny('INDEPENDENT_CONSENT_DB_READBACK_REQUIRED');
 return Object.freeze({
  kind:'B00106_CONFIRMED_OWNER_CONSENT_VERIFIED',
  ownerApprovalRecorded:true,consentEvidenceStored:true,
  grantsClaim:false,grantsLease:false,grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'
 });
}
export const B00106_CONFIRMED_CONSENT_DIGEST=consent=>hash(canonicalJson(consent));
