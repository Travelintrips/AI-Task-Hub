/**
 * CST-DEV Issue #1947: bootstrap-only Owner intent BEFORE Policy B tables.
 *
 * SOURCE ONLY / LOCAL FIRST. Not mounted or executed by any active service.
 * Reuses independent existing Hub Google Super Admin + Owner link verification
 * via a trusted injected port; DOES NOT treat caller-supplied JSON as auth.
 *
 * An authenticated intent is not an Owner policy amendment, an OTP receipt,
 * a release, or automatic permission to apply SQL. A *separate* trusted
 * infrastructure authorization gate must verify a persisted receipt first.
 */
import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";

export const PHASE0_PROJECT="xssrfshdrtdfupgqwfdw";
export const PHASE0_PURPOSE="CST_DEV_POLICY_B_BOOTSTRAP_SCHEMA_NOLOGIN_ONLY_V1";
export const PHASE0_SOURCE_SHA="1e1a7f74afcb9702b4add51ecc8a48703d48d19a";
export const PHASE0_MIGRATION_SHA256=
  "89492a1d75ebde54d278d721a429fbb9ab798c7eed69700edc386c057f18c5a5";
export const PHASE0_HOST="https://dev-ai-task.cstlogistic.co.id";
export const PHASE0_EXPLICIT_ACTION="REQUEST_DEV_ONLY_NOLOGIN_SCHEMA_BOOTSTRAP";
const HEX48=/^[a-f0-9]{48}$/;
const HEX64=/^[a-f0-9]{64}$/;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const MAX_CHALLENGES=16;
const TTL_MS=120_000;
const sha=s=>createHash("sha256").update(s,"utf8").digest("hex");
const hm=(key,s)=>createHmac("sha256",key).update(s,"utf8").digest("hex");
const same=(a,b)=>typeof a==="string" && typeof b==="string" &&
  HEX64.test(a)&&HEX64.test(b)&&timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const denied=code=>Object.freeze({
  code,ownerAuthenticated:false,bootstrapIntentRecorded:false,
  policyBOwnerApprovalRecorded:false,policyBOtpRecorded:false,
  canApplySchema:false,canEnableLogin:false,releaseAuthorized:false,
  workerDispatchAuthorized:false,prodAuthorized:false
});
const ready=(code,extra={})=>Object.freeze({
  ...denied(code),...extra
});
const strictToken=s=>typeof s==="string" && s.length>=48&&s.length<=4096&&JWT.test(s);
const isTrustedOwner=(o,now)=>o&&typeof o==="object"&&
  o.identitySource==="VERIFIED_CST_HUB_GOOGLE_SUPERADMIN"&&
  o.ownerLinked===true&&o.accountType==="internal"&&o.role==="owner"&&
  o.status==="active"&&o.mustChangePassword===false&&
  Number.isSafeInteger(o.ownerId)&&o.ownerId>0&&
  Number.isSafeInteger(o.verifiedAtMs)&&
  o.verifiedAtMs<=now+30_000&&o.verifiedAtMs>=now-300_000;

/**
 * The 3 ports MUST be provided by trusted server code, never HTTP JSON.
 * verifyHubOwner must call existing signed Hub Google Super Admin session +
 * Owner identity-link / existing internal Owner readers, not merely decode JWT.
 * verifyCurrentGithubReview must re-read the approved exact SHA/source scope.
 * recordDurableIntent must fsync a private audit/receipt using a distinct
 * pre-existing trusted storage channel; it may not use Policy B tables.
 * No builtin I/O or automatic role/DDL provisioning exists in this module.
 */
export function createPolicyBPhase0BootstrapIntent({
  secretBase64url,verifyHubOwner,verifyCurrentGithubReview,
  recordDurableIntent,clock=()=>Date.now()
}={}){
  if(typeof secretBase64url!=="string" ||
     !/^[A-Za-z0-9_-]{43}$/.test(secretBase64url))
    throw Error("PHASE0_DISTINCT_SECRET_REQUIRED");
  const key=Buffer.from(secretBase64url,"base64url");
  if(key.length!==32||key.toString("base64url")!==secretBase64url||
     typeof verifyHubOwner!=="function"||
     typeof verifyCurrentGithubReview!=="function"||
     typeof recordDurableIntent!=="function"||
     typeof clock!=="function")
    throw Error("PHASE0_TRUSTED_PORTS_REQUIRED");
  const pending=new Map();
  const prune=now=>{
    for(const [n,x] of pending)if(x.expiresAtMs<=now)pending.delete(n);
  };
  const currentOwner=async(token,now)=>{
    if(!strictToken(token))return null;
    try{
      const o=await verifyHubOwner(token);
      return isTrustedOwner(o,now)?o:null;
    }catch{return null;}
  };
  const freshReviewedSource=async()=>{
    try{return await verifyCurrentGithubReview({
      project:PHASE0_PROJECT,sourceSha:PHASE0_SOURCE_SHA,
      migrationSha256:PHASE0_MIGRATION_SHA256,
      purpose:PHASE0_PURPOSE
    })===true;}catch{return false;}
  };
  return Object.freeze({
    issue:async({bearerToken,origin}={})=>{
      const now=clock();
      if(!Number.isSafeInteger(now)||origin!==PHASE0_HOST)
        return denied("PHASE0_HOST_OR_CLOCK_DENIED");
      const o=await currentOwner(bearerToken,now);
      if(!o)return denied("PHASE0_VERIFIED_OWNER_REQUIRED");
      if(!(await freshReviewedSource()))
        return denied("PHASE0_CURRENT_REVIEW_REQUIRED");
      prune(now);
      if(pending.size>=MAX_CHALLENGES)
        return denied("PHASE0_PENDING_LIMIT");
      // One current challenge for this existing internal Owner.
      for(const [n,x] of pending)if(x.ownerId===o.ownerId)pending.delete(n);
      const nonce=randomBytes(24).toString("hex");
      const nonceHash=sha(nonce);
      const sessionHash=hm(key,"PHASE0_SESSION:"+bearerToken);
      const expiresAtMs=now+TTL_MS;
      const contextSha256=sha(JSON.stringify([
        PHASE0_PURPOSE,PHASE0_PROJECT,PHASE0_SOURCE_SHA,
        PHASE0_MIGRATION_SHA256,String(o.ownerId),nonceHash,expiresAtMs
      ]));
      const csrf=hm(key,"PHASE0_CSRF:"+sessionHash+":"+nonceHash+":"+contextSha256);
      pending.set(nonceHash,{ownerId:o.ownerId,sessionHash,
        nonceHash,contextSha256,csrf,expiresAtMs});
      return ready("PHASE0_CHALLENGE_ISSUED",{
        nonce,csrf,contextSha256,
        expiresAt:new Date(expiresAtMs).toISOString(),
        purpose:PHASE0_PURPOSE,scope:"DEV_ONLY_NOLOGIN_SCHEMA",
        ownerAuthenticated:true
      });
    },
    confirm:async({
      bearerToken,origin,nonce,csrf,contextSha256,
      explicitAction
    }={})=>{
      const now=clock();
      if(!Number.isSafeInteger(now)||origin!==PHASE0_HOST||
         typeof nonce!=="string"||!HEX48.test(nonce))
        return denied("PHASE0_CONFIRM_INVALID");
      const nonceHash=sha(nonce);
      const entry=pending.get(nonceHash);
      // Consume atomically before calling any asynchronous trusted port.
      if(entry)pending.delete(nonceHash);
      if(!entry||entry.expiresAtMs<=now||
         explicitAction!==PHASE0_EXPLICIT_ACTION||
         !same(csrf,entry.csrf) ||
         !same(contextSha256,entry.contextSha256))
        return denied("PHASE0_EXPIRED_REPLAY_OR_CONTEXT");
      const o=await currentOwner(bearerToken,now);
      if(!o||o.ownerId!==entry.ownerId||
         !same(hm(key,"PHASE0_SESSION:"+bearerToken),entry.sessionHash))
        return denied("PHASE0_OWNER_SESSION_NOT_CURRENT");
      if(!(await freshReviewedSource()))
        return denied("PHASE0_REVIEW_REVOKED");
      const payload=Object.freeze({
        purpose:PHASE0_PURPOSE,project:PHASE0_PROJECT,
        sourceSha:PHASE0_SOURCE_SHA,migrationSha256:PHASE0_MIGRATION_SHA256,
        action:PHASE0_EXPLICIT_ACTION,roleState:"NOLOGIN",
        ownerId:entry.ownerId,sessionHash:entry.sessionHash,
        contextSha256:entry.contextSha256,nonceHash:entry.nonceHash,
        confirmedAtMs:now,expiresAtMs:entry.expiresAtMs
      });
      const digest=sha(JSON.stringify(payload));
      let audit;
      try{audit=await recordDurableIntent(payload,digest);}
      catch{return denied("PHASE0_DURABLE_AUDIT_UNAVAILABLE");}
      // The audit store must be independent of the unprovisioned Policy B
      // schema, and verify/restrict the receipt's digest and purpose itself.
      if(!audit||audit.stored!==true||audit.exclusiveCreateSynced!==true||
         audit.purpose!==PHASE0_PURPOSE ||
         !UUID.test(audit.receiptId)||!same(audit.payloadSha256,digest))
        return denied("PHASE0_DURABLE_AUDIT_UNVERIFIED");
      return ready("PHASE0_AUTHENTICATED_INTENT_RECORDED",{
        ownerAuthenticated:true,bootstrapIntentRecorded:true,
        receiptId:audit.receiptId,payloadSha256:digest,
        purpose:PHASE0_PURPOSE,scope:"DEV_ONLY_NOLOGIN_SCHEMA"
      });
    },
    status:()=>Object.freeze({...denied("PHASE0_DEFAULT_OFF"),
      challengeCount:pending.size})
  });
}
