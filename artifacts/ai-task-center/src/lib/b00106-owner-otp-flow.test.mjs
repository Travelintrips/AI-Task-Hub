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
const checkOptions=(o,csrfExpected=false)=>{
 assert.equal(o.credentials,'same-origin');
 assert.equal(o.cache,'no-store');
 assert.equal(o.headers.Authorization,'Bearer '+jwt);
 assert.ok(o.signal);
 assert.equal('retry' in o,false);
 if(csrfExpected)assert.equal(o.headers['x-b00106-owner-csrf'],csrf);
 else assert.equal(o.headers['x-b00106-owner-csrf'],undefined);
};
const fakeTransport=()=>({
 postB00106OwnerIdentityPreflight:async(body,options)=>{
  checkOptions(options);
  assert.deepEqual(body,{accessToken:google});
  return {environment:'DEV',identityMatched:true,
   b00106SingleOwner:{providerAndActiveOwnerMatched:true,httpCsrfChallenge:csrf}};
 },
 issueB00106OwnerOtp:async(body,options)=>{
  checkOptions(options,true);
  assert.deepEqual(body,{csrf,googleAccessToken:google,consent:B00106_OTP_ACTION});
  return issuedPayload;
 },
 confirmB00106OwnerOtp:async(body,options)=>{
  checkOptions(options,true);
  assert.deepEqual(body,{csrf,googleAccessToken:google,consent:B00106_OTP_ACTION,
   ticket:issuedPayload.ticket,otp:'12345678'});
  return confirmedPayload;
 }
});
const fresh=()=>bindB00106FreshGoogleMemory({
 providerToken:google,signedAppToken:jwt,
 ownerEmail:'owner@example.invalid',ownerRole:'super_admin',nowMs:now,
});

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
test('status response cannot imply Owner consent/release',()=>{
 assert.deepEqual(assertB00106OtpStatus({kind:'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1',
  configured:false,requiresFreshGoogleLogin:true,ownerApprovalRecorded:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}),{configured:false});
 assert.throws(()=>assertB00106OtpStatus({kind:'B00106_DEV_OWNER_OTP_HTTP_STATUS_V1',
  configured:true,requiresFreshGoogleLogin:true,ownerApprovalRecorded:true,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}),/STATUS_INVALID/);
});
test('untrusted Google and dangerous response are rejected',()=>{
 assert.equal(assertB00106OwnerCsrf({identityMatched:true,environment:'DEV',
  b00106SingleOwner:{providerAndActiveOwnerMatched:true,httpCsrfChallenge:csrf}}),csrf);
 assert.throws(()=>assertB00106OwnerCsrf({identityMatched:true,environment:'DEV',
  b00106SingleOwner:{providerAndActiveOwnerMatched:true,httpCsrfChallenge:null}}),/NOT_READY/);
 assert.throws(()=>assertB00106OtpIssued({...issuedPayload,grantsClaim:true},now),/ISSUE_RESPONSE_INVALID/);
 assert.throws(()=>assertB00106OtpConfirmed({...confirmedPayload,ownerApprovalRecorded:true}),/CONFIRM_RESPONSE_INVALID/);
 assert.throws(()=>assertB00106OtpConfirmed({...confirmedPayload,consentEvidenceStored:true}),/CONFIRM_RESPONSE_INVALID/);
 assert.throws(()=>assertB00106OtpConfirmed({...confirmedPayload,grantsClaim:true}),/CONFIRM_RESPONSE_INVALID/);
});
test('confirmed OTP distinguishes durable Owner approval from source-only evidence',()=>{
 const source=assertB00106OtpConfirmed(confirmedPayload);
 assert.deepEqual(source,{ownerApprovalRecorded:false,consentEvidenceStored:false});
 const recorded={...confirmedPayload,ownerApprovalRecorded:true,
  consentEvidenceStored:true,releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'};
 assert.deepEqual(assertB00106OtpConfirmed(recorded),
  {ownerApprovalRecorded:true,consentEvidenceStored:true});
 for(const drift of [
  {...recorded,releaseDecision:'GO'},
  {...recorded,grantsClaim:true},
  {...recorded,grantsAck:true},
  {...recorded,otpIndependentlyDbVerified:false},
  {...recorded,approvalEvidenceStored:false},
  {...recorded,ownerApprovalRecorded:false},
  {...recorded,consentEvidenceStored:false},
  {...confirmedPayload,releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'}
 ])assert.throws(()=>assertB00106OtpConfirmed(drift),/CONFIRM_RESPONSE_INVALID/);
});
test('generated transport: existing HTTP contract issue then confirm, memory-only Google proof',async()=>{
 try{
  assert.equal(fresh(),true);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'google_ready');
  const expiry=await issueB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,transport:fakeTransport(),nowMs:now});
  assert.equal(expiry,issuedPayload.expiresAt);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'issued');
  const approved=await confirmB00106OwnerOtpFromFreshGoogle({appToken:jwt,otp:'12345678',
   transport:fakeTransport(),nowMs:now});
  assert.equal(approved,false,'source-only OTP success is not Owner approval');
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
  await assert.rejects(confirmB00106OwnerOtpFromFreshGoogle({appToken:jwt,otp:'12345678',
   transport:fakeTransport(),nowMs:now}),/Bukti Google sementara/);
 }finally{clearB00106OwnerOtpMemory()}
});
test('durably confirmed Owner OTP returns true once; no replay or claim',async()=>{
 try{
  assert.equal(fresh(),true);
  await issueB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,transport:fakeTransport(),nowMs:now});
  let calls=0;
  const transport={...fakeTransport(),confirmB00106OwnerOtp:async(body,options)=>{
   calls++;
   assert.equal(body.otp,'12345678');
   checkOptions(options,true);
   return {...confirmedPayload,ownerApprovalRecorded:true,
    consentEvidenceStored:true,releaseDecision:'NO_GO_RELEASE_SEPARATELY_AUTHORIZED'};
  }};
  const approved=await confirmB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,otp:'12345678',transport,nowMs:now});
  assert.equal(approved,true);
  assert.equal(calls,1);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
  await assert.rejects(confirmB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,otp:'12345678',transport,nowMs:now}),/Bukti Google sementara/);
  assert.equal(calls,1);
 }finally{clearB00106OwnerOtpMemory()}
});
test('wrong signed Owner app JWT denies issue without loading generated transport',async()=>{
 try{
  assert.equal(fresh(),true);
  await assert.rejects(issueB00106OwnerOtpFromFreshGoogle({
   appToken:'wrong-app-jwt',transport:{
    postB00106OwnerIdentityPreflight:()=>{throw Error('NETWORK_CALLED')}
   },nowMs:now}),/Bukti Google sementara/);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
 }finally{clearB00106OwnerOtpMemory()}
});
test('disabled OTP failure clears provider token without retry',async()=>{
 let calls=0;
 try{
  assert.equal(fresh(),true);
  await assert.rejects(issueB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,nowMs:now,
   transport:{
    ...fakeTransport(),
    postB00106OwnerIdentityPreflight:async(...args)=>{
     calls++;return fakeTransport().postB00106OwnerIdentityPreflight(...args);
    },
    issueB00106OwnerOtp:async()=>{
     calls++;const err=new Error('SERVER_BODY_MUST_NOT_BE_ECHOED');
     err.status=404;throw err;
    }
   }
  }),/belum aktif/);
  assert.equal(calls,2);
  assert.equal(getB00106OwnerOtpMemoryState(now).phase,'idle');
 }finally{clearB00106OwnerOtpMemory()}
});
test('uncertain confirm failure burns client ticket and cannot re-submit',async()=>{
 try{
  assert.equal(fresh(),true);
  await issueB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,transport:fakeTransport(),nowMs:now});
  let confirmCalls=0;
  await assert.rejects(confirmB00106OwnerOtpFromFreshGoogle({
   appToken:jwt,otp:'12345678',nowMs:now,
   transport:{
    ...fakeTransport(),confirmB00106OwnerOtp:async()=>{
     confirmCalls++;throw new Error('SHOULD_NOT_LEAK_ANY_TOKEN');
    }
   },
  }),/belum berhasil/);
  assert.equal(confirmCalls,1);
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
  assert.equal(fresh(),true);
  assert.equal(getB00106OwnerOtpMemoryState(now+300001).phase,'idle');
 }finally{clearB00106OwnerOtpMemory()}
});
