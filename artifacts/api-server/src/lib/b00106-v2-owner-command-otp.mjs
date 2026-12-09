// CST-DEV B001-06: PURPOSE-SPECIFIC Owner email OTP command ticket.
// Does NOT reuse the Engineering DESIGN_ONLY OTP receipt or SMTP credential.
// The caller supplies an already authenticated Owner app session, a Google
// provider-validated identity, and a dedicated authenticated 13-event DB
// snapshot. This module cannot authenticate those inputs itself.
// Ticket validation yields only hashes for a future one-shot guarded ledger.
// It cannot grant approval, an Ed25519 signature, DB INSERT, claim or ACK.
import {createHmac,createHash,randomInt,randomUUID,timingSafeEqual} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {hasRecentVerifiedGpt02DevGoogleOperator} from './gpt02-google-auth-gate.mjs';
import {inspectB00106V2SignedCustodianForOwnerOtp}
 from './b00106-postnative-v2-signed-consent.mjs';

export const B00106_V2_OWNER_OTP_ACTION=
 'APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT';
const DOMAIN='CST_DEV_B00106_V2_OWNER_COMMAND_OTP_V1\n';
const LENGTH=8,MAX_AGE_MS=90000,MIN_LIFETIME_MS=10000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX=/^[a-f0-9]{64}$/;
const deny=code=>{throw Error('B00106_V2_OWNER_COMMAND_OTP_'+code)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const hm=(secret,domain,value)=>createHmac('sha256',secret)
 .update(DOMAIN+domain+'\n').update(value).digest();
const digest=(secret,domain,value)=>hm(secret,domain,value).toString('hex');
const equal=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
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
function signedCustodian(input,at){
 return inspectB00106V2SignedCustodianForOwnerOtp({
  row:input.row,events:input.events,now:at,
  ...(input.trustRoot===undefined?{}:{trustRoot:input.trustRoot}),
  ...(input.trustOwnerUid===undefined?{}:{trustOwnerUid:input.trustOwnerUid})
 });
}
function otpDigest(mac,ticketId,nonce,otp){
 return digest(mac,'OTP_CODE',ticketId+'\n'+nonce+'\n'+otp);
}
function envelope(mac,body){
 const bytes=Buffer.from(canonicalJson(body),'utf8').toString('base64url');
 const h=hm(mac,'COMMAND_TICKET',bytes).toString('base64url');
 return 'b00106-otp-v1.'+bytes+'.'+h;
}
/**
 * Used ONLY after the real existing JWT middleware + Google getUser
 * and a dedicated reader prove a fresh 13th custodian receipt.
 * No implementation may present the ticket as an Owner approval.
 */
export async function issueB00106V2OwnerCommandOtp({
 user,sessionToken,row,events,env=process.env,secretBase64url,
 deliverOtp,reserveIssuePermit,nowMs,trustRoot,trustOwnerUid
}={}){
 if(typeof deliverOtp!=='function')deny('EXISTING_EMAIL_PORT_REQUIRED');
 if(typeof reserveIssuePermit!=='function')deny('DURABLE_OTP_ISSUE_RATE_LIMIT_PORT_REQUIRED');
 const at=now(nowMs),mac=secret(secretBase64url);
 const owner=actor({user,sessionToken,env,nowMs:at,mac});
 const custody=signedCustodian({row,events,trustRoot,trustOwnerUid},at);
 if(custody.signedCustodianSourceVerified!==true||
    custody.grantsClaim!==false)
  deny('SIGNED_CUSTODIAN_REQUIRED');
 const expires=Math.min(at+MAX_AGE_MS,
  Date.parse(custody.custodianReceiptReceivedAt)+120000,
  Date.parse(custody.custodianSignatureExpiresAt));
 if(expires-at<MIN_LIFETIME_MS)deny('CUSTODIAN_WINDOW_TOO_SHORT');
 // The shared SQL issue-reservation table requires the ticket and nonce
 // digests BEFORE sending OTP; mint their IDs once, then atomically reserve.
 // This is only an issue permit, never Owner consent or a signer grant.
 const ticketId=randomUUID(),nonce=custody.custodianNonce;
 let issueAdmission;
 try{
  issueAdmission=await reserveIssuePermit(Object.freeze({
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
 if(!issueAdmission||issueAdmission.accepted!==true)
  deny('OTP_ISSUE_RATE_LIMIT_NOT_RESERVED');
 const otp=randomInt(0,10**LENGTH).toString().padStart(LENGTH,'0');
 const body={
  kind:'B00106_V2_OWNER_OTP_COMMAND_TICKET',version:1,environment:'CST-DEV',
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
 const ticket=envelope(mac,body);
 // The code goes only to the established email port, never to API callers.
 let delivered=false;
 try{
  const sent=await deliverOtp({
   to:owner.email,
   subject:'OTP persetujuan khusus B001-06 CST-DEV',
   text:'Kode persetujuan khusus B001-06 CST-DEV: '+otp+
        '. Berlaku paling lama 90 detik. Tidak untuk pekerjaan lain.',
  });
  delivered=sent?.ok===true;
 }catch{}
 if(!delivered)deny('EMAIL_DELIVERY_NOT_CONFIRMED');
 return Object.freeze({
  kind:'B00106_V2_OWNER_COMMAND_OTP_CHALLENGE_ISSUED',
  ticket,expiresAt:body.expiresAt,
  action:B00106_V2_OWNER_OTP_ACTION,
  ownerOtpDelivered:true,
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
 env=process.env,secretBase64url,nowMs,trustRoot,trustOwnerUid
}={}){
 const at=now(nowMs),mac=secret(secretBase64url);
 if(typeof ticket!=='string'||ticket.length>4096||
   !/^b00106-otp-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket))
  deny('TICKET_ENCODING_INVALID');
 const parts=ticket.split('.');
 const expected=hm(mac,'COMMAND_TICKET',parts[1]);
 const actual=Buffer.from(parts[2],'base64url');
 if(!equal(expected,actual)||actual.toString('base64url')!==parts[2])
  deny('TICKET_AUTHENTICATION_INVALID');
 const raw=Buffer.from(parts[1],'base64url');
 if(raw.toString('base64url')!==parts[1]||raw.length>2500)
  deny('TICKET_CANONICAL_ENCODING_REQUIRED');
 let body;try{body=JSON.parse(raw.toString('utf8'))}catch{deny('TICKET_JSON_INVALID')}
 if(!exact(body,ticketFields)||canonicalJson(body)!==raw.toString('utf8')||
    body.kind!=='B00106_V2_OWNER_OTP_COMMAND_TICKET'||body.version!==1||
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
    expires-issued>MAX_AGE_MS)
  deny('OTP_TICKET_EXPIRED_OR_FUTURE');
 const owner=actor({user,sessionToken,env,nowMs:at,mac});
 for(const k of ['ownerId','ownerAuthSupabaseId','ownerAuthVerifiedAt',
  'ownerEmailHmac','ownerSessionHmac']){
  if(body[k]!==owner[k])deny('OWNER_SESSION_TICKET_CHANGED');
 }
 const custody=signedCustodian({row,events,trustRoot,trustOwnerUid},at);
 if(body.sourceCommit!==custody.sourceCommit||
    body.custodianReceiptId!==custody.custodianReceiptId||
    body.custodianReceiptSha256!==custody.custodianReceiptSha256||
    body.custodianSigningPayloadSha256!==custody.custodianSigningPayloadSha256||
    body.trustManifestSha256!==custody.trustManifestSha256||
    body.nonce!==custody.custodianNonce||
    expires>Date.parse(custody.custodianReceiptReceivedAt)+120000||
    expires>Date.parse(custody.custodianSignatureExpiresAt))
  deny('CUSTODIAN_RECEIPT_OR_SIGNER_CHANGED');
 return {body,mac};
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
 const {body,mac}=preflightB00106V2OwnerTicket(input);
 const precheck=precheckB00106V2OwnerTicketHashes(body);
 const record=Object.freeze({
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
