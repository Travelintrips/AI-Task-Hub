import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106OwnerIdentityOnlyOtpHandlers as make,
 B00106_IDENTITY_ONLY_PURPOSE as PURPOSE} from './b00106-owner-identity-only-otp.mjs';
import {randomBytes} from 'node:crypto';

const csrfSecret=randomBytes(32).toString('base64url');
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_OWNER_IDENTITY_OTP_ENABLED:'true',
 B00106_OWNER_OTP_ISSUE_ENABLED:'false',
 B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'false',
 B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'false',
 B00106_OWNER_CSRF_SECRET_BASE64URL:csrfSecret};
const owner={id:'one-owner',email:'owner@example.invalid',role:'super_admin',
 companyId:null,authSource:'supabase_google_identity'};
const other={...owner,id:'tenant',companyId:123};
const appToken='owner-signed-app-token'.repeat(5);
const google='verified-google-token'.repeat(3);
const NOW=1800000000000;
const fetchResult=(fn,req)=>new Promise((resolve,reject)=>{
 const res={headers:{},set(k,v){this.headers[k.toLowerCase()]=v;return this},
  status(n){this.statusCode=n;return this},
  json(body){resolve({status:this.statusCode,body,headers:this.headers})}};
 try{Promise.resolve(fn(req,res)).catch(reject)}catch(e){reject(e)}
});
const harness=(changes={})=>{
 let time=NOW,code='',verifyCalls=0,sends=0,rateCalls=[],mailFails=false;
 const ports={checkRateWriterReady:async()=>changes.rateReady!==false,
  reserveHttpAttemptOnce:async details=>{
  rateCalls.push(details);
  return changes.rateAllowed!==false;
 },deliverOwnerOtp:async()=>async ({to,subject,text})=>{
  sends++;code=text.slice(-8);
  assert.equal(to,owner.email);
  assert.equal(subject,'Verifikasi identitas B001-06 CST-DEV');
  assert.match(text,/^Kode verifikasi identitas B001-06: [0-9]{8}$/);
  return {ok:!mailFails}
 }};
 const verifyOwner=async ({req,googleAccessToken})=>{
  verifyCalls++;
  if(googleAccessToken!==google||changes.rejectGoogle)return null;
  return {user:req.user,sessionToken:req.headers.authorization.slice(7),
   verifiedOwnerEmail:req.user.email,verifiedGoogleOwner:true,
   googleIdentityProof:{verifiedGoogleOwner:true,googleSubjectId:'google-user-1'}};
 };
 const app=make({env:{...env,...changes.env},
  getPorts:()=>changes.unboundPorts?{}:ports,verifyOwner,now:()=>time});
 const request=(which,body,options={})=>({
  method:which==='status'?'GET':'POST',
  headers:{authorization:'Bearer '+(options.appToken||appToken),
   host:'dev-ai-task.cstlogistic.co.id',
   origin:'https://dev-ai-task.cstlogistic.co.id',
   'sec-fetch-site':'same-origin',...(options.headers||{})},
  user:options.user||owner,body
 });
 const begin=async()=>{
  const s=await fetchResult(app.status,request('status'));
  assert.equal(s.status,200);
  assert.equal(s.body.configured,true);
  return s.body.csrf;
 };
 const data=(csrf,purpose=PURPOSE)=>({csrf,googleAccessToken:google,purpose});
 const issue=async(csrf,options={})=>fetchResult(app.issue,request('issue',
  {...data(csrf),...(options.body||{})},{...options,
   headers:{'x-b00106-identity-csrf':csrf,...(options.headers||{})}}));
 const confirm=async(csrf,ticket,otp,options={})=>fetchResult(app.confirm,request('confirm',
  {...data(csrf),ticket,otp,...(options.body||{})},{...options,
   headers:{'x-b00106-identity-csrf':csrf,...(options.headers||{})}}));
 return {app,ports,request,begin,issue,confirm,
  shift:ms=>{time+=ms},code:()=>code,
  stats:()=>({sends,verifyCalls,rateCalls}),
  setMailFail:v=>{mailFails=v}};
};

test('default OFF + PROD never exposes readiness or SMTP',async()=>{
 for(const e of [{B00106_OWNER_IDENTITY_OTP_ENABLED:'false'},
  {B00106_OWNER_OTP_ISSUE_ENABLED:'true'},{B00106_OWNER_OTP_HTTP_BINDING_ENABLED:'true'},
  {B00106_CONFIRMED_CONSENT_STAGE_ENABLED:'true'},
  {APP_ENV:'production',NODE_ENV:'production'}]){
  const h=harness({env:e});
  const res=await fetchResult(h.app.status,h.request('status'));
  if(e.NODE_ENV==='production')assert.equal(res.status,404);
  else{
   assert.equal(res.status,200);
   assert.equal(res.body.configured,false);
   assert.equal(res.body.csrf,null);
  }
  assert.equal(h.stats().sends,0);
 }
});
test('status is read-only, no review or approval proof required',async()=>{
 const h=harness(),s=await fetchResult(h.app.status,h.request('status'));
 assert.equal(s.status,200);
 assert.equal(s.body.kind,'B00106_DEV_IDENTITY_OTP_STATUS_V1');
 assert.equal(s.body.identityOnly,true);
 assert.equal(s.body.ownerApprovalRecorded,false);
 assert.equal(s.body.grantsClaim,false);
 assert.equal(s.body.grantsWorker,false);
 assert.equal(s.body.grantsAck,false);
 assert.equal(s.body.releaseDecision,'NO_GO');
 assert.equal(s.body.csrf.length,43);
 assert.equal(h.stats().rateCalls.length,0);
 assert.equal(h.stats().verifyCalls,0);
});
test('real-shaped step-up -> email -> one-shot confirmation, no approval',async()=>{
 const h=harness(),csrf=await h.begin();
 const issued=await h.issue(csrf);
 assert.equal(issued.status,200);
 assert.equal(issued.body.kind,'B00106_DEV_IDENTITY_OTP_ISSUED');
 assert.equal(issued.body.ticket.length,43);
 assert.equal(issued.body.expiresAt,NOW+240000);
 assert.equal(issued.body.ownerApprovalRecorded,false);
 assert.equal(h.stats().sends,1);
 const checked=await h.confirm(csrf,issued.body.ticket,h.code());
 assert.equal(checked.status,200);
 assert.equal(checked.body.identityVerified,true);
 assert.equal(checked.body.ownerApprovalRecorded,false);
 assert.equal(checked.body.consentEvidenceStored,false);
 assert.equal(checked.body.approvalEvidenceStored,false);
 assert.equal(checked.body.grantsClaim,false);
 assert.equal(checked.body.grantsWorker,false);
 assert.equal(checked.body.grantsAck,false);
 assert.equal(checked.body.releaseDecision,'NO_GO');
 assert.equal(h.stats().rateCalls.length,2);
 assert.equal((await h.confirm(csrf,issued.body.ticket,h.code())).status,403);
});
test('wrong code burns one-time identity ticket before comparison',async()=>{
 const h=harness(),csrf=await h.begin(),issued=await h.issue(csrf);
 const wrong=h.code()==='00000000'?'99999999':'00000000';
 const out=await h.confirm(csrf,issued.body.ticket,wrong);
 assert.equal(out.status,403);
 assert.equal((await h.confirm(csrf,issued.body.ticket,h.code())).status,403);
});
test('persistent rate writer denial blocks mail and confirmation',async()=>{
 const h=harness({rateAllowed:false}),csrf=await h.begin();
 assert.equal((await h.issue(csrf)).status,429);
 assert.equal(h.stats().sends,0);
});
test('missing rate/SMTP ports fail closed',async()=>{
 const h=harness({unboundPorts:true});
 const status=await fetchResult(h.app.status,h.request('status'));
 assert.equal(status.body.configured,false);
 assert.equal((await h.issue('A'.repeat(43))).status,503);
});
test('bad purpose and approval intent never reach Google, DB or mail',async()=>{
 const h=harness(),csrf=await h.begin();
 for(const body of [
  {purpose:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1'},
  {consent:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1'},
  {ownerApprovalRecorded:true}
 ]){
  assert.equal((await h.issue(csrf,{body})).status,403);
 }
 assert.equal(h.stats().verifyCalls,0);
 assert.equal(h.stats().rateCalls.length,0);
});
test('wrong host, origin, session-CSRF and tenant Owner are rejected',async()=>{
 const h=harness(),csrf=await h.begin();
 for(const options of [
  {headers:{origin:'https://evil.invalid'}},
  {headers:{host:'fleet.cstlogistic.co.id'}},
  {headers:{'x-b00106-identity-csrf':'A'.repeat(43)}},
  {user:other}
 ]){
  assert.equal((await h.issue(csrf,options)).status,403);
 }
 assert.equal(h.stats().sends,0);
});
test('Google verification must be current, independent and exact',async()=>{
 const h=harness({rejectGoogle:true}),csrf=await h.begin();
 assert.equal((await h.issue(csrf)).status,403);
 assert.equal(h.stats().sends,0);
 assert.equal(h.stats().rateCalls.length,0);
});
test('failed SMTP issuance deletes ticket and does not grant anything',async()=>{
 const h=harness(),csrf=await h.begin();
 h.setMailFail(true);
 const out=await h.issue(csrf);
 assert.equal(out.status,503);
 assert.equal(out.body.ownerApprovalRecorded,false);
 assert.equal(out.body.grantsClaim,false);
});
test('expiry/restart invalidates ticket rather than granting an offline replay',async()=>{
 const h=harness(),csrf=await h.begin(),issued=await h.issue(csrf);
 h.shift(240001);
 assert.equal((await h.confirm(csrf,issued.body.ticket,h.code())).status,403);
 const restarted=harness();
 const csrf2=await restarted.begin();
 assert.equal((await restarted.confirm(csrf2,issued.body.ticket,h.code())).status,403);
});
test('different app session cannot consume an issued ticket',async()=>{
 const h=harness(),csrf=await h.begin(),issued=await h.issue(csrf);
 const alien='other-signed-app-token'.repeat(5);
 assert.equal((await h.confirm(csrf,issued.body.ticket,h.code(),{
  appToken:alien})).status,403);
});
test('one pending ticket per Owner, nonretrying SMTP',async()=>{
 const h=harness(),csrf=await h.begin();
 assert.equal((await h.issue(csrf)).status,200);
 assert.equal((await h.issue(csrf)).status,429);
 assert.equal(h.stats().sends,1);
});

test('status is not ready if the real scoped rate writer cannot authenticate',async()=>{
 const h=harness({rateReady:false});
 const status=await fetchResult(h.app.status,h.request('status'));
 assert.equal(status.status,200);
 assert.equal(status.body.configured,false);
 assert.equal(status.body.csrf,null);
 assert.equal(status.body.ownerApprovalRecorded,false);
 assert.equal(h.stats().sends,0);
 assert.equal(h.stats().rateCalls.length,0);
});
