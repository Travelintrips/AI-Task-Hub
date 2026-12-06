// Real disposable PostgreSQL17 TLS+RLS B001-06 Owner OTP issue E2E.
// Called only by b00106-owner-otp-tls-e2e-pg17-isolated.py on loopback.
// No real email, authenticated Google, operational credentials or claims.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {randomBytes,createHash,createHmac} from 'node:crypto';
import {connectB00106DirectIssuer} from '../../artifacts/api-server/src/lib/b00106-issuer-tls-client.mjs';
import {issueB00106SingleOwnerOtp as issue,
 inspectB00106SingleOwnerOtpOnce as confirm} from '../../artifacts/api-server/src/lib/b00106-single-owner-otp.mjs';
import {reserveB00106OwnerAttemptOnce} from '../../artifacts/api-server/src/lib/b00106-single-owner-db-attempt.mjs';
import {readB00106OwnerOtpAttemptEvidence,
 appendB00106ApprovalEvidenceWithReadbackOnce} from '../../artifacts/api-server/src/lib/b00106-owner-approval-evidence.mjs';
import {makeB00106OwnerIssueReservationPort} from '../../artifacts/api-server/src/lib/b00106-owner-otp-issue-db.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
// Synthetic host override is strictly limited to the disposable QA cluster.
process.env.NODE_ENV='test';
const [certPath,portText,scenario='correct']=process.argv.slice(2);
assert.ok(certPath&&/^\d{4,5}$/.test(portText??''));
assert.ok(['correct','wrong','scope-drift','extra-grant','rls-disabled'].includes(scenario),'EXACT_SYNTHETIC_SCENARIO_REQUIRED');
const port=Number(portText),certificate=readFileSync(certPath);
const config={host:'127.0.0.1',port,database:'postgres',
 user:'ai_task_b00106_v2_owner_issuer_dev',password:'QA_ONLY_B00106_ISSUER_2026',
 caPem:certificate.toString('utf8'),tlsServerName:'localhost',
 caSha256:createHash('sha256').update(certificate).digest('hex')};
const connection=()=>connectB00106DirectIssuer({settings:config});
const now=Date.now();
const review={reviewer:'cst-engineering-reviewer',reviewRunId:'pg17TlsRealE2eRun123',
 scope:'SOURCE_ONLY',sourceCommit:'a'.repeat(64),verdict:'PASS_SCOPED_SOURCE_ONLY'};
const serverReviewSecretBase64url=randomBytes(32).toString('base64url');
const claims={kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
 jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,
 sourceCommit:review.sourceCommit,reviewSha256:createHash('sha256')
  .update(JSON.stringify(review)).digest('hex'),
 issuedAtMs:now-1000,expiresAtMs:now+120000};
const reviewReceipt={...claims,macBase64url:createHmac('sha256',
 Buffer.from(serverReviewSecretBase64url,'base64url'))
 .update('CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n'+canonicalJson(claims))
 .digest('base64url')};
const user={id:'cst-owner',role:'super_admin',email:'owner@example.invalid',
 companyId:'default',authSource:'supabase_google_identity',
 authSupabaseId:'12345678-1234-4234-8234-123456789abc',authVerifiedAt:now-1000};
const env={NODE_ENV:'development',APP_ENV:'development',
 SESSION_SECRET:'synthetic-session-secret-b00106-at-least-32-bytes'};
const secretBase64url=randomBytes(32).toString('base64url');
let mailCount=0,otpCode;
const deliverOtp=async({to,subject,text})=>{
 assert.equal(to,'owner@example.invalid');
 assert.equal(subject,'Persetujuan B001-06 CST-DEV');
 assert.match(text,/^Kode B001-06: [0-9]{8}$/);
 mailCount++;otpCode=text.slice(-8);
 return {ok:true}; // in-memory mailbox only, no SMTP/socket.
};
const request=async()=>{
 const client=await connection();
 try{
  return await issue({user,sessionToken:'s'.repeat(64),review,
   reviewReceipt,serverReviewSecretBase64url,nowMs:now,env,
   secretBase64url,deliverOtp,
   reserveIssueOnce:makeB00106OwnerIssueReservationPort({client,nowMs:now})});
 }finally{await client.end()}
};
// Credential/TLS negative: client must reject wrong password; no insecure fallback.
await assert.rejects(
 connectB00106DirectIssuer({settings:{...config,password:'wrong-QA-password'}})
);
// Wrong hostname and certificate must fail before any OTP request.
await assert.rejects(
 connectB00106DirectIssuer({settings:{...config,tlsServerName:'wrong-hostname.invalid'}})
);
await assert.rejects(
 connectB00106DirectIssuer({settings:{...config,caSha256:'0'.repeat(64)}})
);
const outcomes=await Promise.allSettled([request(),request()]);
const successes=outcomes.filter(x=>x.status==='fulfilled');
const failures=outcomes.filter(x=>x.status==='rejected');
assert.equal(successes.length,1,JSON.stringify(outcomes.map(x=>x.status)));
assert.equal(failures.length,1);
assert.match(String(failures[0].reason),/ISSUE_NOT_ATOMICALLY_RESERVED/);
assert.equal(mailCount,1);
assert.equal(successes[0].value.grantsClaim,false);
assert.equal(successes[0].value.ownerApprovalRecorded,false);
await assert.rejects(request(),/ISSUE_NOT_ATOMICALLY_RESERVED/);
assert.equal(mailCount,1);
// Real PostgreSQL TLS/SCRAM independent reader, distinct from OTP issuer.
let independentReads=0;
const readAttemptOnce=async record=>{
 const reader=new pg.Client({host:'127.0.0.1',port,database:'postgres',
  user:'ai_task_b00106_owner_approval_reader_dev',
  password:'QA_ONLY_B00106_APPROVAL_READER_2026',
  ssl:{ca:certificate.toString('utf8'),rejectUnauthorized:true,
   servername:'localhost',minVersion:'TLSv1.2'},
  connectionTimeoutMillis:5000,statement_timeout:6000});
 await reader.connect();
 try{
  assert.equal(reader.connection.stream.authorized,true);
  reader.__b00106ApprovalSyntheticTls=true; // local endpoint only
  const proof=await readB00106OwnerOtpAttemptEvidence({client:reader,record});
  independentReads++;
  return proof;
 }finally{await reader.end()}
};
// Append-only audit candidate written by a DIFFERENT SCRAM/TLS role in
// the same isolated database, independently read by the dedicated reader.
let auditCandidateReadbacks=0;
const appendApprovalEvidenceOnce=async evidence=>{
 const writer=new pg.Client({host:'127.0.0.1',port,database:'postgres',
  user:'ai_task_b00106_owner_approval_writer_dev',
  password:'QA_ONLY_B00106_APPROVAL_WRITER_2026',
  ssl:{ca:certificate.toString('utf8'),rejectUnauthorized:true,
   servername:'localhost',minVersion:'TLSv1.2'},
  connectionTimeoutMillis:5000,statement_timeout:6000});
 const reader=new pg.Client({host:'127.0.0.1',port,database:'postgres',
  user:'ai_task_b00106_owner_approval_reader_dev',
  password:'QA_ONLY_B00106_APPROVAL_READER_2026',
  ssl:{ca:certificate.toString('utf8'),rejectUnauthorized:true,
   servername:'localhost',minVersion:'TLSv1.2'},
  connectionTimeoutMillis:5000,statement_timeout:6000});
 try{
  await writer.connect();await reader.connect();
  assert.equal(writer.connection.stream.authorized,true);
  assert.equal(reader.connection.stream.authorized,true);
  writer.__b00106ApprovalSyntheticTls=true;
  reader.__b00106ApprovalSyntheticTls=true;
  const result=await appendB00106ApprovalEvidenceWithReadbackOnce({
   writerClient:writer,readerClient:reader,evidence});
  assert.equal(result.ownerApprovalRecorded,false);
  auditCandidateReadbacks++;
  return result;
 }finally{await Promise.allSettled([writer.end(),reader.end()])}
};
// Actual one-shot OTP consumption in the same disposable PostgreSQL17 DB.
const attempt=async(otp)=>{
 const client=await connection();
 try{return await confirm({user,sessionToken:'s'.repeat(64),review,
  reviewReceipt,serverReviewSecretBase64url,nowMs:now+2000,env,
  secretBase64url,ticket:successes[0].value.ticket,otp,
  reserveAttemptOnce:record=>reserveB00106OwnerAttemptOnce({client,record}),
  readAttemptOnce,appendApprovalEvidenceOnce});
 }finally{await client.end()}
};
assert.match(otpCode,/^[0-9]{8}$/);
if(scenario==='wrong'){
 const wrong=otpCode==='00000000'?'99999999':'00000000';
 await assert.rejects(attempt(wrong),/OTP_WRONG_ATTEMPT_BURNED/);
 assert.equal(independentReads,0);
 assert.equal(auditCandidateReadbacks,0);
 await assert.rejects(attempt(otpCode),/REPLAY_OR_ATOMIC_ATTEMPT_DENIED/);
 assert.equal(mailCount,1);
 console.log(JSON.stringify({kind:'B00106_PG17_WRONG_OTP_ONE_SHOT_BURN',
  scenario:'wrong',oneShotAttemptBurned:true,independentReads:0,
  auditCandidateRows:0,realEmailSent:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}));
}else if(scenario==='rls-disabled'){
 await assert.rejects(attempt(otpCode),/ATTEMPT_RESERVATION_UNAVAILABLE/);
 assert.equal(independentReads,0);
 assert.equal(auditCandidateReadbacks,0);
 assert.equal(mailCount,1);
 console.log(JSON.stringify({kind:'B00106_PG17_READER_MISCONFIG_DENIED',
  scenario,rejectedBeforeAttempt:true,oneShotAttemptBurned:false,
  independentReads:0,auditCandidateRows:0,realEmailSent:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO'}));
}else if(scenario!=='correct'){
 await assert.rejects(attempt(otpCode),/INDEPENDENT_ATTEMPT_READBACK_UNAVAILABLE/);
 assert.equal(independentReads,0);
 assert.equal(auditCandidateReadbacks,0);
 await assert.rejects(attempt(otpCode),/REPLAY_OR_ATOMIC_ATTEMPT_DENIED/);
 assert.equal(mailCount,1);
 console.log(JSON.stringify({kind:'B00106_PG17_READER_MISCONFIG_DENIED',
  scenario,oneShotAttemptBurned:true,independentReaderDenied:true,
  auditCandidateRows:0,realEmailSent:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}));
}else{
const confirmation=await attempt(otpCode);
assert.equal(confirmation.otpPortReportedConsumed,true);
assert.equal(confirmation.otpIndependentlyDbVerified,true);
assert.equal(confirmation.approvalEvidenceStored,true);
assert.equal(auditCandidateReadbacks,1);
assert.equal(independentReads,1);
assert.equal(confirmation.ownerApprovalRecorded,false);
assert.equal(confirmation.grantsClaim,false);
await assert.rejects(attempt(otpCode),/REPLAY_OR_ATOMIC_ATTEMPT_DENIED/);
assert.equal(independentReads,1);
assert.equal(auditCandidateReadbacks,1);
assert.equal(mailCount,1);
console.log(JSON.stringify({
 kind:'B00106_PG17_TLS_DIRECT_ISSUER_REAL_E2E',
 tlsCaValidatedByNodeDriver:true,actualPgRoleAuthentication:true,
 concurrentRequests:2,successfulIssueReservations:1,
 rejectedConcurrentRequests:1,rejectedRetry:true,
 syntheticDeliveryCount:1,realEmailSent:false,
 successfulOtpAttemptReservations:1,replayedOtpDenied:true,
 independentReadbackAuthenticated:true,otpCodeVerifiedByReader:false,
 auditCandidateIndependentlyRead:true,auditCandidateRows:1,
 ownerApprovalRecorded:false,grantsClaim:false,releaseDecision:'NO_GO'
}));
}
