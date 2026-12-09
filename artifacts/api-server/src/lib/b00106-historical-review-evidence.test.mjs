import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {verifyB00106HistoricalReviewEvidence as verify} from './b00106-historical-review-evidence.mjs';

const nowMs=1800000000000;
const source='a'.repeat(64);
const secret=randomBytes(32).toString('base64url');
function make(){
 const review={reviewer:'cst-engineering-reviewer',reviewRunId:'reviewRun_12345678',
  scope:'SOURCE_ONLY',sourceCommit:source,verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,sourceCommit:source,
  reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
  issuedAtMs:nowMs-120000,expiresAtMs:nowMs-30000};
 const macBase64url=createHmac('sha256',Buffer.from(secret,'base64url'))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
  .digest('base64url');
 return {review,receipt:{...claims,macBase64url},expectedSourceSha256:source,
  serverReviewSecretBase64url:secret,nowMs};
}
test('expired but authentic historical review remains audit evidence only',()=>{
 const x=verify(make());
 assert.equal(x.cryptographicReceiptMacMatched,true);
 assert.equal(x.originalReceiptExpired,true);
 for(const v of ['grantsFreshReceipt','grantsOtp','ownerApprovalRecorded',
 'grantsClaim','grantsWorker','grantsAck'])assert.equal(x[v],false,v);
});
test('tampered HMAC, changed source and forged review fail closed',()=>{
 const x=make();
 for(const bad of [
  {...x,receipt:{...x.receipt,macBase64url:'A'.repeat(43)}},
  {...x,expectedSourceSha256:'f'.repeat(64)},
  {...x,review:{...x.review,verdict:'PASS'}},
  {...x,receipt:{...x.receipt,expiresAtMs:x.receipt.expiresAtMs+60000}},
  {...x,receipt:{...x.receipt,issuedAtMs:nowMs+60000}},
  {...x,receipt:{...x.receipt,ownerApproved:true}},
  {...x,serverReviewSecretBase64url:randomBytes(32).toString('base64url')}
 ]) assert.throws(()=>verify(bad));
});
test('historical proof is separate from fresh-receipt verification',async()=>{
 const x=make();verify(x);
 const {verifyB00106OpenClawReviewReceipt}=await import('./b00106-openclaw-review-receipt.mjs');
 assert.throws(()=>verifyB00106OpenClawReviewReceipt({
  review:x.review,receipt:x.receipt,nowMs,
  serverReviewSecretBase64url:secret
 }),/RECEIPT_UNBOUND_OR_EXPIRED/);
});
