import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {B00106_RECOVERY_ACTION,prepareB00106OwnerOtpRecovery as prepare}
 from './b00106-single-owner-otp-recovery.mjs';
const now=1800000000000;
const env={NODE_ENV:'development',APP_ENV:'development',
 SESSION_SECRET:'synthetic-test-session-secret-longer-than-32-characters'};
const user={id:'cst-owner',role:'super_admin',email:'owner@example.invalid',
 companyId:'default',authSource:'supabase_google_identity',
 authSupabaseId:'12345678-1234-4234-8234-123456789abc',authVerifiedAt:now-5000};
const review={reviewer:'cst-engineering-reviewer',reviewRunId:'reviewRun_123456',
 sourceCommit:'a'.repeat(64),scope:'SOURCE_ONLY',verdict:'PASS_SCOPED_SOURCE_ONLY'};
const reviewDigest=createHash('sha256').update(JSON.stringify(review)).digest('hex');
const args=()=>({user:{...user},review:{...review},nowMs:now,env,
 explicitAction:B00106_RECOVERY_ACTION,generation:2,
 previousAttempt:{jobId:B006_RECLAIM_BRIDGE,generation:1,
 ticketJtiSha256:'b'.repeat(64),recordedAtMs:now-6000},
 ownerStepupEvidence:{kind:'B00106_RECOVERY_OWNER_STEPUP_SOURCE_PRECHECK',
 ownerId:user.id,googleAuthVerifiedAt:user.authVerifiedAt,
 sourceReviewSha256:reviewDigest}});
test('recovery generation creates no approval or permission',()=>{
 const r=prepare(args());
 assert.equal(r.generation,2);
 assert.equal(r.fields.job_id,B006_RECLAIM_BRIDGE);
 assert.deepEqual(Object.keys(r.fields).sort(),[
 'job_id','generation','previous_attempt_sha256','owner_stepup_sha256',
 'review_sha256','nonce_sha256','ticket_jti_sha256'].sort());
 assert.equal(r.databaseReservationRecorded,false);
 assert.equal(r.ownerApprovalRecorded,false);
 for(const k of ['grantsClaim','grantsLease','grantsExecution','grantsAck'])
  assert.equal(r[k],false);
 assert.match(r.releaseDecision,/^NO_GO_/);
});
test('new generation has fresh independent nonce and ticket digests',()=>{
 const a=prepare(args()),b=prepare(args());
 assert.notEqual(a.fields.nonce_sha256,b.fields.nonce_sha256);
 assert.notEqual(a.fields.ticket_jti_sha256,b.fields.ticket_jti_sha256);
});
test('wrong action, job, generation, or previous attempt fails closed',()=>{
 for(const change of [{explicitAction:'APPROVED_DESIGN_ONLY'},
  {generation:1},{generation:4},
  {previousAttempt:{...args().previousAttempt,jobId:'00000000-0000-4000-8000-000000000000'}},
  {previousAttempt:{...args().previousAttempt,generation:2}},
  {previousAttempt:{...args().previousAttempt,ticketJtiSha256:'x'}},
  {previousAttempt:{...args().previousAttempt,recordedAtMs:now+1000}}]){
  assert.throws(()=>prepare({...args(),...change}),/B00106_OWNER_OTP_RECOVERY_/);
 }
});
test('stale login and forged stepup evidence are rejected',()=>{
 const a=args();a.user.authVerifiedAt=now-100000;
 a.ownerStepupEvidence.googleAuthVerifiedAt=a.user.authVerifiedAt;
 assert.throws(()=>prepare(a),/FRESH_OWNER_GOOGLE_STEPUP_REQUIRED/);
 for(const x of [{ownerId:'another'},{sourceReviewSha256:'f'.repeat(64)},
  {googleAuthVerifiedAt:now-99999},{kind:'APPROVED_DESIGN_ONLY'}]){
  const b=args();Object.assign(b.ownerStepupEvidence,x);
  assert.throws(()=>prepare(b),/OWNER_STEPUP_EVIDENCE_MISMATCH/);
 }
});
test('reviewer cannot be replaced by owner or another agent',()=>{
 for(const who of ['OWNER','main','gpt02-dev']){
  const a=args();a.review.reviewer=who;
  assert.throws(()=>prepare(a),/SCOPED_OPENCLAW_REVIEW_REQUIRED/);
 }
});
test('third and final recovery generation needs second existing attempt',()=>{
 const a=args();a.generation=3;a.previousAttempt.generation=2;
 const result=prepare(a);
 assert.equal(result.generation,3);
 assert.equal(result.fields.previous_attempt_sha256,'b'.repeat(64));
});
