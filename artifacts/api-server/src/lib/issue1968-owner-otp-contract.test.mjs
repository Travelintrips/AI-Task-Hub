import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {
  ISSUE1968_OWNER_OTP_SCOPE as S,
  issueIssue1968OwnerOtp as issue,
  inspectIssue1968OwnerOtpOnce as confirm,
} from './issue1968-owner-otp-contract.mjs';

const time=Date.parse('2026-12-07T11:45:00.000Z');
const uid='11111111-1111-4111-8111-111111111111';
const otherUid='22222222-2222-4222-8222-222222222222';
const secret=randomBytes(32).toString('base64url');
const session='FAKE_LOCAL_TEST_JWT_ONLY_'.repeat(5);
const canonical=value=>JSON.stringify(Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])));
const sha=value=>createHash('sha256').update(value).digest('hex');
const owner=()=>({
  role:'super_admin',authSource:'supabase_google_identity',
  providerVerifiedByServer:true,emailVerifiedByServer:true,
  authSupabaseId:uid,authSessionId:'44444444-4444-4444-8444-444444444444',
    internalUserId:7,authVerifiedAt:time-1500,
  email:'owner@invalid.example',
});
const env=()=>({
  APP_ENV:'development',NODE_ENV:'development',
  CST_DEV_ISSUE1968_OWNER_OTP_ENABLED:'true',
  CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS:uid,
    CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA:'a'.repeat(40),
});
const review=()=>({
  authenticatedIndependentReader:true,reviewerDistinctFromExecutor:true,reviewedSignerSourceSha:'a'.repeat(40),
  verifiedReviewSignature:true,
  reviewedBaselineSha:S.baselineSha,
  reviewedCandidateSha:S.candidateSha,
  reviewedArchiveSha256:S.archiveSha256,
  reviewReceiptSha256:'b'.repeat(64),
  rollbackPlanSha256:S.rollbackPlanSha256,
});
function fixture(){
  const state={issued:null,issuedCount:0,consumed:false,burnCount:0,
    to:null,deliveredOtp:null,readCount:0};
  const ports={
    reserveIssueOnce:async entry=>{
      state.issuedCount++;
      if(state.issued) return {accepted:false,rowCount:0};
      state.issued=entry;
      return {accepted:true,rowCount:1,persistedInScopedDevDatabase:true};
    },
    issueOtp:async attempt=>{
      assert.equal(attempt.ticketId,state.issued.ticketId);
      assert.equal(attempt.ownerEmailSha256,sha(owner().email));
      assert.equal(Object.hasOwn(attempt,'otp'),false);
      state.to=owner().email;
      state.deliveredOtp='18374629';
      return {kind:'ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2',delivered:true,
        otpAttemptSha256:sha(canonical(attempt))};
    },
    reserveAttemptOnce:async record=>{
      state.burnCount++;
      if(state.consumed||state.issued?.ticketId!==record.ticketId||
         state.issued?.nonceSha256!==record.nonceSha256)
        return {accepted:false,rowCount:0,persistedInScopedDevDatabase:true};
      state.consumed=true;
      return {accepted:true,rowCount:1,persistedInScopedDevDatabase:true};
    },
    readAttemptOnce:async (record,otp)=>{
      state.readCount++;
      if(otp!==state.deliveredOtp)throw Error('ISSUE1968_EVIDENCE_READER_SOCKET_REMOTE_OTP_WRONG_ATTEMPT_BURNED');
      return {kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',
        matched:state.consumed,verifiedDistinctReader:true,otpCodeVerifiedIndependently:true,
        otpVerifiedAtMs:time,
        persistedNonceSha256:record.nonceSha256,
        otpAttemptSha256:sha(canonical(record))};
    }
  };
  const common={owner:owner(),sessionToken:session,csrfVerified:true,
    env:env(),review:review(),nowMs:time,secretBase64url:secret};
  return {state,ports,common};
}
async function issued(f){
  const ticket=await issue({...f.common,reserveIssueOnce:f.ports.reserveIssueOnce,
    issueOtp:f.ports.issueOtp});
  return ticket;
}
async function confirmed(f,token,otp=f.state.deliveredOtp,overrides={}){
  return confirm({...f.common,...overrides,ticket:token,otp,
    reserveAttemptOnce:f.ports.reserveAttemptOnce,
    readAttemptOnce:f.ports.readAttemptOnce});
}
const blocked=async(p,code)=>{
  await assert.rejects(p,e=>e.message?.startsWith('ISSUE1968_OWNER_OTP_'+code));
};

test('fixed immutable release scope binds one DEV baseline and archive',()=>{
  assert.equal(S.issue,1968);
  assert.equal(S.environment,'CST-DEV');
  assert.equal(S.action,'APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE');
  assert.equal(S.rollbackPlanSha256,'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2');
  assert.equal(S.baselineSha,'bd179706aa2ee578f01d630145249db7e4c28549');
  assert.equal(S.candidateSha,'823a17fcaa0edd047991dc327bfd39713ca8a649');
  assert.equal(S.archiveSha256,'9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5');
});
test('verified Supabase Auth session ID is mandatory before OTP reservation',async()=>{
  const f=fixture();delete f.common.owner.authSessionId;
  await blocked(issued(f),'VERIFIED_SUPABASE_SESSION_ID_REQUIRED');
  assert.equal(f.state.issuedCount,0);
  assert.equal(f.state.to,null);
});
test('verified internal Owner row ID is mandatory before OTP reservation',async()=>{
  const f=fixture();delete f.common.owner.internalUserId;
  await blocked(issued(f),'VERIFIED_INTERNAL_OWNER_ID_REQUIRED');
  assert.equal(f.state.issuedCount,0);
  assert.equal(f.state.to,null);
});
test('independent review must attest the exact active baseline',async()=>{
  const f=fixture();
  f.common.review={...review(),reviewedBaselineSha:'1'.repeat(40)};
  await blocked(issued(f),'SIGNED_REVIEW_AND_ROLLBACK_REQUIRED');
});

test('source-only issue reserves durable challenge before trusted mail, never approves',async()=>{
  const f=fixture();const issuedTicket=await issued(f);
  assert.equal(f.state.issuedCount,1);
  assert.equal(f.state.to,f.common.owner.email);
  assert.equal(issuedTicket.expiresAt,time+90000);
  assert.equal(issuedTicket.ownerApprovalRecorded,false);
  assert.equal(issuedTicket.releaseAuthorized,false);
  assert.equal(issuedTicket.workerDispatchAuthorized,false);
  assert.equal(issuedTicket.releaseDecision,'NO_GO');
  assert.equal(issuedTicket.otpValueNeverReturned,true);
  assert.ok(!JSON.stringify(issuedTicket).includes(f.state.deliveredOtp));
  assert.match(issuedTicket.ticket,/^issue1968-owner-otp-v2\./);
});
test('correct OTP requires atomic burn and independent readback, never grants release',async()=>{
  const f=fixture();const t=await issued(f);
  const result=await confirmed(f,t.ticket);
  assert.equal(f.state.burnCount,1);
  assert.equal(f.state.readCount,1);
  assert.equal(result.otpCodeVerified,true);
  assert.equal(result.independentAttemptReadback,true);
  assert.equal(result.ownerApprovalRecorded,false);
  assert.equal(result.releaseAuthorized,false);
  assert.equal(result.workerDispatchAuthorized,false);
  assert.equal(result.releaseDecision,'NO_GO');
});
test('wrong OTP is burned before compare and repeat cannot become valid',async()=>{
  const f=fixture();const t=await issued(f);
  const wrong=(Number(f.state.deliveredOtp)+1)%100000000;
  await blocked(confirmed(f,t.ticket,String(wrong).padStart(8,'0')),'OTP_WRONG_ATTEMPT_BURNED');
  assert.equal(f.state.burnCount,1);
  assert.equal(f.state.readCount,1);
  await blocked(confirmed(f,t.ticket),'REPLAY_OR_ATOMIC_BURN_DENIED');
});
test('correct OTP is also irrevocably one-time',async()=>{
  const f=fixture();const t=await issued(f);
  await confirmed(f,t.ticket);
  await blocked(confirmed(f,t.ticket),'REPLAY_OR_ATOMIC_BURN_DENIED');
});
test('altered ticket HMAC denied before durable attempt',async()=>{
  const f=fixture();const t=await issued(f);
  const corrupt=t.ticket.slice(0,-1)+(t.ticket.endsWith('A')?'B':'A');
  await blocked(confirmed(f,corrupt),'TICKET_MAC');
  assert.equal(f.state.burnCount,0);
});
test('old B001-06 or Issue1947 ticket cannot be parsed',async()=>{
  const f=fixture();
  await blocked(confirmed(f,'b00106-one-owner-v1.fake.fake'),'TICKET_FORMAT');
  await blocked(confirmed(f,'engineering-owner-otp-1947.fake.fake'),'TICKET_FORMAT');
  assert.equal(f.state.burnCount,0);
});
test('changed JWT session invalidates ticket before burn',async()=>{
  const f=fixture();const t=await issued(f);
  await blocked(confirmed(f,t.ticket,undefined,{sessionToken:session+'CHANGED'}),'OWNER_SESSION_OR_REVIEW_CHANGED');
  assert.equal(f.state.burnCount,0);
});
test('changed signed reviewer evidence invalidates ticket',async()=>{
  const f=fixture();const t=await issued(f);const r={...review(),reviewReceiptSha256:'d'.repeat(64)};
  await blocked(confirmed(f,t.ticket,undefined,{review:r}),'OWNER_SESSION_OR_REVIEW_CHANGED');
});
test('changed rollback plan digest invalidates ticket',async()=>{
  const f=fixture();const t=await issued(f);
  await blocked(confirmed(f,t.ticket,undefined,{review:{...review(),rollbackPlanSha256:'e'.repeat(64)}}),'SIGNED_REVIEW_AND_ROLLBACK_REQUIRED');
});
test('expired ticket denies before durable burn',async()=>{
  const f=fixture();const t=await issued(f);
  await blocked(confirmed(f,t.ticket,undefined,{nowMs:time+90001,owner:{...owner(),authVerifiedAt:time+90000}}),'TICKET_PURPOSE_OR_EXPIRY');
  assert.equal(f.state.burnCount,0);
});
test('missing/malformed OTP is still burned',async()=>{
  const f=fixture();const t=await issued(f);
  await blocked(confirmed(f,t.ticket,'NO-CODE'),'OTP_WRONG_ATTEMPT_BURNED');
  assert.equal(f.state.burnCount,1);
});
test('independent readback mismatch prevents OTP success',async()=>{
  const f=fixture();const t=await issued(f);
  f.ports.readAttemptOnce=async()=>({kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',matched:false,verifiedDistinctReader:true});
  await blocked(confirmed(f,t.ticket),'INDEPENDENT_ATTEMPT_READBACK_FAILED');
});
test('default OFF: no issue is reserved and no email sent',async()=>{
  const f=fixture();f.common.env.CST_DEV_ISSUE1968_OWNER_OTP_ENABLED='false';
  await blocked(issued(f),'DEFAULT_OFF');assert.equal(f.state.issuedCount,0);assert.equal(f.state.to,null);
});
test('PROD denied: no email, no DB',async()=>{
  const f=fixture();f.common.env.APP_ENV='production';
  await blocked(issued(f),'DEFAULT_OFF');assert.equal(f.state.issuedCount,0);
});
test('wrong Node env denied',async()=>{
  const f=fixture();f.common.env.NODE_ENV='production';
  await blocked(issued(f),'DEFAULT_OFF');
});
test('CSRF not verified denies before any issue',async()=>{
  const f=fixture();f.common.csrfVerified=false;
  await blocked(issued(f),'CSRF_NOT_VERIFIED');assert.equal(f.state.issuedCount,0);
});
test('passwordless login/role label never counts as verified Google session',async()=>{
  const f=fixture();f.common.owner={...owner(),authSource:undefined};
  await blocked(issued(f),'VERIFIED_GOOGLE_OWNER_REQUIRED');
});
test('non-Super Admin rejected',async()=>{
  const f=fixture();f.common.owner={...owner(),role:'owner'};
  await blocked(issued(f),'VERIFIED_GOOGLE_OWNER_REQUIRED');
});
test('stale Google verification rejected',async()=>{
  const f=fixture();f.common.owner={...owner(),authVerifiedAt:time-600001};
  await blocked(issued(f),'FRESH_OWNER_SESSION_REQUIRED');
});
test('non-allowlisted trusted subject rejected',async()=>{
  const f=fixture();f.common.owner={...owner(),authSupabaseId:otherUid};
  await blocked(issued(f),'OWNER_UID_NOT_ALLOWED');
});
test('duplicate allowlist rejected',async()=>{
  const f=fixture();f.common.env.CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS=uid+','+uid;
  await blocked(issued(f),'OWNER_UID_NOT_ALLOWED');
});
test('unverified Owner recipient email rejected',async()=>{
  const f=fixture();f.common.owner={...owner(),emailVerifiedByServer:false};
  await blocked(issued(f),'SERVER_VERIFIED_EMAIL_REQUIRED');
});
test('review not independently signed rejected',async()=>{
  const f=fixture();f.common.review={...review(),verifiedReviewSignature:false};
  await blocked(issued(f),'SIGNED_REVIEW_AND_ROLLBACK_REQUIRED');
});
test('wrong candidate review denied',async()=>{
  const f=fixture();f.common.review={...review(),reviewedCandidateSha:'1'.repeat(40)};
  await blocked(issued(f),'SIGNED_REVIEW_AND_ROLLBACK_REQUIRED');
});
test('missing rollback digest denied',async()=>{
  const f=fixture();f.common.review={...review(),rollbackPlanSha256:''};
  await blocked(issued(f),'SIGNED_REVIEW_AND_ROLLBACK_REQUIRED');
});
test('durable issue reservation absent/mismatched denied, no email',async()=>{
  const f=fixture();f.ports.reserveIssueOnce=async()=>({accepted:true,rowCount:1,persistedInScopedDevDatabase:false});
  await blocked(issued(f),'DURABLE_ISSUE_NOT_VERIFIED');assert.equal(f.state.to,null);
});
test('email delivery failure produces no ticket',async()=>{
  const f=fixture();f.ports.issueOtp=async()=>({ok:false});
  await blocked(issued(f),'EMAIL_DELIVERY_FAILED');
});
test('missing durable consume port rejected',async()=>{
  const f=fixture();const t=await issued(f);
  await blocked(confirm({...f.common,ticket:t.ticket,otp:f.state.deliveredOtp,
    reserveAttemptOnce:undefined,readAttemptOnce:f.ports.readAttemptOnce}),
    'DURABLE_ATTEMPT_AND_INDEPENDENT_READER_REQUIRED');
});
test('consume port reporting only in-memory acceptance cannot succeed',async()=>{
  const f=fixture();const t=await issued(f);
  f.ports.reserveAttemptOnce=async()=>({accepted:true,rowCount:1,persistedInScopedDevDatabase:false});
  await blocked(confirmed(f,t.ticket),'REPLAY_OR_ATOMIC_BURN_DENIED');
});
test('malformed server HMAC key rejected before issuance',async()=>{
  const f=fixture();f.common.secretBase64url='wrong';
  await blocked(issued(f),'KEY_MISSING');assert.equal(f.state.issuedCount,0);
});

test('consumed DB row without independent code success cannot approve',async()=>{
  const f=fixture();const t=await issued(f);
  f.ports.readAttemptOnce=async record=>({
    kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',matched:true,
    verifiedDistinctReader:true,persistedNonceSha256:record.nonceSha256,
    otpAttemptSha256:sha(canonical(record)),otpVerifiedAtMs:time
  });
  await blocked(confirmed(f,t.ticket),'INDEPENDENT_ATTEMPT_READBACK_FAILED');
});
test('API cannot issue OTP through the legacy mail-only callback',async()=>{
  const f=fixture();
  await blocked(issue({...f.common,reserveIssueOnce:f.ports.reserveIssueOnce,
    deliverOtp:async()=>({ok:true})}),'PERSISTENT_ISSUER_AND_MAIL_REQUIRED');
  assert.equal(f.state.issuedCount,0);
});
