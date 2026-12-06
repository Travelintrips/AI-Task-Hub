import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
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
const auth=()=>({user:{...user},sessionToken:'s'.repeat(64),review:{...review},nowMs:now,env,
 secretBase64url});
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
 await assert.rejects(confirm(a),/OWNER_OR_REVIEW_CHANGED/);
 assert.equal(used,false);
});
test('invalid review and unavailable durable issue port fail before email',async()=>{
 let delivered=false;
 await assert.rejects(issue({...auth(),reserveIssueOnce:()=>({accepted:false,rowCount:0}),
 deliverOtp:()=>{delivered=true;return {ok:true}}}),/ISSUE_NOT_ATOMICALLY_RESERVED/);
 const a=auth();a.review={...review,verdict:'APPROVED'};
 await assert.rejects(issue({...a,reserveIssueOnce:reserve,
 deliverOtp:()=>{delivered=true;return {ok:true}}}),/SCOPED_OPENCLAW_REVIEW_REQUIRED/);
 assert.equal(delivered,false);
});
test('wrong time and purpose refuse tickets before attempt',async()=>{
 const {result,code}=await issued();
 let called=false;
 await assert.rejects(confirm({...auth(),nowMs:now+90000,ticket:result.ticket,otp:code,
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
