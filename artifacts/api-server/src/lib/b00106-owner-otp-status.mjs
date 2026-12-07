// B001-06 DEV: read-only status for existing Owner OTP ports.
// Deliberately separate from the source-SHA-pinned OTP HTTP issue/confirm router.
// This route never reads the review manifest or sends mail/queries DB.
const deny = (reason) => { throw Error('B00106_OTP_STATUS_'+reason); };
const requiredFunctions = [
 'reserveHttpAttemptOnce', 'loadTrustedReview', 'withIssuer',
 'withApprovalReader', 'withApprovalWriter', 'deliverOwnerOtp',
];
export function createB00106OwnerOtpStatusHandler({
 env=process.env, getPorts,
}={}){
 if(typeof getPorts!=='function')deny('CONFIG_PORT_FACTORY_REQUIRED');
 return (req,res)=>{
  res.set('Cache-Control','no-store');
  // This status endpoint is explicitly DEV-only; never expose a PROD path.
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development')
   return res.status(404).json({
    error:'B00106_DEV_ONLY',ownerApprovalRecorded:false,
    grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO',
   });
  if(!req.user||req.user.role!=='super_admin'||
     req.user.companyId!=='default'||
     req.user.authSource!=='supabase_google_identity')
   return res.status(403).json({
    error:'B00106_OWNER_GOOGLE_SESSION_REQUIRED',
    ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
    releaseDecision:'NO_GO',
   });
  let configured=false;
  // A status request MUST NEVER enable any gate or invoke a live
  // provider/DB/SMTP action. Only inspect the server-owned port factory.
  if(env.B00106_OWNER_OTP_ISSUE_ENABLED==='true'&&
     env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED==='true'&&
     // This screen is OTP SOURCE_ONLY, never the durable Owner consent stage.
     // A separate consent stage can create permanent approval evidence,
     // which this client intentionally does not accept.
     env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='false'){
   try{
    const p=getPorts();
    configured=!!p&&requiredFunctions.every(k=>typeof p[k]==='function')&&
     typeof p.serverReviewSecretBase64url==='string'&&
     typeof p.secretBase64url==='string';
   }catch{configured=false}
  }
  return res.status(200).json({
   kind:'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1',
   configured,requiresFreshGoogleLogin:true,
   ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
   releaseDecision:'NO_GO',
  });
 };
}
