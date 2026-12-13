// CST-DEV recovery OTP composition candidate. UNMOUNTED, TEST-ONLY.
// Reuses existing Google Owner/SMTP/rate ports and purpose-scoped ledger.
// Only a separate approved runtime binding may provide actual authentication,
// trusted GitHub readback, current DB snapshot and independent connections.
// No live consent writer, event14, claim, execution or ACK authority.
import {createHmac,timingSafeEqual} from 'node:crypto';
import {B00106_RECOVERY_OWNER_OTP_ACTION as ACTION,issueB00106RecoveryOwnerOtp,
 confirmB00106RecoveryOwnerOtpOnce} from './b00106-v2-owner-command-otp.mjs';
import {reserveB00106RecoveryIssueOnce,consumeB00106RecoveryAttemptOnce,
 readB00106RecoveryIssue,readB00106RecoveryAttempt,recordB00106RecoveryConfirmation,
 readB00106RecoveryConfirmation} from './b00106-v2-action-ledger-port.mjs';
const HOST='dev-ai-task.cstlogistic.co.id',ORIGIN='https://'+HOST;
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&
 Buffer.from(x,'base64url').toString('base64url')===x&&Buffer.from(x,'base64url').length===32;
const safeUser=u=>u?.role==='super_admin'&&(u.companyId===null||u.companyId==='default')&&
 u.authSource==='supabase_google_identity';
const token=req=>typeof req.headers?.authorization==='string'&&
 /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(req.headers.authorization)&&
 req.headers.authorization.length>=55&&req.headers.authorization.length<=8500?
 req.headers.authorization.slice(7):null;
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&
 Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const csrf=(jwt,secret)=>createHmac('sha256',Buffer.from(secret,'base64url'))
 .update('CST_DEV_B00106_RECOVERY_HTTP_CSRF_V1\n'+jwt).digest('base64url');
const flags={sourceOnly:true,ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,
 grantsAck:false,releaseDecision:'NO_GO_RECOVERY_RUNTIME_NOT_BOUND'};
const deny=(res,http,error)=>res.status(http).json({error,...flags});
const fixtureOnly=()=>process.env.NODE_TEST_CONTEXT==='child-v8'&&process.env.NODE_ENV==='test'&&
 process.env.APP_ENV==='development';
function active(env){return fixtureOnly()&&env.NODE_ENV==='development'&&env.APP_ENV==='development'&&
 env.B00106_RECOVERY_OTP_HTTP_ENABLED==='true'&&env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false'&&
 key(env.B00106_OWNER_CSRF_SECRET_BASE64URL)}
function validPorts(p){return p&&key(p.secretBase64url)&&
 /^[a-f0-9]{40}$/.test(p.candidateSha??'')&&
 ['readCurrentSnapshot','readCurrentReview','preflightLedger','reserveHttpAttemptOnce',
 'withIssuer','withConsentWriter','withReader','deliverOwnerOtp'].every(k=>typeof p[k]==='function')}
async function persistAndRead(p,record,kind){
 let writer,reader;
 try{
  writer=await (kind==='confirm'?p.withConsentWriter():p.withIssuer());
  const saved=await (kind==='issue'?reserveB00106RecoveryIssueOnce:kind==='confirm'?recordB00106RecoveryConfirmation:consumeB00106RecoveryAttemptOnce)
   ({client:writer,record});
  if(saved?.accepted!==true||saved.rowCount!==1)return {accepted:false,rowCount:0};
  await writer.end();const previousWriter=writer;writer=null;
  reader=await p.withReader();
  if(reader===previousWriter)throw Error('B00106_RECOVERY_INDEPENDENT_CLIENT_REQUIRED');
  const proof=await (kind==='issue'?readB00106RecoveryIssue:kind==='confirm'?readB00106RecoveryConfirmation:readB00106RecoveryAttempt)
   ({client:reader,record});
  if(proof?.exactMatch!==true||proof.recordKind!==kind||proof.grantsClaim!==false||
     proof.ownerApprovalRecorded!==false)throw Error('B00106_RECOVERY_READBACK_DENIED');
  return {accepted:true,rowCount:1};
 }finally{
  if(writer)await writer.end();
  if(reader)await reader.end();
 }
}
export function createB00106RecoveryOtpHandlers({env=process.env,getPorts,verifyOwner,now=Date.now}={}){
 if(typeof getPorts!=='function'||typeof verifyOwner!=='function'||typeof now!=='function')
  throw Error('B00106_RECOVERY_TRUSTED_PORTS_REQUIRED');
 const status=async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!active(env))return deny(res,404,'B00106_RECOVERY_DEFAULT_OFF');
  const jwt=token(req);
  if(!jwt||!safeUser(req.user))return deny(res,403,'B00106_RECOVERY_OWNER_REQUIRED');
  try{
   const p=await getPorts();
   if(!validPorts(p)||await p.preflightLedger()!==true)
    return deny(res,503,'B00106_RECOVERY_PORTS_NOT_READY');
   return res.status(200).json({kind:'B00106_RECOVERY_OTP_STATUS_SOURCE_ONLY',configured:true,
    action:ACTION,candidateSha:p.candidateSha,csrf:csrf(jwt,env.B00106_OWNER_CSRF_SECRET_BASE64URL),...flags});
  }catch{return deny(res,503,'B00106_RECOVERY_PORTS_NOT_READY')}
 };
 const operation=phase=>async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!active(env))return deny(res,404,'B00106_RECOVERY_DEFAULT_OFF');
  const jwt=token(req),b=req.body;
  if(!jwt||!safeUser(req.user)||req.method!=='POST'||req.headers.host!==HOST||
    req.headers.origin!==ORIGIN||req.headers['sec-fetch-site']==='cross-site'||
    (req.headers['x-forwarded-host']&&req.headers['x-forwarded-host']!==HOST)||
    !exact(b,phase==='issue'?['csrf','googleAccessToken','explicitAction']:
      ['csrf','googleAccessToken','explicitAction','ticket','otp'])||b.explicitAction!==ACTION||
    typeof b.googleAccessToken!=='string'||b.googleAccessToken.length<20||b.googleAccessToken.length>8192||
    !same(req.headers['x-b00106-recovery-csrf'],b.csrf)||
    !same(b.csrf,csrf(jwt,env.B00106_OWNER_CSRF_SECRET_BASE64URL)))
   return deny(res,403,'B00106_RECOVERY_REQUEST_DENIED');
  if(phase==='confirm'&&(typeof b.ticket!=='string'||b.ticket.length>4096||
    typeof b.otp!=='string'||!/^[0-9]{8}$/.test(b.otp)))
   return deny(res,400,'B00106_RECOVERY_CONFIRM_SHAPE_DENIED');
  try{
   const p=await getPorts();
   if(!validPorts(p)||await p.preflightLedger()!==true)
    return deny(res,503,'B00106_RECOVERY_PORTS_NOT_READY');
   const owner=await verifyOwner({req,googleAccessToken:b.googleAccessToken});
   if(owner?.verifiedGoogleOwner!==true||owner.googleIdentityProof?.verifiedGoogleOwner!==true||
     !safeUser(owner.user)||String(owner.user.id)!==String(req.user.id)||
     owner.user.email!==req.user.email||owner.verifiedOwnerEmail!==req.user.email||
     owner.sessionToken!==jwt)return deny(res,403,'B00106_RECOVERY_GOOGLE_OWNER_DENIED');
   if(await p.reserveHttpAttemptOnce({phase,ownerId:String(owner.user.id),sessionToken:jwt,nowMs:now()})!==true)
    return deny(res,429,'B00106_RECOVERY_RATE_LIMITED');
   // Never take the current snapshot, review, candidate SHA or clock from HTTP JSON.
   const reviewEvidence=await p.readCurrentReview({candidateSha:p.candidateSha});
   const snapshot=await p.readCurrentSnapshot();
   const base={row:snapshot.row,events:snapshot.events,dbObservedAt:snapshot.dbObservedAt,
    trustRoot:snapshot.trustRoot,trustOwnerUid:snapshot.trustOwnerUid,
    reviewEvidence,candidateSha:p.candidateSha,user:owner.user,sessionToken:jwt,env,
    secretBase64url:p.secretBase64url,explicitAction:ACTION,nowMs:now()};
   if(phase==='issue'){
    const issued=await issueB00106RecoveryOwnerOtp({...base,
     reserveIssuePermit:r=>persistAndRead(p,r,'issue'),
     deliverOtp:async msg=>{
      const send=await p.deliverOwnerOtp({owner});
      if(typeof send!=='function')throw Error('B00106_RECOVERY_MAIL_UNAVAILABLE');
      return send(msg);
     }});
    return res.status(202).json({...issued,...flags});
   }
   let attempted;
   const confirmed=await confirmB00106RecoveryOwnerOtpOnce({...base,ticket:b.ticket,otp:b.otp,
    reserveAttemptOnce:async r=>{
     const saved=await persistAndRead(p,r,'consume');
     if(saved.accepted===true)attempted=r;
     return saved;
    }});
   // Only the correct-code branch can reach the distinct confirmation writer.
   // The consumed attempt by itself (including a wrong OTP) is NOT approval.
   if(confirmed.ownerOtpCodeMatched!==true||!attempted||
     confirmed.consentSha256!==attempted.consentSha256||
     confirmed.issueNonceSha256!==attempted.issueNonceSha256)
    return deny(res,409,'B00106_RECOVERY_CONFIRMATION_BINDING_DENIED');
   const confirmation=await persistAndRead(p,attempted,'confirm');
   if(confirmation.accepted!==true)return deny(res,409,'B00106_RECOVERY_CONFIRMATION_NOT_RECORDED');
   return res.status(200).json({...confirmed,...flags,fixtureConfirmationReadback:true,
    successfulConsentPersisted:false});
  }catch(e){
   const known=typeof e?.message==='string'&&/^B00106_[A-Z0-9_]+$/.test(e.message);
   return deny(res,known?409:503,known?e.message:'B00106_RECOVERY_SERVICE_UNAVAILABLE');
  }
 };
 return Object.freeze({status,issue:operation('issue'),confirm:operation('confirm')});
}
