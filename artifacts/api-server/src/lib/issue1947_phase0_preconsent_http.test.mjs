/**
 * CST DEV Issue1947 — REAL loopback Express HTTP + durable file/OTP QA.
 * Tests inject a synthetic requireAuth and Google verifier; NEVER live OTP.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {request as httpRequest} from "node:http";
import {createHash,randomBytes} from "node:crypto";
import {mkdtemp,readdir,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {createIssue1947Phase0PreconsentHandlers} from
  "./issue1947_phase0_preconsent_http.mjs";
import {createPhase0CutoverPrivateStore} from
  "./issue1947_phase0_cutover_private_store.mjs";
import {CUTOVER_ACTION,CUTOVER_SOURCE_SHA,CUTOVER_PURPOSE} from
  "./issue1947_phase0_cutover_intent.mjs";

const require=createRequire(import.meta.url);
const express=require("express");
const HOST="dev-ai-task.cstlogistic.co.id";
const ORIGIN="https://"+HOST;
const sha=x=>createHash("sha256").update(x,"utf8").digest("hex");
const jwt="a".repeat(46)+"."+"b".repeat(46)+"."+"c".repeat(46);
const google="z".repeat(64);
const csrf=sha("CST_DEV_PHASE0_CUTOVER_CSRF_V1:"+jwt);
const project="xssrfshdrtdfupgqwfdw";
const digest=sha("REVIEWED_STAGED_PHASE0_BUNDLE");
const key=randomBytes(32).toString("base64url");
const auditKey=randomBytes(32).toString("base64url");
const owner=()=>({
  id:"trusted-signed-hub-user",email:"owner@example.test",
  role:"super_admin",companyId:null,authSource:"supabase_google_identity",
  authVerifiedAt:Date.now()
});
const env=(enabled=true)=>({
  NODE_ENV:"development",APP_ENV:"development",
  ISSUE1947_PHASE0_PRECONSENT_ENABLED:enabled?"true":"false"
});
const noAuthority=reply=>{
  for(const k of ["releaseAuthorized","devRuntimeActivated","prodAuthorized"])
    assert.equal(reply[k],false,k);
};
async function setup({enabled=true,review=true,ownerUser=owner(),
  verified=true,mailOkay=true,hubOwnerId="trusted-signed-hub-user",
  coreOwnerId=27}={}){
  const dir=await mkdtemp(join(tmpdir(),"cst1947-preconsent-"));
  const store=await createPhase0CutoverPrivateStore({
    directory:dir,secretBase64url:auditKey,
    receiptSecretBase64url:key
  });
  const events={owner:0,ports:0,email:0,review:0,otp:null,validReview:review};
  const bodyUser=ownerUser;
  const handlers=createIssue1947Phase0PreconsentHandlers({
    env:env(enabled),
    verifyOwner:async({req,googleAccessToken})=>{
      events.owner++;
      assert.equal(googleAccessToken,google);
      if(!verified)return null;
      return {
        user:req.user,sessionToken:jwt,
        verifiedGoogleOwner:true,verifiedOwnerEmail:"owner@example.test",
        googleIdentityProof:{
          verifiedGoogleOwner:true,googleSubjectId:"google-subject-verified",
          googleVerifiedAtMs:Date.now()
        }
      };
    },
    getPorts:async()=>{
      events.ports++;
      return {
        expectedOwnerId:coreOwnerId,expectedHubOwnerId:hubOwnerId,
        expectedOwnerEmail:"owner@example.test",
        bundleDigestSha256:digest,secretBase64url:key,store,
        sendOtp:async(email,otp,scope)=>{
          events.email++;events.otp=otp;
          assert.equal(email,"owner@example.test");
          assert.equal(scope.purpose,CUTOVER_PURPOSE);
          assert.equal(scope.sourceSha,CUTOVER_SOURCE_SHA);
          return {ok:mailOkay};
        },
        verifyCurrentGithubReview:async()=>{events.review++;return events.validReview}
      };
    }
  });
  const app=express();
  app.disable("x-powered-by");
  app.set("trust proxy","loopback");
  app.use(express.json({limit:"16kb",strict:true}));
  app.use((req,_res,next)=>{req.user=bodyUser;next()}); // MOCK only
  const prefix="/api/auth/issue1947/phase0-preconsent";
  app.get(prefix+"/status",handlers.status);
  app.post(prefix+"/issue",handlers.issue);
  app.post(prefix+"/confirm",handlers.confirm);
  app.use((_req,res)=>res.status(404).json({error:"NOT_FOUND"}));
  const server=await new Promise((resolve,reject)=>{
    const s=app.listen(0,"127.0.0.1",()=>resolve(s));
    s.once("error",reject);
  });
  const port=server.address().port;
  async function send(path,fields={},headers={}){
    const method=path.endsWith("/status")?"GET":"POST";
    const body=method==="POST"?JSON.stringify(fields):null;
    const supplied={
      Host:HOST,Origin:ORIGIN,Authorization:"Bearer "+jwt,
      "X-Forwarded-Proto":"https",
      "X-Issue1947-Phase0-Csrf":csrf,
      "Content-Type":"application/json",...headers
    };
    if(body!==null)supplied["Content-Length"]=Buffer.byteLength(body);
    return await new Promise((resolve,reject)=>{
      const call=httpRequest({hostname:"127.0.0.1",port,
        method,path:prefix+path,headers:supplied},reply=>{
        let text="";reply.setEncoding("utf8");
        reply.on("data",chunk=>{text+=chunk});
        reply.on("end",()=>{
          try{resolve({status:reply.statusCode,body:JSON.parse(text),
            headers:reply.headers})}catch(error){reject(error)}
        });
      });
      call.on("error",reject);
      call.end(body??undefined);
    });
  }
  return {send,events,dir,store,close:async()=>{
    await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
    await rm(dir,{recursive:true,force:true});
  }};
}
const issueBody={explicitAction:CUTOVER_ACTION,googleAccessToken:google};
const confirmBody=(challengeId,otp)=>({
  explicitAction:CUTOVER_ACTION,googleAccessToken:google,challengeId,otp
});
test("status on existing Hub reports pre-consent scope only, no OTP",async()=>{
  const x=await setup();try{
    const r=await x.send("/status");
    assert.equal(r.status,200);
    assert.equal(r.body.csrf,csrf);
    assert.equal(r.body.targetSourceSha,CUTOVER_SOURCE_SHA);
    assert.equal(r.body.purpose,CUTOVER_PURPOSE);
    noAuthority(r.body);
    assert.equal(x.events.email,0);
    assert.equal(x.events.ports,0);
  }finally{await x.close()}
});
test("disabled pre-consent is always 404 before ports, emails or Google",async()=>{
  const x=await setup({enabled:false});try{
    assert.equal((await x.send("/status")).status,404);
    assert.equal((await x.send("/issue",issueBody)).status,404);
    assert.deepEqual([x.events.ports,x.events.owner,x.events.email],[0,0,0]);
  }finally{await x.close()}
});
test("real HTTP issue+confirm creates one disk receipt; no release/PROD",async()=>{
  const x=await setup();try{
    const issued=await x.send("/issue",issueBody);
    assert.equal(issued.status,202,JSON.stringify(issued.body));noAuthority(issued.body);
    assert.equal(issued.body.cutoverIntentRecorded,false);
    assert.match(x.events.otp,/^[0-9]{8}$/);
    const confirmed=await x.send("/confirm",confirmBody(
      issued.body.challengeId,x.events.otp));
    assert.equal(confirmed.status,200);noAuthority(confirmed.body);
    assert.equal(confirmed.body.code,"CUTOVER_INTENT_RECORDED");
    assert.equal(confirmed.body.cutoverIntentRecorded,true);
    const files=await readdir(x.dir);
    assert.equal(files.filter(f=>f.startsWith("receipt-")).length,1);
    const contents=(await Promise.all(files.map(f=>readFile(join(x.dir,f),"utf8")))).join("\n");
    assert.ok(!contents.includes(jwt));assert.ok(!contents.includes(google));
    assert.ok(!contents.includes(x.events.otp));
    assert.equal((await x.send("/confirm",confirmBody(
      issued.body.challengeId,x.events.otp))).status,403);
  }finally{await x.close()}
});
test("wrong OTP consumes the attempt so correct retry is refused",async()=>{
  const x=await setup();try{
    const i=(await x.send("/issue",issueBody)).body;
    const wrong=x.events.otp==="00000000"?"11111111":"00000000";
    assert.equal((await x.send("/confirm",confirmBody(i.challengeId,wrong))).status,403);
    assert.equal((await x.send("/confirm",confirmBody(i.challengeId,x.events.otp))).status,403);
  }finally{await x.close()}
});
test("revoked current Github source review stops OTP issue",async()=>{
  const x=await setup({review:false});try{
    const r=await x.send("/issue",issueBody);
    assert.equal(r.status,403);
    assert.equal(x.events.email,0);
    assert.equal((await readdir(x.dir)).length,0);
  }finally{await x.close()}
});
test("revoke review after issuing OTP prevents consent receipt",async()=>{
  const x=await setup();try{
    const issued=(await x.send("/issue",issueBody)).body;
    x.events.validReview=false;
    const r=await x.send("/confirm",confirmBody(issued.challengeId,x.events.otp));
    assert.equal(r.status,403);noAuthority(r.body);
    assert.equal((await readdir(x.dir)).filter(f=>f.startsWith("receipt-")).length,0);
  }finally{await x.close()}
});
test("fresh verified canonical Google Owner must pass on every request",async()=>{
  const x=await setup({verified:false});try{
    assert.equal((await x.send("/issue",issueBody)).status,403);
    assert.equal(x.events.email,0);
    assert.equal((await readdir(x.dir)).length,0);
  }finally{await x.close()}
});
test("read-only status permits an authenticated Super Admin to restart Google step-up",async()=>{
  const stale={...owner(),authSource:"email_only",authVerifiedAt:Date.now()-900_000};
  const x=await setup({ownerUser:stale});try{
    const status=await x.send("/status");
    assert.equal(status.status,200);
    assert.equal(status.body.requiresFreshGoogleStepUp,true);
    noAuthority(status.body);
    // Even with a valid CSRF, stale/unverified Google MUST NOT issue OTP.
    assert.equal((await x.send("/issue",issueBody)).status,404);
    assert.equal(x.events.ports,0);
    assert.equal(x.events.email,0);
  }finally{await x.close()}
});
test("origin, host, csrf, cookie spoofing blocked before Google",async()=>{
  const x=await setup();try{
    for(const head of [
      {Origin:"https://prod.example"},
      {Host:"prod.example"},
      {"X-Issue1947-Phase0-Csrf":"0".repeat(64)},
      {"X-Forwarded-Proto":"http"},
      {"X-Forwarded-Proto":"https,http"},
      {Cookie:"internal_session=fake"},
      {Forwarded:"proto=https"},
      {"X-Forwarded-Host":HOST}
    ]){
      const r=await x.send("/issue",issueBody,head);
      assert.equal(r.status,404,JSON.stringify(head));
    }
    assert.equal(x.events.ports,0);assert.equal(x.events.email,0);
  }finally{await x.close()}
});
test("invalid purpose, extra permissions, malformed confirm rejected",async()=>{
  const x=await setup();try{
    assert.equal((await x.send("/issue",{...issueBody,explicitAction:"APPROVE_PROD"})).status,400);
    assert.equal((await x.send("/issue",{...issueBody,releaseAuthorized:true})).status,400);
    assert.equal((await x.send("/confirm",confirmBody("bad","12345678"))).status,400);
    assert.equal(x.events.email,0);
  }finally{await x.close()}
});
test("mail failure invalidates challenge without a receipt",async()=>{
  const x=await setup({mailOkay:false});try{
    const r=await x.send("/issue",issueBody);
    assert.equal(r.status,403);noAuthority(r.body);
    assert.equal((await readdir(x.dir)).filter(f=>f.startsWith("receipt-")).length,0);
  }finally{await x.close()}
});
test("only existing signed requireAuth registration in Hub routes",()=>{
  const src=readFileSync(join(dirname(fileURLToPath(import.meta.url)),"../routes/auth.ts"),"utf8");
  assert.match(src,/createIssue1947Phase0PreconsentHandlers/);
  assert.match(src,/identityScope:"ISSUE1947_PHASE0_PRECONSENT"/);
  assert.match(src,/\/auth\/issue1947\/phase0-preconsent\/issue",requireAuth/);
  assert.match(src,/\/auth\/issue1947\/phase0-preconsent\/confirm",requireAuth/);
  assert.match(src,/\/auth\/gpt02\/b00106-owner-identity-otp\/issue", requireAuth/);
});

test("bounded per-owner OTP issue throttle rejects a fourth send",async()=>{
  const x=await setup();try{
    for(let n=0;n<3;n++){
      const res=await x.send("/issue",issueBody);
      assert.equal(res.status,202);
    }
    assert.equal(x.events.email,3);
    const denied=await x.send("/issue",issueBody);
    assert.equal(denied.status,429);
    assert.equal(denied.body.code,"ISSUE1947_OTP_ISSUE_RATE_LIMITED");
    assert.equal(x.events.email,3);
    assert.equal(denied.body.releaseAuthorized,false);
  }finally{await x.close()}
});

test("verified Hub Owner ID must match its separate server-side Hub pin",async()=>{
  const x=await setup({hubOwnerId:"different-hub-account"});try{
    const status=await x.send("/status");
    assert.equal(status.status,200);
    const denied=await x.send("/issue",issueBody);
    assert.equal(denied.status,403);
    assert.equal(denied.body.code,"ISSUE1947_FRESH_GOOGLE_OWNER_REQUIRED");
    assert.equal(x.events.email,0);
    assert.equal((await readdir(x.dir)).length,0);
  }finally{await x.close()}
});
test("Core numeric Owner cannot be substituted with an unverified configured ID",async()=>{
  const x=await setup({coreOwnerId:28});try{
    const denied=await x.send("/issue",issueBody);
    assert.equal(denied.status,503);
    assert.equal(denied.body.code,"ISSUE1947_PRECONSENT_PORTS_UNAVAILABLE");
    assert.equal(x.events.email,0);
  }finally{await x.close()}
});
