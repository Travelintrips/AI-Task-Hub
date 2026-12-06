import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import express from 'express';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {issueB00106OwnerHttpCsrf} from './b00106-owner-http-guard.mjs';
import {createB00106OwnerOtpHttpRouter as make} from './b00106-owner-otp-http-router.mjs';
import {makeB00106HttpRateReservationPort,B00106_HTTP_RATE_SQL} from './b00106-owner-otp-http-rate-db.mjs';
process.env.NODE_ENV='test';
const ts=1800000000000;
const secretBase64url=randomBytes(32).toString('base64url');
const serverReviewSecretBase64url=randomBytes(32).toString('base64url');
const csrfSecret=randomBytes(32).toString('base64url');
const bearer='Bearer '+('auth'.repeat(30));
const owner={id:7,email:'owner@example.invalid',role:'super_admin',companyId:'default',
 authSource:'supabase_google_identity',authSupabaseId:'12345678-1234-4234-8234-123456789abc',
 authVerifiedAt:ts-1000};
const env=()=>({NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_OTP_ISSUE_ENABLED:'true',B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true',
 B00106_OWNER_CSRF_SECRET_BASE64URL:csrfSecret,
 SESSION_SECRET:'synthetic-session-secret-for-b00106-HTTP-at-least-32'});
const review={reviewer:'cst-engineering-reviewer',reviewRunId:'scopedReview_123456',
 scope:'SOURCE_ONLY',sourceCommit:'a'.repeat(64),verdict:'PASS_SCOPED_SOURCE_ONLY'};
const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
 jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,sourceCommit:review.sourceCommit,
 reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
 issuedAtMs:ts-1000,expiresAtMs:ts+60000};
const receipt={...claims,macBase64url:createHmac('sha256',
 Buffer.from(serverReviewSecretBase64url,'base64url'))
 .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
 .digest('base64url')};
const table1='ai_task_bridge.b00106_owner_otp_issue_reservations';
const table2='ai_task_bridge.v2_owner_nonce_intents';
const row=()=>({actor:'ai_task_b00106_v2_owner_issuer_dev',
 login:'ai_task_b00106_v2_owner_issuer_dev',can_login:true,unprivileged:true,
 tls_active:true,tls_version:'TLSv1.3',rls_enabled:true,force_rls:true,
 can_insert:true,can_select:false,can_update:false,can_delete:false,
 insert_policy_count:1});
const body=()=>({csrf:issueB00106OwnerHttpCsrf({authorization:bearer,appUser:owner,env:env()}),
 googleAccessToken:'synthetic-google-provider-access-token',consent:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1'});
async function serve({enabled=true,ports=true,reviewValid=true,googleValid=true,sessionMismatch=false,rateAllowed=true,realRatePort=false}={}){
 const e=env();if(!enabled)e.B00106_OWNER_OTP_HTTP_BINDING_ENABLED='false';
 const state={issue:0,attempt:0,sent:0,verify:0,review:0,opened:0,closed:0,rate:0,rateOpened:0,rateClosed:0,otp:null};
 const fakeClient=()=>({__b00106TestTlsProof:{mode:'DIRECT',clientTlsAuthenticated:true},
  query:async(sql)=>{
   if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[row()]};
   if(sql.startsWith('INSERT INTO '+table1)){
    return {command:'INSERT',rowCount:state.issue++===0?1:0};
   }
   if(sql.startsWith('INSERT INTO '+table2)){
    return {command:'INSERT',rowCount:state.attempt++===0?1:0};
   }
   throw Error('UNEXPECTED_SQL');
  },end:async()=>{state.closed++}});
 const deps={env:e,now:()=>ts,secretBase64url,serverReviewSecretBase64url,
  reserveHttpAttemptOnce:async({phase,sessionToken,ownerId,nowMs})=>{
   assert.ok(phase==='issue'||phase==='confirm');
   assert.equal(sessionToken,bearer.slice(7));
   assert.equal(ownerId,String(owner.id));
   assert.equal(nowMs,ts);state.rate++;return rateAllowed;
  },
  requireAuth:(req,res,next)=>{if(req.headers.authorization===bearer){
   req.user=owner;return next()}return res.status(401).json({error:'AUTH_REQUIRED'})},
  verifyOwner:async({req,googleAccessToken})=>{state.verify++;
   if(!googleValid||googleAccessToken!==body().googleAccessToken)return null;
   return {user:owner,sessionToken:sessionMismatch?'z'.repeat(90):bearer.slice(7),verifiedGoogleOwner:true}},
  loadTrustedReview:async()=>{state.review++;
   return {review,reviewReceipt:reviewValid?receipt:{...receipt,macBase64url:'A'.repeat(43)}}},
  withIssuer:async()=>{state.opened++;return fakeClient()},
  deliverOwnerOtp:async()=>async({to,subject,text})=>{
   assert.equal(to,owner.email);assert.equal(subject,'Persetujuan B001-06 CST-DEV');
   assert.match(text,/^Kode B001-06: [0-9]{8}$/);
   state.otp=text.slice(-8);state.sent++;return {ok:true}
  }};
 if(realRatePort){
  const counts=new Map();
  deps.reserveHttpAttemptOnce=makeB00106HttpRateReservationPort({
   withRateWriter:async()=>{
    state.rateOpened++;
    return {query:async(sql,values)=>{
     assert.equal(sql,B00106_HTTP_RATE_SQL);
     const key=values.slice(0,3).join('|');
     const n=counts.get(key)||0;
     if(n>=values[3])return {command:'INSERT',rowCount:0,rows:[]};
     counts.set(key,n+1);
     return {command:'INSERT',rowCount:1,rows:[{attempt_count:n+1}]};
    },end:async()=>{state.rateClosed++}};
   },admit:async()=>true
  });
 }
 if(!ports)delete deps.loadTrustedReview;
 const app=express();app.use(express.json({limit:'8kb'}));
 app.use('/b00106',make(deps));
 const server=createServer(app);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const addr=server.address();
 const request=async(path,payload=body(),headers={})=>{
  const bodyText=JSON.stringify(payload);
  return await new Promise((resolve,reject)=>{
   const req=httpRequest({hostname:'127.0.0.1',port:addr.port,
    path:'/b00106/'+path,method:'POST',headers:{
     host:'dev-ai-task.cstlogistic.co.id',
     origin:'https://dev-ai-task.cstlogistic.co.id','sec-fetch-site':'same-origin',
     authorization:bearer,'x-b00106-owner-csrf':body().csrf,
     'content-type':'application/json','content-length':Buffer.byteLength(bodyText),
     ...headers}},res=>{
    let text='';res.on('data',chunk=>{text+=chunk});
    res.on('end',()=>{try{resolve({status:res.statusCode,json:JSON.parse(text)})}
     catch(e){reject(e)}});
   });req.on('error',reject);req.end(bodyText);
  });
 };
 return {request,state,close:()=>new Promise(resolve=>server.close(resolve))};
}
test('atomic rate limit denial happens before Google, reviewer, database and mail',async()=>{
 const h=await serve({rateAllowed:false});
 try{
  const denied=await h.request('issue');
  assert.equal(denied.status,429);
  assert.equal(denied.json.error,'B00106_OWNER_OTP_RATE_LIMITED');
  assert.equal(h.state.rate,1);
  for(const field of ['verify','review','opened','issue','attempt','sent'])assert.equal(h.state[field],0);
 }finally{await h.close()}
});
test('real loopback HTTP enforces atomic rate writer before Owner provider',async()=>{
 const h=await serve({realRatePort:true,googleValid:false});
 try{
  for(let i=0;i<3;i++){
   const result=await h.request('issue');
   assert.equal(result.status,403);
  }
  const blocked=await h.request('issue');
  assert.equal(blocked.status,429);
  assert.equal(h.state.verify,3);
  assert.equal(h.state.review,0);
  assert.equal(h.state.opened,0);
  assert.equal(h.state.sent,0);
  assert.equal(h.state.rateOpened,4);
  assert.equal(h.state.rateClosed,4);
 }finally{await h.close()}
});
test('real loopback HTTP issue then confirm, database one shot and no approval',async()=>{
 const h=await serve();
 try{
  const issued=await h.request('issue');
  assert.equal(issued.status,200,JSON.stringify(issued.json));
  assert.match(issued.json.ticket,/^b00106-one-owner-v1\./);
  assert.equal(issued.json.grantsClaim,false);
  const confirmed=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(confirmed.status,200,JSON.stringify(confirmed.json));
  assert.equal(confirmed.json.otpPortReportedConsumed,true);
  assert.equal(confirmed.json.ownerApprovalRecorded,false);
  const replay=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(replay.status,403);
  assert.equal(h.state.issue,1);
  assert.equal(h.state.attempt,2);
  assert.equal(h.state.sent,1);
  assert.equal(h.state.opened,h.state.closed);
 }finally{await h.close()}
});
test('default OFF and absent trusted review never query DB, send or verify Google',async()=>{
 for(const cfg of [{enabled:false},{ports:false}]){
  const h=await serve(cfg);
  try{
   const r=await h.request('issue');
   assert.equal(r.status,cfg.enabled===false?404:503);
   assert.equal(h.state.verify,0);assert.equal(h.state.opened,0);assert.equal(h.state.sent,0);
  }finally{await h.close()}
 }
});
test('invalid Google Owner or forged review cannot send email',async()=>{
 for(const cfg of [{googleValid:false},{reviewValid:false},{sessionMismatch:true}]){
  const h=await serve(cfg);
  try{
   const r=await h.request('issue');
   assert.equal(r.status,403);
   assert.equal(h.state.sent,0);
   assert.equal(h.state.opened,h.state.closed);
  }finally{await h.close()}
 }
});
test('cross origin, different bearer, recipient injection and wrong CSRF denied before provider',async()=>{
 const h=await serve();
 try{
  for(const [payload,headers] of [
   [body(),{origin:'https://attacker.invalid'}],
   [body(),{authorization:'Bearer '+('x'.repeat(90))}],
   [{...body(),recipient:'attacker@example.invalid'},{}],
   [{...body(),csrf:'a'.repeat(43)},{}]
  ]){
   const r=await h.request('issue',payload,headers);
   assert.ok([401,403].includes(r.status));
  }
  assert.equal(h.state.verify,0);assert.equal(h.state.sent,0);
 }finally{await h.close()}
});
test('existing application auth router stages B001-06 behind requireAuth with no trusted ports',async()=>{
 const {readFileSync}=await import('node:fs');
 const source=readFileSync(new URL('../routes/auth.ts',import.meta.url),'utf8');
 assert.match(source,/router\.use\("\/auth\/gpt02\/b00106-owner-otp",\s*createB00106OwnerOtpHttpRouter\(\{ requireAuth,\s*verifyOwner: verifyB00106HttpOwner,\s*\.\.\.createB00106OwnerRuntimePorts\(\) \}\)\)/);
 const start=source.indexOf('router.use("/auth/gpt02/b00106-owner-otp"');
 const end=source.indexOf('router.post("/auth/logout"',start);
 assert.ok(start>=0&&end>start);
 const mount=source.slice(start,end);
 for(const secret of ['serverReviewSecretBase64url','secretBase64url','withIssuer',
  'deliverOwnerOtp','loadTrustedReview','reserveHttpAttemptOnce'])
  assert.equal(mount.includes(secret),false);
 const provider=source.slice(source.indexOf('async function verifyB00106HttpOwner('),start);
 assert.match(provider,/supabase\.auth\.getUser\(googleAccessToken\)/);
 assert.match(provider,/matchingProfiles\.length !== 1/);
 assert.match(provider,/hasRecentVerifiedGpt02DevGoogleOperator\(req\.user\)/);
 assert.match(provider,/bindB00106OwnerMailRecipient\(/);
 assert.match(provider,/verifiedGoogleOwner: true/);
});
