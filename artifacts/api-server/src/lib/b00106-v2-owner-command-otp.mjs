// CST-DEV B001-06: PURPOSE-SPECIFIC Owner email OTP command ticket.
// Does NOT reuse the Engineering DESIGN_ONLY OTP receipt or SMTP credential.
// The caller supplies an already authenticated Owner app session, a Google
// provider-validated identity, and a dedicated authenticated 13-event DB
// snapshot. This module cannot authenticate those inputs itself.
// Ticket validation yields only hashes for a future one-shot guarded ledger.
// It cannot grant approval, an Ed25519 signature, DB INSERT, claim or ACK.
import {createHmac,createHash,randomInt,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {hasRecentVerifiedGpt02DevGoogleOperator} from './gpt02-google-auth-gate.mjs';
import {inspectB00106V2SignedCustodianForOwnerOtp}
 from './b00106-postnative-v2-signed-consent.mjs';
import {inspectB00106V2RecordedCustodianForOwnerOtp,
 inspectB00106V2RecordedOwnerOtpConfirmationWindow,
 inspectB00106ExpiredV2RecoveryCheckpoint}
 from './b00106-v2-recorded-custodian-otp-window.mjs';

import {isB00106RecoveryLiveEnabled} from './b00106-recovery-runtime-gate.mjs';
import {requireB00106RecoveryHostCheckpoint} from './b00106-recovery-snapshot-client.mjs';
import {requireB00106RecoveryGithubReview} from './b00106-recovery-github-review.mjs';
import {SUCCESSOR_ACTION,successorAuthorizationManifest,inspectSuccessorParentFacts} from './b00106-successor-reservation.mjs';
import {inspectB00106SuccessorPredecessor} from './b00106-successor-predecessor.mjs';
import {isB00106SuccessorLiveEnabled} from './b00106-successor-runtime-gate.mjs';
import {requireCurrentSuccessorAuthorization,requireCurrentReplacementOtpAuthorization} from './b00106-successor-checkpoint-client.mjs';

import {REPLACEMENT_ACTION,buildReplacementGenerationProposal} from './b00106-replacement-generation.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';

export const B00106_V2_OWNER_OTP_ACTION=
 'APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT';
const DOMAIN='CST_DEV_B00106_V2_OWNER_COMMAND_OTP_V1\n';
const LENGTH=8,MAX_AGE_MS=90000,RECORDED_MAX_AGE_MS=300000,MIN_LIFETIME_MS=10000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX=/^[a-f0-9]{64}$/;
const deny=code=>{throw Error('B00106_V2_OWNER_COMMAND_OTP_'+code)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const hm=(secret,domain,value)=>createHmac('sha256',secret)
 .update(DOMAIN+domain+'\n').update(value).digest();
const digest=(secret,domain,value)=>hm(secret,domain,value).toString('hex');
const equal=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const recordedSourceOnly=()=>process.env.NODE_TEST_CONTEXT==='child-v8'&&
 process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===[...fields].sort().join('|');
const ticketFields=Object.freeze([
 'kind','version','environment','action','bridgeJobId','sourceCommit',
 'ownerId','ownerAuthSupabaseId','ownerAuthVerifiedAt','ownerEmailHmac',
 'ownerSessionHmac','custodianReceiptId','custodianReceiptSha256',
 'custodianSigningPayloadSha256','trustManifestSha256','nonce','ticketId',
 'issuedAt','expiresAt','otpHmac'
]);
function secret(key){
 if(typeof key!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(key))
  deny('DEDICATED_HMAC_SECRET_REQUIRED');
 const bytes=Buffer.from(key,'base64url');
 if(bytes.length!==32||bytes.toString('base64url')!==key)
  deny('DEDICATED_HMAC_SECRET_INVALID');
 return bytes;
}
function now(value){
 // Production cannot be coaxed into accepting arbitrary old receipts.
 const inTest=process.env.NODE_TEST_CONTEXT==='child-v8'&&
   process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if(value!==undefined&&!inTest)deny('CLIENT_CLOCK_OVERRIDE_FORBIDDEN');
 const n=value??Date.now();
 if(!Number.isSafeInteger(n)||n<0)deny('INVALID_CLOCK');
 return n;
}
function actor({user,sessionToken,nowMs,env,mac}){
 if(!hasRecentVerifiedGpt02DevGoogleOperator(user,env,nowMs)||
    user.companyId!=='default'&&user.companyId!==null)
  deny('FRESH_GOOGLE_APP_CLAIMS_REQUIRED');
 if(typeof sessionToken!=='string'||sessionToken.length<48||
    sessionToken.length>8192||typeof user.email!=='string')
  deny('SIGNED_APP_SESSION_REQUIRED');
 const ownerId=String(user.id);
 if(!ownerId||ownerId.length>128||!/^[a-zA-Z0-9_-]+$/.test(ownerId))
  deny('OWNER_ID_INVALID');
 const email=user.email.trim().toLowerCase();
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>254)
  deny('OWNER_EMAIL_INVALID');
 return {
  ownerId,ownerAuthSupabaseId:user.authSupabaseId.toLowerCase(),
  ownerAuthVerifiedAt:user.authVerifiedAt,email,
  ownerEmailHmac:digest(mac,'OWNER_EMAIL',email),
  ownerSessionHmac:digest(mac,'SIGNED_APP_SESSION',sessionToken)
 };
}
function signedCustodian(input,at,{recorded=false,dbObservedAt,issuedAt,expiresAt}={}){
 const trust={
  row:input.row,events:input.events,
  ...(input.trustRoot===undefined?{}:{trustRoot:input.trustRoot}),
  ...(input.trustOwnerUid===undefined?{}:{trustOwnerUid:input.trustOwnerUid})
 };
 if(!recorded)return inspectB00106V2SignedCustodianForOwnerOtp({...trust,now:at});
 if(!iso(dbObservedAt)||Math.abs(Date.parse(dbObservedAt)-at)>5000)
  deny('RECORDED_DB_CLOCK_NOT_BOUND_TO_SERVER');
 if(issuedAt===undefined)return inspectB00106V2RecordedCustodianForOwnerOtp({
  ...trust,dbObservedAt});
 return inspectB00106V2RecordedOwnerOtpConfirmationWindow({
  ...trust,dbObservedAt,ticketIssuedAt:issuedAt,ticketExpiresAt:expiresAt});
}
function otpDigest(mac,ticketId,nonce,otp){
 return digest(mac,'OTP_CODE',ticketId+'\n'+nonce+'\n'+otp);
}
function envelope(mac,body,recorded=false){
 const bytes=Buffer.from(canonicalJson(body),'utf8').toString('base64url');
 const h=hm(mac,recorded?'RECORDED_COMMAND_TICKET':'COMMAND_TICKET',bytes).toString('base64url');
 return (recorded?'b00106-otp-v2.':'b00106-otp-v1.')+bytes+'.'+h;
}
/**
 * Used ONLY after the real existing JWT middleware + Google getUser
 * and a dedicated reader prove a fresh 13th custodian receipt.
 * No implementation may present the ticket as an Owner approval.
 */
export async function issueB00106V2OwnerCommandOtp({
 user,sessionToken,row,events,env=process.env,secretBase64url,
 deliverOtp,reserveIssuePermit,nowMs,trustRoot,trustOwnerUid,
 recordedV2Ticket=false,recordedReceiptDbObservedAt
}={}){
 if(typeof deliverOtp!=='function')deny('EXISTING_EMAIL_PORT_REQUIRED');
 if(typeof reserveIssuePermit!=='function')deny('DURABLE_OTP_ISSUE_RATE_LIMIT_PORT_REQUIRED');
 const at=now(nowMs),mac=secret(secretBase64url);
 const recorded=recordedV2Ticket===true;
 if(recorded&&!recordedSourceOnly())deny('RECORDED_V2_RUNTIME_NOT_ENABLED');
 const owner=actor({user,sessionToken,env,nowMs:at,mac});
 const custody=signedCustodian({row,events,trustRoot,trustOwnerUid},at,
  {recorded,dbObservedAt:recordedReceiptDbObservedAt});
 if(custody.signedCustodianSourceVerified!==true||
    custody.grantsClaim!==false)
  deny('SIGNED_CUSTODIAN_REQUIRED');
 const expires=recorded?at+RECORDED_MAX_AGE_MS:Math.min(at+MAX_AGE_MS,
  Date.parse(custody.custodianReceiptReceivedAt)+120000,
  Date.parse(custody.custodianSignatureExpiresAt));
 if(expires-at<MIN_LIFETIME_MS)deny('CUSTODIAN_WINDOW_TOO_SHORT');
 // The shared SQL issue-reservation table requires the ticket and nonce
 // digests BEFORE sending OTP; mint their IDs once, then atomically reserve.
 // This is only an issue permit, never Owner consent or a signer grant.
 const ticketId=randomUUID(),nonce=custody.custodianNonce;
 let issueAdmission;
 try{
  issueAdmission=await reserveIssuePermit(Object.freeze(recorded?{
   jobId:B006_RECLAIM_BRIDGE,action:B00106_V2_OWNER_OTP_ACTION,
   custodianReceiptSha256:custody.custodianReceiptSha256,
   ownerSessionSha256:sha(owner.ownerSessionHmac),
   ticketSha256:sha(ticketId),issueNonceSha256:sha(nonce),
   issuedAt:new Date(at).toISOString(),expiresAt:new Date(expires).toISOString()
  }:{
   jobId:B006_RECLAIM_BRIDGE,
   ownerIdSha256:sha(owner.ownerId),
   ownerSessionSha256:sha(owner.ownerSessionHmac),
   reviewSha256:custody.custodianSigningPayloadSha256,
   custodianReceiptSha256:custody.custodianReceiptSha256,
   ticketIdSha256:sha(ticketId),
   nonceSha256:sha(nonce),
   issuedAt:new Date(at).toISOString(),
   expiresAt:new Date(expires).toISOString()
  }));
 }catch{deny('OTP_ISSUE_RATE_LIMIT_UNAVAILABLE')}
 if(!issueAdmission||issueAdmission.accepted!==true||
    (recorded&&issueAdmission.rowCount!==1))
  deny('OTP_ISSUE_RATE_LIMIT_NOT_RESERVED');
 const otp=randomInt(0,10**LENGTH).toString().padStart(LENGTH,'0');
 const body={
  kind:'B00106_V2_OWNER_OTP_COMMAND_TICKET',version:recorded?2:1,environment:'CST-DEV',
  action:B00106_V2_OWNER_OTP_ACTION,bridgeJobId:B006_RECLAIM_BRIDGE,
  sourceCommit:custody.sourceCommit,
  ownerId:owner.ownerId,ownerAuthSupabaseId:owner.ownerAuthSupabaseId,
  ownerAuthVerifiedAt:owner.ownerAuthVerifiedAt,
  ownerEmailHmac:owner.ownerEmailHmac,
  ownerSessionHmac:owner.ownerSessionHmac,
  custodianReceiptId:custody.custodianReceiptId,
  custodianReceiptSha256:custody.custodianReceiptSha256,
  custodianSigningPayloadSha256:custody.custodianSigningPayloadSha256,
  trustManifestSha256:custody.trustManifestSha256,
  nonce,ticketId,issuedAt:new Date(at).toISOString(),
  expiresAt:new Date(expires).toISOString(),
  otpHmac:otpDigest(mac,ticketId,nonce,otp)
 };
 const ticket=envelope(mac,body,recorded);
 // The code goes only to the established email port, never to API callers.
 let delivered=false;
 try{
  const sent=await deliverOtp({
   to:owner.email,
   subject:'OTP persetujuan khusus B001-06 CST-DEV',
   text:'Kode persetujuan khusus B001-06 CST-DEV: '+otp+
        (recorded?'. Berlaku paling lama 5 menit. Tidak untuk pekerjaan lain.':
         '. Berlaku paling lama 90 detik. Tidak untuk pekerjaan lain.'),
  });
  delivered=sent?.ok===true;
 }catch{}
 if(!delivered)deny('EMAIL_DELIVERY_NOT_CONFIRMED');
 return Object.freeze({
  kind:'B00106_V2_OWNER_COMMAND_OTP_CHALLENGE_ISSUED',
  ticket,expiresAt:body.expiresAt,
  action:B00106_V2_OWNER_OTP_ACTION,
  ownerOtpDelivered:true,
  ownerOtpMaxAgeMs:recorded?RECORDED_MAX_AGE_MS:MAX_AGE_MS,
  recordedCustodianSignatureValidatedAtDbReceipt:recorded,
  recordedDbConnectionAuthenticatedByThisModule:false,
  issueRateLimitPortReportedAccepted:true,
  issueRateLimitIndependentlyVerified:false,
  ownerSessionAuthenticatedByThisModule:false,
  independentDbAuthenticated:false,noncePersistedOrConsumed:false,
  ownerIssuerSignatureCreated:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_OWNER_OTP_CONFIRMATION_AND_LEDGER_REQUIRED'
 });
}
/**
 * Validation only. The returned digest fields are not authorization.
 * A trusted issuer would need ONE atomic INSERT in the existing
 * ai_task_bridge.v2_owner_nonce_intents ledger, then independently sign.
 */
function preflightB00106V2OwnerTicket({
 ticket,explicitAction,user,sessionToken,row,events,
 env=process.env,secretBase64url,nowMs,trustRoot,trustOwnerUid,
 recordedReceiptDbObservedAt
}={}){
 const at=now(nowMs),mac=secret(secretBase64url);
 if(typeof ticket!=='string'||ticket.length>4096||
   !/^b00106-otp-v[12]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket))
  deny('TICKET_ENCODING_INVALID');
 const parts=ticket.split('.');
 const recorded=parts[0]==='b00106-otp-v2';
 if(recorded&&!recordedSourceOnly())deny('RECORDED_V2_RUNTIME_NOT_ENABLED');
 const expected=hm(mac,recorded?'RECORDED_COMMAND_TICKET':'COMMAND_TICKET',parts[1]);
 const actual=Buffer.from(parts[2],'base64url');
 if(!equal(expected,actual)||actual.toString('base64url')!==parts[2])
  deny('TICKET_AUTHENTICATION_INVALID');
 const raw=Buffer.from(parts[1],'base64url');
 if(raw.toString('base64url')!==parts[1]||raw.length>2500)
  deny('TICKET_CANONICAL_ENCODING_REQUIRED');
 let body;try{body=JSON.parse(raw.toString('utf8'))}catch{deny('TICKET_JSON_INVALID')}
 if(!exact(body,ticketFields)||canonicalJson(body)!==raw.toString('utf8')||
    body.kind!=='B00106_V2_OWNER_OTP_COMMAND_TICKET'||
     body.version!==(recorded?2:1)||
    body.environment!=='CST-DEV'||body.action!==B00106_V2_OWNER_OTP_ACTION||
    explicitAction!==B00106_V2_OWNER_OTP_ACTION||
    body.bridgeJobId!==B006_RECLAIM_BRIDGE||
    !UUID.test(body.ticketId)||!UUID.test(body.custodianReceiptId)||
    !iso(body.issuedAt)||!iso(body.expiresAt)||
    typeof body.nonce!=='string'||!/^[A-Za-z0-9_-]{24,80}$/.test(body.nonce)||
    !HEX.test(body.otpHmac)||!HEX.test(body.custodianReceiptSha256)||
    !HEX.test(body.custodianSigningPayloadSha256)||!HEX.test(body.trustManifestSha256))
  deny('PURPOSE_OR_TICKET_SHAPE_MISMATCH');
 const issued=Date.parse(body.issuedAt),expires=Date.parse(body.expiresAt);
 if(issued>at+5000||at>=expires||expires<=issued||
    expires-issued>(recorded?RECORDED_MAX_AGE_MS:MAX_AGE_MS))
  deny('OTP_TICKET_EXPIRED_OR_FUTURE');
 const owner=actor({user,sessionToken,env,nowMs:at,mac});
 for(const k of ['ownerId','ownerAuthSupabaseId','ownerAuthVerifiedAt',
  'ownerEmailHmac','ownerSessionHmac']){
  if(body[k]!==owner[k])deny('OWNER_SESSION_TICKET_CHANGED');
 }
 const custody=signedCustodian({row,events,trustRoot,trustOwnerUid},at,
  {recorded,dbObservedAt:recordedReceiptDbObservedAt,
   ...(recorded?{issuedAt:body.issuedAt,expiresAt:body.expiresAt}:{})});
 if(body.sourceCommit!==custody.sourceCommit||
    body.custodianReceiptId!==custody.custodianReceiptId||
    body.custodianReceiptSha256!==custody.custodianReceiptSha256||
    body.custodianSigningPayloadSha256!==custody.custodianSigningPayloadSha256||
    body.trustManifestSha256!==custody.trustManifestSha256||
    body.nonce!==custody.custodianNonce||
    (!recorded&&(expires>Date.parse(custody.custodianReceiptReceivedAt)+120000||
    expires>Date.parse(custody.custodianSignatureExpiresAt))))
  deny('CUSTODIAN_RECEIPT_OR_SIGNER_CHANGED');
 return {body,mac,recorded};
}
function precheckB00106V2OwnerTicketHashes(body){
 const intent={
  kind:'B00106_V2_EXACT_OWNER_COMMAND_INTENT',environment:'CST-DEV',
  action:B00106_V2_OWNER_OTP_ACTION,bridgeJobId:body.bridgeJobId,
  sourceCommit:body.sourceCommit,ownerId:body.ownerId,
  ownerAuthSupabaseId:body.ownerAuthSupabaseId,
  ownerAuthVerifiedAt:body.ownerAuthVerifiedAt,
  custodianReceiptId:body.custodianReceiptId,
  custodianReceiptSha256:body.custodianReceiptSha256,
  custodianSigningPayloadSha256:body.custodianSigningPayloadSha256,
  trustManifestSha256:body.trustManifestSha256,nonce:body.nonce,
  ticketId:body.ticketId,issuedAt:body.issuedAt,expiresAt:body.expiresAt
 };
 return Object.freeze({
  kind:'B00106_V2_OWNER_OTP_COMMAND_SOURCE_PRECHECK',
  bridgeJobId:B006_RECLAIM_BRIDGE,
  nonceSha256:sha(body.nonce),
  otpSubjectSha256:body.ownerEmailHmac,
  explicitConsentSha256:sha(canonicalJson(intent)),
  ticketJtiSha256:sha(body.ticketId),
  custodianReceiptSha256:body.custodianReceiptSha256,
  ownerOtpCodeMatched:true,
  custodialSignatureSourceVerified:true,
  signedAppJwtSignatureVerifiedByThisModule:false,
  googleProviderAuthenticatedByThisModule:false,
  independentDbAuthenticated:false,noncePersistedOrConsumed:false,
  ownerIssuerSignatureCreated:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_LEDGER_CAS_AND_OWNER_ISSUER_SIGNATURE_REQUIRED'
 });
}

const otpMatches=(body,mac,otp)=>typeof otp==='string'&&/^[0-9]{8}$/.test(otp)&&
 equal(Buffer.from(body.otpHmac,'hex'),
  Buffer.from(otpDigest(mac,body.ticketId,body.nonce,otp),'hex'));

/** Existing source-only comparator: no nonce consumption or grants. */
export function inspectB00106V2OwnerCommandOtp(input={}){
 const {body,mac}=preflightB00106V2OwnerTicket(input);
 if(!otpMatches(body,mac,input.otp))deny('OTP_INVALID');
 return precheckB00106V2OwnerTicketHashes(body);
}

/**
 * One-attempt-only confirmation for future dedicated issuer integration.
 * The external reserveAttemptOnce port MUST make a durable atomic INSERT
 * into the existing single-job, UNIQUE nonce/ticket ledger, BEFORE any OTP
 * comparison. Wrong OTP burns the only attempt for B001-06. This strict
 * fail-closed policy avoids introducing a parallel OTP-attempts table.
 *
 * WARNING: a fake/misconfigured injected port cannot be authenticated
 * here; this routine does not provide a database connection, browser route,
 * authenticated issuer, Owner consent or signature. NO_GO always.
 */
export async function inspectB00106V2OwnerCommandOtpOnce({
 reserveAttemptOnce,...input
}={}){
 if(typeof reserveAttemptOnce!=='function')
  deny('ATOMIC_DB_ATTEMPT_PORT_REQUIRED');
 const {body,mac,recorded}=preflightB00106V2OwnerTicket(input);
 const precheck=precheckB00106V2OwnerTicketHashes(body);
 const attemptCode=typeof input.otp==='string'&&/^[0-9]{8}$/.test(input.otp)?
  input.otp:'INVALID_FORMAT';
 const record=Object.freeze(recorded?{
  jobId:B006_RECLAIM_BRIDGE,action:B00106_V2_OWNER_OTP_ACTION,
  issueNonceSha256:precheck.nonceSha256,
  consentSha256:precheck.explicitConsentSha256,
  otpAttemptSha256:digest(mac,'RECORDED_OTP_ATTEMPT',
   body.ticketId+'\n'+body.nonce+'\n'+attemptCode),
  custodianReceiptSha256:precheck.custodianReceiptSha256
 }:{
  jobId:B006_RECLAIM_BRIDGE,
  nonceSha256:precheck.nonceSha256,
  otpSubjectSha256:precheck.otpSubjectSha256,
  explicitConsentSha256:precheck.explicitConsentSha256,
  ticketJtiSha256:precheck.ticketJtiSha256
 });
 let result;
 try{result=await reserveAttemptOnce(record)}
 catch{deny('ATOMIC_ATTEMPT_RESERVATION_UNAVAILABLE')}
 if(!result||result.accepted!==true||result.rowCount!==1)
  deny('ATOMIC_ATTEMPT_NOT_UNIQUELY_RECORDED');
 // This is deliberately after the irreversible one-shot reservation.
 // An invalid attempt must never be retried against another endpoint.
 if(!otpMatches(body,mac,input.otp))deny('OTP_INVALID_ONE_SHOT_BURNED');
 return Object.freeze({
  ...precheck,
  kind:'B00106_V2_ONE_SHOT_OWNER_OTP_SOURCE_PRECHECK',
  otpAttemptReservationPortReported:true,
  otpAttemptConsumptionIndependentlyVerified:false,
  wrongOtpRetryAllowed:false,
  ownerIssuerSignatureCreated:false,
  ownerApprovalRecorded:false,
  independentDbAuthenticated:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,
  // A returned callback is NOT evidence of an authenticated DB writer.
  writesPerformedByThisModule:0,
  releaseDecision:'NO_GO_UNAUTHENTICATED_ATTEMPT_PORT_AND_OWNER_ISSUER_SIGNATURE'
 });
}

// Distinct recovery action after an expired event13. Reuses the existing OTP
// crypto and Owner identity primitives, NOT the expired nonce or authority.
// Isolated tests use historical fixtures. Live DEV requires the reviewed image,
// authenticated read-only checkpoint and exact GitHub review. Execution remains separate.
export const B00106_RECOVERY_OWNER_OTP_ACTION=
 'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
const recoveryFields=['kind','version','environment','action','bridgeJobId',
 'sourceCommit','candidateSha','snapshotSha256','historicalReceiptSha256',
 'reviewEvidenceSha256','ownerId','ownerAuthSupabaseId','ownerAuthVerifiedAt',
 'ownerEmailHmac','ownerSessionHmac','nonce','ticketId','issuedAt','expiresAt','otpHmac'];
function recoveryContext(input,at,mac){
 const fixture=recordedSourceOnly();
 if(!fixture&&(!isB00106RecoveryLiveEnabled(process.env)||input.env!==process.env))
  deny('RECOVERY_RUNTIME_NOT_ENABLED');
 if(input.explicitAction!==B00106_RECOVERY_OWNER_OTP_ACTION)
  deny('RECOVERY_EXPLICIT_ACTION_REQUIRED');
 if(!iso(input.dbObservedAt)||Math.abs(Date.parse(input.dbObservedAt)-at)>5000)
  deny('RECOVERY_CURRENT_DB_CLOCK_REQUIRED');
 const checkpoint=fixture?inspectB00106ExpiredV2RecoveryCheckpoint(input):
  requireB00106RecoveryHostCheckpoint(input.hostCheckpoint,at);
 if(checkpoint.dbObservedAt!==input.dbObservedAt)deny('RECOVERY_CHECKPOINT_CLOCK_MISMATCH');
 if(!fixture)requireB00106RecoveryGithubReview(input.reviewEvidence,{
  prNumber:Number(process.env.B00106_RECOVERY_REVIEW_PR),candidateSha:process.env.B00106_RECOVERY_REVIEW_HEAD,
  expectedMergeSha:process.env.B00106_RECOVERY_REVIEW_MERGE,now:at});
 // These are claims supplied by a future trusted GitHub readback port.
 // This module cannot verify their provenance or whether a human reviewed.
 const r=input.reviewEvidence;
 if(!/^[a-f0-9]{40}$/.test(input.candidateSha??'')||
    !exact(r,['headSha','ciHeadSha','author','reviewer','reviewId','state','ciConclusion','reviewedAt'])||
    r.headSha!==input.candidateSha||r.ciHeadSha!==input.candidateSha||
    r.state!=='APPROVED'||r.ciConclusion!=='success'||
    !/^[A-Za-z0-9_-]{1,100}$/.test(r.author??'')||
    !/^[A-Za-z0-9_-]{1,100}$/.test(r.reviewer??'')||
    r.author.toLowerCase()===r.reviewer.toLowerCase()||
    !/^[1-9][0-9]{0,19}$/.test(r.reviewId??'')||
    !iso(r.reviewedAt)||Date.parse(r.reviewedAt)>at)
  deny('RECOVERY_EXACT_DISTINCT_REVIEW_AND_CI_REQUIRED');
 const owner=actor({user:input.user,sessionToken:input.sessionToken,env:input.env,nowMs:at,mac});
 return {owner,bindings:{
  sourceCommit:checkpoint.sourceCommit,candidateSha:input.candidateSha,
  snapshotSha256:checkpoint.snapshotSha256,
  historicalReceiptSha256:checkpoint.historicalCustodianReceiptSha256,
  reviewEvidenceSha256:sha(canonicalJson(r)),
  ownerId:owner.ownerId,ownerAuthSupabaseId:owner.ownerAuthSupabaseId,
  ownerAuthVerifiedAt:owner.ownerAuthVerifiedAt,
  ownerEmailHmac:owner.ownerEmailHmac,ownerSessionHmac:owner.ownerSessionHmac}};
}
// The successor must not use the old expired-RUNNING checkpoint as fresh
// authorization. Until its actual independent exclusion/observer ports exist,
// this context is reachable ONLY in an explicit isolated Node test.
function successorContext(input,at,mac){
 const fixture=recordedSourceOnly()&&process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED==='true';
 const live=!fixture&&input.env===process.env&&isB00106SuccessorLiveEnabled();
 if(!fixture&&!live)deny('SUCCESSOR_RUNTIME_UNMOUNTED');
 const current=live?requireCurrentSuccessorAuthorization({checkpoint:input.hostCheckpoint,
  reviewEvidence:input.reviewEvidence,authorizationManifest:input.authorizationManifest,now:at,requireUnreserved:true}):null;
 if(input.explicitAction!==SUCCESSOR_ACTION||!iso(input.dbObservedAt)||
    Math.abs(Date.parse(input.dbObservedAt)-at)>5000)
  deny('SUCCESSOR_EXACT_ACTION_AND_CLOCK_REQUIRED');
 const authorization=successorAuthorizationManifest(input.authorizationManifest);
 const m=authorization.manifest,r=input.reviewEvidence;
 if(!exact(r,['headSha','ciHeadSha','author','reviewer','reviewId','state','ciConclusion','reviewedAt'])||
    r.headSha!==m.candidateSha||r.ciHeadSha!==m.candidateSha||
    r.state!=='APPROVED'||r.ciConclusion!=='success'||
    !/^[A-Za-z0-9_-]{1,100}$/.test(r.author??'')||
    !/^[A-Za-z0-9_-]{1,100}$/.test(r.reviewer??'')||
    r.author.toLowerCase()===r.reviewer.toLowerCase()||
    !/^[1-9][0-9]{0,19}$/.test(r.reviewId??'')||!iso(r.reviewedAt)||
    Date.parse(r.reviewedAt)>at||sha(canonicalJson(r))!==m.reviewEvidenceSha256)
  deny('SUCCESSOR_EXACT_DISTINCT_REVIEW_REQUIRED');
 const parentFacts=current?.checkpoint.parentFacts??input.parentFacts;
 inspectSuccessorParentFacts(parentFacts,{payload:m});
 const predecessor=current?.checkpoint.predecessor??inspectB00106SuccessorPredecessor(input.predecessorSnapshot);
 if(parentFacts.dbObservedAt!==input.dbObservedAt||
    Math.abs(Date.parse(predecessor.dbObservedAt)-at)>5000||
    predecessor.acceptanceSha256!==m.predecessorAcceptanceSha256||
    !HEX.test(input.historicalReceiptSha256??'')||
    (current&&input.historicalReceiptSha256!==current.checkpoint.historicalReceiptSha256))
  deny('SUCCESSOR_CURRENT_EVIDENCE_REQUIRED');
 const owner=actor({user:input.user,sessionToken:input.sessionToken,env:input.env,nowMs:at,mac});
 return {owner,bindings:{sourceCommit:m.frozenSourceCommit,candidateSha:m.candidateSha,
  snapshotSha256:authorization.manifestSha256,historicalReceiptSha256:input.historicalReceiptSha256,
  reviewEvidenceSha256:m.reviewEvidenceSha256,ownerId:owner.ownerId,
  ownerAuthSupabaseId:owner.ownerAuthSupabaseId,ownerAuthVerifiedAt:owner.ownerAuthVerifiedAt,
  ownerEmailHmac:owner.ownerEmailHmac,ownerSessionHmac:owner.ownerSessionHmac}};
}
// Replacement has its own cryptographic domain and never selects a live profile.
function replacementContext(input,at,mac){
 if(!recordedSourceOnly()||process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED!=='true')
  deny('REPLACEMENT_RUNTIME_UNMOUNTED');
 const r=input.reviewEvidence;
 if(input.explicitAction!==REPLACEMENT_ACTION||!iso(input.dbObservedAt)||
    Math.abs(Date.parse(input.dbObservedAt)-at)>5000||
    !iso(input.archive?.observedAt)||Math.abs(Date.parse(input.archive.observedAt)-at)>5000||
    !exact(r,['headSha','ciHeadSha','author','reviewer','reviewId','state','ciConclusion','reviewedAt'])||
    r.headSha!==r.ciHeadSha||r.state!=='APPROVED'||r.ciConclusion!=='success'||
    !/^[A-Za-z0-9_-]{1,100}$/.test(r.author??'')||! /^[A-Za-z0-9_-]{1,100}$/.test(r.reviewer??'')||
    r.author.toLowerCase()===r.reviewer.toLowerCase()||! /^[1-9][0-9]{0,19}$/.test(r.reviewId??'')||
    !iso(r.reviewedAt)||Date.parse(r.reviewedAt)>at)
  deny('REPLACEMENT_EXACT_ACTION_REVIEW_AND_CLOCK_REQUIRED');
 const p=buildReplacementGenerationProposal({scope:input.scope,archive:input.archive,review:{
  candidateSha:r.headSha,reviewEvidenceSha256:sha(canonicalJson(r)),exclusionSha256:input.exclusionSha256}});
 if(Date.parse(input.archive.disposition.receivedAt)>at)deny('REPLACEMENT_ARCHIVE_IN_FUTURE');
 const owner=actor({user:input.user,sessionToken:input.sessionToken,env:input.env,nowMs:at,mac});
 return {owner,bindings:{sourceCommit:POSTNATIVE_SOURCE,candidateSha:p.manifest.candidateSha,
  snapshotSha256:p.manifestSha256,historicalReceiptSha256:p.manifest.archivedReceiptSha256,
  reviewEvidenceSha256:p.manifest.reviewEvidenceSha256,ownerId:owner.ownerId,
  ownerAuthSupabaseId:owner.ownerAuthSupabaseId,ownerAuthVerifiedAt:owner.ownerAuthVerifiedAt,
  ownerEmailHmac:owner.ownerEmailHmac,ownerSessionHmac:owner.ownerSessionHmac}};
}
const replacementProfile=Object.freeze({action:REPLACEMENT_ACTION,
 kind:'B00106_REPLACEMENT_OWNER_OTP_TICKET',prefix:'b00106-replacement-v1',
 domain:'REPLACEMENT',context:replacementContext,label:'pengganti'});
// Fixed operational profile: no caller archive, fixture clocks or proposed
// digest is trusted. The authenticated root checkpoint and independent review
// supply the same manifest consumed by the existing one-shot crypto.
function replacementLiveContext(input,at,mac){
 if(input.env!==process.env||input.explicitAction!==REPLACEMENT_ACTION)
  deny('REPLACEMENT_EXACT_LIVE_ACTION_REQUIRED');
 const current=requireCurrentReplacementOtpAuthorization({checkpoint:input.hostCheckpoint,
  reviewEvidence:input.reviewEvidence,now:at});
 const p=current.checkpoint,m=current.manifest;
 if(input.dbObservedAt!==p.dbObservedAt)deny('REPLACEMENT_CURRENT_DB_CLOCK_REQUIRED');
 const owner=actor({user:input.user,sessionToken:input.sessionToken,env:input.env,nowMs:at,mac});
 return {owner,bindings:{sourceCommit:POSTNATIVE_SOURCE,candidateSha:m.candidateSha,
  snapshotSha256:current.manifestSha256,historicalReceiptSha256:m.archivedReceiptSha256,
  reviewEvidenceSha256:m.reviewEvidenceSha256,ownerId:owner.ownerId,ownerAuthSupabaseId:owner.ownerAuthSupabaseId,
  ownerAuthVerifiedAt:owner.ownerAuthVerifiedAt,ownerEmailHmac:owner.ownerEmailHmac,ownerSessionHmac:owner.ownerSessionHmac}};
}
const replacementLiveProfile=Object.freeze({...replacementProfile,context:replacementLiveContext});
export const issueB00106ReplacementOwnerOtp=(input={})=>issueGenerationOwnerOtp(input,replacementLiveProfile);
export const confirmB00106ReplacementOwnerOtpOnce=(input={})=>confirmGenerationOwnerOtpOnce(input,replacementLiveProfile);
const recoveryProfile=Object.freeze({action:B00106_RECOVERY_OWNER_OTP_ACTION,
 kind:'B00106_RECOVERY_OWNER_OTP_TICKET',prefix:'b00106-recovery-v1',
 domain:'RECOVERY',context:recoveryContext,label:'pemulihan'});
const successorProfile=Object.freeze({action:SUCCESSOR_ACTION,
 kind:'B00106_SUCCESSOR_OWNER_OTP_TICKET',prefix:'b00106-successor-v4',
 domain:'SUCCESSOR',context:successorContext,label:'successor'});
const recoveryOtpHash=(mac,body,otp,profile)=>digest(mac,profile.domain+'_OTP_CODE',
 body.ticketId+'\n'+body.nonce+'\n'+otp);
const recoveryResult=(kind,extra)=>Object.freeze({kind,...extra,
 sourceOnly:true,reviewProvenanceAuthenticatedHere:false,
 ownerSessionAuthenticatedHere:false,independentDbAuthenticated:false,
 ledgerIndependentlyVerified:false,ownerApprovalRecorded:false,
 grantsClaim:false,grantLease:false,grantsExecution:false,grantsAck:false,
 releaseDecision:'NO_GO_RECOVERY_GENERATION_RUNTIME_NOT_BOUND'});
async function issueGenerationOwnerOtp(input,profile){
 const at=now(input.nowMs),mac=secret(input.secretBase64url);
 const {owner,bindings}=profile.context(input,at,mac);
 if(typeof input.reserveIssuePermit!=='function'||typeof input.deliverOtp!=='function')
  deny('RECOVERY_DURABLE_ISSUE_AND_MAIL_REQUIRED');
 const otp=randomInt(0,10**LENGTH).toString().padStart(LENGTH,'0');
 const body={kind:profile.kind,version:1,environment:'CST-DEV',
  action:profile.action,bridgeJobId:B006_RECLAIM_BRIDGE,...bindings,
  nonce:randomBytes(32).toString('base64url'),ticketId:randomUUID(),
  issuedAt:new Date(at).toISOString(),expiresAt:new Date(at+RECORDED_MAX_AGE_MS).toISOString()};
 body.otpHmac=recoveryOtpHash(mac,body,otp,profile);
 const encoded=Buffer.from(canonicalJson(body)).toString('base64url');
 const ticket=profile.prefix+'.'+encoded+'.'+hm(mac,profile.domain+'_TICKET',encoded).toString('base64url');
 const reservation=Object.freeze({jobId:B006_RECLAIM_BRIDGE,action:body.action,
  historicalReceiptSha256:body.historicalReceiptSha256,snapshotSha256:body.snapshotSha256,
  candidateSha:body.candidateSha,reviewEvidenceSha256:body.reviewEvidenceSha256,
  ownerSessionSha256:sha(body.ownerSessionHmac),ticketSha256:sha(ticket),
  issueNonceSha256:sha(body.nonce),issuedAt:body.issuedAt,expiresAt:body.expiresAt});
 let saved;try{saved=await input.reserveIssuePermit(reservation)}catch{deny('RECOVERY_ISSUE_RESERVATION_UNAVAILABLE')}
 if(saved?.accepted!==true||saved.rowCount!==1)deny('RECOVERY_ISSUE_NOT_UNIQUELY_RESERVED');
 let sent;try{sent=await input.deliverOtp({to:owner.email,
  subject:'OTP '+profile.label+' khusus B001-06 CST-DEV',
  text:'Kode persetujuan '+profile.label+' B001-06 CST-DEV: '+otp+'. Berlaku 5 menit, hanya untuk generasi '+profile.label+' ini.'})}catch{}
 if(sent?.ok!==true)deny('RECOVERY_EMAIL_DELIVERY_UNCONFIRMED');
 return recoveryResult('B00106_'+profile.domain+'_OWNER_OTP_ISSUED_SOURCE_ONLY',
  {ticket,expiresAt:body.expiresAt,action:body.action,issuePortReportedAccepted:true});
}
async function confirmGenerationOwnerOtpOnce(input,profile){
 const at=now(input.nowMs),mac=secret(input.secretBase64url);
 const {bindings}=profile.context(input,at,mac);
 if(typeof input.reserveAttemptOnce!=='function')deny('RECOVERY_ATOMIC_ATTEMPT_REQUIRED');
 const ticket=input.ticket;
 if(typeof ticket!=='string'||ticket.length>4096||
    !ticket.startsWith(profile.prefix+'.')||!/^b00106-(?:recovery-v1|successor-v4|replacement-v1)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket))
  deny('RECOVERY_TICKET_INVALID');
 const [,encoded,signature]=ticket.split('.');
 const bytes=Buffer.from(encoded,'base64url'),actual=Buffer.from(signature,'base64url');
 if(bytes.toString('base64url')!==encoded||actual.toString('base64url')!==signature||
    !equal(hm(mac,profile.domain+'_TICKET',encoded),actual))deny('RECOVERY_TICKET_AUTHENTICATION_INVALID');
 let body;try{body=JSON.parse(bytes.toString('utf8'))}catch{deny('RECOVERY_TICKET_INVALID')}
 if(!exact(body,recoveryFields)||canonicalJson(body)!==bytes.toString('utf8')||
    body.kind!==profile.kind||body.version!==1||body.environment!=='CST-DEV'||
    body.action!==profile.action||body.bridgeJobId!==B006_RECLAIM_BRIDGE||
    Object.entries(bindings).some(([k,v])=>body[k]!==v)||
    !UUID.test(body.ticketId)||!iso(body.issuedAt)||!iso(body.expiresAt)||
    !HEX.test(body.otpHmac)||!/^[A-Za-z0-9_-]{43}$/.test(body.nonce??''))
  deny('RECOVERY_TICKET_BINDING_CHANGED');
 const issued=Date.parse(body.issuedAt),expires=Date.parse(body.expiresAt);
 if(issued>at+5000||at>=expires||expires-issued!==RECORDED_MAX_AGE_MS)
  deny('RECOVERY_TICKET_EXPIRED_OR_FUTURE');
 const attempt=typeof input.otp==='string'&&/^[0-9]{8}$/.test(input.otp)?input.otp:'INVALID_FORMAT';
 const {otpHmac,...intent}=body;
 const record=Object.freeze({jobId:B006_RECLAIM_BRIDGE,action:body.action,
  historicalReceiptSha256:body.historicalReceiptSha256,snapshotSha256:body.snapshotSha256,
  candidateSha:body.candidateSha,reviewEvidenceSha256:body.reviewEvidenceSha256,
  ticketSha256:sha(ticket),issueNonceSha256:sha(body.nonce),
  consentSha256:sha(canonicalJson(intent)),
  otpAttemptSha256:digest(mac,profile.domain+'_ATTEMPT',body.ticketId+'\n'+body.nonce+'\n'+attempt)});
 let saved;try{saved=await input.reserveAttemptOnce(record)}catch{deny('RECOVERY_ATTEMPT_RESERVATION_UNAVAILABLE')}
 if(saved?.accepted!==true||saved.rowCount!==1)deny('RECOVERY_ATTEMPT_NOT_UNIQUELY_RESERVED');
 if(attempt==='INVALID_FORMAT'||!equal(Buffer.from(otpHmac,'hex'),Buffer.from(recoveryOtpHash(mac,body,attempt,profile),'hex')))
  deny('RECOVERY_OTP_INVALID_ONE_SHOT_BURNED');
 return recoveryResult('B00106_'+profile.domain+'_OWNER_OTP_CONFIRMED_SOURCE_ONLY',
  {ownerOtpCodeMatched:true,attemptPortReportedAccepted:true,consentSha256:record.consentSha256,
   issueNonceSha256:record.issueNonceSha256});
}

// Fixed wrappers: callers cannot choose action/domain or turn on successor IO.
export const issueB00106RecoveryOwnerOtp=(input={})=>issueGenerationOwnerOtp(input,recoveryProfile);
export const confirmB00106RecoveryOwnerOtpOnce=(input={})=>confirmGenerationOwnerOtpOnce(input,recoveryProfile);
export const issueB00106SuccessorOwnerOtp=(input={})=>issueGenerationOwnerOtp(input,successorProfile);
export const confirmB00106SuccessorOwnerOtpOnce=(input={})=>confirmGenerationOwnerOtpOnce(input,successorProfile);
export const issueB00106SuccessorOwnerOtpFixture=async(input={})=>{
 if(!recordedSourceOnly())deny('SUCCESSOR_RUNTIME_UNMOUNTED');
 return issueB00106SuccessorOwnerOtp(input);
};
export const confirmB00106SuccessorOwnerOtpFixtureOnce=async(input={})=>{
 if(!recordedSourceOnly())deny('SUCCESSOR_RUNTIME_UNMOUNTED');
 return confirmB00106SuccessorOwnerOtpOnce(input);
};
// Isolated tests only; no HTTP mount or live admission.
export const issueB00106ReplacementOwnerOtpFixture=(input={})=>issueGenerationOwnerOtp(input,replacementProfile);
export const confirmB00106ReplacementOwnerOtpFixtureOnce=(input={})=>confirmGenerationOwnerOtpOnce(input,replacementProfile);
