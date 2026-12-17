// CST-DEV B001-06: source-only single-Owner OTP contract.
// Ports are NOT authenticated here. Actual JWT, review provenance, RLS role,
// durable atomic receipts and release gates must be independently bound.
// Confirmed Owner consent is default OFF and requires a distinct trusted
// database writer/reader receipt. Even then, this module never grants a claim.
import {createHash,createHmac,randomBytes,randomInt,randomUUID,timingSafeEqual} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {prepareB00106ConfirmedOwnerConsent,inspectB00106ConfirmedConsentReadback}
 from './b00106-owner-confirmed-consent.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {inspectB00106SimplifiedOwnerPolicy,B00106_SIMPLE_OWNER_POLICY} from './b00106-simple-owner-review-policy.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
const fail=x=>{throw Error('B00106_SINGLE_OWNER_OTP_'+x)};
const action='APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1';
const prefix='b00106-one-owner-v1.';
const OWNER_OTP_LIFETIME_MS=5*60*1000;
const sha=x=>createHash('sha256').update(x).digest('hex');
const mac=(k,d,s)=>createHmac('sha256',k).update(d+'\n'+s).digest();
const eq=(a,b)=>a.length===b.length&&timingSafeEqual(a,b);
const strict=x=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===
 ['action','bridgeJobId','environment','expiresAt','issuedAt','kind','nonce','ownerId',
  'ownerSessionSha256','policy','reviewDigestSha256','sourceCommit','ticketId','otpMac'].sort().join('|');
function key(input){
 if(typeof input!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input))fail('HMAC_KEY_REQUIRED');
 const b=Buffer.from(input,'base64url');
 if(b.length!==32||b.toString('base64url')!==input)fail('HMAC_KEY_INVALID');
 return b;
}
function identity({user,sessionToken,review,nowMs,env}){
 const proof=inspectB00106SimplifiedOwnerPolicy({user,review,nowMs,env});
 if(typeof sessionToken!=='string'||sessionToken.length<48||sessionToken.length>8192)
  fail('SERVER_SESSION_REQUIRED');
 return {ownerId:String(user.id),ownerSessionSha256:sha(sessionToken),
  reviewDigestSha256:proof.reviewDigestSha256,sourceCommit:review.sourceCommit};
}
function base({user,sessionToken,review,reviewReceipt,serverReviewSecretBase64url,nowMs,env,secretBase64url}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)fail('SERVER_CLOCK_REQUIRED');
 const provenance=verifyB00106OpenClawReviewReceipt({review,receipt:reviewReceipt,nowMs,
  serverReviewSecretBase64url,
  runtimeGitSha:process.env.NODE_ENV==='test'?env?.__testRuntimeGitSha:undefined});
 const owner=identity({user,sessionToken,review,nowMs,env});
 if(provenance.reviewDigestSha256!==owner.reviewDigestSha256)
  fail('REVIEW_RECEIPT_MISMATCH');
 return {...owner,k:key(secretBase64url)};
}
function serialize(body,k){
 const b=Buffer.from(canonicalJson(body)).toString('base64url');
 return prefix+b+'.'+mac(k,'TICKET',b).toString('base64url');
}
function parse(ticket,k,nowMs){
 if(typeof ticket!=='string'||ticket.length>4096||
  !/^b00106-one-owner-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket))
  fail('TICKET_FORMAT_INVALID');
 const parts=ticket.split('.');
 const tag=Buffer.from(parts[2],'base64url');
 if(tag.length!==32||tag.toString('base64url')!==parts[2]||
    !eq(tag,mac(k,'TICKET',parts[1])))
  fail('TICKET_HMAC_INVALID');
 const b=Buffer.from(parts[1],'base64url'),txt=b.toString('utf8');
 if(b.toString('base64url')!==parts[1])fail('TICKET_NONCANONICAL');
 let body;try{body=JSON.parse(txt)}catch{fail('TICKET_JSON_INVALID')}
 if(!strict(body)||canonicalJson(body)!==txt||
  body.kind!=='B00106_SINGLE_OWNER_OTP_TICKET'||body.action!==action||
  body.environment!=='CST-DEV'||body.bridgeJobId!==B006_RECLAIM_BRIDGE||
  body.policy!==B00106_SIMPLE_OWNER_POLICY||
  typeof body.ownerId!=='string'||!body.ownerId.trim()||body.ownerId.length>128||
  typeof body.ticketId!=='string'||!/^[a-f0-9]{32}$/.test(body.ticketId)||
  !/^[A-Za-z0-9_-]{43}$/.test(body.nonce)||
  Buffer.from(body.nonce,'base64url').length!==32||
  Buffer.from(body.nonce,'base64url').toString('base64url')!==body.nonce||
  !/^[a-f0-9]{64}$/.test(body.otpMac)||
  !/^[a-f0-9]{64}$/.test(body.reviewDigestSha256)||
  !/^[a-f0-9]{64}$/.test(body.ownerSessionSha256)||
  !/^[a-f0-9]{64}$/.test(body.sourceCommit)||
  !Number.isSafeInteger(body.issuedAt)||!Number.isSafeInteger(body.expiresAt)||
  body.issuedAt>nowMs+5000||body.expiresAt<=nowMs||
  body.expiresAt<=body.issuedAt||
  body.expiresAt-body.issuedAt>OWNER_OTP_LIFETIME_MS)
  fail('PURPOSE_OR_EXPIRY_INVALID');
 return body;
}
const rejected=Object.freeze({grantsClaim:false,grantsLease:false,
 grantsExecution:false,grantsAck:false,ownerApprovalRecorded:false,
 independentDbAuthenticated:false,releaseDecision:'NO_GO_AUTHENTICATED_DB_OWNER_EVENT_REQUIRED'});
export async function issueB00106SingleOwnerOtp({
 user,sessionToken,review,reviewReceipt,serverReviewSecretBase64url,
 nowMs,env,secretBase64url,reserveIssueOnce,deliverOtp
}={}){
 if(typeof reserveIssueOnce!=='function'||typeof deliverOtp!=='function')
  fail('DURABLE_ISSUE_AND_DELIVERY_PORTS_REQUIRED');
 const {k,...who}=base({user,sessionToken,review,reviewReceipt,
  serverReviewSecretBase64url,nowMs,env,secretBase64url});
 const nonce=randomBytes(32).toString('base64url');
 const ticketId=randomBytes(16).toString('hex');
 const expiresAt=nowMs+OWNER_OTP_LIFETIME_MS;
 let reserved;try{reserved=await reserveIssueOnce(Object.freeze({
  bridgeJobId:B006_RECLAIM_BRIDGE,ownerId:who.ownerId,
  reviewDigestSha256:who.reviewDigestSha256,ownerSessionSha256:who.ownerSessionSha256,
  ticketId,nonceSha256:sha(nonce),expiresAt}))}catch{fail('ISSUE_RESERVATION_UNAVAILABLE')}
 if(reserved?.accepted!==true||reserved?.rowCount!==1)
  fail('ISSUE_NOT_ATOMICALLY_RESERVED');
 const otp=randomInt(0,100000000).toString().padStart(8,'0');
 const body={kind:'B00106_SINGLE_OWNER_OTP_TICKET',action,
  environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,
  policy:B00106_SIMPLE_OWNER_POLICY,...who,nonce,ticketId,
  issuedAt:nowMs,expiresAt,otpMac:mac(k,'OTP',ticketId+'\n'+nonce+'\n'+otp).toString('hex')};
 let sent;try{sent=await deliverOtp({to:user.email,
  subject:'Persetujuan B001-06 CST-DEV',text:'Kode B001-06: '+otp})}catch{}
 if(sent?.ok!==true)fail('OTP_EMAIL_NOT_DELIVERED');
 return Object.freeze({kind:'B00106_SINGLE_OWNER_OTP_ISSUED',
  ticket:serialize(body,k),expiresAt,issuePortReportedAccepted:true,...rejected});
}
export async function inspectB00106SingleOwnerOtpOnce({
 user,sessionToken,review,reviewReceipt,serverReviewSecretBase64url,
 nowMs,env,secretBase64url,ticket,otp,reserveAttemptOnce,readAttemptOnce,
 appendApprovalEvidenceOnce,recordConfirmedConsentOnce,googleIdentityProof
}={}){
 if(typeof reserveAttemptOnce!=='function')fail('ATOMIC_ATTEMPT_PORT_REQUIRED');
 if(appendApprovalEvidenceOnce!==undefined&&typeof appendApprovalEvidenceOnce!=='function')
  fail('TRUSTED_APPROVAL_EVIDENCE_PORT_REQUIRED');
 if(readAttemptOnce!==undefined&&typeof readAttemptOnce!=='function')
  fail('INDEPENDENT_READBACK_PORT_REQUIRED');
 // The new consent pathway is opt-in AND requires its own trusted DB port.
 // Deny before consuming the one-shot OTP when that port is absent.
 if(env?.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='true'&&
    typeof recordConfirmedConsentOnce!=='function')
  fail('CONFIRMED_CONSENT_PORT_REQUIRED');
 if(recordConfirmedConsentOnce!==undefined&&
    (typeof recordConfirmedConsentOnce!=='function'||
     env?.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='true'))
  fail('CONFIRMED_CONSENT_STAGE_DEFAULT_OFF');
 const {k,...who}=base({user,sessionToken,review,reviewReceipt,
  serverReviewSecretBase64url,nowMs,env,secretBase64url});
 const body=parse(ticket,k,nowMs);
 for(const field of ['ownerId','ownerSessionSha256','reviewDigestSha256','sourceCommit'])
  if(body[field]!==who[field])fail('OWNER_OR_REVIEW_CHANGED');
 // Atomic attempt reservation MUST precede OTP comparison, even for a wrong code.
 // Exact existing ai_task_bridge.v2_owner_nonce_intents column contract.
 // The injected port still MUST be a real authenticated RLS transaction.
 const record=Object.freeze({
  job_id:B006_RECLAIM_BRIDGE,
  nonce_sha256:sha(body.nonce),
  otp_subject_sha256:mac(k,'OTP_SUBJECT',who.ownerId+'\n'+user.email.trim().toLowerCase()).toString('hex'),
  explicit_consent_sha256:sha(canonicalJson({action,policy:B00106_SIMPLE_OWNER_POLICY,
   jobId:B006_RECLAIM_BRIDGE,ownerId:who.ownerId,
   reviewDigestSha256:who.reviewDigestSha256,sourceCommit:who.sourceCommit,
   nonceSha256:sha(body.nonce)})),
  ticket_jti_sha256:sha(body.ticketId)
 });
 let reserved;try{reserved=await reserveAttemptOnce(record)}
 catch{fail('ATTEMPT_RESERVATION_UNAVAILABLE')}
 if(reserved?.accepted!==true||reserved?.rowCount!==1)
  fail('REPLAY_OR_ATOMIC_ATTEMPT_DENIED');
 const valid=typeof otp==='string'&&/^[0-9]{8}$/.test(otp)&&
  eq(mac(k,'OTP',body.ticketId+'\n'+body.nonce+'\n'+otp),Buffer.from(body.otpMac,'hex'));
 if(!valid)fail('OTP_WRONG_ATTEMPT_BURNED');
 // Only a CORRECT code may request independent readback. The attempt has
 // already been burned by the restricted issuer, even for a wrong code.
 // The callback is server-only and must use a distinct authenticated reader.
 let readbackMatched=false;
 if(readAttemptOnce!==undefined){
  let checked;
  try{checked=await readAttemptOnce(record)}
  catch{fail('INDEPENDENT_ATTEMPT_READBACK_UNAVAILABLE')}
  if(!checked||checked.kind!=='B00106_OTP_ATTEMPT_INDEPENDENT_READBACK_SOURCE_ONLY'||
    checked.exactPersistedAttemptMatched!==true||
    checked.authenticatedReaderReportedByClient!==true||
    checked.otpCodeVerifiedByThisModule!==false||
    checked.ownerApprovalRecorded!==false||checked.grantsClaim!==false||
    checked.grantsAck!==false||
    checked.releaseDecision!=='NO_GO_OTP_VALUE_AND_OWNER_APPROVAL_NOT_BOUND')
   fail('INDEPENDENT_ATTEMPT_READBACK_NOT_VERIFIED');
  readbackMatched=true;
 }
 // This is a source-only audit candidate, not an execution grant. It runs
 // exclusively after a valid OTP and independently authenticated attempt.
 let approvalEvidenceStored=false;
 let independentlyAuditedEvidence=null;
 if(appendApprovalEvidenceOnce!==undefined){
  if(!readbackMatched)fail('APPROVAL_EVIDENCE_REQUIRES_INDEPENDENT_ATTEMPT_READBACK');
  const evidence=Object.freeze({
   job_id:B006_RECLAIM_BRIDGE,event_id:randomUUID(),
   owner_id_sha256:sha(who.ownerId),
   owner_session_sha256:who.ownerSessionSha256,
   review_sha256:who.reviewDigestSha256,source_sha256:who.sourceCommit,
   command_sha256:record.explicit_consent_sha256,
   otp_attempt_sha256:sha(canonicalJson(record))
  });
  let written;
  try{written=await appendApprovalEvidenceOnce(evidence)}
  catch{fail('APPROVAL_EVIDENCE_WRITE_OR_READBACK_UNAVAILABLE')}
  if(!written||written.kind!=='B00106_APPROVAL_AUDIT_INDEPENDENTLY_READBACK'||
   written.inserted!==true||written.exactEventStored!==true||
   written.ownerApprovalRecorded!==false||written.grantsClaim!==false||
   written.grantsAck!==false||written.releaseDecision!=='NO_GO')
   fail('APPROVAL_EVIDENCE_NOT_INDEPENDENTLY_VERIFIED');
  approvalEvidenceStored=true;
  independentlyAuditedEvidence=evidence;
 }
 let confirmedConsent=null;
 if(recordConfirmedConsentOnce!==undefined){
  if(!approvalEvidenceStored||!independentlyAuditedEvidence)
   fail('CONFIRMED_CONSENT_REQUIRES_INDEPENDENT_AUDIT');
  const candidate=prepareB00106ConfirmedOwnerConsent({
   user,sessionToken,googleIdentityProof,
   auditEvidence:independentlyAuditedEvidence,nowMs,env
  });
  let receipt;
  try{receipt=await recordConfirmedConsentOnce(candidate)}
  catch{fail('CONFIRMED_CONSENT_DB_WRITE_OR_READBACK_UNAVAILABLE')}
  try{confirmedConsent=inspectB00106ConfirmedConsentReadback({consent:candidate,receipt})}
  catch{fail('CONFIRMED_CONSENT_DB_PROOF_NOT_VERIFIED')}
 }
 return Object.freeze({kind:'B00106_SINGLE_OWNER_OTP_SOURCE_PRECHECK',
  commandSha256:sha(canonicalJson(record)),otpPortReportedConsumed:true,
  otpIndependentlyDbVerified:readbackMatched,
  approvalEvidenceStored,...rejected,
  consentEvidenceStored:confirmedConsent!==null,
  ownerApprovalRecorded:confirmedConsent!==null,
  releaseDecision:confirmedConsent===null?rejected.releaseDecision:
   'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'});
}
