import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {prepareB00106OwnerReviewManifest as prepare}
 from './b00106-root-review-manifest.mjs';
import {verifyB00106OpenClawReviewReceipt as verify}
 from './b00106-openclaw-review-receipt.mjs';
import {loadB00106TrustedReviewFile as load}
 from './b00106-owner-review-file.mjs';
import {B00106_DURABLE_REVIEW_KIND,B00106_DURABLE_REVIEW_LIFETIME_MS,
 issueB00106DurableOwnerReviewReceipt}
 from './b00106-durable-review-receipt.mjs';
process.env.NODE_ENV='test';
const now=1800000000000;
const source='a'.repeat(64),git='b'.repeat(40),nonce='c'.repeat(64);
const key=Buffer.alloc(32,55).toString('base64url');
const runId='4b311293-aef8-432e-827a-a74813b2f18b';
const original=()=>{
 const review={reviewer:'cst-engineering-reviewer',reviewRunId:runId,
  scope:'SOURCE_ONLY',sourceCommit:source,verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:runId,sourceCommit:source,
  reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
  issuedAtMs:now,expiresAtMs:now+90000};
 const macBase64url=createHmac('sha256',Buffer.from(key,'base64url'))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
  .digest('base64url');
 return {review,receipt:{...claims,macBase64url}};
};
const manifest=()=>{
 const {receipt}=original();
 return prepare({recorded:{kind:'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY',
  reviewRunId:runId,nonceSha256:nonce,reviewReceipt:receipt,
  releaseDecision:'NO_GO',ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false},
  sourceSha256:source,sourceGitSha:git,
  serverReviewSecretBase64url:key,nowMs:now+1000});
};
const verified=(r=manifest().reviewReceipt,at=now+86400000,sha=git)=>
 verify({review:original().review,receipt:r,nowMs:at,
  serverReviewSecretBase64url:key,runtimeGitSha:sha});
test('root-published durable review remains valid after 90s only for same built Git SHA',()=>{
 const m=manifest();
 assert.deepEqual(Object.keys(m).sort(),['review','reviewReceipt']);
 assert.equal(m.reviewReceipt.kind,B00106_DURABLE_REVIEW_KIND);
 assert.equal(m.reviewReceipt.nonceSha256,nonce);
 assert.equal(m.reviewReceipt.sourceGitSha,git);
 assert.equal(m.reviewReceipt.expiresAtMs-m.reviewReceipt.issuedAtMs,
  B00106_DURABLE_REVIEW_LIFETIME_MS);
 const out=verified();
 assert.equal(out.cryptographicReceiptMacMatched,true);
 assert.equal(out.ownerApprovalRecorded,false);
 for(const flag of ['grantsClaim','grantsLease','grantsExecution','grantsAck'])
  assert.equal(out[flag],false);
 assert.throws(()=>verify({review:original().review,receipt:original().receipt,
  nowMs:now+86400000,serverReviewSecretBase64url:key}),/RECEIPT_UNBOUND_OR_EXPIRED/);
});
test('different commit, altered nonce, original receipt, MAC, reviewer or expiry fail closed',()=>{
 const m=manifest();
 assert.throws(()=>verified(m.reviewReceipt,now+10000,'d'.repeat(40)),
  /REVIEWED_COMMIT_NOT_DEPLOYED/);
 for(const patch of [{nonceSha256:'f'.repeat(64)},
  {originReceiptSha256:'e'.repeat(64)},
  {sourceGitSha:'d'.repeat(40)},{reviewRunId:'fake_run_12345678'},
  {macBase64url:'A'.repeat(43)},
  {expiresAtMs:m.reviewReceipt.expiresAtMs+60000}]){
  assert.throws(()=>verified({...m.reviewReceipt,...patch}),/B00106_DURABLE_REVIEW_/);
 }
 assert.throws(()=>verified(m.reviewReceipt,
  m.reviewReceipt.expiresAtMs+1),/DURABLE_CLAIMS_OR_LIFETIME_INVALID/);
 assert.throws(()=>verify({review:{...m.review,scope:'EXECUTION'},
  receipt:m.reviewReceipt,nowMs:now+2000,serverReviewSecretBase64url:key,
  runtimeGitSha:git}),/B00106_DURABLE_REVIEW_/);
});
test('only root-manifest-compatible local fixture can load durable review; wrong SHA fails',t=>{
 const dir=mkdtempSync(join(tmpdir(),'b00106-durable-manifest-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const filePath=join(dir,'review.json');
 chmodSync(dir,0o700);
 writeFileSync(filePath,JSON.stringify(manifest())+'\n',{mode:0o600});
 chmodSync(filePath,0o600);
 const a=load({filePath,expectedSourceSha256:source,
  serverReviewSecretBase64url:key,nowMs:now+5*86400000,
  runtimeGitSha:git});
 assert.equal(a.reviewReceipt.kind,B00106_DURABLE_REVIEW_KIND);
 assert.throws(()=>load({filePath,expectedSourceSha256:source,
  serverReviewSecretBase64url:key,nowMs:now+5*86400000,
  runtimeGitSha:'d'.repeat(40)}),/CUSTODY_REVIEW_UNAVAILABLE/);
 assert.throws(()=>load({filePath,expectedSourceSha256:'e'.repeat(64),
  serverReviewSecretBase64url:key,nowMs:now+5*86400000,
  runtimeGitSha:git}),/CUSTODY_REVIEW_UNAVAILABLE/);
});
test('direct durable signer denies forged and expired original MAC before issuance',()=>{
 const {review,receipt}=original();
 for(const altered of [
  {...receipt,macBase64url:'A'.repeat(43)},
  {...receipt,expiresAtMs:receipt.expiresAtMs+60000},
  {...receipt,issuedAtMs:receipt.issuedAtMs-100000},
  {...receipt,reviewRunId:'fake_run_12345678'},
  {...receipt,macBase64url:null}
 ]){
  assert.throws(()=>issueB00106DurableOwnerReviewReceipt({
   review,originReceipt:altered,nonceSha256:nonce,sourceGitSha:git,
   nowMs:now+1000,serverReviewSecretBase64url:key}),/B00106_DURABLE_REVIEW_/);
 }
 assert.throws(()=>issueB00106DurableOwnerReviewReceipt({
  review,originReceipt:receipt,nonceSha256:nonce,sourceGitSha:git,
  nowMs:now+90001,serverReviewSecretBase64url:key}),/B00106_DURABLE_REVIEW_/);
});
test('a failed or stale original 90-second review cannot be upgraded by the root publisher',()=>{
 const {receipt}=original();
 const fake={kind:'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY',
  reviewRunId:runId,nonceSha256:nonce,reviewReceipt:receipt,
  releaseDecision:'NO_GO',ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false};
 for(const bad of [
  {recorded:{...fake,nonceSha256:'missing'}},
  {recorded:{...fake,ownerApprovalRecorded:true}},
  {sourceGitSha:'d'},
  {nowMs:now+90001},
  {serverReviewSecretBase64url:Buffer.alloc(32,44).toString('base64url')}
 ]){
  assert.throws(()=>prepare({recorded:fake,sourceSha256:source,
   sourceGitSha:git,nowMs:now+1000,serverReviewSecretBase64url:key,
   ...bad}),/B00106_/);
 }
});
