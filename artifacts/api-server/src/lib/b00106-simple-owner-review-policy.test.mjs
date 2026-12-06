import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106SimplifiedOwnerPolicy as inspect} from './b00106-simple-owner-review-policy.mjs';
const now=1800000000000;
const env={NODE_ENV:'development',APP_ENV:'development',
 SESSION_SECRET:'synthetic-test-session-secret-with-at-least-32-characters'};
const user={id:'cst-owner',role:'super_admin',email:'owner@example.invalid',
 companyId:'default',authSource:'supabase_google_identity',
 authSupabaseId:'12345678-1234-4234-8234-123456789abc',authVerifiedAt:now-1000};
const review={reviewer:'cst-engineering-reviewer',reviewRunId:'reviewRun_123456',
 sourceCommit:'a'.repeat(64),scope:'SOURCE_ONLY',verdict:'PASS_SCOPED_SOURCE_ONLY'};
const args=()=>({user:{...user},review:{...review},nowMs:now,env:{...env}});
test('new one-Owner/OpenClaw design is strictly advisory without authority',()=>{
 const result=inspect(args());
 assert.equal(result.ownerGoogleClaimsPresent,true);
 assert.equal(result.reviewerSourceClaimsPresent,true);
 assert.equal(result.custodianSignatureRequiredByNewDesign,false);
 assert.equal(result.legacyTwoPartyRuntimeUnchanged,true);
 for(const key of ['ownerJwtCryptographicallyVerifiedHere','reviewerIdentityCryptographicallyVerifiedHere',
 'ownerPurposeOtpAuthenticated','ownerOneShotNonceConsumed','independentDbReadbackVerified',
 'ownerApprovalRecorded','grantsClaim','grantsLease','grantsExecution','grantsAck'])
  assert.equal(result[key],false);
 assert.match(result.releaseDecision,/^NO_GO_/);
});
test('wrong role, session age, source and environment are rejected',()=>{
 for(const changes of [{role:'admin'},{authSource:'email_only'},
  {authVerifiedAt:now-700000},{companyId:'other'}]){
  const a=args();Object.assign(a.user,changes);
  assert.throws(()=>inspect(a),/VERIFIED_OWNER_GOOGLE_SESSION_REQUIRED/);
 }
 for(const changes of [{NODE_ENV:'production'},{APP_ENV:'production'},
  {SESSION_SECRET:'short'}]){
  const a=args();Object.assign(a.env,changes);
  assert.throws(()=>inspect(a),/VERIFIED_OWNER_GOOGLE_SESSION_REQUIRED/);
 }
});
test('review from other agent or with unknown provenance fields is rejected',()=>{
 for(const changes of [{reviewer:'OWNER'},{reviewer:'main'},{verdict:'APPROVED'},
  {verdict:'NO_GO'},{sourceCommit:'0'},{scope:'CUSTODIAN_SIGNED'},{reviewRunId:'x'}]){
  const a=args();Object.assign(a.review,changes);
  assert.throws(()=>inspect(a),/SCOPED_OPENCLAW_REVIEW_REQUIRED/);
 }
 const a=args();a.review.approved=true;
 assert.throws(()=>inspect(a),/SCOPED_OPENCLAW_REVIEW_REQUIRED/);
});
test('wrong environment, bridge, clock are rejected before reviewer data',()=>{
 for(const changes of [{environment:'PROD'},{bridgeJobId:'another-bridge'},{nowMs:0}]){
  assert.throws(()=>inspect({...args(),...changes}),/B00106_SIMPLE_OWNER_/);
 }
});
test('bare reviewer manifest cannot ever authorize claim or replace signed approval',()=>{
 const result=inspect(args());
 assert.equal(result.writesPerformed,0);
 assert.equal(result.ownerJwtCryptographicallyVerifiedHere,false);
 assert.equal(result.reviewerIdentityCryptographicallyVerifiedHere,false);
 assert.equal(result.producerCasAuthenticated,false);
});
