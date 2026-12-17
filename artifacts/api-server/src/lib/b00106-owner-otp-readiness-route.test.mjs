import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import express from 'express';
import {createServer,request} from 'node:http';
import {createB00106OwnerOtpStatusHandler} from './b00106-owner-otp-status.mjs';
import {issueB00106ReviewReceiptFromCliSource}
 from './b00106-openclaw-review-origin.mjs';
import {issueB00106DurableOwnerReviewReceipt}
 from './b00106-durable-review-receipt.mjs';
process.env.NODE_ENV='test';

const SRC='52704cec6d658f827c00793805bd12d60e06060cc14804d3ae607c04c7a5b76c';
const KEY=Buffer.alloc(32,9).toString('base64url');
const envDefault={NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_OTP_ISSUE_ENABLED:'false',
 B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false',
 B00106_REVIEW_SOURCE_SHA256:SRC,
};
const envOn={...envDefault,B00106_OWNER_OTP_ISSUE_ENABLED:'true',
 B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true'};
const owner={id:'123',role:'super_admin',companyId:'default',
 email:'owner@example.invalid',authSource:'supabase_google_identity'};
const nowMs=Date.now();
const runId='12345678-1234-4123-8123-123456789012';
const cli={
 status:'ok',summary:'completed',runId,result:{
  payloads:[{text:[
   'B00106_REVIEW_SOURCE_SHA256='+SRC,
   'B00106_REVIEW_AGENT=cst-engineering-reviewer',
   'B00106_REVIEW_SCOPE=SOURCE_ONLY',
   'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
   'FORMAL_GITHUB_APPROVAL=false',
   'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false',
  ].join('\n')}],
  meta:{aborted:false,agentMeta:{terminalReceipt:{
   runId,terminalDisposition:'visible',successfulToolNames:['read']
  }}}
 }
};
const hmacProof=(at=nowMs)=>{
 const r=issueB00106ReviewReceiptFromCliSource({cli,
  expectedSourceCommit:SRC,nowMs:at,exitCode:0,
  serverReviewSecretBase64url:KEY});
 return {review:r.review,reviewReceipt:r.receipt};
};
const ports=(proof=hmacProof())=>({
 reserveHttpAttemptOnce:()=>{throw Error('RATE_MUST_NOT_RUN')},
 loadTrustedReview:async()=>proof,
 withIssuer:()=>{throw Error('DB_MUST_NOT_RUN')},
 withApprovalReader:()=>{throw Error('DB_MUST_NOT_RUN')},
 withApprovalWriter:()=>{throw Error('DB_MUST_NOT_RUN')},
 deliverOwnerOtp:()=>{throw Error('SMTP_MUST_NOT_RUN')},
 serverReviewSecretBase64url:KEY,
 secretBase64url:Buffer.alloc(32,12).toString('base64url'),
});
const consentProof=()=>({
 kind:'B00106_CONSENT_TWO_ROLES_PREFLIGHT',ready:true,
 writerAuthenticated:true,readerAuthenticated:true,
 ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
 releaseDecision:'NO_GO'
});
const consentPorts=(p=ports(),preflight=async()=>consentProof())=>({
 ...p,preflightConfirmedConsent:preflight,
 readExistingConfirmedConsent:async()=>null,
 recordConfirmedConsentOnce:()=>{throw Error('CONSENT_MUST_NOT_WRITE_DURING_STATUS')}
});
const status=async({
 env=envDefault,user=owner,p=ports(),timestamp=nowMs,
}={})=>{
 const state={portCalls:0,rate:0,db:0,mail:0};
 const auth=(req,res,next)=>{
  if(req.headers.authorization==='Bearer owner-signed-token'){
   req.user=user;return next();
  }
  return res.status(401).json({error:'AUTH_REQUIRED'});
 };
 const app=express();
 app.get('/otp/status',auth,createB00106OwnerOtpStatusHandler({
  env,now:()=>timestamp,
  getPorts:()=>{state.portCalls++;return p;},
 }));
 const server=createServer(app);
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const port=server.address().port;
 const call=async bearer=>await new Promise((resolve,reject)=>{
  const req=request({host:'127.0.0.1',port,method:'GET',path:'/otp/status',headers:{
   ...(bearer?{authorization:bearer}:{})
  }},res=>{
   let body='';res.on('data',d=>body+=d);res.on('end',()=>{
    try{resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(body)})}
    catch(e){reject(e)}
   });
  });req.on('error',reject);req.end();
 });
 try{return {ok:await call('Bearer owner-signed-token'),
   unauth:await call(null),state};
 }finally{await new Promise(done=>server.close(done))}
};

test('default OFF returns false, no secret read or outbound side effects',async()=>{
 const r=await status();
 assert.equal(r.ok.status,200);
 assert.equal(r.ok.body.kind,'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1');
 assert.equal(r.ok.body.configured,false);
 assert.equal(r.ok.body.ownerApprovalRecorded,false);
 assert.equal(r.ok.body.grantsClaim,false);
 assert.equal(r.ok.body.grantsAck,false);
 assert.equal(r.ok.body.releaseDecision,'NO_GO');
 assert.equal(r.ok.headers['cache-control'],'no-store');
 assert.equal(r.unauth.status,401);
 assert.equal(r.state.portCalls,0);
});
test('both gates ON without HMAC root review remain not ready',async()=>{
 const r=await status({env:envOn,p:ports(undefined)});
 // Explicit missing trusted receipt must deny even with all ports bound.
 const absent=await status({env:envOn,p:{
  ...ports(),loadTrustedReview:async()=>{throw Error('ROOT_FILE_NOT_FOUND')}
 }});
 assert.equal(absent.ok.body.configured,false);
 assert.equal(absent.ok.status,200);
 const missing=await status({env:envOn,p:{
  ...ports(),loadTrustedReview:async()=>({review:null,reviewReceipt:null})
 }});
 assert.equal(missing.ok.body.configured,false);
 assert.equal(r.state.portCalls,1);
});
test('valid source-only HMAC, live root-port factory, and fresh 90s review permit status',async()=>{
 const r=await status({env:envOn});
 assert.equal(r.ok.status,200);
 assert.equal(r.ok.body.configured,true);
 assert.equal(r.ok.body.ownerApprovalRecorded,false);
 assert.equal(r.ok.body.grantsClaim,false);
 assert.equal(r.ok.body.grantsAck,false);
 assert.equal(r.ok.body.releaseDecision,'NO_GO');
 assert.equal(r.state.portCalls,1);
});
test('expired, almost expired, tampered MAC and wrong source are all denied',async()=>{
 const full=ports();
 const expired=await status({env:envOn,p:full,timestamp:nowMs+90_001});
 assert.equal(expired.ok.body.configured,false);
 const nearly=await status({env:envOn,p:full,timestamp:nowMs+65_000});
 assert.equal(nearly.ok.body.configured,false);
 const altered=ports({...hmacProof(),reviewReceipt:{
  ...hmacProof().reviewReceipt,macBase64url:'A'.repeat(43)
 }});
 assert.equal((await status({env:envOn,p:altered})).ok.body.configured,false);
 const wrong=ports({...hmacProof(),review:{...hmacProof().review,
  sourceCommit:'f'.repeat(64)}});
 assert.equal((await status({env:envOn,p:wrong})).ok.body.configured,false);
 const wrongKey={...full,serverReviewSecretBase64url:Buffer.alloc(32,21).toString('base64url')};
 assert.equal((await status({env:envOn,p:wrongKey})).ok.body.configured,false);
});
test('expired historical review is actionable only with DEV renewal read-only preflight',async()=>{
 const env={...envOn,B00106_REVIEW_RENEWAL_ENABLED:'true',
  AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
  B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 const archive=hmacProof(nowMs-120_000);
 let checks=0;
 const p=consentPorts({...ports(archive),preflightReviewRenewal:async()=>{
  checks++;return {ready:true,grantsClaim:false};}});
 const r=await status({env,p});
 assert.equal(r.ok.body.configured,true);
 assert.equal(checks,1);
 assert.equal(r.ok.body.grantsClaim,false);
 for(const invalid of [null,{ready:true},{ready:true,grantsClaim:true},
  {ready:true,grantsClaim:false,releaseAuthorized:true},
  {ready:false,grantsClaim:false}]){
  const x=await status({env,p:{...p,preflightReviewRenewal:async()=>invalid}});
  assert.equal(x.ok.body.configured,false);
 }
 const flagOff=await status({env:{...env,B00106_REVIEW_RENEWAL_ENABLED:'false'},p});
 assert.equal(flagOff.ok.body.configured,false);
 const tampered={...archive,reviewReceipt:{...archive.reviewReceipt,macBase64url:'A'.repeat(43)}};
 const bad=await status({env,p:{...p,loadTrustedReview:async()=>tampered}});
 assert.equal(bad.ok.body.configured,false);
});

test('commit-pinned durable review remains ready after 90 seconds, without another OpenClaw call',async()=>{
 const origin=hmacProof();
 const gitSha='b'.repeat(40);
 const durable=issueB00106DurableOwnerReviewReceipt({
  review:origin.review,originReceipt:origin.reviewReceipt,
  nonceSha256:'c'.repeat(64),sourceGitSha:gitSha,
  nowMs:nowMs+1000,serverReviewSecretBase64url:KEY
 });
 const env={...envOn,__testRuntimeGitSha:gitSha};
 const valid=await status({env,p:ports({review:origin.review,reviewReceipt:durable}),
  timestamp:nowMs+3*86400000});
 assert.equal(valid.ok.body.configured,true);
 assert.equal(valid.ok.body.ownerApprovalRecorded,false);
 const wrongSha=await status({env:{...env,__testRuntimeGitSha:'d'.repeat(40)},
  p:ports({review:origin.review,reviewReceipt:durable}),timestamp:nowMs+86400000});
 assert.equal(wrongSha.ok.body.configured,false);
 const expired=await status({env,p:ports({review:origin.review,reviewReceipt:durable}),
  timestamp:durable.expiresAtMs+1});
 assert.equal(expired.ok.body.configured,false);
});
test('consent ON requires real dedicated reader/writer ports before any action',async()=>{
 const env={...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 const missing=await status({env,p:ports()});
 assert.equal(missing.ok.status,200);
 assert.equal(missing.ok.body.configured,false);
 assert.equal(missing.state.portCalls,1);
 for(const k of ['preflightConfirmedConsent','recordConfirmedConsentOnce']){
  const broken=consentPorts();delete broken[k];
  assert.equal((await status({env,p:broken})).ok.body.configured,false);
 }
});
test('consent ON becomes ready ONLY after exact authenticated two-role preflight',async()=>{
 const env={...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 let checks=0;
 const result=await status({env,p:consentPorts(ports(),async()=>{
  checks++;return consentProof();
 })});
 assert.equal(result.ok.status,200);
 assert.equal(result.ok.body.configured,true);
 assert.equal(result.ok.body.releaseDecision,'NO_GO');
 assert.equal(result.ok.body.ownerApprovalRecorded,false);
 assert.equal(result.ok.body.grantsClaim,false);
 assert.equal(result.ok.body.grantsAck,false);
 assert.equal(checks,1);
 assert.equal(result.state.portCalls,1);
});
test('consent preflight failures and forged role evidence fail closed',async()=>{
 const env={...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'};
 for(const x of [null,{}, {...consentProof(),ready:false},
  {...consentProof(),writerAuthenticated:false},
  {...consentProof(),readerAuthenticated:false},
  {...consentProof(),grantsClaim:true},
  {...consentProof(),releaseDecision:'GO'},
  {...consentProof(),extra:'forged'}]){
  assert.equal((await status({env,p:consentPorts(ports(),async()=>x)})).ok.body.configured,false);
 }
 assert.equal((await status({env,p:consentPorts(ports(),async()=>{throw Error('NO_TLS')})})).ok.body.configured,false);
 let called=0;
 const tampered=consentPorts({
  ...ports(),loadTrustedReview:async()=>({review:null,reviewReceipt:null})
 },async()=>{called++;return consentProof()});
 assert.equal((await status({env,p:tampered})).ok.body.configured,false);
 assert.equal(called,0,'no DB preflight until real review HMAC verifies');
});
test('unknown or missing consent mode blocks before any port access',async()=>{
 for(const value of ['unknown','',undefined]){
  const env={...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:value};
  const r=await status({env,p:consentPorts()});
  assert.equal(r.ok.status,200);
  assert.equal(r.ok.body.configured,false);
  assert.equal(r.state.portCalls,0);
 }
});
test('missing ports or incorrect HMAC lifetime fail closed',async()=>{
 const partial=await status({env:envOn,p:{
  ...ports(),withApprovalReader:undefined
 }});
 assert.equal(partial.ok.body.configured,false);
 const proof=hmacProof();
 const longReceipt={...proof.reviewReceipt,
  issuedAtMs:nowMs-300000,
  expiresAtMs:nowMs+300000
 };
 const long=await status({env:envOn,p:ports({
  review:proof.review,reviewReceipt:longReceipt
 })});
 assert.equal(long.ok.body.configured,false);
});
test('non-Owner cannot inspect config and PROD returns 404',async()=>{
 for(const user of [{...owner,role:'employee'},
  {...owner,companyId:'other'},{...owner,authSource:'password'}]){
  const r=await status({user,env:envOn});
  assert.equal(r.ok.status,403);
  assert.equal(r.ok.body.ownerApprovalRecorded,false);
  assert.equal(r.ok.body.grantsClaim,false);
  assert.equal(r.state.portCalls,0);
 }
 const prod=await status({env:{...envOn,NODE_ENV:'production',APP_ENV:'production'}});
 assert.equal(prod.ok.status,404);
 assert.equal(prod.state.portCalls,0);
});
test('status endpoint separate; pinned OTP issue/confirm source unchanged',()=>{
 const pinned=readFileSync(new URL('./b00106-owner-otp-http-router.mjs',import.meta.url));
 assert.equal(createHash('sha256').update(pinned).digest('hex'),SRC);
 const route=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 assert.match(route,/router\.get\("\/auth\/gpt02\/b00106-owner-otp\/status", requireAuth,/);
 assert.match(route,/createB00106OwnerOtpStatusHandler\(\{/);
 assert.match(route,/router\.use\("\/auth\/gpt02\/b00106-owner-otp",/);
});
test('OpenAPI-generated client remains contract-first and source-only',()=>{
 const spec=readFileSync(new URL('../../../../lib/api-spec/openapi.yaml',import.meta.url),'utf8');
 const generated=readFileSync(new URL('../../../../lib/api-client-react/src/generated/api.ts',import.meta.url),'utf8');
 const client=readFileSync(new URL('../../../ai-task-center/src/lib/b00106-owner-otp-client.ts',import.meta.url),'utf8');
 const page=readFileSync(new URL('../../../ai-task-center/src/pages/b00106-owner-otp.tsx',import.meta.url),'utf8');
 for(const [route,operation] of [
  ['/auth/gpt02/b00106-owner-otp/status:','getB00106OwnerOtpStatus'],
  ['/auth/gpt02/b00106-owner-identity-otp/status:','getB00106OwnerIdentityOtpStatus'],
  ['/auth/gpt02/b00106-owner-identity-otp/issue:','issueB00106OwnerIdentityOtp'],
  ['/auth/gpt02/b00106-owner-identity-otp/confirm:','confirmB00106OwnerIdentityOtp'],
  ['/auth/gpt02/operator-identity-preflight:','postB00106OwnerIdentityPreflight'],
  ['/auth/gpt02/b00106-owner-otp/issue:','issueB00106OwnerOtp'],
  ['/auth/gpt02/b00106-owner-otp/confirm:','confirmB00106OwnerOtp'],
 ]){
  assert.equal(spec.includes('  '+route),true,'OPENAPI_ROUTE_MISSING_'+route);
  assert.equal(spec.includes('operationId: '+operation),true,'OPENAPI_OPERATION_MISSING_'+operation);
  assert.equal(generated.includes('export const '+operation+' ='),true,'ORVAL_CLIENT_MISSING_'+operation);
  // Both explicit UI modes use only their corresponding generated operations.
  // Identity verification must never be treated as durable consent.
  if(operation!=='getB00106OwnerOtpStatus')
   assert.equal(client.includes(operation)||page.includes(operation),true,
    'UI_NOT_USING_GENERATED_'+operation);
 }
 assert.match(client,/import\("@workspace\/api-client-react"\)/);
 assert.match(page,/import \{ getB00106OwnerIdentityOtpStatus, getB00106OwnerOtpStatus \} from "@workspace\/api-client-react"/);
 assert.match(page,/mode === "identity" \? getB00106OwnerIdentityOtpStatus : getB00106OwnerOtpStatus/);
 assert.match(page,/issueB00106IdentityOnlyOtpFromFreshGoogle/);
 assert.match(page,/confirmB00106IdentityOnlyOtpFromFreshGoogle/);
 assert.match(page,/issueB00106OwnerOtpFromFreshGoogle/);
 assert.match(page,/confirmB00106OwnerOtpFromFreshGoogle/);
 assert.doesNotMatch(page,/approveB00106NoEffectReclaim|approveB00106Retry1/);
 assert.doesNotMatch(client,/localStorage\.setItem|sessionStorage\.setItem|window\.location\.hash/);
 const guard=readFileSync(new URL('./b00106-owner-otp-status.mjs',import.meta.url),'utf8');
 assert.match(guard,/consentMode==='false'\|\|consentMode==='true'/);
 assert.match(guard,/ports\.preflightConfirmedConsent\(\)/);
});

test('browser rechecks selected OTP readiness; identity and consent remain distinct',()=>{
 const page=readFileSync(new URL('../../../ai-task-center/src/pages/b00106-owner-otp.tsx',import.meta.url),'utf8');
 const client=readFileSync(new URL('../../../ai-task-center/src/lib/b00106-owner-otp-client.ts',import.meta.url),'utf8');
 assert.match(page,/const assertIdentityReadyNow = async/);
 assert.match(page,/await assertIdentityReadyNow\(token\)/);
 assert.match(page,/mode === "identity" \? getB00106OwnerIdentityOtpStatus : getB00106OwnerOtpStatus/);
 assert.match(page,/mode === "identity"\s*\? assertB00106IdentityOtpStatus\(reply\)\s*:\s*assertB00106OtpStatus\(reply\)/);
 assert.match(page,/const ready = result\.configured/);
 assert.match(page,/if \("priorConsentStatus" in result/);
 assert.match(page,/if \(!ready\)/);
 assert.match(page,/mode === "identity"\)\s*await issueB00106IdentityOnlyOtpFromFreshGoogle/);
 assert.match(page,/else\s*await issueB00106OwnerOtpFromFreshGoogle/);
 assert.match(page,/if \(mode === "identity"\) \{\s*await confirmB00106IdentityOnlyOtpFromFreshGoogle/);
 assert.match(page,/const approval = await confirmB00106OwnerOtpFromFreshGoogle/);
 assert.match(page,/if \(!approval\) throw new Error/);
 assert.match(page,/status !== "configured" \|\| secondsRemaining < 100/);
 assert.match(page,/claim, worker, dan ACK tetap tidak diizinkan/);
 assert.match(page,/Claim, worker, ACK, event13 dan PROD tetap NO_GO/);
 assert.match(client,/consent: B00106_OTP_ACTION/);
 assert.match(client,/assertB00106OtpConfirmed\(confirmed\)\.ownerApprovalRecorded/);
 assert.match(client,/purpose: B00106_IDENTITY_OTP_PURPOSE/);
 assert.doesNotMatch(page,/localStorage\.setItem|window\.location\.hash/);
 const guard=readFileSync(new URL('./b00106-owner-otp-status.mjs',import.meta.url),'utf8');
 assert.match(guard,/verifyB00106OpenClawReviewReceipt/);
 assert.match(guard,/ports\.preflightConfirmedConsent\(\)/);
});

test('actual global NULL-company Super Admin may inspect SOURCE_ONLY OTP readiness',async()=>{
 const globalOwner={...owner,companyId:null};
 const accepted=await status({env:envOn,user:globalOwner,p:ports()});
 assert.equal(accepted.ok.status,200);
 assert.equal(accepted.ok.body.configured,true);
 assert.equal(accepted.ok.body.ownerApprovalRecorded,false);
 assert.equal(accepted.ok.body.grantsClaim,false);
 const numeric=await status({env:envOn,user:{...owner,companyId:2},p:ports()});
 assert.equal(numeric.ok.status,403);
 assert.equal(numeric.state.portCalls,0);
});

test('historical consent blocks repeated OTP even when active review differs',async()=>{
 const proof=hmacProof();
 const p={...consentPorts(ports(proof)),
  readExistingConfirmedConsent:async()=>({sourceSha256:SRC,reviewSha256:'f'.repeat(64),
   confirmedAt:'2026-12-09T07:13:55.221Z'})};
 const r=await status({env:{...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},p});
 assert.equal(r.ok.body.configured,false);
 assert.equal(r.ok.body.priorConsentStatus,'RECORDED_DIFFERENT_REVIEW');
 assert.equal(r.ok.body.ownerApprovalRecorded,false);
 assert.equal(r.ok.body.grantsClaim,false);
});
test('historical consent same review does not authorize fresh OTP or release',async()=>{
 const proof=hmacProof();
 const p={...consentPorts(ports(proof)),
  readExistingConfirmedConsent:async()=>({sourceSha256:SRC,reviewSha256:proof.reviewReceipt.reviewSha256,
   confirmedAt:'2026-12-09T07:13:55.221Z'})};
 const r=await status({env:{...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},p});
 assert.equal(r.ok.body.configured,false);
 assert.equal(r.ok.body.priorConsentStatus,'RECORDED_SAME_REVIEW');
 assert.equal(r.ok.body.releaseDecision,'NO_GO');
});

test('existing consent remains historical when the current review is missing',async()=>{
 const p={...consentPorts(ports()),
  readExistingConfirmedConsent:async()=>({sourceSha256:SRC,reviewSha256:'f'.repeat(64),
   confirmedAt:'2026-12-09T07:13:55.221Z'}),
  loadTrustedReview:async()=>{throw Error('REVIEW_UNAVAILABLE')}};
 const r=await status({env:{...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},p});
 assert.equal(r.ok.body.configured,false);
 assert.equal(r.ok.body.priorConsentStatus,'RECORDED_REVIEW_UNVERIFIED');
 assert.equal(r.ok.body.ownerApprovalRecorded,false);
 assert.equal(r.ok.body.grantsClaim,false);
});
test('historical consent reader failure never enables fresh OTP',async()=>{
 const p={...consentPorts(ports()),
  readExistingConfirmedConsent:async()=>{throw Error('READBACK_UNAVAILABLE')}};
 const r=await status({env:{...envOn,B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},p});
 assert.equal(r.ok.body.configured,false);
 assert.equal(r.ok.body.priorConsentStatus,undefined);
 assert.equal(r.ok.body.releaseDecision,'NO_GO');
});
