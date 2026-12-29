/**
 * CST-DEV Issue1947 — PURPOSE-SPECIFIC Phase-0 cutover intent, SOURCE ONLY.
 *
 * Not the schema-bootstrap intent, legacy design OTP, or Policy B amendment.
 * Not wired to HTTP, SMTP, PostgreSQL, Nginx, worker or any active service.
 * A recorded intent NEVER changes a release gate: independently authorized
 * release verification and a separately audited cutover are still required.
 */
import {createHash,createHmac,randomInt,randomUUID,timingSafeEqual} from "node:crypto";

export const CUTOVER_PURPOSE="CST_DEV_ISSUE1947_PHASE0_RUNTIME_CUTOVER_V1";
export const CUTOVER_ACTION="APPROVE_DEV_PHASE0_RUNTIME_CUTOVER_ONLY";
export const CUTOVER_SOURCE_SHA="d1c294bc29984f4fdfb99ea45240514e5bd785e6";
export const CUTOVER_PROJECT="xssrfshdrtdfupgqwfdw";
export const CUTOVER_ORIGIN="https://dev-ai-task.cstlogistic.co.id";
const TTL_MS=300_000;
const SHA64=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const TOKEN=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const OTP=/^[0-9]{8}$/;
const EMAIL=/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const sha=(x)=>createHash("sha256").update(x,"utf8").digest("hex");
const hmac=(key,x)=>createHmac("sha256",key).update(x,"utf8").digest("hex");
const eq=(a,b)=>typeof a==="string"&&typeof b==="string"&&SHA64.test(a)&&SHA64.test(b)&&
  timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const result=(code,extra={})=>Object.freeze({
  code, ...extra, cutoverIntentRecorded:false, releaseAuthorized:false,
  schemaAuthorized:false, loginRoleAuthorized:false, workerDispatchAuthorized:false,
  prodAuthorized:false, devRuntimeActivated:false
});
const fail=(code)=>result(code);
const ownerValid=(x,id,now)=>x&&x.identitySource==="VERIFIED_CST_HUB_GOOGLE_SUPERADMIN"&&
  x.ownerLinked===true&&x.role==="owner"&&x.accountType==="internal"&&
  x.status==="active"&&x.mustChangePassword===false&&x.ownerId===id&&
  typeof x.email==="string"&&x.email.length<=320&&EMAIL.test(x.email)&&
  Number.isSafeInteger(x.verifiedAtMs)&&
  x.verifiedAtMs>=now-300_000&&x.verifiedAtMs<=now+30_000;

/**
 * Trusted server-only ports, not request JSON. The durable store must:
 *  - issue: persist a unique challenge, expires at most five minutes.
 *  - consumeOnce: atomically retire challenge ON EVERY OTP attempt.
 *  - receiptReadback: re-read an authenticated, purpose-scoped receipt.
 * No legacy OTP purpose or table may be used as the store.
 */
export function createPhase0CutoverIntent({
  enabled=false,secretBase64url,expectedOwnerId,buildDigestSha256,
  verifyHubOwner,verifyCurrentGithubReview,store,sendOtp,
  clock=()=>Date.now()
}={}) {
  if(enabled!==true)return Object.freeze({
    issue:async()=>fail("CUTOVER_DEFAULT_OFF"),
    confirm:async()=>fail("CUTOVER_DEFAULT_OFF")
  });
  if(typeof secretBase64url!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(secretBase64url))
    throw Error("CUTOVER_DISTINCT_SECRET_REQUIRED");
  const key=Buffer.from(secretBase64url,"base64url");
  if(key.length!==32||key.toString("base64url")!==secretBase64url)
    throw Error("CUTOVER_SECRET_INVALID");
  if(!Number.isSafeInteger(expectedOwnerId)||expectedOwnerId<=0||
     typeof buildDigestSha256!=="string"||!SHA64.test(buildDigestSha256)||
     typeof verifyHubOwner!=="function"||
     typeof verifyCurrentGithubReview!=="function"||
     !store||typeof store.issue!=="function"||
     typeof store.consumeOnce!=="function"||
     typeof store.invalidate!=="function"||
     typeof store.markSent!=="function"||
     typeof store.receiptReadback!=="function"||
     typeof sendOtp!=="function"||typeof clock!=="function")
    throw Error("CUTOVER_TRUSTED_PORTS_REQUIRED");
  const scope=Object.freeze({
    purpose:CUTOVER_PURPOSE,action:CUTOVER_ACTION,
    project:CUTOVER_PROJECT,sourceSha:CUTOVER_SOURCE_SHA,
    buildDigestSha256
  });
  const csrf=(token)=>sha("CST_DEV_PHASE0_CUTOVER_CSRF_V1:"+token);
  const auth=async(input)=>{
    const now=clock();
    if(!Number.isSafeInteger(now)||input?.origin!==CUTOVER_ORIGIN||
       typeof input.token!=="string"||input.token.length<48||
       input.token.length>4096||!TOKEN.test(input.token)||
       input.csrf!==csrf(input.token))return null;
    try {
      const owner=await verifyHubOwner(input.token);
      return ownerValid(owner,expectedOwnerId,now)?owner:null;
    }catch{return null}
  };
  const fresh=async()=>{
    try{return await verifyCurrentGithubReview(scope)===true}catch{return false}
  };
  const context=(owner,sessionSha)=>sha(JSON.stringify([
    CUTOVER_PURPOSE,CUTOVER_ACTION,CUTOVER_PROJECT,CUTOVER_SOURCE_SHA,
    buildDigestSha256,owner.ownerId,owner.email.toLowerCase(),sessionSha
  ]));
  const receiptHmac=(row,r)=>hmac(key,JSON.stringify([
    "CST_DEV_PHASE0_CUTOVER_RECEIPT_V1",row.challengeId,row.ownerId,
    row.purpose,row.sourceSha,row.buildDigestSha256,row.contextSha256,
    row.sessionSha256,row.emailHmac,r.receiptId,r.receiptSha256
  ]));
  async function issue(input) {
    const owner=await auth(input);
    if(!owner)return fail("CUTOVER_OWNER_NOT_VERIFIED");
    if(input.explicitAction!==CUTOVER_ACTION)return fail("CUTOVER_ACTION_INVALID");
    if(!await fresh())return fail("CUTOVER_CURRENT_REVIEW_REQUIRED");
    const now=clock(),token=input.token;
    const challengeId=randomUUID();
    const otp=String(randomInt(100_000_000)).padStart(8,"0");
    const sessionSha256=sha(token);
    const row={...scope,challengeId,ownerId:owner.ownerId,
      contextSha256:context(owner,sessionSha256),
      sessionSha256,emailHmac:hmac(key,owner.email.toLowerCase()),
      otpHmac:hmac(key,CUTOVER_PURPOSE+":"+challengeId+":"+otp),
      expiresAtMs:now+TTL_MS
    };
    try {
      const persisted=await store.issue(row);
      if(persisted?.stored!==true)return fail("CUTOVER_STORE_UNAVAILABLE");
      // Exact destination is the freshly authenticated server-side Owner.
      let sent;
      try{sent=await sendOtp(owner.email,otp,scope)}catch{sent=null}
      if(sent?.ok!==true){
        await store.invalidate(challengeId).catch(()=>{});
        return fail("CUTOVER_MAIL_UNAVAILABLE");
      }
      if(await store.markSent(challengeId)!==true){
        await store.invalidate(challengeId).catch(()=>{});
        return fail("CUTOVER_STORE_UNAVAILABLE");
      }
      return result("CUTOVER_OTP_SENT",{challengeId,expiresAt:new Date(now+TTL_MS).toISOString()});
    }catch{
      await store.invalidate(challengeId).catch(()=>{});
      return fail("CUTOVER_STORE_UNAVAILABLE");
    }
  }
  async function confirm(input) {
    const owner=await auth(input);
    if(!owner)return fail("CUTOVER_OWNER_NOT_VERIFIED");
    if(input.explicitAction!==CUTOVER_ACTION||!UUID.test(input.challengeId??"")||
       typeof input.otp!=="string"||!OTP.test(input.otp))
      return fail("CUTOVER_INPUT_INVALID");
    if(!await fresh())return fail("CUTOVER_CURRENT_REVIEW_REQUIRED");
    const sessionSha256=sha(input.token);
    const row={...scope,challengeId:input.challengeId,ownerId:owner.ownerId,
      contextSha256:context(owner,sessionSha256),
      sessionSha256,emailHmac:hmac(key,owner.email.toLowerCase()),
      otpHmac:hmac(key,CUTOVER_PURPOSE+":"+input.challengeId+":"+input.otp)
    };
    try {
      const consumed=await store.consumeOnce(row);
      if(consumed?.code!=="RECORDED"||!UUID.test(consumed.receiptId??"")||
         !SHA64.test(consumed.receiptSha256??"")||
         !eq(consumed.receiptMacSha256,receiptHmac(row,consumed)))
        return fail("CUTOVER_OTP_OR_RECEIPT_DENIED");
      const readback=await store.receiptReadback(row);
      if(readback?.code!=="RECORDED"||
         readback.receiptId!==consumed.receiptId||
         !eq(readback.receiptSha256,consumed.receiptSha256)||
         !eq(readback.receiptMacSha256,receiptHmac(row,readback)))
        return fail("CUTOVER_RECEIPT_READBACK_DENIED");
      // A durable Owner CUTOVER INTENT is NOT an executable release permit.
      return Object.freeze({...result("CUTOVER_INTENT_RECORDED",
        {receiptId:consumed.receiptId,receiptSha256:consumed.receiptSha256}),
        cutoverIntentRecorded:true});
    }catch{return fail("CUTOVER_STORE_UNAVAILABLE")}
  }
  return Object.freeze({issue,confirm});
}
