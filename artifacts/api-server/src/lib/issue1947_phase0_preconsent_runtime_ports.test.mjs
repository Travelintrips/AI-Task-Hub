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
    ISSUE1947_PHASE0_OWNER_EMAIL:"owner@example.test",
    ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256:digest,
    ISSUE1947_PHASE0_INTENT_KEY:secret(),
    ISSUE1947_PHASE0_AUDIT_KEY:secret(),
    ISSUE1947_PHASE0_PRIVATE_RECEIPT_DIR:dir,
    B00106_OWNER_CSRF_SECRET_BASE64URL:secret(),
    SMTP_HOST:"smtp.hostinger.com",SMTP_PORT:"465",
    SMTP_USER:"sender@example.test",SMTP_FROM:"sender@example.test",
    SMTP_PASS:"test-only-no-real-account",
    CST_PHASE0_GITHUB_TOKEN_READONLY:"X".repeat(60)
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
      {ISSUE1947_PHASE0_OWNER_EMAIL:"other@not-a-valid-email"},
      {ISSUE1947_PHASE0_BUNDLE_DIGEST_SHA256:"no-digest"},
      {ISSUE1947_PHASE0_INTENT_KEY:"bad"},
      {CST_PHASE0_GITHUB_TOKEN_READONLY:""}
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
