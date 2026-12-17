/**
 * Source-only runtime ports QA, synthetic SMTP and GitHub network only.
 * No live email, credentials, database connector or service activation.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {mkdtemp,rm,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createIssue1947Phase0PreconsentRuntimePorts} from
  "./issue1947_phase0_preconsent_runtime_ports.mjs";
import {
  CUTOVER_ACTION,CUTOVER_PROJECT,CUTOVER_PURPOSE,CUTOVER_SOURCE_SHA
} from "./issue1947_phase0_cutover_intent.mjs";
const originalNode=process.env.NODE_ENV;
const originalApp=process.env.APP_ENV;
process.env.NODE_ENV="test";process.env.APP_ENV="development";
test.after(()=>{
  if(originalNode===undefined)delete process.env.NODE_ENV;
  else process.env.NODE_ENV=originalNode;
  if(originalApp===undefined)delete process.env.APP_ENV;
  else process.env.APP_ENV=originalApp;
});
const secret=()=>randomBytes(32).toString("base64url");
const digest=createHash("sha256").update("REVIEWED_PINNED_BUNDLE").digest("hex");
function config(dir){
  return {
    NODE_ENV:"development",APP_ENV:"development",
    PUBLIC_APP_BASE_URL:"https://dev-ai-task.cstlogistic.co.id",
    ISSUE1947_PHASE0_PRECONSENT_ENABLED:"true",
    ISSUE1947_PHASE0_SOURCE_HEAD:CUTOVER_SOURCE_SHA,
    ISSUE1947_PHASE0_PROJECT:CUTOVER_PROJECT,
    ISSUE1947_PHASE0_OWNER_ID:"27",
    ISSUE1947_PHASE0_HUB_OWNER_ID:"trusted-signed-hub-user",
    ISSUE1947_PHASE0_OWNER_EMAIL:"owner@example.test",
    ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256:digest,
    ISSUE1947_PHASE0_INTENT_KEY:secret(),
    ISSUE1947_PHASE0_AUDIT_KEY:secret(),
    ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR:dir,
    B00106_OWNER_CSRF_SECRET_BASE64URL:secret(),
    SMTP_HOST:"smtp.hostinger.com",SMTP_PORT:"465",
    SMTP_USER:"sender@example.test",SMTP_FROM:"sender@example.test",
    SMTP_PASS:"test-only-no-real-account",
    ISSUE1947_GITHUB_ROOT_SOCKET_DIR:"/var/lib/cst-issue1947-gh-readonly"
  };
}
const scope={
  purpose:CUTOVER_PURPOSE,action:CUTOVER_ACTION,project:CUTOVER_PROJECT,
  sourceSha:CUTOVER_SOURCE_SHA,buildDigestSha256:digest
};
async function fixture(){
  const dir=await mkdtemp(join(tmpdir(),"cst1947-ports-"));
  return {dir,env:config(dir),cleanup:async()=>rm(dir,{recursive:true,force:true})};
}
test("default OFF never constructs SMTP transport or receipt store",async()=>{
  const r=await createIssue1947Phase0PreconsentRuntimePorts({env:{}});
  assert.equal(r,null);
});
test("PROD, invalid source, missing secret or different purpose denied",async()=>{
  const f=await fixture();try{
    const bad=[
      {NODE_ENV:"production"},{APP_ENV:"production"},
      {ISSUE1947_PHASE0_SOURCE_HEAD:"0".repeat(40)},
      {ISSUE1947_PHASE0_PROJECT:"prod"},
      {ISSUE1947_PHASE0_OWNER_ID:"0"},
      {ISSUE1947_PHASE0_OWNER_ID:"28"},
      {ISSUE1947_PHASE0_HUB_OWNER_ID:""},
      {ISSUE1947_PHASE0_OWNER_EMAIL:"other@not-a-valid-email"},
      {ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256:"no-digest"},
      {ISSUE1947_PHASE0_INTENT_KEY:"bad"},
      {ISSUE1947_GITHUB_ROOT_SOCKET_DIR:"/tmp/untrusted"},
      {CST_PHASE0_GITHUB_TOKEN_READONLY:"X".repeat(60)}
    ];
    for(const update of bad)
      await assert.rejects(createIssue1947Phase0PreconsentRuntimePorts({
        env:{...f.env,...update}
      }),/ISSUE1947_PRECONSENT_PORTS_NOT_AUTHORIZED/);
    assert.deepEqual(await readdir(f.dir),[]);
  }finally{await f.cleanup()}
});
test("B00106 purpose secret cannot be reused for phase0 consent",async()=>{
  const f=await fixture();try{
    await assert.rejects(createIssue1947Phase0PreconsentRuntimePorts({
      env:{...f.env,
        ISSUE1947_PHASE0_INTENT_KEY:f.env.B00106_OWNER_CSRF_SECRET_BASE64URL}
    }),/ISSUE1947_PRECONSENT_PORTS_NOT_AUTHORIZED/);
    await assert.rejects(createIssue1947Phase0PreconsentRuntimePorts({
      env:{...f.env,ISSUE1947_PHASE0_INTENT_KEY:f.env.ISSUE1947_PHASE0_AUDIT_KEY}
    }),/ISSUE1947_PRECONSENT_PORTS_NOT_AUTHORIZED/);
  }finally{await f.cleanup()}
});
test("missing precreated private directory fails without creating it",async()=>{
  const f=await fixture();try{
    await assert.rejects(createIssue1947Phase0PreconsentRuntimePorts({
      env:{...f.env,
        ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR:join(f.dir,"unprovisioned")}
    }),/ENOENT|CUTOVER_PRIVATE_STORE_UNAVAILABLE/);
    assert.deepEqual(await readdir(f.dir),[]);
  }finally{await f.cleanup()}
});
test("existing SMTP Hostinger sender accepted only for source-bound OTP",async()=>{
  const f=await fixture();try{
    let transports=0,deliveries=[];
    const ports=await createIssue1947Phase0PreconsentRuntimePorts({
      env:f.env,
      createTransport:opts=>{
        transports++;assert.equal(opts.host,"smtp.hostinger.com");
        assert.equal(opts.port,465);assert.equal(opts.secure,true);
        assert.equal(opts.auth.user,"sender@example.test");
        return {sendMail:async msg=>{
          deliveries.push(msg);
          return {accepted:["owner@example.test"],rejected:[]};
        }};
      },
      fetcher:async()=>({status:403})
    });
    assert.equal(ports.expectedOwnerId,27);
    assert.equal(ports.expectedHubOwnerId,"trusted-signed-hub-user");
    assert.equal(ports.expectedOwnerEmail,"owner@example.test");
    assert.equal(ports.bundleDigestSha256,digest);
    assert.equal(transports,0);
    assert.deepEqual(await ports.sendOtp("other@example.test","12345678",scope),{ok:false});
    assert.deepEqual(await ports.sendOtp("owner@example.test","not-a-code",scope),{ok:false});
    assert.deepEqual(await ports.sendOtp("owner@example.test","12345678",
      {...scope,purpose:"VERIFY_OWNER_IDENTITY_B00106_DEV_V1"}),{ok:false});
    assert.deepEqual(await ports.sendOtp("owner@example.test","12345678",
      {...scope,buildDigestSha256:"0".repeat(64)}),{ok:false});
    assert.equal(transports,0);
    assert.deepEqual(await ports.sendOtp("owner@example.test","01234567",scope),{ok:true});
    assert.equal(transports,1);
    assert.equal(deliveries.length,1);
    assert.match(deliveries[0].subject,/Phase-0/);
    assert.match(deliveries[0].text,/CST_DEV_ISSUE1947_PHASE0_RUNTIME_CUTOVER_V1/);
    assert.doesNotMatch(deliveries[0].text,/B001-06/);
    assert.equal(await ports.verifyCurrentGithubReview(scope),false); // 403 fail closed
    assert.deepEqual(await readdir(f.dir),[]); // only email mock; no OTP issue
  }finally{await f.cleanup()}
});
test("source review rejects changed purpose and digest before GitHub fetch",async()=>{
  const f=await fixture();try{
    let calls=0;
    const ports=await createIssue1947Phase0PreconsentRuntimePorts({
      env:f.env,createTransport:()=>({sendMail:async()=>({accepted:[],rejected:[]})}),
      fetcher:async()=>{calls++;throw Error("NOT_USED")}
    });
    assert.equal(await ports.verifyCurrentGithubReview({...scope,sourceSha:"0".repeat(40)}),false);
    assert.equal(await ports.verifyCurrentGithubReview({...scope,project:"prod"}),false);
    assert.equal(await ports.verifyCurrentGithubReview({...scope,buildDigestSha256:"0".repeat(64)}),false);
    assert.equal(calls,0);
  }finally{await f.cleanup()}
});
test("missing SMTP credentials or new SMTP provider always denied",async()=>{
  const f=await fixture();try{
    for(const update of [
      {SMTP_HOST:"smtp.gmail.com"},
      {SMTP_PORT:"587"},
      {SMTP_USER:"wrong"},
      {SMTP_FROM:"different@example.test"},
      {SMTP_PASS:""}
    ])await assert.rejects(createIssue1947Phase0PreconsentRuntimePorts({
      env:{...f.env,...update}
    }),/ISSUE1947_PRECONSENT_PORTS_NOT_AUTHORIZED/);
  }finally{await f.cleanup()}
});

test("real runtime ports with DISTINCT audit and intent keys record a valid OTP receipt once",async()=>{
  const f=await fixture();try{
    const {createPhase0CutoverIntent}=await import("./issue1947_phase0_cutover_intent.mjs");
    let emailedOtp=null;
    const ports=await createIssue1947Phase0PreconsentRuntimePorts({
      env:f.env,
      createTransport:()=>({sendMail:async message=>{
        emailedOtp=message.text.match(/Kode persetujuan pra-aktivasi Phase-0 DEV: ([0-9]{8})/)?.[1]??null;
        return {accepted:["owner@example.test"],rejected:[]};
      }}),
      fetcher:async()=>({status:403})
    });
    assert.notEqual(f.env.ISSUE1947_PHASE0_AUDIT_KEY,
      f.env.ISSUE1947_PHASE0_INTENT_KEY);
    const token="a".repeat(45)+"."+"b".repeat(45)+"."+"c".repeat(45);
    const csrf=createHash("sha256").update("CST_DEV_PHASE0_CUTOVER_CSRF_V1:"+token).digest("hex");
    const input={token,csrf,origin:"https://dev-ai-task.cstlogistic.co.id",
      explicitAction:CUTOVER_ACTION};
    // Test-only trusted Google/review fixture. The production HTTP handlers
    // use the real Supabase Owner verification and current GitHub review.
    const core=createPhase0CutoverIntent({
      enabled:true,expectedOwnerId:ports.expectedOwnerId,
      buildDigestSha256:ports.bundleDigestSha256,
      secretBase64url:ports.secretBase64url,
      store:ports.store,sendOtp:ports.sendOtp,
      verifyHubOwner:async()=>({
        identitySource:"VERIFIED_CST_HUB_GOOGLE_SUPERADMIN",
        ownerLinked:true,ownerId:27,email:"owner@example.test",
        role:"owner",accountType:"internal",status:"active",
        mustChangePassword:false,verifiedAtMs:Date.now()
      }),
      verifyCurrentGithubReview:async()=>true
    });
    const issued=await core.issue(input);
    assert.equal(issued.code,"CUTOVER_OTP_SENT");
    assert.match(emailedOtp,/^[0-9]{8}$/);
    const confirmed=await core.confirm({
      ...input,challengeId:issued.challengeId,otp:emailedOtp
    });
    assert.equal(confirmed.code,"CUTOVER_INTENT_RECORDED");
    assert.equal(confirmed.cutoverIntentRecorded,true);
    assert.equal(confirmed.releaseAuthorized,false);
    assert.equal(confirmed.devRuntimeActivated,false);
    assert.equal(confirmed.prodAuthorized,false);
    assert.equal((await core.confirm({
      ...input,challengeId:issued.challengeId,otp:emailedOtp
    })).code,"CUTOVER_OTP_OR_RECEIPT_DENIED");
    const stored=await readdir(f.dir);
    assert.equal(stored.filter(x=>x.startsWith("receipt-")).length,1);
  }finally{await f.cleanup()}
});
test("private receipt store refuses missing or reused intent key",async()=>{
  const f=await fixture();try{
    const {createPhase0CutoverPrivateStore}=await import("./issue1947_phase0_cutover_private_store.mjs");
    await assert.rejects(createPhase0CutoverPrivateStore({
      directory:f.dir,secretBase64url:f.env.ISSUE1947_PHASE0_AUDIT_KEY
    }),/CUTOVER_PRIVATE_STORE_UNAVAILABLE/);
    await assert.rejects(createPhase0CutoverPrivateStore({
      directory:f.dir,
      secretBase64url:f.env.ISSUE1947_PHASE0_AUDIT_KEY,
      receiptSecretBase64url:f.env.ISSUE1947_PHASE0_AUDIT_KEY
    }),/CUTOVER_PRIVATE_STORE_UNAVAILABLE/);
    assert.deepEqual(await readdir(f.dir),[]);
  }finally{await f.cleanup()}
});
