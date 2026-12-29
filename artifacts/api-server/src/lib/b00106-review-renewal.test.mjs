import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {prepareB00106ReviewRenewalCandidate as renew} from './b00106-review-renewal.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
const nowMs=1800000000000,source='a'.repeat(64);
const secret=randomBytes(32).toString('base64url');
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_REVIEW_RENEWAL_ENABLED:'true',
 AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false'};
function fixture(){
 const review={reviewer:'cst-engineering-reviewer',reviewRunId:'reviewRun_12345678',
 scope:'SOURCE_ONLY',sourceCommit:source,verdict:'PASS_SCOPED_SOURCE_ONLY'};
 const digest=createHash('sha256').update(JSON.stringify(review)).digest('hex');
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
 jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,sourceCommit:source,
 reviewSha256:digest,issuedAtMs:nowMs-120000,expiresAtMs:nowMs-30000};
 const macBase64url=createHmac('sha256',Buffer.from(secret,'base64url'))
 .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
 .digest('base64url');
 const reviewNonceEvidence={kind:'B00106_DURABLE_REVIEW_NONCE_READBACK_V1',
 independentDbAuthenticated:true,originalNonceConsumedExactlyOnce:true,
 reviewRunId:review.reviewRunId,sourceSha256:source,reviewDigestSha256:digest,
 ownerApprovalRecorded:false,grantsClaim:false};
 const consumeRenewalNonceOnce=async x=>({
 kind:'B00106_RENEWAL_NONCE_ATOMIC_READBACK_V1',nonce:x.nonce,
 reviewRunId:x.reviewRunId,sourceSha256:x.sourceSha256,
 reviewDigestSha256:x.reviewDigestSha256,insertedExactlyOnce:true,
 independentDbAuthenticated:true,replayRejected:true,grantsClaim:false});
 return {review,receipt:{...claims,macBase64url},expectedSourceSha256:source,
 serverReviewSecretBase64url:secret,reviewNonceEvidence,
 consumeRenewalNonceOnce,nowMs,env};
}
test('archived review renews only after both separate nonce proofs',async()=>{
 const x=fixture();const result=await renew(x);
 assert.equal(result.kind,'B00106_RENEWED_SOURCE_RECEIPT_CANDIDATE');
 verifyB00106OpenClawReviewReceipt({review:x.review,receipt:result.reviewReceipt,
 nowMs,serverReviewSecretBase64url:secret});
 for(const k of ['ownerApprovalRecorded','grantsOtp','grantsClaim','grantsWorker','grantsAck'])
 assert.equal(result[k],false,k);
});
test('no nonce write for forged source, HMAC or unverifiable original readback',async()=>{
 const x=fixture();let calls=0;
 const consumer=async v=>{calls++;return x.consumeRenewalNonceOnce(v)};
 for(const overrides of [
 {expectedSourceSha256:'f'.repeat(64)},
 {receipt:{...x.receipt,macBase64url:'A'.repeat(43)}},
 {reviewNonceEvidence:{...x.reviewNonceEvidence,originalNonceConsumedExactlyOnce:false}},
 {reviewNonceEvidence:{...x.reviewNonceEvidence,reviewDigestSha256:'b'.repeat(64)}},
 {env:{...env,B00106_REVIEW_RENEWAL_ENABLED:'false'}},
 {env:{...env,NODE_ENV:'production'}}
 ])await assert.rejects(renew({...x,...overrides,consumeRenewalNonceOnce:consumer}));
 assert.equal(calls,0);
});
test('failed atomic renewal proof never becomes a signed receipt',async()=>{
 const x=fixture();
 for(const changes of [
 {replayRejected:false},{independentDbAuthenticated:false},
 {insertedExactlyOnce:false},{nonce:'forged'},
 {grantsClaim:true}
 ])await assert.rejects(renew({...x,consumeRenewalNonceOnce:async v=>({
 ...(await x.consumeRenewalNonceOnce(v)),...changes})}));
});
test('original proof must have expired before renewal',async()=>{
 const x=fixture();
 await assert.rejects(renew({...x,nowMs:nowMs-60000}),/ORIGINAL_NOT_EXPIRED/);
});
