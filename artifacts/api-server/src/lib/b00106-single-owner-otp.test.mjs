import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHmac,createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {issueB00106DurableOwnerReviewReceipt}
 from './b00106-durable-review-receipt.mjs';
process.env.NODE_ENV='test';
import {issueB00106SingleOwnerOtp as issue,
 inspectB00106SingleOwnerOtpOnce as confirm} from './b00106-single-owner-otp.mjs';
const now=1800000000000;
const secretBase64url=randomBytes(32).toString('base64url');
const env={NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'synthetic-secret-for-B00106-test-at-least-32-bytes'};
const user={id:'cst-owner',role:'super_admin',email:'owner@example.invalid',companyId:'default',
 authSource:'supabase_google_identity',authSupabaseId:'12345678-1234-4234-8234-123456789abc',
 authVerifiedAt:now-1000};
const review={reviewer:'cst-engineering-reviewer',reviewRunId:'reviewRun_123456',
 sourceCommit:'a'.repeat(64),scope:'SOURCE_ONLY',verdict:'PASS_SCOPED_SOURCE_ONLY'};
const serverReviewSecretBase64url=randomBytes(32).toString('base64url');
const makeReceipt=(r=review,expiresAtMs=now+120000)=>{
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:r.reviewRunId,sourceCommit:r.sourceCommit,
  reviewSha256:createHash('sha256').update(JSON.stringify(r)).digest('hex'),
  issuedAtMs:now-1000,expiresAtMs};
 return {...claims,macBase64url:createHmac('sha256',Buffer.from(serverReviewSecretBase64url,'base64url'))
   .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
   .digest('base64url')};
};
const auth=()=>({user:{...user},sessionToken:'s'.repeat(64),review:{...review},
 reviewReceipt:makeReceipt(),serverReviewSecretBase64url,nowMs:now,env,secretBase64url});
const reserve=()=>({accepted:true,rowCount:1});
async function issued(){
 let code;
 const result=await issue({...auth(),reserveIssueOnce:reserve,
  deliverOtp:({text})=>{code=text.match(/[0-9]{8}/)?.[0];return {ok:true}}});
 return {result,code};
}
test('purpose-bound one-owner OTP issue and one-shot check remain NO_GO',async()=>{
 const {result,code}=await issued();
 assert.match(result.ticket,/^b00106-one-owner-v1\./);
 assert.equal(result.grantsClaim,false);
 assert.equal(result.ownerApprovalRecorded,false);
 let consumed=0;
 const proof=await confirm({...auth(),ticket:result.ticket,otp:code,
  reserveAttemptOnce:()=>{consumed++;return reserve()}});
 assert.equal(consumed,1);
 assert.equal(proof.otpPortReportedConsumed,true);
 assert.equal(proof.otpIndependentlyDbVerified,false);
 assert.equal(proof.grantsClaim,false);
});
test('five-minute Owner OTP uses one durable SHA-bound review days after the original 90s receipt',async()=>{
 const gitSha='b'.repeat(40);
 const durable=issueB00106DurableOwnerReviewReceipt({
  review,originReceipt:makeReceipt(review,now+89000),sourceGitSha:gitSha,
  nonceSha256:'c'.repeat(64),nowMs:now+1000,
  serverReviewSecretBase64url
 });
 const later=now+2*86400000;
 const owner={...user,authVerifiedAt:later-1000};
 const envDurable={...env,__testRuntimeGitSha:gitSha};
 const props={...auth(),reviewReceipt:durable,user:owner,
  env:envDurable,nowMs:later};
 let code;
 const issued=await issue({...props,reserveIssueOnce:reserve,
  deliverOtp:({text})=>{code=text.match(/[0-9]{8}/)?.[0];return {ok:true}}});
 assert.equal(issued.expiresAt-later,5*60*1000);
 const valid=await confirm({...props,nowMs:later+240000,
  ticket:issued.ticket,otp:code,reserveAttemptOnce:reserve});
 assert.equal(valid.otpPortReportedConsumed,true);
 assert.equal(valid.ownerApprovalRecorded,false);
 await assert.rejects(confirm({...props,nowMs:later+300001,
  ticket:issued.ticket,otp:code,
  reserveAttemptOnce:()=>{throw Error('OTP_ALREADY_EXPIRED')}}),
  /PURPOSE_OR_EXPIRY_INVALID/);
});
test('wrong OTP consumes exactly one attempt before denial; second request rejected',async()=>{
 const {result,code}=await issued();const seen=new Set();
 const reserveAttemptOnce=r=>{if(seen.has(r.ticket_jti_sha256))return {accepted:false,rowCount:0};
 seen.add(r.ticket_jti_sha256);return reserve()};
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:'00000000'===code?'99999999':'00000000',reserveAttemptOnce}),/OTP_WRONG_ATTEMPT_BURNED/);
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:code,reserveAttemptOnce}),/REPLAY_OR_ATOMIC_ATTEMPT_DENIED/);
 assert.equal(seen.size,1);
});
test('wrong Owner session or review cannot consume attempt',async()=>{
 const {result,code}=await issued();let used=false;
 const wrong={...auth(),sessionToken:'x'.repeat(64),ticket:result.ticket,otp:code,reserveAttemptOnce:()=>{used=true;return reserve()}};
 await assert.rejects(confirm(wrong),/OWNER_OR_REVIEW_CHANGED/);
 const a={...auth(),review:{...review,sourceCommit:'b'.repeat(64)},ticket:result.ticket,otp:code,reserveAttemptOnce:()=>{used=true;return reserve()}};
 // Even a fresh valid review receipt for a different commit cannot validate
 // an OTP ticket cryptographically bound to the original commit.
 a.reviewReceipt=makeReceipt(a.review);
 await assert.rejects(confirm(a),/OWNER_OR_REVIEW_CHANGED/);
 assert.equal(used,false);
});
test('invalid review and unavailable durable issue port fail before email',async()=>{
 let delivered=false;
 await assert.rejects(issue({...auth(),reserveIssueOnce:()=>({accepted:false,rowCount:0}),
 deliverOtp:()=>{delivered=true;return {ok:true}}}),/ISSUE_NOT_ATOMICALLY_RESERVED/);
 const a=auth();a.review={...review,verdict:'APPROVED'};
 await assert.rejects(issue({...a,reserveIssueOnce:reserve,
 deliverOtp:()=>{delivered=true;return {ok:true}}}),/B00106_OPENCLAW_REVIEW_RECEIPT_REVIEW_SCOPE_OR_SOURCE_INVALID/);
 assert.equal(delivered,false);
});
test('wrong time and purpose refuse tickets before attempt',async()=>{
 const {result,code}=await issued();
 let called=false;
 await assert.rejects(confirm({...auth(),reviewReceipt:makeReceipt(review,now+590000),
  nowMs:now+300001,ticket:result.ticket,otp:code,
 reserveAttemptOnce:()=>{called=true}}),/PURPOSE_OR_EXPIRY_INVALID/);
 const altered=result.ticket.replace('b00106-one-owner-v1.','b00106-otp-v1.');
 await assert.rejects(confirm({...auth(),ticket:altered,otp:code,
 reserveAttemptOnce:()=>{called=true}}),/TICKET_FORMAT_INVALID/);
 assert.equal(called,false);
});

test('concurrent confirmations get only one accepted atomic attempt',async()=>{
 const {result,code}=await issued();
 let seen=false;
 const reserveAttemptOnce=async()=>{await Promise.resolve();
  if(seen)return {accepted:false,rowCount:0};
  seen=true;return reserve()};
 const requests=[0,1].map(()=>confirm({...auth(),ticket:result.ticket,otp:code,reserveAttemptOnce}));
 const done=await Promise.allSettled(requests);
 assert.equal(done.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(done.filter(r=>r.status==='rejected').length,1);
 assert.match(String(done.find(r=>r.status==='rejected').reason),/REPLAY_OR_ATOMIC_ATTEMPT_DENIED/);
});
test('a successful OTP source precheck never turns a callback into DB proof',async()=>{
 const {result,code}=await issued();
 const out=await confirm({...auth(),ticket:result.ticket,otp:code,reserveAttemptOnce:reserve});
 assert.equal(out.otpIndependentlyDbVerified,false);
 assert.equal(out.ownerApprovalRecorded,false);
 assert.equal(out.grantsLease,false);
 assert.equal(out.grantsExecution,false);
 assert.equal(out.grantsAck,false);
});

test('attempt reservation matches exactly existing restricted PostgreSQL columns',async()=>{
 const {result,code}=await issued();let record;
 await confirm({...auth(),ticket:result.ticket,otp:code,
  reserveAttemptOnce:r=>{record=r;return reserve()}});
 assert.deepEqual(Object.keys(record).sort(),[
  'job_id','nonce_sha256','otp_subject_sha256',
  'explicit_consent_sha256','ticket_jti_sha256'].sort());
 assert.match(record.job_id,/^[0-9a-f-]{36}$/);
 for(const k of Object.keys(record).filter(x=>x!=='job_id'))
  assert.match(record[k],/^[a-f0-9]{64}$/);
 assert.equal(JSON.stringify(record).includes('owner@example.invalid'),false);
});

test('plain OpenClaw review without server MAC cannot issue OTP or reserve',async()=>{
 let emailed=false,reserved=false;
 const input=auth();delete input.reviewReceipt;
 await assert.rejects(issue({...input,reserveIssueOnce:()=>{reserved=true;return reserve()},
  deliverOtp:()=>{emailed=true;return {ok:true}}}),/RECEIPT_UNBOUND_OR_EXPIRED/);
 assert.equal(emailed,false);assert.equal(reserved,false);
});
test('forged receipt and expired review cannot consume a one-shot attempt',async()=>{
 const {result,code}=await issued();let reserved=false;
 const forged=auth();forged.reviewReceipt.macBase64url='A'.repeat(43);
 await assert.rejects(confirm({...forged,ticket:result.ticket,otp:code,
   reserveAttemptOnce:()=>{reserved=true;return reserve()}}),/RECEIPT_MAC_INVALID/);
 const stale=auth();stale.reviewReceipt.expiresAtMs=now;
 await assert.rejects(confirm({...stale,ticket:result.ticket,otp:code,
   reserveAttemptOnce:()=>{reserved=true;return reserve()}}),/RECEIPT_UNBOUND_OR_EXPIRED/);
 assert.equal(reserved,false);
});

const readProof=()=>({
 kind:'B00106_OTP_ATTEMPT_INDEPENDENT_READBACK_SOURCE_ONLY',
 exactPersistedAttemptMatched:true,authenticatedReaderReportedByClient:true,
 otpCodeVerifiedByThisModule:false,realOwnerAuthenticatedByThisModule:false,
 ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
 releaseDecision:'NO_GO_OTP_VALUE_AND_OWNER_APPROVAL_NOT_BOUND'
});
test('correct OTP calls independent attempt readback exactly once and never approves',async()=>{
 const {result,code}=await issued();let burned=0,read=0,record,observed;
 const confirmed=await confirm({...auth(),ticket:result.ticket,otp:code,
  reserveAttemptOnce:async r=>{burned++;record=r;return reserve()},
  readAttemptOnce:async r=>{read++;observed=r;return readProof()}});
 assert.equal(burned,1);assert.equal(read,1);
 assert.deepEqual(observed,record);
 assert.equal(confirmed.otpIndependentlyDbVerified,true);
 assert.equal(confirmed.ownerApprovalRecorded,false);
 assert.equal(confirmed.grantsClaim,false);
 assert.match(confirmed.releaseDecision,/^NO_GO_/);
});
test('wrong OTP burns attempt and NEVER touches independent reader',async()=>{
 const {result,code}=await issued();
 const wrong=code==='00000000'?'99999999':'00000000';
 let burned=0,read=0;
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:wrong,
  reserveAttemptOnce:()=>{burned++;return reserve()},
  readAttemptOnce:async()=>{read++;return readProof()}}),/OTP_WRONG_ATTEMPT_BURNED/);
 assert.equal(burned,1);assert.equal(read,0);
});
test('readback failure or forged proof rejects after burning, not an approval',async()=>{
 const {result,code}=await issued();let burned=0;
 for(const readAttemptOnce of [
  async()=>{throw Error('db-unavailable')},
  async()=>({...readProof(),authenticatedReaderReportedByClient:false}),
  async()=>({...readProof(),ownerApprovalRecorded:true}),
  async()=>({...readProof(),exactPersistedAttemptMatched:false})
 ]){
  await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:code,
   reserveAttemptOnce:()=>{burned++;return reserve()},readAttemptOnce}),
   /INDEPENDENT_ATTEMPT_READBACK_(UNAVAILABLE|NOT_VERIFIED)/);
 }
 assert.equal(burned,4);
});

const approvalProof=()=>({kind:'B00106_APPROVAL_AUDIT_INDEPENDENTLY_READBACK',
 inserted:true,exactEventStored:true,ownerApprovalRecorded:false,
 grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'});
test('correct OTP plus independent attempt readback writes ONE source-only digest evidence',async()=>{
 const {result,code}=await issued();let writes=0,evidence;
 const out=await confirm({...auth(),ticket:result.ticket,otp:code,
  reserveAttemptOnce:reserve,readAttemptOnce:async()=>readProof(),
  appendApprovalEvidenceOnce:async e=>{writes++;evidence=e;return approvalProof()}});
 assert.equal(writes,1);assert.equal(out.approvalEvidenceStored,true);
 assert.equal(out.otpIndependentlyDbVerified,true);
 assert.equal(out.ownerApprovalRecorded,false);assert.equal(out.grantsClaim,false);
 assert.equal(evidence.job_id,B006_RECLAIM_BRIDGE);
 assert.match(evidence.event_id,/^[a-f0-9-]{36}$/);
 for(const key of ['owner_id_sha256','owner_session_sha256','review_sha256',
  'source_sha256','command_sha256','otp_attempt_sha256'])
  assert.match(evidence[key],/^[a-f0-9]{64}$/);
 assert.equal(JSON.stringify(evidence).includes('owner@example.invalid'),false);
 assert.equal(Object.keys(evidence).length,8);
});
test('wrong OTP, missing authenticated attempt readback and forged receipt cannot append',async()=>{
 const {result,code}=await issued();let called=0;
 const write=async()=>{called++;return approvalProof()};
 const wrong=code==='00000000'?'99999999':'00000000';
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:wrong,
  reserveAttemptOnce:reserve,readAttemptOnce:async()=>readProof(),
  appendApprovalEvidenceOnce:write}),/OTP_WRONG_ATTEMPT_BURNED/);
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:code,
  reserveAttemptOnce:reserve,appendApprovalEvidenceOnce:write}),
  /APPROVAL_EVIDENCE_REQUIRES_INDEPENDENT_ATTEMPT_READBACK/);
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:code,
  reserveAttemptOnce:reserve,readAttemptOnce:async()=>({...readProof(),grantsClaim:true}),
  appendApprovalEvidenceOnce:write}),/INDEPENDENT_ATTEMPT_READBACK_NOT_VERIFIED/);
 assert.equal(called,0);
});
test('duplicate or forged persisted approval event never counts as recorded',async()=>{
 const {result,code}=await issued();
 for(const bad of [
  {...approvalProof(),inserted:false},
  {...approvalProof(),exactEventStored:false},
  {...approvalProof(),ownerApprovalRecorded:true},
  {...approvalProof(),grantsClaim:true},
  {...approvalProof(),releaseDecision:'GO'},
  null
 ]){
  await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:code,
   reserveAttemptOnce:reserve,readAttemptOnce:async()=>readProof(),
   appendApprovalEvidenceOnce:async()=>bad}),
   /APPROVAL_EVIDENCE_NOT_INDEPENDENTLY_VERIFIED/);
 }
});

test('confirmed consent stage demands a trusted port before OTP is consumed',async()=>{
 const {result,code}=await issued();let burned=0;
 const stageEnv={...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 await assert.rejects(confirm({...auth(),env:stageEnv,ticket:result.ticket,otp:code,
  reserveAttemptOnce:()=>{burned++;return reserve()}}),/CONFIRMED_CONSENT_PORT_REQUIRED/);
 await assert.rejects(confirm({...auth(),ticket:result.ticket,otp:code,
  recordConfirmedConsentOnce:()=>({}),reserveAttemptOnce:()=>{burned++;return reserve()}}),
  /CONFIRMED_CONSENT_STAGE_DEFAULT_OFF/);
 assert.equal(burned,0);
});

test('correct OTP and independent audit may record distinct Owner consent; never claim or ACK',async()=>{
 const {result,code}=await issued();let count=0,consent;
 const stageEnv={...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 const out=await confirm({...auth(),env:stageEnv,ticket:result.ticket,otp:code,
  googleIdentityProof:{verifiedGoogleOwner:true,googleSubjectId:user.authSupabaseId,
   googleVerifiedAtMs:now-1000},
  reserveAttemptOnce:reserve,readAttemptOnce:async()=>readProof(),
  appendApprovalEvidenceOnce:async()=>approvalProof(),
  recordConfirmedConsentOnce:async event=>{
   count++;consent=event;
   const {B00106_CONFIRMED_CONSENT_DIGEST}=await import('./b00106-owner-confirmed-consent.mjs');
   return {kind:'B00106_CONFIRMED_OWNER_CONSENT_INDEPENDENT_DB_READBACK',
    consentSha256:B00106_CONFIRMED_CONSENT_DIGEST(event),
    consentEventId:event.consent_event_id,auditEventId:event.audit_event_id,
    inserted:true,independentReadback:true,writerAuthenticated:true,
    readerAuthenticated:true,grantsClaim:false,grantsAck:false,
    releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'};
  }});
 assert.equal(count,1);assert.equal(out.ownerApprovalRecorded,true);
 assert.equal(out.consentEvidenceStored,true);
 assert.equal(out.approvalEvidenceStored,true);
 assert.equal(out.otpIndependentlyDbVerified,true);
 assert.equal(out.grantsClaim,false);assert.equal(out.grantsAck,false);
 assert.equal(out.releaseDecision,'NO_GO_RELEASE_SEPARATELY_AUTHORIZED');
 assert.equal(consent.job_id,B006_RECLAIM_BRIDGE);
 assert.equal(consent.owner_session_sha256,createHash('sha256').update('s'.repeat(64)).digest('hex'));
});

test('wrong OTP, forged Google identity or bad readback can never record Owner consent',async()=>{
 const {result,code}=await issued();
 const stageEnv={...env,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 const googleIdentityProof={verifiedGoogleOwner:true,googleSubjectId:user.authSupabaseId,
  googleVerifiedAtMs:now-1000};
 let stored=0;
 const base={...auth(),env:stageEnv,ticket:result.ticket,otp:code,
  googleIdentityProof,reserveAttemptOnce:reserve,
  readAttemptOnce:async()=>readProof(),
  appendApprovalEvidenceOnce:async()=>approvalProof(),
  recordConfirmedConsentOnce:async()=>{stored++;throw Error('DB_UNAVAILABLE')}};
 await assert.rejects(confirm({...base,otp:'00000000'===code?'99999999':'00000000'}),
  /OTP_WRONG_ATTEMPT_BURNED/);
 await assert.rejects(confirm({...base,
  googleIdentityProof:{...googleIdentityProof,googleSubjectId:'99999999-9999-4999-8999-999999999999'}}),
  /VERIFIED_FRESH_GOOGLE_OWNER_REQUIRED/);
 await assert.rejects(confirm({...base,readAttemptOnce:async()=>({...readProof(),exactPersistedAttemptMatched:false})}),
  /INDEPENDENT_ATTEMPT_READBACK_NOT_VERIFIED/);
 assert.equal(stored,0);
 await assert.rejects(confirm(base),/CONFIRMED_CONSENT_DB_WRITE_OR_READBACK_UNAVAILABLE/);
 assert.equal(stored,1);
});
