import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHash, generateKeyPairSync, randomBytes, sign
} from 'node:crypto';
import {
  issueIssue1968OwnerOtp, ISSUE1968_OWNER_OTP_SCOPE as S
} from './issue1968-owner-otp-contract.mjs';
import {
  recordIssue1968OwnerDecisionOnce as record,
  verifyIssue1968SignedDecisionReceipt as verify
} from './issue1968-owner-signed-decision.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>JSON.stringify(Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])));
const time=Date.parse('2026-12-07T12:30:00.000Z');
const uid='11111111-1111-4111-8111-111111111111';
const SESSION='SYNTHETIC_NOT_REAL_GOOGLE_SESSION_'.repeat(5);
function serverEnv(pin) {
  return {
    APP_ENV:'development',NODE_ENV:'development',
    CST_DEV_ISSUE1968_OWNER_OTP_ENABLED:'true',
    CST_DEV_ISSUE1968_OWNER_DECISION_STAGE_ENABLED:'true',
    CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS:uid,
    CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA:'a'.repeat(40),
    CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256:pin
  };
}
function review() {
  return {
    authenticatedIndependentReader:true,
    reviewerDistinctFromExecutor:true,reviewedSignerSourceSha:'a'.repeat(40),
    verifiedReviewSignature:true,
    reviewedBaselineSha:S.baselineSha,
    reviewedCandidateSha:S.candidateSha,
    reviewedArchiveSha256:S.archiveSha256,
    reviewReceiptSha256:'b'.repeat(64),
    rollbackPlanSha256:S.rollbackPlanSha256
  };
}
async function fixture(){
  const keys=generateKeyPairSync('ed25519');
  const publicPem=keys.publicKey.export({type:'spki',format:'pem'});
  const pin=hash(keys.publicKey.export({type:'spki',format:'der'}));
  const env=serverEnv(pin);
  const owner={
    role:'super_admin',authSource:'supabase_google_identity',
    providerVerifiedByServer:true,emailVerifiedByServer:true,
    authSupabaseId:uid,authSessionId:'44444444-4444-4444-8444-444444444444',
    internalUserId:7,authVerifiedAt:time-1500,
    email:'owner@invalid.example'
  };
  const secretBase64url=randomBytes(32).toString('base64url');
  const base={owner,sessionToken:SESSION,csrfVerified:true,env,review:review(),
    nowMs:time,secretBase64url};
  let code, attemptUsed=false, attempted=0, signed=0, written=0, read=0;
  let stored=null;
  const issued=await issueIssue1968OwnerOtp({
    ...base,reserveIssueOnce:async () => ({
      accepted:true,rowCount:1,persistedInScopedDevDatabase:true
    }),
    issueOtp:async attempt => {
      code='18374629';
      assert.equal(attempt.ownerEmailSha256,hash('owner@invalid.example'));
      return {kind:'ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2',delivered:true,
        otpAttemptSha256:hash(canonical(attempt))};
    }
  });
  const args={
    ...base,ticket:issued.ticket,otp:code,signerPublicKeyPem:publicPem,
    reserveAttemptOnce:async () => {
      attempted++;
      if(attemptUsed) return {accepted:false,rowCount:0,persistedInScopedDevDatabase:true};
      attemptUsed=true;
      return {accepted:true,rowCount:1,persistedInScopedDevDatabase:true};
    },
    readAttemptOnce:async (attempt,otp) => {
      if(otp!==code)throw Error('ISSUE1968_EVIDENCE_READER_SOCKET_REMOTE_OTP_WRONG_ATTEMPT_BURNED');
      return {kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',
        matched:true,verifiedDistinctReader:true,otpCodeVerifiedIndependently:true,
        otpVerifiedAtMs:time,persistedNonceSha256:attempt.nonceSha256,
        otpAttemptSha256:hash(canonical(attempt))};
    },
    signDecision:async request => {
      signed++;
      assert.equal(request.kind,'ISSUE1968_DECISION_ED25519_SIGN_REQUEST_V1');
      assert.equal(request.signerSpkiSha256,pin);
      const bytes=Buffer.from(request.signingBytes,'base64url');
      assert.match(bytes.toString('utf8'),/^CST_DEV_ISSUE1968_OWNER_DECISION_V1\0/);
      return {
        signatureBase64url:sign(null,bytes,keys.privateKey).toString('base64url')
      };
    },
    insertDecisionOnce:async entry => {
      written++;
      assert.equal(entry.kind,'ISSUE1968_APPEND_ONLY_DEV_DECISION_V1');
      assert.equal(entry.otpAttemptSha256,entry.receipt.decision.otpAttemptSha256);
      if(stored) return {accepted:false,rowCount:0,persistedInScopedDevDatabase:true};
      stored=structuredClone(entry.receipt);
      return {accepted:true,rowCount:1,persistedInScopedDevDatabase:true};
    },
    readDecisionOnce:async request => {
      read++;
      assert.equal(request.kind,'ISSUE1968_INDEPENDENT_DECISION_READ_REQUEST_V1');
      return {kind:'ISSUE1968_INDEPENDENT_SIGNED_DECISION_READBACK_V1',
        rowCount:stored?1:0,verifiedDistinctReader:true,
        persistedInScopedDevDatabase:true,
        receiptSha256:request.receiptSha256,
        receipt:stored};
    }
  };
  return {
    args, keys, pin, publicPem, code, receipt:()=>stored,
    counts:()=>({attempted,signed,written,read})
  };
}
test('signed one-shot decision source candidate is digest-bound and still NO_GO', async()=>{
  const f=await fixture();
  const result=await record(f.args);
  assert.equal(result.kind,'ISSUE1968_SIGNED_DEV_DECISION_LOCAL_SOURCE_ONLY');
  assert.equal(result.appendOnlyRecordStoredAndRead,true);
  assert.match(result.signedReceiptSha256,/^[a-f0-9]{64}$/);
  assert.equal(result.ownerApprovalRecorded,false);
  assert.equal(result.releaseAuthorized,false);
  assert.equal(result.workerDispatchAuthorized,false);
  assert.equal(result.releaseDecision,'NO_GO');
  assert.deepEqual(f.counts(),{attempted:1,signed:1,written:1,read:1});
  const receipt=f.receipt();
  assert.equal(receipt.decision.environment,'CST-DEV');
  assert.equal(receipt.decision.candidateSha,S.candidateSha);
  assert.equal(receipt.decision.archiveSha256,S.archiveSha256);
  assert.equal(receipt.decision.reviewReceiptSha256,'b'.repeat(64));
  assert.equal(receipt.decision.rollbackPlanSha256,S.rollbackPlanSha256);
  const verified=verify({
    receipt,signerPublicKeyPem:f.publicPem,signerSpkiSha256:f.pin
  });
  assert.equal(verified.receiptSha256,result.signedReceiptSha256);
  assert.equal(verified.releaseAuthorized,false);
});
test('wrong OTP is consumed before signer or decision writer',async()=>{
  const f=await fixture();
  await assert.rejects(record({...f.args,otp:'0000abcd'}),
    /ISSUE1968_OWNER_OTP_OTP_WRONG_ATTEMPT_BURNED/);
  assert.deepEqual(f.counts(),{attempted:1,signed:0,written:0,read:0});
  await assert.rejects(record(f.args),
    /ISSUE1968_OWNER_OTP_REPLAY_OR_ATOMIC_BURN_DENIED/);
  assert.deepEqual(f.counts(),{attempted:2,signed:0,written:0,read:0});
});
test('a correct ticket cannot sign a second decision',async()=>{
  const f=await fixture();
  await record(f.args);
  await assert.rejects(record(f.args),
    /ISSUE1968_OWNER_OTP_REPLAY_OR_ATOMIC_BURN_DENIED/);
  assert.deepEqual(f.counts(),{attempted:2,signed:1,written:1,read:1});
});
test('missing decision enable gate refuses before consuming OTP',async()=>{
  const f=await fixture();
  const env={...f.args.env};
  delete env.CST_DEV_ISSUE1968_OWNER_DECISION_STAGE_ENABLED;
  await assert.rejects(record({...f.args,env}),
    /ISSUE1968_OWNER_DECISION_DEFAULT_OFF/);
  assert.deepEqual(f.counts(),{attempted:0,signed:0,written:0,read:0});
});
test('PROD or Node production refuses before consuming OTP',async()=>{
  for (const key of ['NODE_ENV','APP_ENV']) {
    const f=await fixture();
    const env={...f.args.env,[key]:'production'};
    await assert.rejects(record({...f.args,env}),
      /ISSUE1968_OWNER_DECISION_DEFAULT_OFF/);
    assert.deepEqual(f.counts(),{attempted:0,signed:0,written:0,read:0});
  }
});
test('different or absent signer pin rejects before consuming OTP',async()=>{
  for (const pin of [undefined,'0'.repeat(64)]) {
    const f=await fixture();
    const env={...f.args.env,CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256:pin};
    await assert.rejects(record({...f.args,env}),
      /ISSUE1968_OWNER_DECISION_(PINNED_PUBLIC_KEY_REQUIRED|SIGNER_PIN_MISMATCH)/);
    assert.deepEqual(f.counts(),{attempted:0,signed:0,written:0,read:0});
  }
});
test('missing independent signature, writer or reader ports rejects early',async()=>{
  for (const key of ['signDecision','insertDecisionOnce','readDecisionOnce']) {
    const f=await fixture();
    await assert.rejects(record({...f.args,[key]:undefined}),
      /ISSUE1968_OWNER_DECISION_SEPARATE_SIGNER_WRITER_AND_READER_REQUIRED/);
    assert.deepEqual(f.counts(),{attempted:0,signed:0,written:0,read:0});
  }
});
test('malicious signer signature fails before DB insert',async()=>{
  const f=await fixture();
  const fake=()=>({signatureBase64url:randomBytes(64).toString('base64url')});
  await assert.rejects(record({...f.args,signDecision:fake}),
    /ISSUE1968_OWNER_DECISION_SIGNATURE_NOT_VERIFIED/);
  assert.deepEqual(f.counts(),{attempted:1,signed:0,written:0,read:0});
});
test('invalid signed decision scope and rollback digests cannot verify',async()=>{
  const f=await fixture();
  await record(f.args);
  const clean=f.receipt();
  const variants=[
    {...clean,decision:{...clean.decision,environment:'PROD'}},
    {...clean,decision:{...clean.decision,archiveSha256:'e'.repeat(64)}},
    {...clean,decision:{...clean.decision,rollbackPlanSha256:'f'.repeat(64)}},
    {...clean,decision:{...clean.decision,decision:'APPROVED_DESIGN_ONLY'}},
    {...clean,signerSpkiSha256:'0'.repeat(64)},
    {...clean,signatureBase64url:'A'.repeat(86)},
    {...clean,extra:'extra'}
  ];
  for(const receipt of variants)
    assert.throws(()=>verify({
      receipt,signerPublicKeyPem:f.publicPem,signerSpkiSha256:f.pin
    }),/ISSUE1968_OWNER_DECISION_/);
});
test('wrong independent DB reader must not attest a signed consent',async()=>{
  const f=await fixture();
  const fakeRead=async ()=>({
    kind:'ISSUE1968_INDEPENDENT_SIGNED_DECISION_READBACK_V1',
    rowCount:1,verifiedDistinctReader:false,
    persistedInScopedDevDatabase:true,
    receiptSha256:'0'.repeat(64),receipt:null
  });
  await assert.rejects(record({...f.args,readDecisionOnce:fakeRead}),
    /ISSUE1968_OWNER_DECISION_INDEPENDENT_SIGNED_READBACK_REQUIRED/);
  assert.deepEqual(f.counts(),{attempted:1,signed:1,written:1,read:0});
});
test('reader cannot substitute valid signature from wrong source or receipt',async()=>{
  const f=await fixture();
  let signedReceipt;
  const fakeRead=async request => ({
    kind:'ISSUE1968_INDEPENDENT_SIGNED_DECISION_READBACK_V1',
    rowCount:1,verifiedDistinctReader:true,
    persistedInScopedDevDatabase:true,
    receiptSha256:request.receiptSha256,
    receipt:{...signedReceipt,decision:{...signedReceipt.decision,
      reviewReceiptSha256:'f'.repeat(64)}}
  });
  const insert=async entry => {
    signedReceipt=entry.receipt;
    return {accepted:true,rowCount:1,persistedInScopedDevDatabase:true};
  };
  await assert.rejects(record({...f.args,insertDecisionOnce:insert,
    readDecisionOnce:fakeRead}),
    /ISSUE1968_OWNER_DECISION_INDEPENDENT_SIGNED_READBACK_REQUIRED/);
});
test('DB duplicate or failed insert cannot produce decision receipt',async()=>{
  const f=await fixture();
  await assert.rejects(record({...f.args,insertDecisionOnce:async()=>({
    accepted:false,rowCount:0,persistedInScopedDevDatabase:true
  })}),/ISSUE1968_OWNER_DECISION_ATOMIC_APPEND_ONLY_INSERT_REQUIRED/);
  assert.deepEqual(f.counts(),{attempted:1,signed:1,written:0,read:0});
});
test('old B001-06/Issue1947 tickets cannot reach a signer',async()=>{
  for(const ticket of ['b00106-ticket.fake','issue1947-otp.fake']) {
    const f=await fixture();
    await assert.rejects(record({...f.args,ticket}),
      /ISSUE1968_OWNER_OTP_TICKET_FORMAT/);
    assert.deepEqual(f.counts(),{attempted:0,signed:0,written:0,read:0});
  }
});
test('session swap denies before any decision signing',async()=>{
  const f=await fixture();
  await assert.rejects(record({...f.args,sessionToken:SESSION+'ATTACK'}),
    /ISSUE1968_OWNER_OTP_OWNER_SESSION_OR_REVIEW_CHANGED/);
  assert.deepEqual(f.counts(),{attempted:0,signed:0,written:0,read:0});
});
test('two concurrent requests consume once and one signed decision only',async()=>{
  const f=await fixture();
  const results=await Promise.allSettled([record(f.args),record(f.args)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.filter(x=>x.status==='rejected').length,1);
  assert.deepEqual(f.counts(),{attempted:2,signed:1,written:1,read:1});
});
