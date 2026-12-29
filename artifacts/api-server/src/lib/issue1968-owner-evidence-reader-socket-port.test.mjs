import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createIssue1968OwnerEvidenceReaderSocketPort as create} from './issue1968-owner-evidence-reader-socket-port.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>{
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
  if(x!==null&&typeof x==='object')
    return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  return JSON.stringify(x);
};
const sourceSha='f'.repeat(40);
const receiptSha='a'.repeat(64);
const attempt={
  kind:'ISSUE1968_ONE_SHOT_ATTEMPT_V1',
  ticketId:'1'.repeat(32),
  nonceSha256:'2'.repeat(64),
  ownerGoogleUid:'11111111-1111-4111-8111-111111111111',
  ownerAuthSessionId:'44444444-4444-4444-8444-444444444444',
  ownerInternalUserId:7,
  ownerEmailSha256:'3'.repeat(64),
  ownerSessionSha256:'4'.repeat(64),
  reviewReceiptSha256:receiptSha,
  rollbackPlanSha256:'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2',
  baselineSha:'bd179706aa2ee578f01d630145249db7e4c28549',
  candidateSha:'823a17fcaa0edd047991dc327bfd39713ca8a649',
  archiveSha256:'9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5'
};
const attemptSha=sha(Buffer.from(canonical(attempt)));
function frame(value){
  const body=Buffer.from(canonical(value));
  const h=Buffer.alloc(4);h.writeUInt32BE(body.length);
  return Buffer.concat([h,body]);
}
function socketPath(){
  if(process.platform==='win32')return '\\\\.\\pipe\\issue1968-evidence-reader-'+process.pid+'-'+Date.now();
  return path.join(os.tmpdir(),'issue1968-evidence-reader-'+process.pid+'-'+Date.now()+'.sock');
}
async function withServer(handler,run){
  const p=socketPath();
  const server=net.createServer(socket=>{
    let buf=Buffer.alloc(0);
    socket.on('data',chunk=>{
      buf=Buffer.concat([buf,chunk]);
      if(buf.length<4)return;
      const n=buf.readUInt32BE(0);
      if(buf.length<4+n)return;
      const req=JSON.parse(buf.subarray(4,4+n).toString('utf8'));
      Promise.resolve(handler(req)).then(response=>socket.end(frame(response))).catch(()=>socket.destroy());
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(p,resolve);});
  try{return await run(p);}finally{await new Promise(resolve=>server.close(resolve));}
}
function port(p,extra={}){
  return create({socketPath:p,enabled:true,expectedSignerSourceSha:sourceSha,...extra});
}

test('evidence reader client is default-off',()=>{
  assert.throws(()=>create({socketPath:socketPath(),expectedSignerSourceSha:sourceSha}),
    /ISSUE1968_EVIDENCE_READER_SOCKET_CLIENT_DEFAULT_OFF/);
});
test('test-mode socket override is limited to the dedicated temporary socket prefix',()=>{
  assert.throws(()=>create({
    socketPath:path.join(os.tmpdir(),'unrelated-socket.sock'),
    enabled:true,expectedSignerSourceSha:sourceSha
  }),/ISSUE1968_EVIDENCE_READER_SOCKET_AF_UNIX_SOCKET_PATH_REQUIRED/);
});
test('client requires exact reviewed source SHA',()=>{
  assert.throws(()=>create({socketPath:socketPath(),enabled:true,expectedSignerSourceSha:'x'}),
    /ISSUE1968_EVIDENCE_READER_SOCKET_EXPECTED_SIGNER_SOURCE_SHA_REQUIRED/);
});
test('review receipt readback becomes trusted OTP review evidence',async()=>{
  await withServer(req=>{
    assert.deepEqual(req,{kind:'ISSUE1968_OWNER_REVIEW_RECEIPT_READ_REQUEST_V1',reviewReceiptSha256:receiptSha});
    return {
      kind:'ISSUE1968_OWNER_REVIEW_RECEIPT_READBACK_V1',
      reviewReceiptSha256:receiptSha,reviewReceiptPersisted:true,
      reviewReceiptSignatureVerified:true,reviewerExecutionIdentityVerified:true,
      reviewRunId:'resp_55555555-5555-4555-8555-555555555555',
      reviewExecutionId:'66666666-6666-4666-8666-666666666666',
      reviewContextId:'77777777-7777-4777-8777-777777777777',
      reviewedSignerSourcePr:360,reviewBundleSha256:'e'.repeat(64),
      reviewExecutionContextSha256:'9'.repeat(64),
      reviewerAgent:'cst-engineering-reviewer',
      executorAgent:'gpt02-dev',reviewerDistinctFromExecutor:true,
      reviewedSignerSourceSha:sourceSha,
      reviewedBaselineSha:'bd179706aa2ee578f01d630145249db7e4c28549',
      reviewedCandidateSha:'823a17fcaa0edd047991dc327bfd39713ca8a649',
      reviewedArchiveSha256:'9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5',
      reviewedRollbackPlanSha256:'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
    };
  },async p=>{
    const result=await port(p).readReviewReceipt(receiptSha);
    assert.equal(result.authenticatedIndependentReader,true);
    assert.equal(result.verifiedReviewSignature,true);
    assert.equal(result.reviewedSignerSourceSha,sourceSha);
    assert.equal(result.reviewReceiptSha256,receiptSha);
    assert.equal(result.reviewRunId,'resp_55555555-5555-4555-8555-555555555555');
    assert.equal(result.reviewExecutionId,'66666666-6666-4666-8666-666666666666');
    assert.equal(result.reviewContextId,'77777777-7777-4777-8777-777777777777');
    assert.equal(result.reviewExecutionContextSha256,'9'.repeat(64));
  });
});
test('OTP attempt readback is hash-bound and one-shot',async()=>{
  await withServer(req=>{
    assert.equal(req.kind,'ISSUE1968_OWNER_OTP_ATTEMPT_READBACK_REQUEST_V2');
    assert.equal(req.attemptSha256,attemptSha);
    assert.deepEqual(req.attempt,attempt);
    assert.equal(req.otp,'18374629');
    return {
      kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',
      matched:true,verifiedDistinctReader:true,otpCodeVerifiedIndependently:true,otpVerifiedAtMs:Date.now(),
      persistedNonceSha256:attempt.nonceSha256,otpAttemptSha256:attemptSha
    };
  },async p=>{
    const result=await port(p).readAttemptOnce(attempt,'18374629');
    assert.equal(result.kind,'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2');
    assert.equal(result.matched,true);
    assert.equal(result.otpAttemptSha256,attemptSha);
  });
});
test('Owner binding is resolved by the independent Supabase reader, not browser input',async()=>{
  const email='owner@invalid.example';
  await withServer(req=>{
    assert.deepEqual(req,{
      kind:'ISSUE1968_OWNER_AUTH_SESSION_BINDING_READ_REQUEST_V1',
      ownerGoogleUid:attempt.ownerGoogleUid,
      ownerAuthSessionId:attempt.ownerAuthSessionId,
      ownerEmailSha256:sha(Buffer.from(email))
    });
    return {
      kind:'ISSUE1968_OWNER_AUTH_SESSION_BINDING_READBACK_V1',
      matched:true,verifiedDistinctReader:true,
      ownerGoogleUid:attempt.ownerGoogleUid,
      ownerAuthSessionId:attempt.ownerAuthSessionId,
      ownerInternalUserId:7,
      ownerEmailSha256:sha(Buffer.from(email))
    };
  },async p=>{
    const result=await port(p).readOwnerBinding({
      googleSubjectId:attempt.ownerGoogleUid,
      authSessionId:attempt.ownerAuthSessionId,
      verifiedOwnerEmail:email
    });
    assert.equal(result.verifiedSupabaseOwner,true);
    assert.equal(result.internalUserId,7);
    assert.equal(result.emailSha256,sha(Buffer.from(email)));
  });
});
test('Owner binding cannot be forged by a mismatched reader response',async()=>{
  await withServer(()=>({
    kind:'ISSUE1968_OWNER_AUTH_SESSION_BINDING_READBACK_V1',
    matched:true,verifiedDistinctReader:true,
    ownerGoogleUid:attempt.ownerGoogleUid,
    ownerAuthSessionId:attempt.ownerAuthSessionId,
    ownerInternalUserId:8,
    ownerEmailSha256:'0'.repeat(64)
  }),async p=>{
    await assert.rejects(port(p).readOwnerBinding({
      googleSubjectId:attempt.ownerGoogleUid,
      authSessionId:attempt.ownerAuthSessionId,
      verifiedOwnerEmail:'owner@invalid.example'
    }),/ISSUE1968_EVIDENCE_READER_SOCKET_OWNER_BINDING_READBACK_INVALID/);
  });
});
test('malformed Owner email is rejected before socket access',async()=>{
  const p=port(socketPath());
  await assert.rejects(p.readOwnerBinding({
    googleSubjectId:attempt.ownerGoogleUid,
    authSessionId:attempt.ownerAuthSessionId,
    verifiedOwnerEmail:'not-an-email'
  }),/ISSUE1968_EVIDENCE_READER_SOCKET_OWNER_BINDING_INPUT_INVALID/);
});
test('wrong receipt source SHA is rejected',async()=>{
  await withServer(()=>({
    kind:'ISSUE1968_OWNER_REVIEW_RECEIPT_READBACK_V1',
    reviewReceiptSha256:receiptSha,reviewReceiptPersisted:true,
    reviewReceiptSignatureVerified:true,reviewerAgent:'cst-engineering-reviewer',
    executorAgent:'gpt02-dev',reviewerDistinctFromExecutor:true,
    reviewedSignerSourceSha:'0'.repeat(40),
    reviewedBaselineSha:'bd179706aa2ee578f01d630145249db7e4c28549',
    reviewedCandidateSha:'823a17fcaa0edd047991dc327bfd39713ca8a649',
    reviewedArchiveSha256:'9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5',
    reviewedRollbackPlanSha256:'c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2'
  }),async p=>{
    await assert.rejects(port(p).readReviewReceipt(receiptSha),
      /ISSUE1968_EVIDENCE_READER_SOCKET_REVIEW_RECEIPT_READBACK_INVALID/);
  });
});
test('remote readback error is propagated without retry',async()=>{
  let calls=0;
  await withServer(()=>{calls++;return {kind:'ISSUE1968_SIGNER_ERROR_V1',code:'REVIEW_RECEIPT_REVOKED'};},
    async p=>{
      await assert.rejects(port(p).readReviewReceipt(receiptSha),
        /ISSUE1968_EVIDENCE_READER_SOCKET_REMOTE_REVIEW_RECEIPT_REVOKED/);
    });
  assert.equal(calls,1);
});
test('malformed OTP attempt is rejected before connecting',async()=>{
  const p=port(socketPath());
  await assert.rejects(p.readAttemptOnce({...attempt,ticketId:'bad'}),
    /ISSUE1968_EVIDENCE_READER_SOCKET_ATTEMPT_TICKET_INVALID/);
});

test('independent OTP issue request does not carry an OTP value or email',async()=>{
  await withServer(req=>{
    assert.deepEqual(req,{kind:'ISSUE1968_OWNER_OTP_ISSUE_REQUEST_V2',attempt,attemptSha256:attemptSha});
    return {kind:'ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2',delivered:true,otpAttemptSha256:attemptSha};
  },async p=>assert.equal((await port(p).issueOtp(attempt)).delivered,true));
});
test('legacy consumed-only evidence is refused',async()=>{
  await withServer(()=>({kind:'ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2',matched:true,
    verifiedDistinctReader:true,persistedNonceSha256:attempt.nonceSha256,otpAttemptSha256:attemptSha}),
    async p=>await assert.rejects(port(p).readAttemptOnce(attempt,'18374629'),
      /OTP_ATTEMPT_READBACK_INVALID/));
});
