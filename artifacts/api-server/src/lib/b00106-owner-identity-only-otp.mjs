// CST-DEV B001-06: identity-only email OTP, deliberately NOT an approval.
// No OpenClaw HMAC, event13, approval/consent ledger, claim or worker ports.
// Runtime-local tickets fail closed across restarts; authoritative rate limits
// use the existing dedicated TLS/RLS PostgreSQL writer (no memory fallback).
import {createHash,createHmac,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';

const HOST='dev-ai-task.cstlogistic.co.id';
const ORIGIN='https://'+HOST;
export const B00106_IDENTITY_ONLY_PURPOSE='VERIFY_OWNER_IDENTITY_B00106_DEV_V1';
const CSRF_DOMAIN='CST_DEV_B00106_IDENTITY_ONLY_CSRF_V1\n';
const OTP_DOMAIN='CST_DEV_B00106_IDENTITY_ONLY_OTP_V1\n';
const MAX_AGE=240000;
const MAX_ACTIVE=32;
const FIELD_ISSUE=['csrf','googleAccessToken','purpose'];
const FIELD_CONFIRM=['csrf','googleAccessToken','purpose','ticket','otp'];
const same=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&
 timingSafeEqual(Buffer.from(a),Buffer.from(b));
const sha=s=>createHash('sha256').update(s).digest('hex');
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)&&
 Buffer.from(s,'base64url').length===32&&
 Buffer.from(s,'base64url').toString('base64url')===s;
const reply=(res,http,payload)=>res.status(http).json({
 ...payload,ownerApprovalRecorded:false,consentEvidenceStored:false,
 grantsClaim:false,grantsWorker:false,grantsAck:false,releaseDecision:'NO_GO'
});
const safeUser=u=>u?.role==='super_admin'&&
 (u.companyId===null||u.companyId==='default')&&
 u.authSource==='supabase_google_identity'&&
 typeof u.id==='string'&&u.id.length>0&&u.id.length<=128&&
 typeof u.email==='string'&&u.email===u.email.trim().toLowerCase();
function active(env){
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&
  env.B00106_OWNER_IDENTITY_OTP_ENABLED==='true'&&
  env.B00106_OWNER_OTP_ISSUE_ENABLED==='false'&&
  env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED==='false'&&
  env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED==='false'&&
  key(env.B00106_OWNER_CSRF_SECRET_BASE64URL);
}
function jwt(req){
 const b=req.headers?.authorization;
 if(typeof b!=='string'||!b.startsWith('Bearer ')||
   b.length<55||b.length>8500)throw Error('SIGNED_APP_JWT_REQUIRED');
 return b.slice(7);
}
function csrf(bearer,env){
 return createHmac('sha256',Buffer.from(env.B00106_OWNER_CSRF_SECRET_BASE64URL,'base64url'))
  .update(CSRF_DOMAIN+bearer).digest('base64url');
}
function guarded(req,env,phase){
 if(!safeUser(req.user))throw Error('GLOBAL_GOOGLE_OWNER_REQUIRED');
 if(req.method!=='POST'||req.headers?.host!==HOST||
  req.headers?.origin!==ORIGIN||
  req.headers?.['sec-fetch-site']==='cross-site'||
  (req.headers?.['x-forwarded-host']&&req.headers['x-forwarded-host']!==HOST))
  throw Error('SAME_ORIGIN_POST_REQUIRED');
 const body=req.body;
 if(!exact(body,phase==='issue'?FIELD_ISSUE:FIELD_CONFIRM)||
  body.purpose!==B00106_IDENTITY_ONLY_PURPOSE||
  typeof body.googleAccessToken!=='string'||
  body.googleAccessToken.length<20||body.googleAccessToken.length>8192)
  throw Error('IDENTITY_ONLY_REQUEST_REQUIRED');
 const token=jwt(req),claimed=req.headers['x-b00106-identity-csrf'];
 if(typeof claimed!=='string'||!key(claimed)||!key(body.csrf)||
  !same(claimed,body.csrf)||!same(body.csrf,csrf(token,env)))
  throw Error('APP_SESSION_CSRF_REQUIRED');
 if(phase==='confirm'&&(
  typeof body.ticket!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(body.ticket)||
  typeof body.otp!=='string'||!/^[0-9]{8}$/.test(body.otp)))
  throw Error('EXACT_TICKET_AND_OTP_REQUIRED');
 return {sessionToken:token,googleAccessToken:body.googleAccessToken};
}
function acceptedOwner(verified,req,sessionToken){
 const owner=verified?.user;
 if(verified?.verifiedGoogleOwner!==true||
   verified?.googleIdentityProof?.verifiedGoogleOwner!==true||
   typeof verified.googleIdentityProof.googleSubjectId!=='string'||
   !verified.googleIdentityProof.googleSubjectId.trim()||
   !safeUser(owner)||String(owner.id)!==String(req.user.id)||
   owner.email!==req.user.email||verified.verifiedOwnerEmail!==owner.email||
   verified.sessionToken!==sessionToken)
  throw Error('FRESH_CANONICAL_GOOGLE_OWNER_REQUIRED');
 return {id:String(owner.id),email:owner.email,
  subject:verified.googleIdentityProof.googleSubjectId};
}
export function createB00106OwnerIdentityOnlyOtpHandlers({
 env=process.env,getPorts,verifyOwner,now=()=>Date.now()
}={}){
 if(typeof getPorts!=='function'||typeof verifyOwner!=='function'||
   typeof now!=='function')throw Error('TRUSTED_IDENTITY_PORTS_REQUIRED');
 const tickets=new Map();
 const pepper=randomBytes(32);
 const digest=(ticket,code)=>createHmac('sha256',pepper)
  .update(OTP_DOMAIN+ticket+'\n'+code).digest();
 const cleanup=(timestamp)=>{
  for(const [k,v] of tickets)if(v.expiresAt<=timestamp)tickets.delete(k);
 };
 const configured=()=>{if(!active(env))return null;
  const p=getPorts();
  return p&&typeof p.reserveHttpAttemptOnce==='function'&&
   typeof p.deliverOwnerOtp==='function'&&
   typeof p.checkRateWriterReady==='function'?p:null;
 };
 const status=async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development')
   return reply(res,404,{error:'B00106_DEV_ONLY'});
  if(!safeUser(req.user))return reply(res,403,{error:'GOOGLE_OWNER_REQUIRED'});
  let ready=false,challenge=null;
  try{
   const ports=configured();
   // Confirm the existing dedicated TLS/RLS rate role can actually LOGIN.
   // This is a read-only preflight, never an OTP attempt reservation.
   ready=!!ports&&(await ports.checkRateWriterReady())===true;
   if(ready)challenge=csrf(jwt(req),env);
  }catch{ready=false;challenge=null}
  return reply(res,200,{kind:'B00106_DEV_IDENTITY_OTP_STATUS_V1',
   configured:ready,requiresFreshGoogleLogin:true,identityOnly:true,
   csrf:challenge});
 };
 const operation=phase=>async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!active(env))return reply(res,404,{error:'IDENTITY_OTP_DISABLED'});
  let ports;
  try{ports=configured()}catch{}
  if(!ports)return reply(res,503,{error:'IDENTITY_OTP_PORTS_UNAVAILABLE'});
  let shape;
  try{shape=guarded(req,env,phase)}catch{
   return reply(res,403,{error:'IDENTITY_ONLY_REQUEST_DENIED'});
  }
  const timestamp=now();
  if(!Number.isSafeInteger(timestamp)||timestamp<=0)
   return reply(res,503,{error:'CLOCK_UNAVAILABLE'});
  cleanup(timestamp);
  // Never interpret an OTP as consent. Verify exact current Google/DB Owner
  // before allocating a ticket or opening SMTP; no trust from email alone.
  let owner;
  try{owner=acceptedOwner(await verifyOwner({
   req,googleAccessToken:shape.googleAccessToken}),req,shape.sessionToken)}
  catch{return reply(res,403,{error:'FRESH_GOOGLE_OWNER_DENIED'})}
  try{
   const limited=await ports.reserveHttpAttemptOnce({
    phase,ownerId:owner.id,sessionToken:shape.sessionToken,nowMs:timestamp});
   if(limited!==true)return reply(res,429,{error:'OTP_RATE_LIMITED'});
  }catch{return reply(res,503,{error:'PERSISTENT_RATE_WRITER_UNAVAILABLE'})}
  if(phase==='issue'){
   if(tickets.size>=MAX_ACTIVE||[...tickets.values()].some(t=>t.ownerId===owner.id))
    return reply(res,429,{error:'EXISTING_OR_CAPACITY_LIMIT'});
   const ticket=randomBytes(32).toString('base64url');
   const otp=randomInt(0,100000000).toString().padStart(8,'0');
   const expiresAt=timestamp+MAX_AGE;
   tickets.set(sha(ticket),{ownerId:owner.id,ownerEmail:owner.email,
    sessionSha256:sha(shape.sessionToken),subject:owner.subject,
    otpDigest:digest(ticket,otp),expiresAt});
   let sent;
   try{const deliver=await ports.deliverOwnerOtp({owner:{
     verifiedOwnerEmail:owner.email,verifiedGoogleOwner:true}});
    if(typeof deliver==='function')sent=await deliver({
     to:owner.email,subject:'Verifikasi identitas B001-06 CST-DEV',
     text:'Kode verifikasi identitas B001-06: '+otp});
   }catch{}
   if(sent?.ok!==true){
    tickets.delete(sha(ticket));
    return reply(res,503,{error:'OTP_EMAIL_NOT_DELIVERED'});
   }
   return reply(res,200,{kind:'B00106_DEV_IDENTITY_OTP_ISSUED',
    ticket,expiresAt,identityOnly:true});
  }
  const hash=sha(req.body.ticket),saved=tickets.get(hash);
  if(!saved||saved.expiresAt<=timestamp||saved.ownerId!==owner.id||
     saved.ownerEmail!==owner.email||saved.sessionSha256!==sha(shape.sessionToken)||
     saved.subject!==owner.subject)
   return reply(res,403,{error:'OTP_TICKET_EXPIRED_OR_WRONG_OWNER'});
  // Delete BEFORE comparing code: incorrect, correct and uncertain results
  // all consume the ticket. Missing state after server restart denies it.
  tickets.delete(hash);
  const valid=timingSafeEqual(saved.otpDigest,digest(req.body.ticket,req.body.otp));
  if(!valid)return reply(res,403,{error:'OTP_WRONG_ONE_SHOT_CONSUMED'});
  return reply(res,200,{kind:'B00106_DEV_OWNER_IDENTITY_VERIFIED',
   identityVerified:true,identityOnly:true,approvalEvidenceStored:false});
 };
 return Object.freeze({status,issue:operation('issue'),confirm:operation('confirm')});
}
