import {replacementOtpPolicy} from './b00106-replacement-reissue-policy.mjs';
// CST-DEV recovery OTP composition. Live only with reviewed image and DEV flag.
// Reuses existing Google Owner/SMTP/rate ports and purpose-scoped ledger.
// The server-owned runtime binding provides independent live connections.
// No event14, claim, execution or ACK authority.
import {isB00106RecoveryLiveEnabled} from './b00106-recovery-runtime-gate.mjs';
import {isB00106SuccessorLiveEnabled,isB00106ReplacementOtpLiveEnabled} from './b00106-successor-runtime-gate.mjs';
import {deriveSuccessorManifest,requireCurrentSuccessorAuthorization,requireCurrentReplacementOtpAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {SUCCESSOR_ACTION} from './b00106-successor-reservation.mjs';
import {REPLACEMENT_ACTION,REPLACEMENT_ID} from './b00106-replacement-generation.mjs';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {B00106_RECOVERY_OWNER_OTP_ACTION as OLD_ACTION,issueB00106RecoveryOwnerOtp,
 confirmB00106RecoveryOwnerOtpOnce,issueB00106SuccessorOwnerOtp,confirmB00106SuccessorOwnerOtpOnce,issueB00106ReplacementOwnerOtp,confirmB00106ReplacementOwnerOtpOnce} from './b00106-v2-owner-command-otp.mjs';
import {reserveB00106RecoveryIssueOnce,consumeB00106RecoveryAttemptOnce,
 readB00106RecoveryIssue,readB00106RecoveryAttempt,recordB00106RecoveryConfirmation,
 readB00106RecoveryConfirmation,reserveB00106SuccessorIssueOnce,consumeB00106SuccessorAttemptOnce,
 readB00106SuccessorIssue,readB00106SuccessorAttempt,recordB00106SuccessorConfirmation,
 readB00106SuccessorConfirmation,reserveB00106ReplacementIssueOnce,consumeB00106ReplacementAttemptOnce,
 recordB00106ReplacementConfirmation,readB00106ReplacementIssue,readB00106ReplacementAttempt,readB00106ReplacementConfirmation} from './b00106-v2-action-ledger-port.mjs';
const HOST='dev-ai-task.cstlogistic.co.id',ORIGIN='https://'+HOST;
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&
 Buffer.from(x,'base64url').toString('base64url')===x&&Buffer.from(x,'base64url').length===32;
const globalOwner=u=>u?.role==='super_admin'&&(u.companyId===null||u.companyId==='default');
const safeUser=u=>globalOwner(u)&&u.authSource==='supabase_google_identity';
const token=req=>typeof req.headers?.authorization==='string'&&
 /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(req.headers.authorization)&&
 req.headers.authorization.length>=55&&req.headers.authorization.length<=8500?
 req.headers.authorization.slice(7):null;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&
 Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const csrf=(jwt,secret,successor=false,replacement=false)=>createHmac('sha256',Buffer.from(secret,'base64url'))
 .update((replacement?'CST_DEV_B00106_REPLACEMENT_HTTP_CSRF_V1\n':successor?'CST_DEV_B00106_SUCCESSOR_HTTP_CSRF_V1\n':'CST_DEV_B00106_RECOVERY_HTTP_CSRF_V1\n')+jwt).digest('base64url');
const flags={sourceOnly:true,ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
 grantsAck:false,releaseDecision:'NO_GO_RECOVERY_EXECUTION_SEPARATELY_AUTHORIZED'};
const deny=(res,http,error)=>res.status(http).json({error,...flags});
const fixtureOnly=()=>process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.NODE_ENV==='test'&&
 process.env.APP_ENV==='development';
function active(env,successor,replacement=false){if(replacement)return env===process.env&&isB00106ReplacementOtpLiveEnabled(env)&&key(env.B00106_OWNER_CSRF_SECRET_BASE64URL);return ((fixtureOnly()&&(!successor||process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED==='true'))||
 env===process.env&&(successor?isB00106SuccessorLiveEnabled(env):isB00106RecoveryLiveEnabled(env)))&&
 env.NODE_ENV==='development'&&env.APP_ENV==='development'&&
 env[successor?'B00106_SUCCESSOR_OTP_HTTP_ENABLED':'B00106_RECOVERY_OTP_HTTP_ENABLED']==='true'&&
 env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false'&&key(env.B00106_OWNER_CSRF_SECRET_BASE64URL)}
function validPorts(p){return p&&key(p.secretBase64url)&&
 /^[a-f0-9]{40}$/.test(p.candidateSha??'')&&
 ['readCurrentSnapshot','readCurrentReview','preflightLedger','reserveHttpAttemptOnce',
 'withIssuer','withConsentWriter','withReader','deliverOwnerOtp'].every(k=>typeof p[k]==='function')}
async function persistAndRead(p,record,kind,successor=false,replacement=false,authority){
 let writer,reader;
 try{
  writer=await (kind==='confirm'?p.withConsentWriter():p.withIssuer());
  const write=replacement?(kind==='issue'?reserveB00106ReplacementIssueOnce:kind==='confirm'?recordB00106ReplacementConfirmation:consumeB00106ReplacementAttemptOnce):successor?
   (kind==='issue'?reserveB00106SuccessorIssueOnce:kind==='confirm'?recordB00106SuccessorConfirmation:consumeB00106SuccessorAttemptOnce):
   (kind==='issue'?reserveB00106RecoveryIssueOnce:kind==='confirm'?recordB00106RecoveryConfirmation:consumeB00106RecoveryAttemptOnce);
  const saved=await write({client:writer,record,...(replacement?{authority}:{})});
  if(saved?.accepted!==true||saved.rowCount!==1)return {accepted:false,rowCount:0};
  await writer.end();const previousWriter=writer;writer=null;
  const read=replacement?(kind==='issue'?readB00106ReplacementIssue:kind==='confirm'?readB00106ReplacementConfirmation:readB00106ReplacementAttempt):successor?
   (kind==='issue'?readB00106SuccessorIssue:kind==='confirm'?readB00106SuccessorConfirmation:readB00106SuccessorAttempt):
   (kind==='issue'?readB00106RecoveryIssue:kind==='confirm'?readB00106RecoveryConfirmation:readB00106RecoveryAttempt);
  const refreshedReview=replacement?await p.readCurrentReview():null;
  reader=await p.withReader();
  if(reader===previousWriter)throw Error('B00106_RECOVERY_INDEPENDENT_CLIENT_REQUIRED');
  // Read the short-lived checkpoint AFTER queue admission, not before.
  const refreshed=replacement?{reviewEvidence:refreshedReview,checkpoint:await p.readCurrentSnapshot()}:undefined;
  const proof=await read({client:reader,record,...(replacement?{authority:refreshed}:{})});
  if(proof?.exactMatch!==true||proof.recordKind!==kind||proof.grantsClaim!==false||
     proof.ownerApprovalRecorded!==false)throw Error('B00106_RECOVERY_READBACK_DENIED');
  return {accepted:true,rowCount:1};
 }finally{
  if(writer)await writer.end();
  if(reader)await reader.end();
 }
}
function createGenerationOtpHandlers({env=process.env,getPorts,verifyOwner,now=Date.now}={},successor=false,replacement=false){
 const ACTION=replacement?REPLACEMENT_ACTION:successor?SUCCESSOR_ACTION:OLD_ACTION;
 const STATUS_KIND=replacement?'B00106_REPLACEMENT_OTP_STATUS':successor?'B00106_SUCCESSOR_OTP_STATUS':'B00106_RECOVERY_OTP_STATUS';
 const CSRF_HEADER=successor?'x-b00106-successor-csrf':'x-b00106-recovery-csrf';
 const issueOtp=replacement?issueB00106ReplacementOwnerOtp:successor?issueB00106SuccessorOwnerOtp:issueB00106RecoveryOwnerOtp;
 const confirmOtp=replacement?confirmB00106ReplacementOwnerOtpOnce:successor?confirmB00106SuccessorOwnerOtpOnce:confirmB00106RecoveryOwnerOtpOnce;
 if(typeof getPorts!=='function'||typeof verifyOwner!=='function'||typeof now!=='function')
  throw Error('B00106_RECOVERY_TRUSTED_PORTS_REQUIRED');
 const status=async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!active(env,successor,replacement))return deny(res,404,successor?'B00106_SUCCESSOR_DEFAULT_OFF':'B00106_RECOVERY_DEFAULT_OFF');
  const jwt=token(req);
  if(!jwt||!globalOwner(req.user))return deny(res,403,'B00106_RECOVERY_OWNER_REQUIRED');
  try{
   const p=await getPorts();
   if(!validPorts(p)||(successor&&(typeof p.reserveConfirmedSuccessor!=='function'||(!fixtureOnly()&&typeof p.readConfirmedSuccessorReservation!=='function')))||(fixtureOnly()&&await p.preflightLedger()!==true))
    return deny(res,503,'B00106_RECOVERY_PORTS_NOT_READY');
   if(!fixtureOnly()||(successor&&typeof p.readLedgerState==='function')){
    if(typeof p.readLedgerState!=='function')return deny(res,503,'B00106_RECOVERY_LEDGER_UNAVAILABLE');
    const state=await p.readLedgerState();
    const reissue=replacement?replacementOtpPolicy(state):null;
    if(state.confirmations===1||(replacement&&reissue.terminal)||(!successor&&state.attempts===1)){
     // Never mutate on GET. A confirmed V4 is not a reserved successor
     // until the exact live independent observer says it is.
     let successorReserved=false;
     if(successor&&state.confirmations===1){
      try{
       const readback=await p.readConfirmedSuccessorReservation();
       successorReserved=readback?.independentReservationVerified===true&&
        readback.grantsClaim===false&&readback.grantsExecution===false&&readback.grantsAck===false;
      }catch{}
     }
     return res.status(200).json({kind:STATUS_KIND,configured:false,
      action:ACTION,candidateSha:p.candidateSha,...flags,sourceOnly:fixtureOnly(),
      confirmationRecorded:state.confirmations===1,attemptConsumed:true,
      ...(successor?{successorReserved,reservationPending:state.confirmations===1&&!successorReserved}:{})});
    }
    const review=await p.readCurrentReview({candidateSha:p.candidateSha});
    const checkpoint=await p.readCurrentSnapshot();
    if(replacement)requireCurrentReplacementOtpAuthorization({checkpoint,reviewEvidence:review});
    else if(successor&&!fixtureOnly())requireCurrentSuccessorAuthorization({checkpoint,reviewEvidence:review,authorizationManifest:deriveSuccessorManifest(checkpoint,review),requireUnreserved:true});
    return res.status(200).json({kind:STATUS_KIND,configured:replacement?(reissue.mayIssue||reissue.mayConfirm):!successor||state.attempts===0,
     action:ACTION,candidateSha:p.candidateSha,csrf:csrf(jwt,env.B00106_OWNER_CSRF_SECRET_BASE64URL,successor,replacement),
     ...flags,sourceOnly:fixtureOnly(),issueAlreadyReserved:replacement?reissue.issueAlreadyReserved:state.issues===1,
     ...(successor?{activeExpiresAt:state.active_expires_at??null,attemptConsumed:state.attempts===1,
       retryAfterExpiry:replacement?reissue.retryAfterExpiry:state.issues===1,...(replacement&&state.recent_issues!==undefined?{cooldownActive:state.issues===0&&!reissue.terminal&&state.recent_issues>=2}:{}),previousGenerations:state.total_issues-state.issues}:{})});
   }
   return res.status(200).json({kind:STATUS_KIND+'_SOURCE_ONLY',configured:true,
    action:ACTION,candidateSha:p.candidateSha,csrf:csrf(jwt,env.B00106_OWNER_CSRF_SECRET_BASE64URL,successor,replacement),...flags});
  }catch(e){return deny(res,503,e?.message==='B00106_APPROVAL_READER_TLS_BUSY'?'B00106_OTP_READER_BUSY':'B00106_RECOVERY_PORTS_NOT_READY')}
 };
 const operation=phase=>async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!active(env,successor,replacement))return deny(res,404,successor?'B00106_SUCCESSOR_DEFAULT_OFF':'B00106_RECOVERY_DEFAULT_OFF');
  const jwt=token(req),b=req.body;
  if(!jwt||!safeUser(req.user)||req.method!=='POST'||req.headers.host!==HOST||
    req.headers.origin!==ORIGIN||req.headers['sec-fetch-site']==='cross-site'||
    (req.headers['x-forwarded-host']&&req.headers['x-forwarded-host']!==HOST)||
    !exact(b,phase==='issue'?['csrf','googleAccessToken','explicitAction']:
      ['csrf','googleAccessToken','explicitAction','ticket','otp'])||b.explicitAction!==ACTION||
    typeof b.googleAccessToken!=='string'||b.googleAccessToken.length<20||b.googleAccessToken.length>8192||
    !same(req.headers[CSRF_HEADER],b.csrf)||
    !same(b.csrf,csrf(jwt,env.B00106_OWNER_CSRF_SECRET_BASE64URL,successor,replacement)))
   return deny(res,403,'B00106_RECOVERY_REQUEST_DENIED');
  if(phase==='confirm'&&(typeof b.ticket!=='string'||b.ticket.length>4096||
    typeof b.otp!=='string'||!/^[0-9]{8}$/.test(b.otp)))
   return deny(res,400,'B00106_RECOVERY_CONFIRM_SHAPE_DENIED');
  try{
   const p=await getPorts();
   if(!validPorts(p)||(successor&&(typeof p.reserveConfirmedSuccessor!=='function'||(!fixtureOnly()&&typeof p.readConfirmedSuccessorReservation!=='function')))||(fixtureOnly()&&await p.preflightLedger()!==true))
    return deny(res,503,'B00106_RECOVERY_PORTS_NOT_READY');
   if(!fixtureOnly()||(successor&&typeof p.readLedgerState==='function')){
    if(typeof p.readLedgerState!=='function')return deny(res,503,'B00106_RECOVERY_LEDGER_UNAVAILABLE');
    const state=await p.readLedgerState();
    const reissue=replacement?replacementOtpPolicy(state):null;
    if(replacement?!(phase==='issue'?reissue.mayIssue:reissue.mayConfirm):
      (state.attempts!==0||state.confirmations!==0||(phase==='issue'?state.issues!==0:state.issues!==1)))
     return deny(res,409,'B00106_RECOVERY_ONE_SHOT_STATE_DENIED');
   }
   const owner=await verifyOwner({req,googleAccessToken:b.googleAccessToken});
   if(owner?.verifiedGoogleOwner!==true||owner.googleIdentityProof?.verifiedGoogleOwner!==true||
     !safeUser(owner.user)||String(owner.user.id)!==String(req.user.id)||
     owner.user.email!==req.user.email||owner.verifiedOwnerEmail!==req.user.email||
     owner.sessionToken!==jwt)return deny(res,403,'B00106_RECOVERY_GOOGLE_OWNER_DENIED');
   if(await p.reserveHttpAttemptOnce({phase,ownerId:String(owner.user.id),sessionToken:jwt,nowMs:now()})!==true)
    return deny(res,429,'B00106_RECOVERY_RATE_LIMITED');
   // Never take the current snapshot, review, candidate SHA or clock from HTTP JSON.
   if(!fixtureOnly()&&phase==='issue'&&
     (typeof p.preflightWriters!=='function'||await p.preflightWriters()!==true))
    return deny(res,503,'B00106_RECOVERY_WRITERS_NOT_READY');
   const reviewEvidence=await p.readCurrentReview({candidateSha:p.candidateSha});
   const snapshot=await p.readCurrentSnapshot();
   const generation=replacement?{authorizationManifest:snapshot.manifest}:successor?{
    authorizationManifest:fixtureOnly()?snapshot.authorizationManifest:deriveSuccessorManifest(snapshot,reviewEvidence),
    historicalReceiptSha256:snapshot.historicalReceiptSha256,
    ...(fixtureOnly()?{parentFacts:snapshot.parentFacts,predecessorSnapshot:snapshot.predecessorSnapshot}:{})
   }:{row:snapshot.row,events:snapshot.events,trustRoot:snapshot.trustRoot,trustOwnerUid:snapshot.trustOwnerUid};
   const authority={checkpoint:snapshot,reviewEvidence};
   const base={...generation,dbObservedAt:snapshot.dbObservedAt,hostCheckpoint:snapshot,
    reviewEvidence,candidateSha:p.candidateSha,user:owner.user,sessionToken:jwt,env,
    secretBase64url:p.secretBase64url,explicitAction:ACTION,...(fixtureOnly()?{nowMs:now()}:{})};
   if(phase==='issue'){
    // Resolve the actual purpose-scoped mail port BEFORE reserving the one-shot
    // issue. A bad sender configuration must not create a needless generation.
    const send=await p.deliverOwnerOtp({owner});
    if(typeof send!=='function')throw Error('B00106_RECOVERY_MAIL_UNAVAILABLE');
    const issued=await issueOtp({...base,
     reserveIssuePermit:r=>persistAndRead(p,r,'issue',successor,replacement,authority),
     deliverOtp:send});
    return res.status(202).json({...issued,...flags,sourceOnly:fixtureOnly()});
   }
   let attempted;
   const confirmed=await confirmOtp({...base,ticket:b.ticket,otp:b.otp,
    reserveAttemptOnce:async r=>{
     const saved=await persistAndRead(p,r,'consume',successor,replacement,authority);
     if(saved.accepted===true)attempted=r;
     return saved;
    }});
   // Only the correct-code branch can reach the distinct confirmation writer.
   // The consumed attempt by itself (including a wrong OTP) is NOT approval.
   if(confirmed.ownerOtpCodeMatched!==true||!attempted||
     confirmed.consentSha256!==attempted.consentSha256||
     confirmed.issueNonceSha256!==attempted.issueNonceSha256)
    return deny(res,409,'B00106_RECOVERY_CONFIRMATION_BINDING_DENIED');
   let confirmationAuthority=authority;
   if(replacement){const reviewEvidence=await p.readCurrentReview();confirmationAuthority={reviewEvidence,checkpoint:await p.readCurrentSnapshot()};}
   const confirmation=await persistAndRead(p,attempted,'confirm',successor,replacement,confirmationAuthority);
   if(confirmation.accepted!==true)return deny(res,409,'B00106_RECOVERY_CONFIRMATION_NOT_RECORDED');
   let successorReserved=false;
   if(successor){
    try{
     const reserved=await p.reserveConfirmedSuccessor({reviewEvidence});
     successorReserved=reserved?.successorId===(replacement?REPLACEMENT_ID:generation.authorizationManifest.successorId)&&
      typeof reserved.receiptId==='string'&&/^[a-f0-9-]{36}$/.test(reserved.receiptId)&&
      /^[a-f0-9]{64}$/.test(reserved.reservationSha256??'')&&
      reserved.independentReservationVerified===true&&reserved.grantsClaim===false&&
      reserved.grantsExecution===false&&reserved.grantsAck===false;
    }catch{}
   }
   // Confirmation was durably recorded even if reservation is temporarily
   // unavailable. Return that distinction. Never encourage another OTP.
   return res.status(200).json({...confirmed,...flags,
    ...(successor?{successorReserved,reservationPending:!successorReserved}:{}),
    sourceOnly:fixtureOnly(),fixtureConfirmationReadback:fixtureOnly(),
    successfulConsentPersisted:!fixtureOnly(),ownerApprovalRecorded:!fixtureOnly(),
    ledgerIndependentlyVerified:!fixtureOnly()});
  }catch(e){
   const known=typeof e?.message==='string'&&/^B00106_[A-Z0-9_]+$/.test(e.message);
   return deny(res,known?409:503,known?e.message:'B00106_RECOVERY_SERVICE_UNAVAILABLE');
  }
 };
 return Object.freeze({status,issue:operation('issue'),confirm:operation('confirm')});
}

export const createB00106RecoveryOtpHandlers=options=>createGenerationOtpHandlers(options,false);
export const createB00106SuccessorOtpHandlers=options=>createGenerationOtpHandlers(options,true,
 (options?.env??process.env).B00106_REPLACEMENT_RUNTIME_ENABLED==='true');

