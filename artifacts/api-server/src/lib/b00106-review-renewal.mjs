// B001-06 DEV: server-side candidate renewal from authenticated archival review.
// No HTTP route or deployment. The trusted host must provide durable nonce custody.
import {createHmac,randomBytes} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {verifyB00106HistoricalReviewEvidence} from './b00106-historical-review-evidence.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const DOMAIN='CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n';
const deny=s=>{throw Error('B00106_REVIEW_RENEWAL_'+s)};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
export async function prepareB00106ReviewRenewalCandidate({
 review,receipt,expectedSourceSha256,serverReviewSecretBase64url,
 reviewNonceEvidence,consumeRenewalNonceOnce,nowMs=Date.now(),env=process.env
}={}){
 // A renewal must NEVER inherit source-review permissions or run in PROD.
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
  env?.B00106_REVIEW_RENEWAL_ENABLED!=='true'||
  env?.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false')
  deny('DEV_DEFAULT_OFF');
 if(!hex(expectedSourceSha256)||!Number.isSafeInteger(nowMs)||nowMs<=0)
  deny('SOURCE_CLOCK_REQUIRED');
 const historical=verifyB00106HistoricalReviewEvidence({
  review,receipt,expectedSourceSha256,serverReviewSecretBase64url,nowMs});
 if(historical.originalReceiptExpired!==true)deny('ORIGINAL_NOT_EXPIRED');
 // Independent readback must have linked the original OpenClaw nonce to the
 // exact digest and consumed run in scoped PostgreSQL, not just a claimed PASS.
 if(!reviewNonceEvidence||
  reviewNonceEvidence.kind!=='B00106_DURABLE_REVIEW_NONCE_READBACK_V1'||
  reviewNonceEvidence.independentDbAuthenticated!==true||
  reviewNonceEvidence.originalNonceConsumedExactlyOnce!==true||
  reviewNonceEvidence.reviewRunId!==review.reviewRunId||
  reviewNonceEvidence.sourceSha256!==expectedSourceSha256||
  reviewNonceEvidence.reviewDigestSha256!==historical.reviewDigestSha256||
  reviewNonceEvidence.ownerApprovalRecorded!==false||
  reviewNonceEvidence.grantsClaim!==false)
  deny('INDEPENDENT_ORIGINAL_NONCE_READBACK_REQUIRED');
 if(typeof consumeRenewalNonceOnce!=='function')deny('ATOMIC_RENEWAL_NONCE_PORT_REQUIRED');
 const nonce=randomBytes(32).toString('base64url');
 // Fail closed: no signed candidate unless a separate trusted DB custodian
 // actually commits a UNIQUE, purpose-bound nonce and reads it back.
 const consumed=await consumeRenewalNonceOnce({
  kind:'B00106_REVIEW_RENEWAL_NONCE_V1',nonce,reviewRunId:review.reviewRunId,
  sourceSha256:expectedSourceSha256,
  reviewDigestSha256:historical.reviewDigestSha256,nowMs});
 if(!consumed||consumed.kind!=='B00106_RENEWAL_NONCE_ATOMIC_READBACK_V1'||
  consumed.nonce!==nonce||consumed.reviewRunId!==review.reviewRunId||
  consumed.sourceSha256!==expectedSourceSha256||
  consumed.reviewDigestSha256!==historical.reviewDigestSha256||
  consumed.insertedExactlyOnce!==true||consumed.independentDbAuthenticated!==true||
  consumed.replayRejected!==true||consumed.grantsClaim!==false)
  deny('RENEWAL_NONCE_NOT_PROVEN');
 const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,
  sourceCommit:expectedSourceSha256,
  reviewSha256:historical.reviewDigestSha256,
  issuedAtMs:nowMs,expiresAtMs:nowMs+90000};
 const key=Buffer.from(serverReviewSecretBase64url,'base64url');
 const macBase64url=createHmac('sha256',key)
  .update(DOMAIN+canonicalJson(claims)).digest('base64url');
 const renewedReceipt=Object.freeze({...claims,macBase64url});
 verifyB00106OpenClawReviewReceipt({
  review,receipt:renewedReceipt,nowMs,serverReviewSecretBase64url});
 return Object.freeze({kind:'B00106_RENEWED_SOURCE_RECEIPT_CANDIDATE',
  review:Object.freeze({...review}),reviewReceipt:renewedReceipt,
  reviewNonceEvidenceAuthenticated:true,renewalNonceConsumed:true,
  ownerApprovalRecorded:false,grantsOtp:false,grantsClaim:false,
  grantsWorker:false,grantsAck:false,releaseDecision:'NO_GO_OWNER_OTP_REQUIRED'});
}
