// B001-06 DEV read-only Owner OTP status. Separate from the SHA-pinned
// OTP issue/confirm router; never mints HMAC, OTP, Owner consent or release.
// Active review HMAC or independently authenticated historical review plus
// read-only nonce/role preflight is required; status never mints a new receipt.
import {verifyB00106OpenClawReviewReceipt}
 from './b00106-openclaw-review-receipt.mjs';
import {verifyB00106HistoricalReviewEvidence}
 from './b00106-historical-review-evidence.mjs';
import {B00106_DURABLE_REVIEW_KIND,B00106_DURABLE_REVIEW_LIFETIME_MS}
 from './b00106-durable-review-receipt.mjs';

const deny = reason => { throw Error('B00106_OTP_STATUS_'+reason); };
const needed = [
 'reserveHttpAttemptOnce', 'loadTrustedReview', 'withIssuer',
 'withApprovalReader', 'withApprovalWriter', 'deliverOwnerOtp'
];
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const SOURCE_ONLY='SOURCE_ONLY';
const minRemainingReviewMs=30_000;
const consentFields=['kind','ready','writerAuthenticated','readerAuthenticated',
 'ownerApprovalRecorded','grantsClaim','grantsAck','releaseDecision'];
const exact=(value,fields)=>!!value&&typeof value==='object'&&
 !Array.isArray(value)&&Object.keys(value).sort().join('|')===fields.slice().sort().join('|');
const readyConsent=proof=>exact(proof,consentFields)&&
 proof.kind==='B00106_CONSENT_TWO_ROLES_PREFLIGHT'&&
 proof.ready===true&&proof.writerAuthenticated===true&&
 proof.readerAuthenticated===true&&proof.ownerApprovalRecorded===false&&
 proof.grantsClaim===false&&proof.grantsAck===false&&
 proof.releaseDecision==='NO_GO';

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

  let configured=false,priorConsent=null,priorConsentStatus;
  // The old status gate accepted only consent OFF while the issue/confirm
  // router requires consent ON to persist Owner approval: that made an
  // authenticated, durable Owner consent impossible through the UI.
  // Admit BOTH explicitly scoped modes; a real consent-capable flow must
  // additionally authenticate the two dedicated TLS/RLS roles before the
  // UI becomes ready. Unknown/missing flags always fail CLOSED.
  const consentMode=env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED;
  if(env.B00106_OWNER_OTP_ISSUE_ENABLED==='true'&&
     env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED==='true'&&
     (consentMode==='false'||consentMode==='true')&&
     hex64(env.B00106_REVIEW_SOURCE_SHA256)){
   try{
    const ports=getPorts();
    const adequate=!!ports&&needed.every(k=>typeof ports[k]==='function')&&
      (consentMode==='false'||(
       typeof ports.readExistingConfirmedConsent==='function'&&
       typeof ports.preflightConfirmedConsent==='function'&&
       typeof ports.recordConfirmedConsentOnce==='function'))&&
      typeof ports.serverReviewSecretBase64url==='string'&&
      typeof ports.secretBase64url==='string';
    if(adequate){
     if(consentMode==='true'){
      priorConsent=await ports.readExistingConfirmedConsent({
       ownerId:String(req.user.id),googleSubjectId:req.user.authSupabaseId});
      if(priorConsent!==null){
       if(!exact(priorConsent,['sourceSha256','reviewSha256','confirmedAt'])||
          !hex64(priorConsent.sourceSha256)||!hex64(priorConsent.reviewSha256)||
          typeof priorConsent.confirmedAt!=='string'||
          !Number.isFinite(Date.parse(priorConsent.confirmedAt)))
        deny('EXISTING_CONSENT_READBACK_INVALID');
       priorConsentStatus=priorConsent.sourceSha256===env.B00106_REVIEW_SOURCE_SHA256
        ?'RECORDED_REVIEW_UNVERIFIED':'RECORDED_DIFFERENT_SOURCE';
      }
     }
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
        ((receipt.kind==='B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1'&&
          receipt.expiresAtMs-receipt.issuedAtMs===90_000&&
          (receipt.expiresAtMs-timestamp>=minRemainingReviewMs||
           (env.B00106_REVIEW_RENEWAL_ENABLED==='true'&&
            env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false'&&
            receipt.expiresAtMs<=timestamp)))||
         (receipt.kind===B00106_DURABLE_REVIEW_KIND&&
          receipt.expiresAtMs-receipt.issuedAtMs===B00106_DURABLE_REVIEW_LIFETIME_MS&&
          receipt.expiresAtMs>timestamp))){
      const staleLegacy=receipt.kind==='B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1'&&
       receipt.expiresAtMs<=timestamp;
      const verified=staleLegacy?verifyB00106HistoricalReviewEvidence({
       review,receipt,expectedSourceSha256:env.B00106_REVIEW_SOURCE_SHA256,
       nowMs:timestamp,serverReviewSecretBase64url:ports.serverReviewSecretBase64url
      }):verifyB00106OpenClawReviewReceipt({
       review,receipt,nowMs:timestamp,
       serverReviewSecretBase64url:ports.serverReviewSecretBase64url,
       runtimeGitSha:process.env.NODE_ENV==='test'?env.__testRuntimeGitSha:undefined
      });
      const renewedPreflight=staleLegacy&&typeof ports.preflightReviewRenewal==='function'
       ?await ports.preflightReviewRenewal():null;
      const renewalReady=!staleLegacy||(
       exact(renewedPreflight,['ready','grantsClaim'])&&
       renewedPreflight.ready===true&&renewedPreflight.grantsClaim===false);
      const reviewReady=renewalReady&&verified.cryptographicReceiptMacMatched===true&&
       verified.ownerApprovalRecorded===false&&
       verified.grantsClaim===false&&verified.grantsAck===false;
      if(priorConsent!==null){
       // History is not a new authorization. Even an exact match must not
       // issue another one-shot ticket or grant execution.
       if(reviewReady&&priorConsentStatus!=='RECORDED_DIFFERENT_SOURCE')
        priorConsentStatus=priorConsent.reviewSha256===verified.reviewDigestSha256
         ?'RECORDED_SAME_REVIEW':'RECORDED_DIFFERENT_REVIEW';
       configured=false;
      }else if(reviewReady&&consentMode==='true'){
       // One read-only, independent DEV DB preflight. Never infer a
       // usable consent writer/reader from env flags or callable ports.
       // The issue/confirm handler repeats this same guard before OTP DML.
       const consent=await ports.preflightConfirmedConsent();
       configured=readyConsent(consent);
      }else configured=reviewReady&&consentMode==='false';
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
   ...(priorConsentStatus?{priorConsentStatus,priorConsentConfirmedAt:priorConsent.confirmedAt}:{}),
   ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
   releaseDecision:'NO_GO'
  });
 };
}
