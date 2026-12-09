// CST-DEV B001-06: durable, commit-bound SOURCE-ONLY review evidence.
// Created ONLY after the root SSH receiver has authenticated one OpenClaw
// review and consumed its nonce in PostgreSQL. No OTP or execution grants.
// The original Gateway/SSH receipt and nonce still expire after 90 seconds.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const deny=x=>{throw Error('B00106_DURABLE_REVIEW_'+x)};
const kind='B00106_OWNER_SOURCE_REVIEW_DURABLE_V2';
const domain='CST_DEV_B00106_OWNER_SOURCE_REVIEW_DURABLE_V2\n';
const DURATION=7*24*60*60*1000;
const keys=['kind','version','jobId','reviewRunId','sourceCommit',
 'reviewSha256','sourceGitSha','nonceSha256','originReceiptSha256',
 'issuedAtMs','expiresAtMs','macBase64url'];
const exact=(x,fields)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===fields.slice().sort().join('|');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const gitSha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const sha256=x=>createHash('sha256').update(x).digest('hex');
function key(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))
  deny('ROOT_HELD_SECRET_REQUIRED');
 const k=Buffer.from(value,'base64url');
 if(k.length!==32||k.toString('base64url')!==value)
  deny('ROOT_HELD_SECRET_INVALID');
 return k;
}
function validReview(review){
 return exact(review,['reviewer','reviewRunId','scope','sourceCommit','verdict'])&&
  review.reviewer==='cst-engineering-reviewer'&&
  review.scope==='SOURCE_ONLY'&&
  review.verdict==='PASS_SCOPED_SOURCE_ONLY'&&sha(review.sourceCommit)&&
  typeof review.reviewRunId==='string'&&
  /^[A-Za-z0-9_-]{8,128}$/.test(review.reviewRunId);
}
// This function is a root-publisher primitive, NOT a route or a permission
// to upgrade an expired/unverified receipt. The root caller MUST first
// verify the original fresh HMAC and atomic PostgreSQL nonce consumption.
export function issueB00106DurableOwnerReviewReceipt({
 review,originReceipt,nonceSha256,sourceGitSha,
 nowMs=Date.now(),serverReviewSecretBase64url
}={}){
 if(!validReview(review)||!sha(nonceSha256)||!gitSha(sourceGitSha)||
    !Number.isSafeInteger(nowMs)||nowMs<=0||
    !exact(originReceipt,['kind','version','jobId','reviewRunId',
     'sourceCommit','reviewSha256','issuedAtMs','expiresAtMs','macBase64url'])||
    originReceipt.kind!=='B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1'||
    originReceipt.version!==1||originReceipt.jobId!==B006_RECLAIM_BRIDGE||
    originReceipt.sourceCommit!==review.sourceCommit||
    originReceipt.reviewRunId!==review.reviewRunId||
    originReceipt.reviewSha256!==sha256(JSON.stringify(review))||
    !Number.isSafeInteger(originReceipt.issuedAtMs)||
    !Number.isSafeInteger(originReceipt.expiresAtMs)||
    originReceipt.issuedAtMs>nowMs+5000||
    originReceipt.expiresAtMs-originReceipt.issuedAtMs!==90_000||
    originReceipt.expiresAtMs-nowMs<30_000)
  deny('FRESH_90S_SOURCE_ORIGIN_REQUIRED');
 // Independent defence: the root publisher cannot extend an expired or
 // forged original MAC, even if a caller bypasses its preliminary checks.
 if(typeof originReceipt.macBase64url!=='string'||
   !/^[A-Za-z0-9_-]{43}$/.test(originReceipt.macBase64url))
  deny('ORIGINAL_RECEIPT_MAC_INVALID');
 const originalMac=Buffer.from(originReceipt.macBase64url,'base64url');
 if(originalMac.length!==32||
   originalMac.toString('base64url')!==originReceipt.macBase64url)
  deny('ORIGINAL_RECEIPT_MAC_INVALID');
 const {macBase64url:originalTag,...originalClaims}=originReceipt;
 const originalExpected=createHmac('sha256',key(serverReviewSecretBase64url))
  .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+
   canonicalJson(originalClaims)).digest();
 if(!timingSafeEqual(originalMac,originalExpected))
  deny('ORIGINAL_RECEIPT_MAC_INVALID');
 const claims={kind,version:2,jobId:B006_RECLAIM_BRIDGE,
  reviewRunId:review.reviewRunId,sourceCommit:review.sourceCommit,
  reviewSha256:sha256(JSON.stringify(review)),sourceGitSha,
  nonceSha256,originReceiptSha256:sha256(canonicalJson(originReceipt)),
  issuedAtMs:nowMs,expiresAtMs:nowMs+DURATION};
 const macBase64url=createHmac('sha256',key(serverReviewSecretBase64url))
  .update(domain+canonicalJson(claims)).digest('base64url');
 return Object.freeze({...claims,macBase64url});
}
function pinnedRuntimeGitSha(runtimeGitSha){
 // Never trust an arbitrary caller-provided SHA in a running DEV/PROD app.
 // The immutable build artifact is written by the exact-SHA deploy script.
 if(process.env.NODE_ENV==='test'&&runtimeGitSha!==undefined)
  return runtimeGitSha;
 try{return readFileSync('/app/artifacts/api-server/dist/build-sha','utf8').trim()}
 catch{deny('IMMUTABLE_RUNTIME_BUILD_SHA_REQUIRED')}
}
export function verifyB00106DurableOwnerReviewReceipt({
 review,receipt,serverReviewSecretBase64url,nowMs=Date.now(),
 runtimeGitSha
}={}){
 if(!validReview(review)||!Number.isSafeInteger(nowMs)||nowMs<=0||
  !exact(receipt,keys)||receipt.kind!==kind||receipt.version!==2||
  receipt.jobId!==B006_RECLAIM_BRIDGE||
  receipt.reviewRunId!==review.reviewRunId||
  receipt.sourceCommit!==review.sourceCommit||
  receipt.reviewSha256!==sha256(JSON.stringify(review))||
  !sha(receipt.nonceSha256)||!sha(receipt.originReceiptSha256)||
  !gitSha(receipt.sourceGitSha)||
  !Number.isSafeInteger(receipt.issuedAtMs)||
  !Number.isSafeInteger(receipt.expiresAtMs)||
  receipt.issuedAtMs>nowMs+5000||
  receipt.expiresAtMs<=nowMs||
  receipt.expiresAtMs-receipt.issuedAtMs!==DURATION)
  deny('DURABLE_CLAIMS_OR_LIFETIME_INVALID');
 const runtime=pinnedRuntimeGitSha(runtimeGitSha);
 if(!gitSha(runtime)||runtime!==receipt.sourceGitSha)
  deny('REVIEWED_COMMIT_NOT_DEPLOYED');
 if(typeof receipt.macBase64url!=='string'||
   !/^[A-Za-z0-9_-]{43}$/.test(receipt.macBase64url))
  deny('HMAC_INVALID');
 const mac=Buffer.from(receipt.macBase64url,'base64url');
 if(mac.length!==32||mac.toString('base64url')!==receipt.macBase64url)
  deny('HMAC_INVALID');
 const {macBase64url,...claims}=receipt;
 const expected=createHmac('sha256',key(serverReviewSecretBase64url))
  .update(domain+canonicalJson(claims)).digest();
 if(!timingSafeEqual(mac,expected))deny('HMAC_INVALID');
 return Object.freeze({kind:'B00106_DURABLE_SOURCE_REVIEW_VERIFIED',
  reviewDigestSha256:receipt.reviewSha256,reviewRunId:receipt.reviewRunId,
  cryptographicReceiptMacMatched:true,sourceFetchedFromOpenClawByThisModule:false,
  macKeyProvenServerOnlyByThisModule:false,
  reviewerIndependentAuthenticationProven:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsLease:false,
  grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_AUTHENTICATED_OWNER_OTP_REQUIRED'});
}
export const B00106_DURABLE_REVIEW_KIND=kind;
export const B00106_DURABLE_REVIEW_LIFETIME_MS=DURATION;
