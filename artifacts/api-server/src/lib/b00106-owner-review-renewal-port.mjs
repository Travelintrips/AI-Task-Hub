// DEV-only composition: immutable OpenClaw review -> fresh short-lived receipt.
// Server-internal; no new HTTP endpoint, model call, credential or worker authority.
import {verifyB00106HistoricalReviewEvidence} from './b00106-historical-review-evidence.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {readB00106OriginalReviewNonce} from './b00106-review-original-nonce-reader.mjs';
import {prepareB00106ReviewRenewalCandidate} from './b00106-review-renewal.mjs';
import {createB00106RenewalNoncePort,
 preflightB00106RenewalNonceRoles} from './b00106-review-renewal-db.mjs';
const deny=s=>{throw Error('B00106_OWNER_RENEWAL_PORT_'+s)};
export function createB00106OwnerReviewRenewalPort({
 loadHistoricalReview,loadCurrentReview,withReader,withWriter,serverReviewSecretBase64url,
 expectedSourceSha256,env=process.env,now=Date.now
}={}){
 if(typeof loadHistoricalReview!=='function'||typeof loadCurrentReview!=='function'||
  typeof withReader!=='function'||
  typeof withWriter!=='function'||typeof now!=='function')
  deny('TRUSTED_SERVER_PORTS_REQUIRED');
 const activeReview=()=>{
  // Only the existing root-owned strict reader may return an active V1 or V2.
  // A stale V1 falls through to the independently audited renewal path.
  try {
   const proof=loadCurrentReview();
   if(proof?.review?.sourceCommit!==expectedSourceSha256||
      proof?.reviewReceipt?.sourceCommit!==expectedSourceSha256)
     return null;
   return Object.freeze({review:proof.review,reviewReceipt:proof.reviewReceipt});
  }catch{return null}
 };
 const enabled=()=>env.NODE_ENV==='development'&&env.APP_ENV==='development'&&
  env.B00106_REVIEW_RENEWAL_ENABLED==='true'&&
  env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false';
 const archived=()=>{
  if(!enabled())deny('DEFAULT_OFF');
  const review=loadHistoricalReview(),timestamp=now();
  if(!review?.review||!review?.reviewReceipt)deny('ARCHIVE_UNAVAILABLE');
  const proof=verifyB00106HistoricalReviewEvidence({
   review:review.review,receipt:review.reviewReceipt,
   expectedSourceSha256,serverReviewSecretBase64url,nowMs:timestamp});
  if(proof.cryptographicReceiptMacMatched!==true||proof.grantsClaim!==false)
   deny('ARCHIVE_NOT_AUTHENTICATED');
  return {...review,timestamp,proof};
 };
 const originalNonce=async({review,proof})=>{
  let reader;
  try{
   reader=await withReader();
   await reader.query('BEGIN READ ONLY');
   return await readB00106OriginalReviewNonce({
    client:reader,reviewRunId:review.reviewRunId,
    sourceSha256:expectedSourceSha256,
    reviewDigestSha256:proof.reviewDigestSha256});
  }finally{
   if(reader){await reader.query('ROLLBACK').catch(()=>{});await reader.end().catch(()=>{})}
  }
 };
 const withWriterForRenewal=()=>withWriter();
 const withReaderForRenewal=()=>withReader();
 const consumeRenewalNonceOnce=createB00106RenewalNoncePort({
  withWriter:withWriterForRenewal,withReader:withReaderForRenewal,env});
 return Object.freeze({
  // Readiness must NEVER mint a nonce, sign a receipt, send mail or approve.
  preflightReviewRenewal:async()=>{
   if(!enabled())deny('DEFAULT_OFF');
   if(activeReview())return Object.freeze({ready:true,grantsClaim:false});
   const {review,proof}=archived();
   if(proof.originalReceiptExpired!==true)
    return Object.freeze({ready:true,grantsClaim:false});
   await originalNonce({review,proof});
   return preflightB00106RenewalNonceRoles({
    withWriter:withWriterForRenewal,withReader:withReaderForRenewal,env});
  },
  loadTrustedReview:async({phase}={})=>{
   if(!['issue','confirm','status'].includes(phase))deny('KNOWN_PHASE_REQUIRED');
   if(!enabled())deny('DEFAULT_OFF');
   const current=activeReview();
   if(current)return current;
   const {review,reviewReceipt,timestamp,proof}=archived();
   if(phase==='status')return Object.freeze({review,reviewReceipt});
   if(proof.originalReceiptExpired!==true){
    verifyB00106OpenClawReviewReceipt({
     review,receipt:reviewReceipt,nowMs:timestamp,serverReviewSecretBase64url});
    return Object.freeze({review,reviewReceipt});
   }
   const evidence=await originalNonce({review,proof});
   const renewed=await prepareB00106ReviewRenewalCandidate({
    review,receipt:reviewReceipt,expectedSourceSha256,
    serverReviewSecretBase64url,reviewNonceEvidence:evidence,
    consumeRenewalNonceOnce,nowMs:timestamp,env});
   if(renewed?.ownerApprovalRecorded!==false||renewed.grantsClaim!==false||
    renewed.grantsWorker!==false||renewed.grantsAck!==false)
    deny('RENEWAL_GRANTED_AUTHORITY');
   return Object.freeze({review:renewed.review,reviewReceipt:renewed.reviewReceipt});
  }
 });
}
