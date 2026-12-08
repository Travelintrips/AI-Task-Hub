/**
 * CST-DEV Issue1947 Phase-0 PRE-CUTOVER Owner OTP runtime ports.
 * The already-live Hub app can host this narrow consent channel WITHOUT
 * mounting/enabling the Phase-0 runtime or creating a PostgreSQL connector.
 * Never uses B001-06 OTP/receipt or its purpose. All effects default OFF.
 */
import {createPhase0CutoverPrivateStore} from
  "./issue1947_phase0_cutover_private_store.mjs";
import {createPhase0CurrentGithubReview} from
  "./issue1947_policy_b_phase0_github_current_source.mjs";
import {createRootGithubReadOnlyFetcher} from
  "./issue1947_phase0_root_github_readonly_fetch.mjs";
import {
  PHASE0_PROJECT,PHASE0_PURPOSE,PHASE0_SOURCE_SHA,
  PHASE0_MIGRATION_SHA256
} from "./issue1947_policy_b_phase0_bootstrap_intent.mjs";
import {
  CUTOVER_PURPOSE,CUTOVER_ACTION,CUTOVER_PROJECT,CUTOVER_SOURCE_SHA
} from "./issue1947_phase0_cutover_intent.mjs";

const EMAIL=/^[^\s@<>"\r\n]+@[^\s@<>"\r\n]+\.[^\s@<>"\r\n]+$/;
const B64=/^[A-Za-z0-9_-]{43}$/;
const HEX=/^[a-f0-9]{64}$/;
const NONEMPTY=s=>typeof s==="string"&&s.length>0;
const base64key=x=>typeof x==="string"&&B64.test(x)&&
  Buffer.from(x,"base64url").length===32&&
  Buffer.from(x,"base64url").toString("base64url")===x;
const deny=()=>{throw Error("ISSUE1947_PRECONSENT_PORTS_NOT_AUTHORIZED")};

export async function createIssue1947Phase0PreconsentRuntimePorts({
  env=process.env,createTransport,fetcher
}={}) {
  // Never create SMTP or receipt files while disabled.
  if(env?.ISSUE1947_PHASE0_PRECONSENT_ENABLED!=="true")return null;
  if(env.NODE_ENV!=="development"||env.APP_ENV!=="development"||
     env.PUBLIC_APP_BASE_URL?.replace(/\/+$/,"")!==
       "https://dev-ai-task.cstlogistic.co.id"||
     env.ISSUE1947_PHASE0_SOURCE_HEAD!==CUTOVER_SOURCE_SHA||
     env.ISSUE1947_PHASE0_PROJECT!==CUTOVER_PROJECT||
     // The Core legacy OTP Owner identifier is pinned separately from the
     // current Hub TEXT user identifier. Never relabel a Hub account as 27.
     env.ISSUE1947_PHASE0_OWNER_ID!=="27"||
     !/^[A-Za-z0-9_-]{1,128}$/.test(
       env.ISSUE1947_PHASE0_HUB_OWNER_ID??"")||
     !EMAIL.test(env.ISSUE1947_PHASE0_OWNER_EMAIL??"")||
     env.ISSUE1947_PHASE0_OWNER_EMAIL!==
       env.ISSUE1947_PHASE0_OWNER_EMAIL.toLowerCase().trim()||
     !HEX.test(env.ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256??"")||
     !base64key(env.ISSUE1947_PHASE0_INTENT_KEY)||
     !base64key(env.ISSUE1947_PHASE0_AUDIT_KEY)||
     env.ISSUE1947_PHASE0_INTENT_KEY===env.ISSUE1947_PHASE0_AUDIT_KEY||
     env.ISSUE1947_PHASE0_INTENT_KEY===env.B00106_OWNER_CSRF_SECRET_BASE64URL||
     env.ISSUE1947_PHASE0_AUDIT_KEY===env.B00106_OWNER_CSRF_SECRET_BASE64URL||
     !NONEMPTY(env.ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR)||
     env.SMTP_HOST!=="smtp.hostinger.com"||
     env.SMTP_PORT!=="465"||
     !EMAIL.test(env.SMTP_USER??"")||
     env.SMTP_FROM!==env.SMTP_USER||
     !NONEMPTY(env.SMTP_PASS)||
     // Existing root-scoped authenticated GitHub CLI credential stays on VPS.
     // Container connects ONLY to its fixed-source read-only Unix socket.
     env.ISSUE1947_GITHUB_ROOT_SOCKET_DIR!==
       "/var/lib/cst-issue1947-gh-readonly"||
     env.CST_PHASE0_GITHUB_TOKEN_READONLY!==undefined||
     createTransport!==undefined && !(process.env.NODE_ENV==="test"&&
       process.env.APP_ENV==="development")||
     fetcher!==undefined && !(process.env.NODE_ENV==="test"&&
       process.env.APP_ENV==="development"))deny();

  const expectedOwnerId=Number(env.ISSUE1947_PHASE0_OWNER_ID);
  const expectedHubOwnerId=env.ISSUE1947_PHASE0_HUB_OWNER_ID;
  const expectedOwnerEmail=env.ISSUE1947_PHASE0_OWNER_EMAIL;
  const bundleDigestSha256=env.ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256;
  // Requires already-provisioned owner-private storage directory (0700).
  // Never creates the directory or grants access to the Hub DB.
  const store=await createPhase0CutoverPrivateStore({
    directory:env.ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR,
    secretBase64url:env.ISSUE1947_PHASE0_AUDIT_KEY,
    receiptSecretBase64url:env.ISSUE1947_PHASE0_INTENT_KEY
  });
  const review=createPhase0CurrentGithubReview({
    enabled:true,reviewedHeadSha:CUTOVER_SOURCE_SHA,
    builtSourceSha:CUTOVER_SOURCE_SHA,prNumber:1972,
    trustedRootSocket:true,
    fetcher:fetcher??createRootGithubReadOnlyFetcher()
  });
  const verifyCurrentGithubReview=async(scope)=>{
    if(!scope||scope.purpose!==CUTOVER_PURPOSE||
       scope.action!==CUTOVER_ACTION||
       scope.project!==CUTOVER_PROJECT||
       scope.sourceSha!==CUTOVER_SOURCE_SHA||
       scope.buildDigestSha256!==bundleDigestSha256)return false;
    try {
      return await review.verifyCurrentGithubReview({
        project:PHASE0_PROJECT,sourceSha:PHASE0_SOURCE_SHA,
        migrationSha256:PHASE0_MIGRATION_SHA256,purpose:PHASE0_PURPOSE
      })===true;
    }catch{return false}
  };

  // Only existing Hostinger SMTP account; no provider/account provisioning.
  // createTransport is injectable strictly for isolated testing.
  let transport;
  const sendOtp=async(email,otp,scope)=>{
    if(email!==expectedOwnerEmail||!/^[0-9]{8}$/.test(otp??"")||
       scope?.purpose!==CUTOVER_PURPOSE||
       scope?.action!==CUTOVER_ACTION||
       scope?.project!==CUTOVER_PROJECT||
       scope?.sourceSha!==CUTOVER_SOURCE_SHA||
       scope?.buildDigestSha256!==bundleDigestSha256)return {ok:false};
    try{
      if(!transport){
        const factory=createTransport??
          (await import("nodemailer")).default.createTransport;
        transport=factory({
          host:"smtp.hostinger.com",port:465,secure:true,
          auth:{user:env.SMTP_USER,pass:env.SMTP_PASS},
          tls:{rejectUnauthorized:true,minVersion:"TLSv1.2"},
          pool:false,connectionTimeout:10_000,
          greetingTimeout:10_000,socketTimeout:15_000
        });
      }
      if(typeof transport?.sendMail!=="function")return {ok:false};
      const title="CST-DEV | OTP Persetujuan Pra-Aktivasi Phase-0";
      const txt=[
        "Kode persetujuan pra-aktivasi Phase-0 DEV: "+otp,
        "Tujuan: "+CUTOVER_PURPOSE,
        "Source: "+CUTOVER_SOURCE_SHA,
        "Bundle digest: "+bundleDigestSha256,
        "Berlaku 5 menit, sekali pakai. Tidak mengizinkan merge,",
        "deployment otomatis, migrasi database, worker, atau PROD."
      ].join("\n");
      const sent=await transport.sendMail({
        from:env.SMTP_FROM,to:expectedOwnerEmail,
        subject:title,text:txt
      });
      return {ok:Array.isArray(sent?.accepted)&&sent.accepted.length===1&&
        sent.accepted[0].toLowerCase()===expectedOwnerEmail&&
        Array.isArray(sent?.rejected)&&sent.rejected.length===0};
    }catch{return {ok:false}}
  };
  return Object.freeze({
    expectedOwnerId,expectedHubOwnerId,expectedOwnerEmail,bundleDigestSha256,
    secretBase64url:env.ISSUE1947_PHASE0_INTENT_KEY,
    store,sendOtp,verifyCurrentGithubReview
  });
}
