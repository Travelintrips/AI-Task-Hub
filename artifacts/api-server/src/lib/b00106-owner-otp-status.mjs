// B001-06 DEV read-only Owner OTP status. Separate from the SHA-pinned
// OTP issue/confirm router; never mints HMAC, OTP, Owner consent or release.
// A configured transport is NOT ready unless its existing root-held source
// review HMAC validates NOW and has enough remaining life for Google step-up.
import {verifyB00106OpenClawReviewReceipt}
 from './b00106-openclaw-review-receipt.mjs';

const deny = reason => { throw Error('B00106_OTP_STATUS_'+reason); };
const needed = [
 'reserveHttpAttemptOnce', 'loadTrustedReview', 'withIssuer',
 'withApprovalReader', 'withApprovalWriter', 'deliverOwnerOtp'
];
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const SOURCE_ONLY='SOURCE_ONLY';
const minRemainingReviewMs=30_000;

export function createB00106OwnerOtpStatusHandler({
 env=process.env,getPorts,now=()=>Date.now()
}={}){
 if(typeof getPorts!=='function'||typeof now!=='function')
  deny('SCOPED_PORTS_AND_CLOCK_REQUIRED');
 return async (req,res)=>{
  res.set('Cache-Control','no-store');
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development')
   return res.status(404).json({
    error:'B00106_DEV_ONLY',ownerApprovalRecorded:false,
    grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'
   });
  if(!req.user||req.user.role!=='super_admin'||
     (req.user.companyId!=='default'&&req.user.companyId!==null)||
     req.user.authSource!=='supabase_google_identity')
   return res.status(403).json({
    error:'B00106_OWNER_GOOGLE_SESSION_REQUIRED',
    ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
    releaseDecision:'NO_GO'
   });

  let configured=false;
  // Never invoke any protected port at all unless BOTH OTP gates are on
  // and durable Owner consent is explicitly OFF. This is SOURCE_ONLY UI.
  if(env.B00106_OWNER_OTP_ISSUE_ENABLED==='true'&&
     env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED==='true'&&
     env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='false'&&
     hex64(env.B00106_REVIEW_SOURCE_SHA256)){
   try{
    const ports=getPorts();
    const adequate=!!ports&&needed.every(k=>typeof ports[k]==='function')&&
      typeof ports.serverReviewSecretBase64url==='string'&&
      typeof ports.secretBase64url==='string';
    if(adequate){
     // Only the existing trusted root-owned review file reader is used.
     // It performs POSIX custody/source/HMAC/expiry verification itself;
     // recheck cryptography before exposing an actionable Owner button.
     const proof=await ports.loadTrustedReview({phase:'status'});
     const review=proof?.review,receipt=proof?.reviewReceipt;
     const timestamp=now();
     if(Number.isSafeInteger(timestamp)&&timestamp>0&&
        review?.scope===SOURCE_ONLY&&
        review?.verdict==='PASS_SCOPED_SOURCE_ONLY'&&
        review?.sourceCommit===env.B00106_REVIEW_SOURCE_SHA256&&
        receipt?.sourceCommit===env.B00106_REVIEW_SOURCE_SHA256&&
        Number.isSafeInteger(receipt?.issuedAtMs)&&
        Number.isSafeInteger(receipt?.expiresAtMs)&&
        receipt.expiresAtMs-receipt.issuedAtMs===90_000&&
        receipt.expiresAtMs-timestamp>=minRemainingReviewMs){
      const verified=verifyB00106OpenClawReviewReceipt({
       review,receipt,nowMs:timestamp,
       serverReviewSecretBase64url:ports.serverReviewSecretBase64url
      });
      configured=verified.cryptographicReceiptMacMatched===true&&
       verified.ownerApprovalRecorded===false&&
       verified.grantsClaim===false&&verified.grantsAck===false;
     }
    }
   }catch{
    // Invalid/stale/missing root review, bad MAC, unbound port or other
    // unavailable trust proof must fail CLOSED. No secrets in HTTP reply.
    configured=false;
   }
  }
  return res.status(200).json({
   kind:'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1',
   configured,requiresFreshGoogleLogin:true,
   ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
   releaseDecision:'NO_GO'
  });
 };
}
