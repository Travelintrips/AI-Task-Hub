// CST-DEV B001-06: verify server-owned HMAC receipt for OpenClaw advisory review.
// NO receipt issuance, secret loading, network fetch, DB write or approval here.
// The real server must obtain OpenClaw results from a trusted source and keep
// the review HMAC key out of caller input. A valid MAC is NOT an Owner approval.
import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B00106_DURABLE_REVIEW_KIND,verifyB00106DurableOwnerReviewReceipt}
 from './b00106-durable-review-receipt.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const deny=x=>{throw Error('B00106_OPENCLAW_REVIEW_RECEIPT_'+x)};
const domain='CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n';
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function key(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))
  deny('SERVER_REVIEW_SECRET_REQUIRED');
 const b=Buffer.from(value,'base64url');
 if(b.length!==32||b.toString('base64url')!==value)
  deny('SERVER_REVIEW_SECRET_INVALID');
 return b;
}
const reviewFields=['reviewer','reviewRunId','scope','sourceCommit','verdict'];
function validate(review,receipt,nowMs){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)deny('TRUSTED_CLOCK_REQUIRED');
 if(!exact(review,reviewFields)||review.reviewer!=='cst-engineering-reviewer'||
    review.scope!=='SOURCE_ONLY'||review.verdict!=='PASS_SCOPED_SOURCE_ONLY'||
    !hex(review.sourceCommit)||
    typeof review.reviewRunId!=='string'||!/^[a-zA-Z0-9_-]{8,128}$/.test(review.reviewRunId))
  deny('REVIEW_SCOPE_OR_SOURCE_INVALID');
 if(!exact(receipt,['kind','version','jobId','reviewRunId','sourceCommit',
   'reviewSha256','issuedAtMs','expiresAtMs','macBase64url'])||
   receipt.kind!=='B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1'||
   receipt.version!==1||receipt.jobId!==B006_RECLAIM_BRIDGE||
   receipt.reviewRunId!==review.reviewRunId||
   receipt.sourceCommit!==review.sourceCommit||
   !hex(receipt.reviewSha256)||
   receipt.reviewSha256!==createHash('sha256').update(JSON.stringify(review)).digest('hex')||
   !Number.isSafeInteger(receipt.issuedAtMs)||
   !Number.isSafeInteger(receipt.expiresAtMs)||
   receipt.issuedAtMs>nowMs+5000||receipt.expiresAtMs<=nowMs||
   receipt.expiresAtMs-receipt.issuedAtMs>600000||
   receipt.expiresAtMs<=receipt.issuedAtMs)
  deny('RECEIPT_UNBOUND_OR_EXPIRED');
}
export function verifyB00106OpenClawReviewReceipt({
 review,receipt,nowMs,serverReviewSecretBase64url,runtimeGitSha
}={}){
 // Durable source-only review is a distinct, SHA-bound HMAC purpose.
 // Legacy 90-second transport receipts retain their original strict TTL.
 if(receipt?.kind===B00106_DURABLE_REVIEW_KIND)
  return verifyB00106DurableOwnerReviewReceipt({
   review,receipt,nowMs,serverReviewSecretBase64url,runtimeGitSha});
 // Require the exact secret outside the review envelope. Its security
 // depends on server config, NOT client JSON or an agent's self-attestation.
 const k=key(serverReviewSecretBase64url);
 validate(review,receipt,nowMs);
 if(typeof receipt.macBase64url!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(receipt.macBase64url))
  deny('RECEIPT_MAC_INVALID');
 const tag=Buffer.from(receipt.macBase64url,'base64url');
 if(tag.length!==32||tag.toString('base64url')!==receipt.macBase64url)
  deny('RECEIPT_MAC_INVALID');
 const {macBase64url,...claims}=receipt;
 const expected=createHmac('sha256',k).update(domain+canonicalJson(claims)).digest();
 if(!timingSafeEqual(tag,expected))deny('RECEIPT_MAC_INVALID');
 return Object.freeze({
  kind:'B00106_OPENCLAW_REVIEW_RECEIPT_SOURCE_VERIFIED',
  reviewDigestSha256:receipt.reviewSha256,reviewRunId:review.reviewRunId,
  cryptographicReceiptMacMatched:true,
  sourceFetchedFromOpenClawByThisModule:false,
  macKeyProvenServerOnlyByThisModule:false,
  reviewerIndependentAuthenticationProven:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsLease:false,
  grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_AUTHENTICATED_REVIEW_SOURCE_AND_OWNER_OTP_REQUIRED'
 });
}
