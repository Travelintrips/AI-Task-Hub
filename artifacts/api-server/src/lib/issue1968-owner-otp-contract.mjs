// Issue #1968 — source-only, purpose-separated email OTP core for CST-DEV.
// Reuses the OTP pattern; MUST NOT consume B001-06 or Issue #1947 tickets,
// roles, review receipts or database records. No HTTP, SMTP, DB or release
// authority is bound here. The independent approval/release channel stays OFF.
import {createHash, createHmac, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';

export const ISSUE1968_OWNER_OTP_SCOPE = Object.freeze({
  kind:'CST_DEV_ISSUE1968_OWNER_OTP_TICKET_V1',
  issue:1968,
  environment:'CST-DEV',
  action:'APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE',
  baselineSha:'bd179706aa2ee578f01d630145249db7e4c28549',
  candidateSha:'823a17fcaa0edd047991dc327bfd39713ca8a649',
  archiveSha256:'9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5',
  rollbackPlanSha256:'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2',
  origin:'https://dev-ai-task.cstlogistic.co.id',
  host:'dev-ai-task.cstlogistic.co.id',
});
const PREFIX='issue1968-owner-otp-v1.';
const TTL_MS=90000, MAX_SESSION_AGE_MS=600000;
const HEX64=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const keys=['action','archiveSha256','baselineSha','candidateSha','environment',
  'expiresAt','host','issue','issuedAt','kind','nonce','otpMac','origin',
  'ownerAuthSessionId','ownerEmailSha256','ownerGoogleUid','ownerInternalUserId',
  'ownerSessionSha256','reviewReceiptSha256','rollbackPlanSha256','ticketId'];
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const hmac=(key,purpose,payload)=>createHmac('sha256',key)
  .update('ISSUE1968_OWNER_OTP_V1\0'+purpose+'\0'+payload,'utf8').digest();
const canonical=v=>JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])));
const deny=code=>{throw Error('ISSUE1968_OWNER_OTP_'+code)};
function secret(raw){
  if(typeof raw!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(raw))deny('KEY_MISSING');
  const decoded=Buffer.from(raw,'base64url');
  if(decoded.length!==32||decoded.toString('base64url')!==raw)deny('KEY_INVALID');
  return decoded;
}
function cleanOwner({owner,sessionToken,csrfVerified,env,nowMs,review}){
  if(!Number.isSafeInteger(nowMs)||nowMs<=0)deny('INVALID_CLOCK');
  if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
     env?.CST_DEV_ISSUE1968_OWNER_OTP_ENABLED!=='true')
    deny('DEFAULT_OFF');
  if(csrfVerified!==true)deny('CSRF_NOT_VERIFIED');
  if(owner?.role!=='super_admin'||owner.authSource!=='supabase_google_identity'||
     owner.providerVerifiedByServer!==true)deny('VERIFIED_GOOGLE_OWNER_REQUIRED');
  const uid=typeof owner.authSupabaseId==='string'?owner.authSupabaseId.toLowerCase():'';
  if(!uid||!UUID.test(uid)||typeof owner.authVerifiedAt!=='number'||
     !Number.isSafeInteger(owner.authVerifiedAt)||nowMs-owner.authVerifiedAt>MAX_SESSION_AGE_MS||
     owner.authVerifiedAt>nowMs+30000)deny('FRESH_OWNER_SESSION_REQUIRED');
  const allow=env.CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS;
  if(typeof allow!=='string'||allow.length>512)deny('OWNER_ALLOWLIST_MISSING');
  const ids=allow.split(',').map(x=>x.trim().toLowerCase());
  if(ids.length<1||ids.length>4||ids.some(x=>!UUID.test(x))||
     new Set(ids).size!==ids.length||!ids.includes(uid))deny('OWNER_UID_NOT_ALLOWED');
  const authSessionId=typeof owner.authSessionId==='string'?owner.authSessionId.toLowerCase():'';
  if(!UUID.test(authSessionId))deny('VERIFIED_SUPABASE_SESSION_ID_REQUIRED');
  const internalUserId=owner.internalUserId;
  if(!Number.isSafeInteger(internalUserId)||internalUserId<1)
    deny('VERIFIED_INTERNAL_OWNER_ID_REQUIRED');
  const email=owner.email;
  if(typeof email!=='string'||email.length>254||
     email!==email.trim().toLowerCase()||
     !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||owner.emailVerifiedByServer!==true)
    deny('SERVER_VERIFIED_EMAIL_REQUIRED');
  if(typeof sessionToken!=='string'||sessionToken.length<48||sessionToken.length>8192)
    deny('SIGNED_SESSION_REQUIRED');
  // Review and rollback digest values MUST be returned by independently
  // authenticated server-side evidence readers, not by request JSON.
  const expectedSignerSourceSha=env.CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA;
  if(typeof expectedSignerSourceSha!=='string'||! /^[a-f0-9]{40}$/.test(expectedSignerSourceSha)||
     review?.reviewedSignerSourceSha!==expectedSignerSourceSha)
    deny('SIGNED_REVIEW_SOURCE_SHA_REQUIRED');
  if(review?.authenticatedIndependentReader!==true||
     review?.reviewerDistinctFromExecutor!==true||
     review?.verifiedReviewSignature!==true||
     review?.reviewedBaselineSha!==ISSUE1968_OWNER_OTP_SCOPE.baselineSha||
     review?.reviewedCandidateSha!==ISSUE1968_OWNER_OTP_SCOPE.candidateSha||
     review?.reviewedArchiveSha256!==ISSUE1968_OWNER_OTP_SCOPE.archiveSha256||
     !HEX64.test(review.reviewReceiptSha256||'')||
     review.rollbackPlanSha256!==ISSUE1968_OWNER_OTP_SCOPE.rollbackPlanSha256||
     !HEX64.test(review.rollbackPlanSha256||''))
    deny('SIGNED_REVIEW_AND_ROLLBACK_REQUIRED');
  return {uid,email,sessionSha256:hash(sessionToken),authSessionId,
    internalUserId,emailSha256:hash(email),
    reviewReceiptSha256:review.reviewReceiptSha256,
    rollbackPlanSha256:review.rollbackPlanSha256};
}
function parseTicket(ticket,key,nowMs){
  if(typeof ticket!=='string'||ticket.length>4096||
     !/^issue1968-owner-otp-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket))
    deny('TICKET_FORMAT');
  const encoded=ticket.slice(PREFIX.length).split('.');
  if(encoded.length!==2)deny('TICKET_PART_COUNT');
  const tag=Buffer.from(encoded[1],'base64url');
  if(tag.length!==32||tag.toString('base64url')!==encoded[1]||
     !timingSafeEqual(tag,hmac(key,'TICKET',encoded[0])))deny('TICKET_MAC');
  const blob=Buffer.from(encoded[0],'base64url');
  if(blob.toString('base64url')!==encoded[0])deny('NONCANONICAL_TICKET');
  let obj;try{obj=JSON.parse(blob.toString('utf8'))}catch{deny('TICKET_JSON')}
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||
     Object.keys(obj).sort().join('|')!==keys.slice().sort().join('|')||
     canonical(obj)!==blob.toString('utf8')||obj.kind!==ISSUE1968_OWNER_OTP_SCOPE.kind||
     obj.action!==ISSUE1968_OWNER_OTP_SCOPE.action||obj.issue!==1968||
     obj.environment!=='CST-DEV'||obj.origin!==ISSUE1968_OWNER_OTP_SCOPE.origin||
     obj.host!==ISSUE1968_OWNER_OTP_SCOPE.host||
     obj.baselineSha!==ISSUE1968_OWNER_OTP_SCOPE.baselineSha||
     obj.candidateSha!==ISSUE1968_OWNER_OTP_SCOPE.candidateSha||
     obj.archiveSha256!==ISSUE1968_OWNER_OTP_SCOPE.archiveSha256||
     !UUID.test(obj.ownerGoogleUid)||!UUID.test(obj.ownerAuthSessionId)||
     !Number.isSafeInteger(obj.ownerInternalUserId)||obj.ownerInternalUserId<1||
     !HEX64.test(obj.ownerEmailSha256||'')||!HEX64.test(obj.ownerSessionSha256)||
     !HEX64.test(obj.reviewReceiptSha256)||obj.rollbackPlanSha256!==ISSUE1968_OWNER_OTP_SCOPE.rollbackPlanSha256||
     !HEX64.test(obj.rollbackPlanSha256)||
     !HEX64.test(obj.otpMac)||
     typeof obj.ticketId!=='string'||!/^[a-f0-9]{32}$/.test(obj.ticketId)||
     typeof obj.nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(obj.nonce)||
     Buffer.from(obj.nonce,'base64url').length!==32||
     !Number.isSafeInteger(obj.issuedAt)||!Number.isSafeInteger(obj.expiresAt)||
     obj.issuedAt>nowMs+30000||obj.expiresAt<=nowMs||
     obj.expiresAt-obj.issuedAt!==TTL_MS)
    deny('TICKET_PURPOSE_OR_EXPIRY');
  return obj;
}
function noRelease(extra={}){
  return Object.freeze({...extra,ownerApprovalRecorded:false,
    releaseAuthorized:false,workerDispatchAuthorized:false,
    releaseDecision:'NO_GO'});
}
export async function issueIssue1968OwnerOtp({
  owner,sessionToken,csrfVerified,env,review,nowMs,secretBase64url,
  reserveIssueOnce,deliverOtp
}={}){
  if(typeof reserveIssueOnce!=='function'||typeof deliverOtp!=='function')
    deny('PERSISTENT_ISSUER_AND_MAIL_REQUIRED');
  const identity=cleanOwner({owner,sessionToken,csrfVerified,env,review,nowMs});
  const key=secret(secretBase64url);
  const ticketId=randomBytes(16).toString('hex');
  const nonce=randomBytes(32).toString('base64url');
  const expiresAt=nowMs+TTL_MS;
  const otp=randomInt(100000000).toString().padStart(8,'0');
  const envelope={...ISSUE1968_OWNER_OTP_SCOPE,issuedAt:nowMs,expiresAt,
    ownerGoogleUid:identity.uid,ownerAuthSessionId:identity.authSessionId,
    ownerInternalUserId:identity.internalUserId,ownerEmailSha256:identity.emailSha256,
    ownerSessionSha256:identity.sessionSha256,
    reviewReceiptSha256:identity.reviewReceiptSha256,
    rollbackPlanSha256:identity.rollbackPlanSha256,
    nonce,ticketId,otpMac:hmac(key,'OTP',ticketId+'\0'+nonce+'\0'+otp).toString('hex')};
  const reserved=await reserveIssueOnce(Object.freeze({
    kind:'ISSUE1968_ATOMIC_ISSUE_RESERVATION_V1',ticketId,
    nonceSha256:hash(nonce),ownerGoogleUid:identity.uid,
    ownerAuthSessionId:identity.authSessionId,
    ownerInternalUserId:identity.internalUserId,ownerEmailSha256:identity.emailSha256,
    ownerSessionSha256:identity.sessionSha256,
    baselineSha:envelope.baselineSha,candidateSha:envelope.candidateSha,
    archiveSha256:envelope.archiveSha256,
    reviewReceiptSha256:envelope.reviewReceiptSha256,
    rollbackPlanSha256:envelope.rollbackPlanSha256,expiresAt
  }));
  if(reserved?.accepted!==true||reserved?.rowCount!==1||
     reserved?.persistedInScopedDevDatabase!==true)
    deny('DURABLE_ISSUE_NOT_VERIFIED');
  let delivered;try{
    delivered=await deliverOtp({to:identity.email,
      subject:'Persetujuan rilis OpenAI Default-OFF CST-DEV #1968',
      text:'Kode persetujuan DEV #1968: '+otp});
  }catch{}
  if(delivered?.ok!==true)deny('EMAIL_DELIVERY_FAILED');
  const encoded=Buffer.from(canonical(envelope),'utf8').toString('base64url');
  return noRelease({kind:'ISSUE1968_OWNER_OTP_ISSUED_SOURCE_ONLY',
    ticket:PREFIX+encoded+'.'+hmac(key,'TICKET',encoded).toString('base64url'),
    expiresAt,otpValueNeverReturned:true});
}
export async function inspectIssue1968OwnerOtpOnce({
  owner,sessionToken,csrfVerified,env,review,nowMs,secretBase64url,
  ticket,otp,reserveAttemptOnce,readAttemptOnce
}={}){
  if(typeof reserveAttemptOnce!=='function'||typeof readAttemptOnce!=='function')
    deny('DURABLE_ATTEMPT_AND_INDEPENDENT_READER_REQUIRED');
  const identity=cleanOwner({owner,sessionToken,csrfVerified,env,review,nowMs});
  const key=secret(secretBase64url);
  const body=parseTicket(ticket,key,nowMs);
  if(body.ownerGoogleUid!==identity.uid||
     body.ownerAuthSessionId!==identity.authSessionId||
     body.ownerInternalUserId!==identity.internalUserId||
     body.ownerEmailSha256!==identity.emailSha256||
     body.ownerSessionSha256!==identity.sessionSha256||
     body.reviewReceiptSha256!==identity.reviewReceiptSha256||
     body.rollbackPlanSha256!==identity.rollbackPlanSha256)
    deny('OWNER_SESSION_OR_REVIEW_CHANGED');
  // Every valid ticket attempt, INCLUDING WRONG OTP, must be burned durably
  // in the scoped DEV database before the code is compared. No in-memory substitute.
  const attempt=Object.freeze({
    kind:'ISSUE1968_ONE_SHOT_ATTEMPT_V1',
    ticketId:body.ticketId,nonceSha256:hash(body.nonce),
    ownerGoogleUid:identity.uid,ownerAuthSessionId:identity.authSessionId,
    ownerInternalUserId:identity.internalUserId,ownerEmailSha256:identity.emailSha256,
    ownerSessionSha256:identity.sessionSha256,
    reviewReceiptSha256:identity.reviewReceiptSha256,
    rollbackPlanSha256:identity.rollbackPlanSha256,
    baselineSha:ISSUE1968_OWNER_OTP_SCOPE.baselineSha,
    candidateSha:ISSUE1968_OWNER_OTP_SCOPE.candidateSha,
    archiveSha256:ISSUE1968_OWNER_OTP_SCOPE.archiveSha256
  });
  const used=await reserveAttemptOnce(attempt);
  if(used?.accepted!==true||used?.rowCount!==1||
     used?.persistedInScopedDevDatabase!==true)deny('REPLAY_OR_ATOMIC_BURN_DENIED');
  if(typeof otp!=='string'||!/^[0-9]{8}$/.test(otp)||
     !timingSafeEqual(
       hmac(key,'OTP',body.ticketId+'\0'+body.nonce+'\0'+otp),
       Buffer.from(body.otpMac,'hex')))deny('OTP_WRONG_ATTEMPT_BURNED');
  const checked=await readAttemptOnce(attempt);
  if(checked?.kind!=='ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V1'||
     checked?.matched!==true||checked?.verifiedDistinctReader!==true||
     checked?.persistedNonceSha256!==attempt.nonceSha256||
     checked?.otpAttemptSha256!==hash(canonical(attempt)))
    deny('INDEPENDENT_ATTEMPT_READBACK_FAILED');
  // This source-only verifier does NOT append an Owner decision, issue an
  // independently signed receipt, or grant a release. A separate audited
  // decision writer and readback are required before Owner approval exists.
  // Only after successful one-shot burn, OTP comparison AND readback may
  // a distinct decision writer receive these non-secret immutable digests.
  // Neither digest is a bearer credential or an Owner approval on its own.
  return noRelease({kind:'ISSUE1968_OTP_VALUE_VERIFIED_SOURCE_ONLY',
    otpCodeVerified:true,independentAttemptReadback:true,
    otpAttemptSha256:hash(canonical(attempt)),
    otpTicketIdSha256:hash(body.ticketId),
    verifiedOwnerSubjectSha256:hash(identity.uid),
    nextGate:'APPEND_SIGNED_OWNER_DECISION_ONCE_AND_INDEPENDENT_READBACK'});
}
