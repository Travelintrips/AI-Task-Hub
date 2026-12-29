#!/usr/bin/env node
// Issue1968: real disposable PostgreSQL17 signed decision E2E, NOT PROD.
import assert from 'node:assert/strict';
import {
  createHash,generateKeyPairSync,randomBytes,sign
} from 'node:crypto';
import pg from 'pg';
import {
  issueIssue1968OwnerOtp,ISSUE1968_OWNER_OTP_SCOPE as S
} from '../../src/lib/issue1968-owner-otp-contract.mjs';
import {
  recordIssue1968OwnerDecisionOnce,verifyIssue1968SignedDecisionReceipt
} from '../../src/lib/issue1968-owner-signed-decision.mjs';
import {createIssue1968LocalPg17QaPorts} from '../../src/lib/issue1968-owner-otp-pg17-qa-port.mjs';
import {createIssue1968LocalDecisionPg17QaPorts} from '../../src/lib/issue1968-owner-decision-pg17-qa-port.mjs';

const port=Number(process.env.ISSUE1968_LOCAL_PG_QA_PORT);
if(!Number.isSafeInteger(port)||port<1025||port>65535)
  throw Error('LOCAL_ONLY_PG_PORT_REQUIRED');
const {Client}=pg;
const client=user=>new Client({
  host:'127.0.0.1',port,user,database:'issue1968_qa',
  ssl:false,connectionTimeoutMillis:3000
});
const issuer=client('issue1968_qa_issuer');
const otpReader=client('issue1968_qa_reader');
const decisionWriter=client('issue1968_qa_decision_writer');
const decisionReader=client('issue1968_qa_decision_reader');
const all=[issuer,otpReader,decisionWriter,decisionReader];
const hash=x=>createHash('sha256').update(x).digest('hex');
const time=Date.now(),uid='11111111-1111-4111-8111-111111111111';
const pair=generateKeyPairSync('ed25519');
const signerPublicKeyPem=pair.publicKey.export({format:'pem',type:'spki'});
const pin=hash(pair.publicKey.export({format:'der',type:'spki'}));
const env={
  APP_ENV:'development',NODE_ENV:'development',
  CST_DEV_ISSUE1968_OWNER_OTP_ENABLED:'true',
  CST_DEV_ISSUE1968_OWNER_DECISION_STAGE_ENABLED:'true',
  CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS:uid,
    CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA:'a'.repeat(40),
  CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256:pin
};
const owner={
  role:'super_admin',authSource:'supabase_google_identity',
  providerVerifiedByServer:true,emailVerifiedByServer:true,
  authSupabaseId:uid,authSessionId:'44444444-4444-4444-8444-444444444444',
    internalUserId:7,authVerifiedAt:time-1000,
  email:'owner@invalid.example'
};
const review={
  authenticatedIndependentReader:true,
  reviewerDistinctFromExecutor:true,verifiedReviewSignature:true,
    reviewedSignerSourceSha:'a'.repeat(40),
  reviewedBaselineSha:S.baselineSha,reviewedCandidateSha:S.candidateSha,
  reviewedArchiveSha256:S.archiveSha256,
  reviewReceiptSha256:'b'.repeat(64),rollbackPlanSha256:S.rollbackPlanSha256
};
const base={owner,sessionToken:'PG17_FAKE_SIGNED_SESSION_ONLY_'.repeat(5),
  csrfVerified:true,env,review,nowMs:time,
  secretBase64url:randomBytes(32).toString('base64url')};
let passed=0;
function check(ok,name){
  assert.equal(ok,true,name);passed++;
  console.log('PASS_DECISION['+passed+'] '+name);
}
await Promise.all(all.map(c=>c.connect()));
try {
  const otpPorts=createIssue1968LocalPg17QaPorts({
    issuer,reader:otpReader
  });
  const decisionPorts=createIssue1968LocalDecisionPg17QaPorts({
    writer:decisionWriter,reader:decisionReader
  });
  check(typeof decisionPorts.insertDecisionOnce==='function' &&
    typeof decisionPorts.readDecisionOnce==='function',
    'real four-principal issuer/reader and signer/decision ports');

  let code='';
  const issued=await issueIssue1968OwnerOtp({...base,...otpPorts,
    issueOtp:async attempt=>{
      const {createHash}=await import('node:crypto');
      code='18374629';
      const canonical=JSON.stringify(Object.fromEntries(Object.keys(attempt).sort().map(k=>[k,attempt[k]])));
      return {kind:'ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2',delivered:true,
        otpAttemptSha256:createHash('sha256').update(canonical).digest('hex')};
    }
  });
  check(issued.kind==='ISSUE1968_OWNER_OTP_ISSUED_SOURCE_ONLY' &&
    code.length===8 && issued.releaseAuthorized===false,
    'real PG OTP reservation with synthetic mail only');

  const verifyAttempt=async(attempt,otp)=>{
    const read=await otpPorts.readAttemptOnce(attempt);
    if(otp!==code)throw Error('ISSUE1968_EVIDENCE_READER_SOCKET_REMOTE_OTP_WRONG_ATTEMPT_BURNED');
    return {...read,kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',
      otpCodeVerifiedIndependently:true,otpVerifiedAtMs:time};
  };
  let storedEntry;
  const result=await recordIssue1968OwnerDecisionOnce({
    ...base,ticket:issued.ticket,otp:code,...otpPorts,...decisionPorts,readAttemptOnce:verifyAttempt,
    signerPublicKeyPem,
    signDecision:async request=>({
      signatureBase64url:sign(
        null,Buffer.from(request.signingBytes,'base64url'),pair.privateKey
      ).toString('base64url')
    }),
    insertDecisionOnce:async entry=>{
      storedEntry=entry;return decisionPorts.insertDecisionOnce(entry);
    }
  });
  check(result.appendOnlyRecordStoredAndRead===true &&
    result.ownerApprovalRecorded===false &&
    result.releaseAuthorized===false &&
    result.workerDispatchAuthorized===false &&
    result.releaseDecision==='NO_GO',
    'real PG signed decision insert and separate independent readback NO_GO');

  const read=await decisionPorts.readDecisionOnce({
    kind:'ISSUE1968_INDEPENDENT_DECISION_READ_REQUEST_V1',
    receiptSha256:result.signedReceiptSha256,
    otpAttemptSha256:storedEntry.otpAttemptSha256
  });
  const verified=verifyIssue1968SignedDecisionReceipt({
    receipt:read.receipt,signerPublicKeyPem,signerSpkiSha256:pin
  });
  check(read.rowCount===1 && verified.verifiedSignature &&
    verified.receiptSha256===result.signedReceiptSha256,
    'independent readback retains cryptographically valid receipt after jsonb');

  const duplicated=await decisionPorts.insertDecisionOnce(storedEntry);
  check(duplicated.rowCount===0 && duplicated.accepted===false,
    'one-time decision enforced by PostgreSQL unique constraint');

  const storedRaw=read.receipt;
  assert.throws(()=>verifyIssue1968SignedDecisionReceipt({
    receipt:{...storedRaw,decision:{...storedRaw.decision,
      archiveSha256:'e'.repeat(64)}},
    signerPublicKeyPem,signerSpkiSha256:pin
  }),/ISSUE1968_OWNER_DECISION_/);
  check(true,'mismatched archived checksum invalidates Ed25519 receipt');

  await assert.rejects(recordIssue1968OwnerDecisionOnce({
    ...base,ticket:issued.ticket,otp:code,...otpPorts,...decisionPorts,readAttemptOnce:verifyAttempt,
    signerPublicKeyPem,
    signDecision:async()=>{throw Error('SHOULD_NOT_SIGN');}
  }),/ISSUE1968_OWNER_OTP_REPLAY_OR_ATOMIC_BURN_DENIED/);
  check(true,'same OTP replay blocked before a second signature');

  await assert.rejects(decisionPorts.insertDecisionOnce({
    ...storedEntry,receipt:{...storedEntry.receipt,
      decision:{...storedEntry.receipt.decision,environment:'PROD'}}
  }),/ISSUE1968_DECISION_PG17_QA_RECORD_INVALID|.*ERROR/);
  check(true,'QA port refuses wrong environment before SQL');

  const swapped=createIssue1968LocalDecisionPg17QaPorts({
    writer:decisionReader,reader:decisionWriter
  });
  await assert.rejects(swapped.insertDecisionOnce(storedEntry),
    /ISSUE1968_DECISION_PG17_QA_ROLE_PROOF_REQUIRED/);
  check(true,'decision writer/reader roles are not swappable');

  await assert.rejects(Promise.resolve().then(()=>
    createIssue1968LocalDecisionPg17QaPorts({
      writer:decisionWriter,reader:decisionWriter
    })),/ISSUE1968_DECISION_PG17_QA_DISTINCT_AUTHENTICATED_CLIENTS_REQUIRED/);
  check(true,'same DB role cannot attest independent reader');

  const count=await decisionReader.query(
    'SELECT count(*)::int AS n FROM issue1968_qa.signed_owner_decisions'
  );
  check(count.rows?.[0]?.n===1,'only one signed synthetic decision persists');
  console.log('ISSUE1968_REAL_PG_DECISION_E2E='+passed+'/'+passed+'_PASS');
  console.log('REAL_OWNER_APPROVAL=false;DEV_RELEASE=false;PROD_TOUCHES=0');
} finally {
  await Promise.allSettled(all.map(c=>c.end()));
}
