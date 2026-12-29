/**
 * CST-DEV Issue1947 Phase-0 pre-activation Owner consent (UNMOUNTED source).
 *
 * This route deliberately lives in the already-running Hub DEV control plane,
 * not the Phase-0 candidate whose activation it would approve.
 * Reuses trusted Google+active Owner verification provided by auth.ts and the
 * already-configured Hostinger SMTP sender; no new DB connector or OTP table.
 * Consent is a durable intent ONLY: never grants deployment or SQL privileges.
 */
import {createHash,timingSafeEqual} from "node:crypto";
import {
  createPhase0CutoverIntent,CUTOVER_PURPOSE,CUTOVER_ACTION,
  CUTOVER_PROJECT,CUTOVER_SOURCE_SHA,CUTOVER_ORIGIN
} from "./issue1947_phase0_cutover_intent.mjs";

const HOST="dev-ai-task.cstlogistic.co.id";
const ORIGIN=CUTOVER_ORIGIN;
const EMAIL=/^[^\s@<>"\r\n]+@[^\s@<>"\r\n]+\.[^\s@<>"\r\n]+$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const OTP=/^[0-9]{8}$/;
const HEX=/^[a-f0-9]{64}$/;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_TOKEN=4096;
const DOMAIN="CST_DEV_PHASE0_CUTOVER_CSRF_V1:";
const OTP_WINDOW_MS=15*60_000;
const OTP_ISSUE_LIMIT=3;
const sha=x=>createHash("sha256").update(x,"utf8").digest("hex");
const eq=(a,b)=>typeof a==="string"&&typeof b==="string"&&
  a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const keys=(o,list)=>!!o&&typeof o==="object"&&!Array.isArray(o)&&
  Object.keys(o).sort().join("|")===list.slice().sort().join("|");
const headers=(req,name)=>{
  let count=0;
  for(let i=0;i<(req.rawHeaders??[]).length;i+=2)
    if(req.rawHeaders[i]?.toLowerCase()===name)count++;
  return count;
};
const deny=(res,status,reason)=>res.status(status)
  .set("Cache-Control","private, no-store")
  .set("X-Content-Type-Options","nosniff")
  .json({code:reason,cutoverIntentRecorded:false,
    releaseAuthorized:false,devRuntimeActivated:false,
    schemaAuthorized:false,workerDispatchAuthorized:false,
    prodAuthorized:false});
// STATUS is a read-only *feature readiness* check, not a proof of
// recent Google login. A signed Super Admin app session may request Google
// step-up even when its prior Google evidence is stale or password-based.
const configured=(req,env)=>{
  const u=req.user;
  return env?.NODE_ENV==="development"&&env?.APP_ENV==="development"&&
    env.ISSUE1947_PHASE0_PRECONSENT_ENABLED==="true"&&
    u?.role==="super_admin"&&
    (u.companyId===null||u.companyId==="default")&&
    (typeof u.id==="string"||typeof u.id==="number")&&
    typeof u.email==="string"&&EMAIL.test(u.email);
};
const authorized=(req,env)=>{
  const u=req.user;
  const age=Date.now()-u?.authVerifiedAt;
  return configured(req,env)&&
    u.authSource==="supabase_google_identity"&&
    Number.isSafeInteger(u.authVerifiedAt)&&age>=-30_000&&age<=600_000;
};
const tokenOf=req=>{
  const value=req.headers?.authorization;
  if(typeof value!=="string"||headers(req,"authorization")!==1||
     !value.startsWith("Bearer "))return null;
  const token=value.slice(7);
  return token.length>=48&&token.length<=MAX_TOKEN&&JWT.test(token)?token:null;
};
const transport=(req,token,csrf)=>{
  const origin=req.headers?.origin,host=req.headers?.host;
  return !!token&&headers(req,"host")===1&&host===HOST&&
    headers(req,"origin")===1&&origin===ORIGIN&&
    headers(req,"authorization")===1&&
    headers(req,"x-issue1947-phase0-csrf")===1&&
    typeof csrf==="string"&&HEX.test(csrf)&&
    eq(csrf,sha(DOMAIN+token))&&
    headers(req,"cookie")===0&&
    headers(req,"x-forwarded-host")===0&&
    headers(req,"forwarded")===0&&
    headers(req,"transfer-encoding")===0&&
    headers(req,"content-type")===1&&
    req.is?.("application/json")==="application/json"&&
    req.headers?.["sec-fetch-site"]!=="cross-site"&&
    // The live DEV Nginx /api proxy overwrites this TLS metadata with
    // $scheme. Never accept a missing, duplicate or HTTP forwarding claim.
    headers(req,"x-forwarded-proto")===1&&
    req.headers?.["x-forwarded-proto"]==="https"&&
    req.secure===true;
};
const ownerProof=(v,req,expectedId,expectedHubOwnerId,expectedEmail,token)=>{
  const user=v?.user,proof=v?.googleIdentityProof;
  if(v?.verifiedGoogleOwner!==true||proof?.verifiedGoogleOwner!==true||
     typeof proof.googleSubjectId!=="string"||!proof.googleSubjectId||
     !Number.isSafeInteger(proof.googleVerifiedAtMs)||
     !user||String(user.id)!==String(req.user.id)||
     String(user.id)!==expectedHubOwnerId||
     user.role!=="super_admin"||
     user.authSource!=="supabase_google_identity"||
     user.email!==req.user.email||
     v.verifiedOwnerEmail!==expectedEmail||
     user.email!==expectedEmail||v.sessionToken!==token)return null;
  return Object.freeze({
    identitySource:"VERIFIED_CST_HUB_GOOGLE_SUPERADMIN",
    ownerLinked:true,ownerId:expectedId,email:expectedEmail,
    role:"owner",accountType:"internal",status:"active",
    mustChangePassword:false,verifiedAtMs:proof.googleVerifiedAtMs
  });
};
export function createIssue1947Phase0PreconsentHandlers({
  env=process.env,verifyOwner,getPorts,now=()=>Date.now()
}={}){
  if(typeof verifyOwner!=="function"||typeof getPorts!=="function"||
     typeof now!=="function")throw Error("ISSUE1947_TRUSTED_BOUNDARY_REQUIRED");

  // Source-only local process throttle, additive to the durable one-shot
  // private-file store and signed recent-Google/Owner gating. No B001-06
  // rate table or new DB connector. A process restart is not a rate receipt.
  const issues=new Map();
  const mayIssue=(ownerId)=>{
    const tick=now();
    if(!Number.isSafeInteger(tick)||tick<=0)return false;
    for(const [k,v] of issues)if(v.until<=tick)issues.delete(k);
    const current=issues.get(ownerId);
    if(current&&current.until>tick&&current.count>=OTP_ISSUE_LIMIT)
      return false;
    issues.set(ownerId,current&&current.until>tick?
      {until:current.until,count:current.count+1}:
      {until:tick+OTP_WINDOW_MS,count:1});
    return true;
  };
  const status=(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!configured(req,env))return deny(res,404,"ISSUE1947_PRECONSENT_DEFAULT_OFF");
    const token=tokenOf(req);
    if(!token)return deny(res,403,"ISSUE1947_SIGNED_GOOGLE_APP_SESSION_REQUIRED");
    // Safe status only. It never records intent or sends mail.
    return res.status(200).json({
      kind:"CST_DEV_PHASE0_PRECONSENT_STATUS_V1",purpose:CUTOVER_PURPOSE,
      action:CUTOVER_ACTION,targetSourceSha:CUTOVER_SOURCE_SHA,
      csrf:sha(DOMAIN+token),requiresFreshGoogleStepUp:true,
      cutoverIntentRecorded:false,releaseAuthorized:false,
      devRuntimeActivated:false,prodAuthorized:false
    });
  };
  const operation=phase=>async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!authorized(req,env))return deny(res,404,"ISSUE1947_PRECONSENT_DEFAULT_OFF");
    const token=tokenOf(req),csrf=req.headers?.["x-issue1947-phase0-csrf"];
    if(req.method!=="POST"||!transport(req,token,csrf))
      return deny(res,404,"ISSUE1947_PRECONSENT_TRANSPORT_DENIED");
    const shape=phase==="issue"?
      ["explicitAction","googleAccessToken"]:
      ["explicitAction","googleAccessToken","challengeId","otp"];
    const body=req.body;
    if(!keys(body,shape)||body.explicitAction!==CUTOVER_ACTION||
       typeof body.googleAccessToken!=="string"||
       body.googleAccessToken.length<20||body.googleAccessToken.length>8192||
       (phase==="confirm"&&
        (!UUID.test(body.challengeId??"")||!OTP.test(body.otp??""))))
      return deny(res,400,"ISSUE1947_PRECONSENT_REQUEST_INVALID");
    let ports;
    try{ports=await getPorts()}catch{
      return deny(res,503,"ISSUE1947_PRECONSENT_PORTS_UNAVAILABLE");
    }
    const expectedId=Number(ports?.expectedOwnerId);
    const expectedHubOwnerId=ports?.expectedHubOwnerId;
    const expectedEmail=ports?.expectedOwnerEmail;
    if(!Number.isSafeInteger(expectedId)||expectedId!==27||
       typeof expectedHubOwnerId!=="string"||
       !/^[A-Za-z0-9_-]{1,128}$/.test(expectedHubOwnerId)||
       typeof expectedEmail!=="string"||!EMAIL.test(expectedEmail)||
       expectedEmail!==expectedEmail.trim().toLowerCase()||
       !HEX.test(ports?.bundleDigestSha256??"")||
       typeof ports?.secretBase64url!=="string"||
       !ports.store||typeof ports.sendOtp!=="function"||
       typeof ports.verifyCurrentGithubReview!=="function")
      return deny(res,503,"ISSUE1947_PRECONSENT_PORTS_UNAVAILABLE");
    // Fresh independent Supabase Google getUser and current canonical
    // active Hub Owner row, on BOTH issue and confirm, not app-JWT alone.
    let proof;
    try{proof=ownerProof(await verifyOwner({
      req,googleAccessToken:body.googleAccessToken
    }),req,expectedId,expectedHubOwnerId,expectedEmail,token)}catch{}
    if(!proof)return deny(res,403,"ISSUE1947_FRESH_GOOGLE_OWNER_REQUIRED");
    if(phase==="issue"&&!mayIssue(expectedId))
      return deny(res,429,"ISSUE1947_OTP_ISSUE_RATE_LIMITED");
    try{
      const core=createPhase0CutoverIntent({
        enabled:true,secretBase64url:ports.secretBase64url,
        expectedOwnerId:expectedId,
        buildDigestSha256:ports.bundleDigestSha256,
        verifyHubOwner:async presented=>eq(presented,token)?proof:null,
        verifyCurrentGithubReview:ports.verifyCurrentGithubReview,
        store:ports.store,sendOtp:ports.sendOtp,clock:now
      });
      const base={token,origin:ORIGIN,csrf,explicitAction:CUTOVER_ACTION};
      const answer=phase==="issue"?await core.issue(base):
        await core.confirm({...base,challengeId:body.challengeId,otp:body.otp});
      return res.status(answer.code===(phase==="issue"?
        "CUTOVER_OTP_SENT":"CUTOVER_INTENT_RECORDED")?
        (phase==="issue"?202:200):403).json(answer);
    }catch{return deny(res,503,"ISSUE1947_PRECONSENT_SERVICE_UNAVAILABLE")}
  };
  return Object.freeze({status,issue:operation("issue"),confirm:operation("confirm")});
}
