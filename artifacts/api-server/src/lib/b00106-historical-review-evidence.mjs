// B001-06: archival verification does not extend OTP/review authority.
// Only a trusted server may use this for audit or a separately authorized renewal.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

const DOMAIN='CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n';
const deny=reason=>{throw Error('B00106_HISTORICAL_REVIEW_'+reason)};
const exact=(obj,fields)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
 Object.keys(obj).sort().join('|')===fields.slice().sort().join('|');
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);

export function verifyB00106HistoricalReviewEvidence({
 review,receipt,expectedSourceSha256,serverReviewSecretBase64url,nowMs=Date.now()
}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0||!hex64(expectedSourceSha256))
  deny('TRUSTED_CLOCK_AND_SOURCE_REQUIRED');
 if(!exact(review,['reviewer','reviewRunId','scope','sourceCommit','verdict'])||
  review.reviewer!=='cst-engineering-reviewer'||
  typeof review.reviewRunId!=='string'||!/^[A-Za-z0-9_-]{8,128}$/.test(review.reviewRunId)||
  review.scope!=='SOURCE_ONLY'||review.verdict!=='PASS_SCOPED_SOURCE_ONLY'||
  review.sourceCommit!==expectedSourceSha256)deny('SOURCE_REVIEW_INVALID');
 if(!exact(receipt,['kind','version','jobId','reviewRunId','sourceCommit','reviewSha256',
  'issuedAtMs','expiresAtMs','macBase64url'])||
  receipt.kind!=='B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1'||
  receipt.version!==1||receipt.jobId!==B006_RECLAIM_BRIDGE||
  receipt.reviewRunId!==review.reviewRunId||
  receipt.sourceCommit!==expectedSourceSha256||
  receipt.reviewSha256!==createHash('sha256').update(JSON.stringify(review)).digest('hex')||
  !Number.isSafeInteger(receipt.issuedAtMs)||!Number.isSafeInteger(receipt.expiresAtMs)||
  receipt.issuedAtMs<=0||receipt.issuedAtMs>nowMs+5000||
  receipt.expiresAtMs<=receipt.issuedAtMs||
  receipt.expiresAtMs-receipt.issuedAtMs!==90000)
  deny('ORIGINAL_RECEIPT_INVALID');
 if(typeof serverReviewSecretBase64url!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(serverReviewSecretBase64url)||
  typeof receipt.macBase64url!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(receipt.macBase64url))
  deny('HMAC_FORMAT_INVALID');
 const key=Buffer.from(serverReviewSecretBase64url,'base64url');
 const mac=Buffer.from(receipt.macBase64url,'base64url');
 if(key.length!==32||key.toString('base64url')!==serverReviewSecretBase64url||
    mac.length!==32||mac.toString('base64url')!==receipt.macBase64url)
  deny('HMAC_ENCODING_INVALID');
 const {macBase64url,...claims}=receipt;
 const expected=createHmac('sha256',key).update(DOMAIN+canonicalJson(claims)).digest();
 if(!timingSafeEqual(mac,expected))deny('HMAC_MISMATCH');
 // Archival proof is never a freshly valid reviewReceipt, an OTP or consent.
 return Object.freeze({kind:'B00106_HISTORICAL_REVIEW_AUTHENTICATED',
  reviewRunId:review.reviewRunId,sourceCommit:expectedSourceSha256,
  reviewDigestSha256:receipt.reviewSha256,cryptographicReceiptMacMatched:true,
  originalReceiptExpired:receipt.expiresAtMs<=nowMs,
  grantsFreshReceipt:false,grantsOtp:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_INDEPENDENT_RENEWAL_AND_OWNER_OTP_REQUIRED'});
}
