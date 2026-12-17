// CST-DEV B001-06: composable HTTP issue/confirm handler.
// Server-only ports MUST provide provider-verified Owner, trusted OpenClaw
// review and issuer PostgreSQL connection. No live mount or deployment here.
import {Router} from 'express';
import {inspectB00106OwnerIssueHttpRequest} from './b00106-owner-http-guard.mjs';
import {issueB00106SingleOwnerOtp,inspectB00106SingleOwnerOtpOnce} from './b00106-single-owner-otp.mjs';
import {makeB00106OwnerIssueReservationPort} from './b00106-owner-otp-issue-db.mjs';
import {reserveB00106OwnerAttemptOnce} from './b00106-single-owner-db-attempt.mjs';
import {readB00106OwnerOtpAttemptEvidence,
 inspectB00106OtpAttemptReaderReady,inspectB00106ApprovalEvidenceWriterReady,
 appendB00106ApprovalEvidenceWithReadbackOnce} from './b00106-owner-approval-evidence.mjs';
const deny=x=>{throw Error('B00106_OWNER_HTTP_HANDLER_'+x)};
const reply=(res,status,error)=>res.status(status).json({error,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'});
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const extraConfirmKeys=['csrf','googleAccessToken','consent','ticket','otp'];
const GET_REVIEW_FIELDS=['review','reviewReceipt'];
export function createB00106OwnerOtpHttpRouter({
 requireAuth,verifyOwner,loadTrustedReview,withIssuer,withApprovalReader,
 withApprovalWriter,deliverOwnerOtp,recordConfirmedConsentOnce,
 preflightConfirmedConsent,reserveHttpAttemptOnce,
 serverReviewSecretBase64url,secretBase64url,
 env=process.env,now=Date.now
}={}){
 const router=Router();
 if(typeof requireAuth!=='function')deny('EXISTING_REQUIRE_AUTH_REQUIRED');
 const enabled=()=>env.NODE_ENV==='development'&&env.APP_ENV==='development'&&
  env.B00106_OWNER_OTP_ISSUE_ENABLED==='true'&&
  env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED==='true';
 const complete=()=>typeof reserveHttpAttemptOnce==='function'&&
  typeof verifyOwner==='function'&&typeof loadTrustedReview==='function'&&
  typeof withIssuer==='function'&&typeof withApprovalReader==='function'&&
  typeof withApprovalWriter==='function'&&
  typeof deliverOwnerOtp==='function'&&
  (env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='true'||
   (typeof recordConfirmedConsentOnce==='function'&&
    typeof preflightConfirmedConsent==='function'))&&
  typeof serverReviewSecretBase64url==='string'&&
  typeof secretBase64url==='string'&&typeof now==='function';
 const handler=(phase)=>async(req,res)=>{
  res.set('Cache-Control','no-store');
  // Check OFF gate first, before any reviewer, DB or email actions.
  if(!enabled())return reply(res,404,'B00106_DEV_OTP_HTTP_DISABLED');
  if(!complete())return reply(res,503,'B00106_TRUSTED_SERVER_PORTS_NOT_BOUND');
  const body=req.body;
  let shape;
  try{
   const common=phase==='confirm'&&exact(body,extraConfirmKeys)
    ?{csrf:body.csrf,googleAccessToken:body.googleAccessToken,consent:body.consent}
    :body;
   shape=inspectB00106OwnerIssueHttpRequest({
    method:req.method,headers:req.headers,body:common,appUser:req.user,env
   });
   if(phase==='confirm'&&(!exact(body,extraConfirmKeys)||
      typeof body.ticket!=='string'||body.ticket.length<60||
      body.ticket.length>4096||typeof body.otp!=='string'||!/^[0-9]{8}$/.test(body.otp)))
    deny('EXACT_CONFIRM_BODY_REQUIRED');
  }catch{return reply(res,403,'B00106_OWNER_REQUEST_DENIED')}
  let client,independentReader,approvalWriter;
  try{
   // An atomic server-owned limiter must charge every syntactically valid
   // issue/confirm request, including invalid Google/review/OTP attempts.
   // Never accept limiter evidence from browser input or process-local memory.
   const limited=await reserveHttpAttemptOnce({
    phase,sessionToken:req.headers.authorization?.slice(7),
    ownerId:String(req.user.id),nowMs:now()
   });
   if(limited!==true)return reply(res,429,'B00106_OWNER_OTP_RATE_LIMITED');
   // This callback MUST call live Supabase getUser and unique active DB Owner
   // matching signed requireAuth JWT; a callback result is never accepted
   // from HTTP JSON. It returns a verified server-only app context.
   const owner=await verifyOwner({req,googleAccessToken:shape.googleAccessToken});
   if(!owner||typeof owner!=='object'||!owner.user||
    String(owner.user.id)!==String(req.user.id)||
    owner.user.email!==req.user.email||
    typeof owner.sessionToken!=='string'||owner.sessionToken.length<48||
    owner.sessionToken!==req.headers.authorization?.slice(7)||
    owner.verifiedGoogleOwner!==true)
    deny('GOOGLE_OWNER_NOT_AUTHENTICATED');
   // The new consent step requires fresh Google evidence supplied only by the
   // live getUser + active-Owner server callback, never by request JSON.
   if(env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='true'&&
     (!owner.googleIdentityProof||
      owner.googleIdentityProof.verifiedGoogleOwner!==true))
    deny('FRESH_GOOGLE_CONSENT_PROOF_REQUIRED');
   // REVIEW MUST be fetched by trusted server—not request body or Owner.
   const review=await loadTrustedReview({owner,phase});
   if(!exact(review,GET_REVIEW_FIELDS))deny('TRUSTED_REVIEW_MISSING');
   // Existing OTP source independently validates review receipt HMAC and
   // policy binding, before reserving the issue or attempt.
   const context={user:owner.user,sessionToken:owner.sessionToken,
    review:review.review,reviewReceipt:review.reviewReceipt,
    serverReviewSecretBase64url,secretBase64url,env,nowMs:now()};
   // Fail closed BEFORE any one-shot issuance OR confirmation attempt.
   // Both dedicated consent roles must actually LOGIN and prove TLS/RLS;
   // a configured but NOLOGIN role must not consume an OTP or send mail.
   if(env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='true'){
    const consentReady=await preflightConfirmedConsent();
    if(!exact(consentReady,['kind','ready','writerAuthenticated',
      'readerAuthenticated','ownerApprovalRecorded','grantsClaim',
      'grantsAck','releaseDecision'])||
     consentReady.kind!=='B00106_CONSENT_TWO_ROLES_PREFLIGHT'||
     consentReady.ready!==true||
     consentReady.writerAuthenticated!==true||
     consentReady.readerAuthenticated!==true||
     consentReady.ownerApprovalRecorded!==false||
     consentReady.grantsClaim!==false||consentReady.grantsAck!==false||
     consentReady.releaseDecision!=='NO_GO')
     deny('CONFIRMED_CONSENT_ROLES_NOT_READY');
   }
   if(phase==='issue'){
    // Do not burn the sole issuance or send mail when the independent
    // reader is unavailable: validate its role/RLS before the INSERT.
    independentReader=await withApprovalReader();
    if(!independentReader||typeof independentReader.query!=='function'||
     typeof independentReader.end!=='function')deny('INDEPENDENT_READ_ONLY_CLIENT_REQUIRED');
    const ready=await inspectB00106OtpAttemptReaderReady({client:independentReader});
    if(ready.ready!==true)deny('INDEPENDENT_ATTEMPT_READER_NOT_READY');
    await independentReader.end();
    independentReader=null;
    // Never send a one-shot OTP when the append-only writer is unavailable.
    approvalWriter=await withApprovalWriter();
    if(!approvalWriter||typeof approvalWriter.query!=='function'||
      typeof approvalWriter.end!=='function')deny('APPROVAL_WRITER_CLIENT_REQUIRED');
    const writerReady=await inspectB00106ApprovalEvidenceWriterReady({client:approvalWriter});
    if(writerReady.ready!==true)deny('APPROVAL_WRITER_NOT_READY');
    await approvalWriter.end();approvalWriter=null;
    client=await withIssuer();
    if(!client||typeof client.query!=='function'||typeof client.end!=='function')
     deny('SCOPED_ISSUER_CLIENT_REQUIRED');
    const port=makeB00106OwnerIssueReservationPort({client,nowMs:context.nowMs});
    const deliver=await deliverOwnerOtp({owner});
    if(typeof deliver!=='function')deny('TRUSTED_EMAIL_PORT_REQUIRED');
    const result=await issueB00106SingleOwnerOtp({...context,
      reserveIssueOnce:port,deliverOtp:deliver});
    return res.status(200).json({kind:result.kind,
      ticket:result.ticket,expiresAt:result.expiresAt,
      ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
      releaseDecision:'NO_GO_OWNER_OTP_SOURCE_ONLY'});
   }
   client=await withIssuer();
   if(!client||typeof client.query!=='function'||typeof client.end!=='function')
    deny('SCOPED_ISSUER_CLIENT_REQUIRED');
   const result=await inspectB00106SingleOwnerOtpOnce({...context,
    ticket:body.ticket,otp:body.otp,
    reserveAttemptOnce:record=>reserveB00106OwnerAttemptOnce({client,record}),
    readAttemptOnce:async record=>{
     independentReader=await withApprovalReader();
     if(!independentReader||typeof independentReader.query!=='function'||
      typeof independentReader.end!=='function')deny('INDEPENDENT_READ_ONLY_CLIENT_REQUIRED');
     return readB00106OwnerOtpAttemptEvidence({client:independentReader,record});
    },
    googleIdentityProof:owner.googleIdentityProof,
    recordConfirmedConsentOnce:env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='true'
     ?recordConfirmedConsentOnce:undefined,
    appendApprovalEvidenceOnce:async evidence=>{
     if(!independentReader)deny('INDEPENDENT_READER_REQUIRED_FOR_APPROVAL');
     approvalWriter=await withApprovalWriter();
     if(!approvalWriter||typeof approvalWriter.query!=='function'||
       typeof approvalWriter.end!=='function')deny('APPROVAL_WRITER_CLIENT_REQUIRED');
     return appendB00106ApprovalEvidenceWithReadbackOnce({
      writerClient:approvalWriter,readerClient:independentReader,evidence
     });
    }});
   return res.status(200).json({kind:result.kind,
    otpPortReportedConsumed:result.otpPortReportedConsumed,
    otpIndependentlyDbVerified:result.otpIndependentlyDbVerified,
    approvalEvidenceStored:result.approvalEvidenceStored,
    consentEvidenceStored:result.consentEvidenceStored===true,
    ownerApprovalRecorded:result.ownerApprovalRecorded===true,
    grantsClaim:false,grantsAck:false,
    releaseDecision:result.ownerApprovalRecorded===true
     ?'NO_GO_RELEASE_SEPARATELY_AUTHORIZED':
      'NO_GO_INDEPENDENT_APPROVAL_EVENT_NOT_RECORDED'});
  }catch{
   return reply(res,403,'B00106_OWNER_OTP_DENIED');
  }finally{
   if(approvalWriter&&typeof approvalWriter.end==='function')
    await approvalWriter.end().catch(()=>{});
   if(independentReader&&typeof independentReader.end==='function')
    await independentReader.end().catch(()=>{});
   if(client)await client.end().catch(()=>{});
  }
 };
 router.post('/issue',requireAuth,handler('issue'));
 router.post('/confirm',requireAuth,handler('confirm'));
 return router;
}
