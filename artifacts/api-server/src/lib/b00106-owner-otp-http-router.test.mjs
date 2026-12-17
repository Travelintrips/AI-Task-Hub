import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import express from 'express';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {B00106_CONFIRMED_CONSENT_DIGEST} from './b00106-owner-confirmed-consent.mjs';
import {issueB00106OwnerHttpCsrf} from './b00106-owner-http-guard.mjs';
import {createB00106OwnerOtpHttpRouter as make} from './b00106-owner-otp-http-router.mjs';
import {makeB00106HttpRateReservationPort,B00106_HTTP_RATE_SQL} from './b00106-owner-otp-http-rate-db.mjs';
import {B00106_APPROVAL_ROLE_SQL,B00106_ATTEMPT_READINESS_SQL,
 B00106_ATTEMPT_READ_SQL,B00106_APPROVAL_INSERT_SQL,
 B00106_APPROVAL_READ_SQL} from './b00106-owner-approval-evidence.mjs';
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
async function serve({enabled=true,ports=true,reviewValid=true,googleValid=true,sessionMismatch=false,rateAllowed=true,realRatePort=false,readerHealthy=true,writerHealthy=true,confirmedConsentEnabled=false,consentPort=false,consentPreflightAbsent=false}={}){
 const e=env();
 if(confirmedConsentEnabled)e.B00106_CONFIRMED_CONSENT_STAGE_ENABLED='true';
 if(!enabled)e.B00106_OWNER_OTP_HTTP_BINDING_ENABLED='false';
 const state={issue:0,attempt:0,sent:0,verify:0,review:0,opened:0,closed:0,rate:0,rateOpened:0,rateClosed:0,readerOpened:0,readerClosed:0,readback:0,readerHealthy,writerOpened:0,writerClosed:0,writerHealthy,approvalInsert:0,approvalRead:0,approvalEvidence:null,attemptRecord:null,otp:null,confirmedConsentCalls:0,consentPreflightCalls:0,
  consentPreflightHealthy:true,consentPreflightProofDrift:{}};
 const fakeClient=()=>({__b00106TestTlsProof:{mode:'DIRECT',clientTlsAuthenticated:true},
  query:async(sql,values)=>{
   if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[row()]};
   if(sql.startsWith('INSERT INTO '+table1)){
    return {command:'INSERT',rowCount:state.issue++===0?1:0};
   }
   if(sql.startsWith('INSERT INTO '+table2)){
    if(state.attempt===0)state.attemptRecord={
     job_id:values[0],nonce_sha256:values[1],otp_subject_sha256:values[2],
     explicit_consent_sha256:values[3],ticket_jti_sha256:values[4]};
    return {command:'INSERT',rowCount:state.attempt++===0?1:0};
   }
   throw Error('UNEXPECTED_SQL');
  },end:async()=>{state.closed++}});
 const fakeReader=()=>({__b00106ApprovalSyntheticTls:true,
  query:async(sql,values)=>{
   if(!state.readerHealthy)throw Error('READ_ONLY_DB_UNAVAILABLE');
   if(sql===B00106_APPROVAL_ROLE_SQL)
    return {rowCount:1,rows:[{
     actor:'ai_task_b00106_owner_approval_reader_dev',
     login:'ai_task_b00106_owner_approval_reader_dev',
     can_login:true,unprivileged:true,tls_active:true,tls_version:'TLSv1.3',
     rls_enabled:true,force_rls:true,can_insert:false,can_select:true,
     can_update:false,can_delete:false,can_truncate:false,can_create:false,
     insert_policy_count:1,select_policy_count:1,other_policy_count:0
    }]};
   if(sql===B00106_ATTEMPT_READINESS_SQL)
    return {rowCount:1,rows:[{
     rls_enabled:true,force_rls:true,broad_select:false,can_insert:false,
     can_update:false,can_delete:false,can_truncate:false,can_trigger:false,
     can_create:false,read_job_id:true,read_nonce_sha256:true,
     read_otp_subject_sha256:true,read_explicit_consent_sha256:true,
     read_ticket_jti_sha256:true,read_created_at:false,
     reader_policy_count:1,issuer_policy_count:1,other_policy_count:0,
     reader_scope:"(job_id = '"+B006_RECLAIM_BRIDGE+"'::uuid)"
    }]};
   if(sql===B00106_APPROVAL_READ_SQL){
    state.approvalRead++;
    assert.deepEqual(values,[state.approvalEvidence?.job_id,state.approvalEvidence?.event_id]);
    return {rowCount:1,rows:[state.approvalEvidence]};
   }
   if(sql===B00106_ATTEMPT_READ_SQL){
    state.readback++;
    assert.deepEqual(values,[state.attemptRecord.job_id,
     state.attemptRecord.nonce_sha256,state.attemptRecord.ticket_jti_sha256]);
    return {rowCount:1,rows:[state.attemptRecord]};
   }
   throw Error('UNEXPECTED_APPROVAL_READER_QUERY');
  },
  end:async()=>{state.readerClosed++}
 });
 const fakeApprovalWriter=()=>({__b00106ApprovalSyntheticTls:true,
  query:async(sql,values)=>{
   if(!state.writerHealthy)throw Error('APPROVAL_WRITER_UNAVAILABLE');
   if(sql===B00106_APPROVAL_ROLE_SQL)return {rowCount:1,rows:[{
    actor:'ai_task_b00106_owner_approval_writer_dev',
    login:'ai_task_b00106_owner_approval_writer_dev',
    can_login:true,unprivileged:true,tls_active:true,tls_version:'TLSv1.3',
    rls_enabled:true,force_rls:true,can_insert:true,can_select:false,
    can_update:false,can_delete:false,can_truncate:false,can_create:false,
    insert_policy_count:1,select_policy_count:1,other_policy_count:0
   }]};
   if(sql===B00106_APPROVAL_INSERT_SQL){
    state.approvalInsert++;
    if(state.approvalEvidence)return {command:'INSERT',rowCount:0,rows:[]};
    state.approvalEvidence={job_id:values[0],event_id:values[1],
     owner_id_sha256:values[2],owner_session_sha256:values[3],
     review_sha256:values[4],source_sha256:values[5],
     command_sha256:values[6],otp_attempt_sha256:values[7]};
    return {command:'INSERT',rowCount:1,rows:[]};
   }
   throw Error('UNEXPECTED_APPROVAL_WRITER_SQL');
  },end:async()=>{state.writerClosed++}
 });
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
   return {user:owner,sessionToken:sessionMismatch?'z'.repeat(90):bearer.slice(7),verifiedGoogleOwner:true,
    googleIdentityProof:{verifiedGoogleOwner:true,googleSubjectId:owner.authSupabaseId,googleVerifiedAtMs:ts-1000}}},
  loadTrustedReview:async()=>{state.review++;
   return {review,reviewReceipt:reviewValid?receipt:{...receipt,macBase64url:'A'.repeat(43)}}},
  withIssuer:async()=>{state.opened++;return fakeClient()},
  withApprovalReader:async()=>{state.readerOpened++;return fakeReader()},
  withApprovalWriter:async()=>{state.writerOpened++;return fakeApprovalWriter()},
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
 if(confirmedConsentEnabled&&consentPort&&!consentPreflightAbsent)
  deps.preflightConfirmedConsent=async()=>{
   state.consentPreflightCalls++;
   if(!state.consentPreflightHealthy)throw Error('CONSENT_ROLE_NOLOGIN_OR_TLS_FAILED');
   return {kind:'B00106_CONSENT_TWO_ROLES_PREFLIGHT',ready:true,
    writerAuthenticated:true,readerAuthenticated:true,
    ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
    releaseDecision:'NO_GO',...state.consentPreflightProofDrift};
  };
 if(confirmedConsentEnabled&&consentPort)deps.recordConfirmedConsentOnce=async consent=>{
  state.confirmedConsentCalls++;
  return {kind:'B00106_CONFIRMED_OWNER_CONSENT_INDEPENDENT_DB_READBACK',
   consentSha256:B00106_CONFIRMED_CONSENT_DIGEST(consent),
   consentEventId:consent.consent_event_id,auditEventId:consent.audit_event_id,
   inserted:true,independentReadback:true,writerAuthenticated:true,
   readerAuthenticated:true,grantsClaim:false,grantsAck:false,
   releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'};
 };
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
  assert.equal(confirmed.json.otpIndependentlyDbVerified,true);
  assert.equal(confirmed.json.ownerApprovalRecorded,false);
  assert.equal(confirmed.json.approvalEvidenceStored,true);
  assert.equal(h.state.approvalInsert,1);
  assert.equal(h.state.approvalRead,1);
  assert.equal(h.state.writerOpened,2);
  assert.equal(h.state.writerClosed,2);
  assert.equal(h.state.readback,1);
  assert.equal(h.state.readerOpened,2);
  assert.equal(h.state.readerClosed,2);
  const replay=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(replay.status,403);
  assert.equal(h.state.issue,1);
  assert.equal(h.state.attempt,2);
  assert.equal(h.state.sent,1);
  assert.equal(h.state.opened,h.state.closed);
  assert.equal(h.state.readerOpened,h.state.readerClosed);
 }finally{await h.close()}
});
test('wrong OTP burns attempt but never calls independent reader',async()=>{
 const h=await serve();
 try{
  const issued=await h.request('issue');
  assert.equal(issued.status,200);
  const wrong=h.state.otp==='00000000'?'99999999':'00000000';
  const denied=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:wrong});
  assert.equal(denied.status,403);
  assert.equal(h.state.attempt,1);
  assert.equal(h.state.readerOpened,1);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.readback,0);
  const replay=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(replay.status,403);
  assert.equal(h.state.attempt,2);
  assert.equal(h.state.readerOpened,1);
  assert.equal(h.state.opened,h.state.closed);
 }finally{await h.close()}
});
test('independent reader failure refuses confirmation and preserves NO_GO',async()=>{
 const h=await serve();
 try{
  const issued=await h.request('issue');
  assert.equal(issued.status,200);
  h.state.readerHealthy=false;
  const denied=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(denied.status,403);
  assert.equal(denied.json.ownerApprovalRecorded,false);
  assert.equal(h.state.readerOpened,2);
  assert.equal(h.state.readerClosed,2);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.opened,h.state.closed);
 }finally{await h.close()}
});
test('reader preflight unavailable blocks issue before reservation or email',async()=>{
 const h=await serve({readerHealthy:false});
 try{
  const denied=await h.request('issue');
  assert.equal(denied.status,403);
  assert.equal(denied.json.ownerApprovalRecorded,false);
  assert.equal(h.state.issue,0);
  assert.equal(h.state.sent,0);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.readerOpened,1);
  assert.equal(h.state.readerClosed,1);
  assert.equal(h.state.opened,0);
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
 assert.match(provider,/readB00106CanonicalCurrentOwner\(/);
 assert.match(source,/trustedGoogleDevProfilePin\(providerAppMetadata, USER_ROLES\)/);
 assert.match(provider,/hasRecentVerifiedGpt02DevGoogleOperator\(req\.user\)/);
 assert.match(provider,/bindB00106OwnerMailRecipient\(/);
 assert.match(provider,/verifiedGoogleOwner: true/);
});

test('writer preflight failure blocks issue before SMTP and issue reservation',async()=>{
 const h=await serve({writerHealthy:false});
 try{
  const denied=await h.request('issue');
  assert.equal(denied.status,403);
  assert.equal(h.state.issue,0);
  assert.equal(h.state.sent,0);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.writerOpened,1);
  assert.equal(h.state.writerClosed,1);
  assert.equal(h.state.opened,0);
 }finally{await h.close()}
});
test('writer outage after correct OTP fails closed and never reports Owner approval',async()=>{
 const h=await serve();
 try{
  const issued=await h.request('issue');
  assert.equal(issued.status,200);
  h.state.writerHealthy=false;
  const denied=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(denied.status,403);
  assert.equal(denied.json.ownerApprovalRecorded,false);
  assert.equal(denied.json.grantsClaim,false);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.readback,1);
  assert.equal(h.state.writerOpened,h.state.writerClosed);
  assert.equal(h.state.readerOpened,h.state.readerClosed);
 }finally{await h.close()}
});

test('HTTP confirmed consent flag refuses missing trusted writer before any DB or mail',async()=>{
 const h=await serve({confirmedConsentEnabled:true,consentPort:false});
 try{
  for(const phase of ['issue','confirm']){
   const res=await h.request(phase);
   assert.equal(res.status,503);
   assert.equal(res.json.error,'B00106_TRUSTED_SERVER_PORTS_NOT_BOUND');
   assert.equal(res.json.ownerApprovalRecorded,false);
   assert.equal(res.json.grantsClaim,false);
  }
  for(const k of ['rate','verify','review','opened','sent','confirmedConsentCalls'])
   assert.equal(h.state[k],0,k);
 }finally{await h.close()}
});
test('HTTP synthetic consent proof requires correct OTP and readback but never authorizes claim',async()=>{
 const h=await serve({confirmedConsentEnabled:true,consentPort:true});
 try{
  const issued=await h.request('issue');
  assert.equal(issued.status,200,JSON.stringify(issued.json));
  const wrong=h.state.otp==='00000000'?'99999999':'00000000';
  // A wrong attempt burns the ticket, so use a fresh independent HTTP fixture
  // for the correct-code path; no test silently resets the same ticket.
  const denied=await h.request('confirm',{...body(),ticket:issued.json.ticket,otp:wrong});
  assert.equal(denied.status,403);
  assert.equal(h.state.confirmedConsentCalls,0);
 }finally{await h.close()}
 const valid=await serve({confirmedConsentEnabled:true,consentPort:true});
 try{
  const issued=await valid.request('issue');
  assert.equal(issued.status,200);
  const done=await valid.request('confirm',{...body(),ticket:issued.json.ticket,otp:valid.state.otp});
  assert.equal(done.status,200,JSON.stringify(done.json));
  assert.equal(done.json.consentEvidenceStored,true);
  assert.equal(done.json.ownerApprovalRecorded,true);
  assert.equal(done.json.grantsClaim,false);
  assert.equal(done.json.grantsAck,false);
  assert.equal(done.json.releaseDecision,'NO_GO_RELEASE_SEPARATELY_AUTHORIZED');
  assert.equal(valid.state.confirmedConsentCalls,1);
  const replay=await valid.request('confirm',{...body(),ticket:issued.json.ticket,otp:valid.state.otp});
  assert.equal(replay.status,403);
  assert.equal(valid.state.confirmedConsentCalls,1);
 }finally{await valid.close()}
});

test('stage ON without consent preflight port returns 503 before rate/DB/SMTP',async()=>{
 const h=await serve({
  confirmedConsentEnabled:true,consentPort:true,consentPreflightAbsent:true
 });
 try{
  for(const route of ['issue','confirm']){
   const res=await h.request(route);
   assert.equal(res.status,503);
   assert.equal(res.json.error,'B00106_TRUSTED_SERVER_PORTS_NOT_BOUND');
   assert.equal(res.json.ownerApprovalRecorded,false);
  }
  for(const key of ['rate','verify','review','opened','issue','attempt',
    'sent','approvalInsert','confirmedConsentCalls'])
   assert.equal(h.state[key],0,key);
 }finally{await h.close()}
});
test('NOLOGIN consent role blocks OTP issue before reservation and email',async()=>{
 const h=await serve({confirmedConsentEnabled:true,consentPort:true});
 try{
  h.state.consentPreflightHealthy=false;
  const denied=await h.request('issue');
  assert.equal(denied.status,403);
  assert.equal(denied.json.ownerApprovalRecorded,false);
  assert.equal(denied.json.grantsClaim,false);
  assert.equal(h.state.consentPreflightCalls,1);
  assert.equal(h.state.issue,0);
  assert.equal(h.state.sent,0);
  assert.equal(h.state.attempt,0);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.confirmedConsentCalls,0);
  assert.equal(h.state.opened,0);
  assert.equal(h.state.writerOpened,0);
  assert.equal(h.state.readerOpened,0);
 }finally{await h.close()}
});
test('forged consent role preflight cannot authorize OTP issuance',async()=>{
 for(const drift of [
  {ready:false},{writerAuthenticated:false},{readerAuthenticated:false},
  {ownerApprovalRecorded:true},{grantsClaim:true},{grantsAck:true},
  {releaseDecision:'GO'},{kind:'FORGED'},{extra:'unexpected'}
 ]){
  const h=await serve({confirmedConsentEnabled:true,consentPort:true});
  try{
   h.state.consentPreflightProofDrift=drift;
   const denied=await h.request('issue');
   assert.equal(denied.status,403,JSON.stringify(drift));
   assert.equal(h.state.issue,0,JSON.stringify(drift));
   assert.equal(h.state.sent,0,JSON.stringify(drift));
   assert.equal(h.state.approvalInsert,0,JSON.stringify(drift));
   assert.equal(h.state.confirmedConsentCalls,0,JSON.stringify(drift));
  }finally{await h.close()}
 }
});
test('consent outage after issue blocks confirmation BEFORE burning OTP; retry works',async()=>{
 const h=await serve({confirmedConsentEnabled:true,consentPort:true});
 try{
  const issued=await h.request('issue');
  assert.equal(issued.status,200,JSON.stringify(issued.json));
  assert.equal(h.state.consentPreflightCalls,1);
  assert.equal(h.state.issue,1);
  assert.equal(h.state.sent,1);
  h.state.consentPreflightHealthy=false;
  const transient=await h.request('confirm',{
   ...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(transient.status,403);
  assert.equal(transient.json.ownerApprovalRecorded,false);
  assert.equal(h.state.attempt,0);
  assert.equal(h.state.approvalInsert,0);
  assert.equal(h.state.confirmedConsentCalls,0);
  h.state.consentPreflightHealthy=true;
  const confirmed=await h.request('confirm',{
   ...body(),ticket:issued.json.ticket,otp:h.state.otp});
  assert.equal(confirmed.status,200,JSON.stringify(confirmed.json));
  assert.equal(confirmed.json.ownerApprovalRecorded,true);
  assert.equal(confirmed.json.grantsClaim,false);
  assert.equal(confirmed.json.grantsAck,false);
  assert.equal(h.state.consentPreflightCalls,3);
  assert.equal(h.state.confirmedConsentCalls,1);
  assert.equal(h.state.attempt,1);
 }finally{await h.close()}
});
