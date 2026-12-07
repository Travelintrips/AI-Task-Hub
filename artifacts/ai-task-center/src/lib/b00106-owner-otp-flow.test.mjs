import test from 'node:test';
import assert from 'node:assert/strict';
import {
 B00106_OTP_DEV_HOST, B00106_OTP_ACTION, B00106_OTP_STEPUP_INTENT_KEY,
 stageB00106OtpStepup,consumeB00106OtpStepup,
 assertB00106OtpStatus,assertB00106OwnerCsrf,assertB00106OtpIssued,
 assertB00106OtpConfirmed,
} from './b00106-owner-otp-flow.ts';
import {
 bindB00106FreshGoogleMemory,clearB00106OwnerOtpMemory,
 getB00106OwnerOtpMemoryState,issueB00106OwnerOtpFromFreshGoogle,
 confirmB00106OwnerOtpFromFreshGoogle,
} from './b00106-owner-otp-client.ts';

const store=()=>{const data=new Map();return {
 getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),
 removeItem:k=>data.delete(k),size:()=>data.size,
}};
const jwt='app-token-'.repeat(12);
const google='provider-google-access-token-for-b00106-dev';
const csrf='A'.repeat(43);
const now=Date.now();
const issuedPayload={kind:'B00106_SINGLE_OWNER_OTP_ISSUED',
 ticket:'b00106-one-owner-v1.'+'B'.repeat(87)+'.'+'C'.repeat(43),
 expiresAt:now+60000,ownerApprovalRecorded:false,grantsClaim:false,
 grantsAck:false,releaseDecision:'NO_GO_OWNER_OTP_SOURCE_ONLY'};
const confirmedPayload={kind:'B00106_SINGLE_OWNER_OTP_SOURCE_PRECHECK',
 otpPortReportedConsumed:true,otpIndependentlyDbVerified:true,
 approvalEvidenceStored:true,ownerApprovalRecorded:false,
 consentEvidenceStored:false,grantsClaim:false,grantsAck:false,
 releaseDecision:'NO_GO_INDEPENDENT_APPROVAL_EVENT_NOT_RECORDED'};
const response=(status,payload)=>new Response(JSON.stringify(payload),{
 status,headers:{'content-type':'application/json'}});
const fakeFetch=async (url,opt)=>{
 assert.equal(opt.method,'POST');
 assert.equal(opt.credentials,'same-origin');
 assert.equal(opt.cache,'no-store');
 assert.equal(opt.headers.Authorization,'Bearer '+jwt);
 const body=JSON.parse(opt.body);
 if(url.endsWith('/operator-identity-preflight')){
  assert.deepEqual(body,{accessToken:google});
  return response(200,{environment:'DEV',identityMatched:true,
   b00106SingleOwner:{providerAndActiveOwnerMatched:true,httpCsrfChallenge:csrf}});
 }
 assert.equal(opt.headers['x-b00106-owner-csrf'],csrf);
 assert.equal(body.googleAccessToken,google);
 assert.equal(body.consent,B00106_OTP_ACTION);
 if(url.endsWith('/issue')){
  assert.deepEqual(Object.keys(body).sort(),['consent','csrf','googleAccessToken']);
  return response(200,issuedPayload);
 }
 if(url.endsWith('/confirm')){
  assert.deepEqual(Object.keys(body).sort(),['consent','csrf','googleAccessToken','otp','ticket']);
  assert.equal(body.otp,'12345678');
  assert.equal(body.ticket,issuedPayload.ticket);
  return response(200,confirmedPayload);
 }
 throw Error('UNKNOWN_PATH');
};

test('only DEV accepts the transient OAuth intent; no secrets are stored',()=>{
 const s=store();
 assert.throws(()=>stageB00106OtpStepup({host:'ai-task.cstlogistic.co.id',storage:s,nowMs:now}),/NOT_ALLOWED/);
 stageB00106OtpStepup({host:B00106_OTP_DEV_HOST,storage:s,nowMs:now});
 assert.equal(s.size(),1);
 assert.equal(s.getItem(B00106_OTP_STEPUP_INTENT_KEY),String(now));
 assert.equal(consumeB00106OtpStepup({host:B00106_OTP_DEV_HOST,storage:s,nowMs:now+1000}),true);
 assert.equal(consumeB00106OtpStepup({host:B00106_OTP_DEV_HOST,storage:s,nowMs:now+1001}),false);
 stageB00106OtpStepup({host:B00106_OTP_DEV_HOST,storage:s,nowMs:now});
 assert.equal(consumeB00106OtpStepup({host:B00106_OTP_DEV_HOST,storage:s,nowMs:now+600001}),false);
 assert.equal(s.size(),0);
});
test('server readiness/status replies cannot imply consent or release',()=>{
 assert.deepEqual(assertB00106OtpStatus({kind:'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1',
  configured:false,requiresFreshGoogleLogin:true,ownerApprovalRecorded:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}),{configured:false});
 assert.throws(()=>assertB00106OtpStatus({kind:'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1',
  configured:true,requiresFreshGoogleLogin:true,ownerApprovalRecorded:true,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}),/STATUS_INVALID/);
});
test('untrusted Google preflight and malformed success response are rejected',()=>{
 assert.equal(assertB00106OwnerCsrf({identityMatched:true,environment:'DEV',
  b00106SingleOwner:{providerAndActiveOwnerMatched:true,httpCsrfChallenge:csrf}}),csrf);
 assert.throws(()=>assertB00106OwnerCsrf({identityMatched:true,environment:'DEV',
  b00106SingleOwner:{providerAndActiveOwnerMatched:true,httpCsrfChallenge:null}}),/NOT_READY/);
 assert.throws(()=>assertB00106OtpIssued({...issuedPayload,grantsClaim:true},now),/ISSUE_RESPONSE_INVALID/);
 assert.throws(()=>assertB00106OtpConfirmed({...confirmedPayload,ownerApprovalRecorded:true}),/CONFIRM_RESPONSE_INVALID/);
});
test('actual existing HTTP issue then confirm contract with transient in-memory Google proof',async()=>{
 try{
  assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
   ownerEmail:'owner@example.invalid',ownerRole:'super_admin',nowMs:now}),true);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'google_ready');
  const expiry=await issueB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,fetcher:fakeFetch,nowMs:now});
  assert.equal(expiry,issuedPayload.expiresAt);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'issued');
  await confirmB00106OwnerOtpFromFreshGoogle({appToken:jwt,otp:'12345678',
   fetcher:fakeFetch,nowMs:now});
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
  await assert.rejects(confirmB00106OwnerOtpFromFreshGoogle({appToken:jwt,otp:'12345678',
   fetcher:fakeFetch,nowMs:now}),/Bukti Google sementara/);
 }finally{clearB00106OwnerOtpMemory()}
});
test('wrong Owner app JWT refuses issue and clears provider token without network',async()=>{
 try{
  bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
   ownerEmail:'owner@example.invalid',ownerRole:'super_admin',nowMs:now});
  await assert.rejects(issueB00106OwnerOtpFromFreshGoogle({
   appToken:'wrong-app-jwt',fetcher:async()=>{throw Error('NETWORK_CALLED')},nowMs:now}),
   /Bukti Google sementara/);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
 }finally{clearB00106OwnerOtpMemory()}
});
test('disabled OTP error clears token and never retries an issue automatically',async()=>{
 let calls=0;
 try{
  bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
   ownerEmail:'owner@example.invalid',ownerRole:'super_admin',nowMs:now});
  await assert.rejects(issueB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,nowMs:now,
   fetcher:async(url,opt)=>{
    calls++;
    if(url.endsWith('/operator-identity-preflight'))return fakeFetch(url,opt);
    return response(404,{error:'B00106_DEV_OTP_HTTP_DISABLED'});
   },
  }),/belum aktif/);
  assert.equal(calls,2);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
 }finally{clearB00106OwnerOtpMemory()}
});
test('non-Owner, stale proof and malformed email never retain provider token',()=>{
 try{
  assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
   ownerEmail:'owner@example.invalid',ownerRole:'employee',nowMs:now}),false);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
  assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
   ownerEmail:'Owner@Example.invalid',ownerRole:'super_admin',nowMs:now}),false);
  assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
   ownerEmail:'owner@example.invalid',ownerRole:'super_admin',nowMs:now}),true);
  assert.equal(getB00106OwnerOtpMemoryState(now+300001).phase,'idle');
 }finally{clearB00106OwnerOtpMemory()}
});
