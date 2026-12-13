#!/usr/bin/env node
// Issue1968: disposable localhost-only PostgreSQL17 + OTP core E2E QA.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {issueIssue1968OwnerOtp,inspectIssue1968OwnerOtpOnce,ISSUE1968_OWNER_OTP_SCOPE}
 from '../../src/lib/issue1968-owner-otp-contract.mjs';
import {createIssue1968LocalPg17QaPorts}
 from '../../src/lib/issue1968-owner-otp-pg17-qa-port.mjs';

const port=Number(process.env.ISSUE1968_LOCAL_PG_QA_PORT);
if(!Number.isSafeInteger(port)||port<1025||port>65535) throw Error('LOCAL_QA_PORT_NOT_SET');
const {Client}=pg;
function connection(user){
  return new Client({host:'127.0.0.1',port,user,database:'issue1968_qa',
    ssl:false,connectionTimeoutMillis:4000});
}
const issuer=connection('issue1968_qa_issuer');
const reader=connection('issue1968_qa_reader');
const fakeOwnerUid='11111111-1111-4111-8111-111111111111';
const fresh=Date.now();
const secretBase64url=randomBytes(32).toString('base64url');
const session='SYNTHETIC_TEST_ONLY_FAKE_SIGNED_JWT_'.repeat(4);
const owner={
 role:'super_admin',authSource:'supabase_google_identity',
 providerVerifiedByServer:true,emailVerifiedByServer:true,
 authSupabaseId:fakeOwnerUid,authSessionId:'44444444-4444-4444-8444-444444444444',
 internalUserId:7,authVerifiedAt:fresh-1000,
 email:'owner@invalid.example'
};
const env={NODE_ENV:'development',APP_ENV:'development',
 CST_DEV_ISSUE1968_OWNER_OTP_ENABLED:'true',
 CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS:fakeOwnerUid,
 CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA:'a'.repeat(40)};
const review={
 authenticatedIndependentReader:true,reviewerDistinctFromExecutor:true,reviewedSignerSourceSha:'a'.repeat(40),
 verifiedReviewSignature:true,
 reviewedBaselineSha:ISSUE1968_OWNER_OTP_SCOPE.baselineSha,
 reviewedCandidateSha:ISSUE1968_OWNER_OTP_SCOPE.candidateSha,
 reviewedArchiveSha256:ISSUE1968_OWNER_OTP_SCOPE.archiveSha256,
 reviewReceiptSha256:'b'.repeat(64),rollbackPlanSha256:ISSUE1968_OWNER_OTP_SCOPE.rollbackPlanSha256
};
const common={owner,sessionToken:session,csrfVerified:true,env,review,
 nowMs:fresh,secretBase64url};
let passed=0;
function pass(ok,name){
 assert.equal(ok,true,name);passed++;
 console.log('PASS['+passed+'] '+name);
}
async function rejected(fn,prefix){
 await assert.rejects(fn,e=>e instanceof Error && e.message?.startsWith(prefix));
}
await issuer.connect();
await reader.connect();
try{
 const ports=createIssue1968LocalPg17QaPorts({issuer,reader});
 pass(typeof ports.reserveIssueOnce==='function'&&
   typeof ports.reserveAttemptOnce==='function'&&
   typeof ports.readAttemptOnce==='function',
   'distinct issuer/reader ports constructed');

 let code='';
 const makeIssue=async()=>issueIssue1968OwnerOtp({...common,
   reserveIssueOnce:ports.reserveIssueOnce,
   issueOtp:async attempt=>{
     const {createHash}=await import('node:crypto');
     code='18374629';
     const canonical=JSON.stringify(Object.fromEntries(Object.keys(attempt).sort().map(k=>[k,attempt[k]])));
     return {kind:'ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2',delivered:true,
       otpAttemptSha256:createHash('sha256').update(canonical).digest('hex')};
   }});
 const verify=async(attempt,otp)=>{
   const read=await ports.readAttemptOnce(attempt);
   if(otp!==code)throw Error('ISSUE1968_EVIDENCE_READER_SOCKET_REMOTE_OTP_WRONG_ATTEMPT_BURNED');
   return {...read,kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',
     otpCodeVerifiedIndependently:true,otpVerifiedAtMs:fresh};
 };
 const ticket=await makeIssue();
 const encodedTicket=ticket.ticket.split('.')[1];
 const ticketBody=JSON.parse(Buffer.from(encodedTicket,'base64url').toString('utf8'));
 const persisted=await reader.query(
   'SELECT baseline_sha,candidate_sha,archive_sha256,rollback_plan_sha256 '+
   'FROM issue1968_qa.otp_reservations WHERE ticket_id=$1',[ticketBody.ticketId]);
 pass(persisted.rowCount===1&&persisted.rows[0].baseline_sha===ISSUE1968_OWNER_OTP_SCOPE.baselineSha&&
   persisted.rows[0].candidate_sha===ISSUE1968_OWNER_OTP_SCOPE.candidateSha&&
   persisted.rows[0].archive_sha256===ISSUE1968_OWNER_OTP_SCOPE.archiveSha256&&
   persisted.rows[0].rollback_plan_sha256===ISSUE1968_OWNER_OTP_SCOPE.rollbackPlanSha256,
   'PostgreSQL independently persists exact baseline, candidate, artifact and rollback digests');
 pass(ticket.kind==='ISSUE1968_OWNER_OTP_ISSUED_SOURCE_ONLY'&&
   ticket.releaseAuthorized===false&&code.length===8,
   'real PG insertion precedes synthetic mail and never releases');

 const inspected=await inspectIssue1968OwnerOtpOnce({...common,
   ticket:ticket.ticket,otp:code,
   reserveAttemptOnce:ports.reserveAttemptOnce,
   readAttemptOnce:verify});
 pass(inspected.otpCodeVerified===true&&
   inspected.independentAttemptReadback===true&&
   inspected.ownerApprovalRecorded===false&&
   inspected.releaseAuthorized===false&&
   inspected.workerDispatchAuthorized===false,
   'real PG burn and independent reader readback remain NO_GO');

 await rejected(inspectIssue1968OwnerOtpOnce({...common,
   ticket:ticket.ticket,otp:code,
   reserveAttemptOnce:ports.reserveAttemptOnce,
   readAttemptOnce:verify}),
   'ISSUE1968_OWNER_OTP_REPLAY_OR_ATOMIC_BURN_DENIED');
 pass(true,'replay rejected by real database');

 const second=await makeIssue();
 const wrong=String((Number(code)+1)%100000000).padStart(8,'0');
 await rejected(inspectIssue1968OwnerOtpOnce({...common,
   ticket:second.ticket,otp:wrong,
   reserveAttemptOnce:ports.reserveAttemptOnce,
   readAttemptOnce:verify}),
   'ISSUE1968_OWNER_OTP_OTP_WRONG_ATTEMPT_BURNED');
 await rejected(inspectIssue1968OwnerOtpOnce({...common,
   ticket:second.ticket,otp:code,
   reserveAttemptOnce:ports.reserveAttemptOnce,
   readAttemptOnce:verify}),
   'ISSUE1968_OWNER_OTP_REPLAY_OR_ATOMIC_BURN_DENIED');
 pass(true,'wrong OTP also burns real DB record');

 const invalid={kind:'ISSUE1968_ONE_SHOT_ATTEMPT_V1',
   ticketId:'a'.repeat(32),nonceSha256:'1'.repeat(64),
   ownerGoogleUid:fakeOwnerUid,
   ownerAuthSessionId:'44444444-4444-4444-8444-444444444444',
   ownerInternalUserId:7,ownerEmailSha256:'c'.repeat(64),
   ownerSessionSha256:'a'.repeat(64),reviewReceiptSha256:'b'.repeat(64),
   rollbackPlanSha256:ISSUE1968_OWNER_OTP_SCOPE.rollbackPlanSha256,
   baselineSha:ISSUE1968_OWNER_OTP_SCOPE.baselineSha,
   candidateSha:ISSUE1968_OWNER_OTP_SCOPE.candidateSha,
   archiveSha256:ISSUE1968_OWNER_OTP_SCOPE.archiveSha256};
 await rejected(ports.reserveAttemptOnce({...invalid,archiveSha256:'e'.repeat(64)}),
   'ISSUE1968_PG17_QA_RECORD_SCOPE_MISMATCH');
 pass(true,'incorrect candidate archive rejected before SQL');
  await rejected(ports.reserveAttemptOnce({...invalid,
    rollbackPlanSha256:'f'.repeat(64)}),
    'ISSUE1968_PG17_QA_RECORD_SCOPE_MISMATCH');
  pass(true,'incorrect rollback plan digest rejected before SQL');
  await rejected(ports.reserveAttemptOnce({...invalid,
    baselineSha:'f'.repeat(40)}),
    'ISSUE1968_PG17_QA_RECORD_SCOPE_MISMATCH');
  pass(true,'incorrect prior gateway baseline rejected before SQL');

 const swapped=createIssue1968LocalPg17QaPorts({issuer:reader,reader:issuer});
 await rejected(swapped.reserveAttemptOnce(invalid),
   'ISSUE1968_PG17_QA_ROLE_PROOF_LOGIN_ROLE');
 pass(true,'issuer and independent reader cannot be swapped');

 await rejected(Promise.resolve().then(()=>
   createIssue1968LocalPg17QaPorts({issuer,reader:issuer})),
   'ISSUE1968_PG17_QA_DISTINCT_CLIENTS_REQUIRED');
 pass(true,'same client cannot claim independent reader status');

 console.log('LOCAL_ISSUE1968_REAL_PG_APP_E2E='+passed+'/'+passed+'_PASS');
 console.log('REAL_EMAILS_SENT=0;OWNER_APPROVAL_RECORDED=false;RELEASE_AUTHORIZED=false');
}finally{
 await Promise.allSettled([issuer.end(),reader.end()]);
}
