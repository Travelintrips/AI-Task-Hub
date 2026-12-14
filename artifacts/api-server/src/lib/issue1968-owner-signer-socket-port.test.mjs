import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {ISSUE1968_OWNER_OTP_SCOPE as S} from './issue1968-owner-otp-contract.mjs';
import {createIssue1968SignerSocketPort,validateIssue1968SignerRequest} from './issue1968-owner-signer-socket-port.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>JSON.stringify(Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])));
const pair=generateKeyPairSync('ed25519');
const pin=sha(pair.publicKey.export({type:'spki',format:'der'}));
const decision={
  kind:'ISSUE1968_OWNER_DEV_DECISION_V1',issue:S.issue,environment:S.environment,
  action:S.action,baselineSha:S.baselineSha,candidateSha:S.candidateSha,
  archiveSha256:S.archiveSha256,decision:'APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY',
  issuedAtMs:Date.now(),otpAttemptSha256:'a'.repeat(64),otpTicketIdSha256:'b'.repeat(64),
  ownerSubjectSha256:'c'.repeat(64),reviewReceiptSha256:'d'.repeat(64),
  rollbackPlanSha256:S.rollbackPlanSha256
};
const signingBytes=Buffer.from('CST_DEV_ISSUE1968_OWNER_DECISION_V1\0'+canonical(decision));
const request={kind:'ISSUE1968_DECISION_ED25519_SIGN_REQUEST_V1',
  signingBytes:signingBytes.toString('base64url'),
  decisionSha256:sha(Buffer.from(canonical(decision))),signerSpkiSha256:pin};
function frame(value){const body=Buffer.from(canonical(value));const h=Buffer.alloc(4);h.writeUInt32BE(body.length);return Buffer.concat([h,body]);}
function makeSocketPath(){
  if(process.platform==='win32')return '\\\\.\\pipe\\issue1968-signer-'+process.pid+'-'+Date.now()+'-'+Math.random().toString(16).slice(2);
  return path.join(os.tmpdir(),'issue1968-signer-'+process.pid+'-'+Date.now()+'.sock');
}
async function withServer(handler,run){
  const p=makeSocketPath();
  const server=net.createServer(socket=>{
    let buf=Buffer.alloc(0);
    socket.on('data',chunk=>{
      buf=Buffer.concat([buf,chunk]);
      if(buf.length<4)return;
      const n=buf.readUInt32BE(0);
      if(buf.length<4+n)return;
      const raw=buf.subarray(4,4+n).toString('utf8');
      const req=JSON.parse(raw);
      // Match the Python signer's exact sorted-key wire contract.
      if(raw!==canonical(req)){socket.destroy();return;}
      Promise.resolve(handler(req)).then(response=>socket.end(frame(response))).catch(()=>socket.destroy());
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(p,resolve);});
  try{return await run(p);}finally{await new Promise(resolve=>server.close(resolve));}
}

test('signer socket client is default-off unless explicitly injected',()=>{
  assert.throws(()=>createIssue1968SignerSocketPort({socketPath:makeSocketPath()}),
    /ISSUE1968_SIGNER_SOCKET_CLIENT_DEFAULT_OFF/);
});
test('test-mode socket override is limited to the dedicated temporary socket prefix',()=>{
  assert.throws(()=>createIssue1968SignerSocketPort({
    socketPath:path.join(os.tmpdir(),'unrelated-socket.sock'),
    enabled:true,signerSpkiSha256:pin
  }),/ISSUE1968_SIGNER_SOCKET_AF_UNIX_SOCKET_PATH_REQUIRED/);
});
test('client requires an independently pinned signer fingerprint',()=>{
  assert.throws(()=>createIssue1968SignerSocketPort({socketPath:makeSocketPath(),enabled:true}),
    /ISSUE1968_SIGNER_SOCKET_PINNED_SIGNER_FINGERPRINT_REQUIRED/);
});
test('request is bound to the pinned SPKI and exact DEV decision',()=>{
  const parsed=validateIssue1968SignerRequest(request,pin);
  assert.equal(parsed.decisionSha256,request.decisionSha256);
  assert.equal(parsed.otpAttemptSha256,decision.otpAttemptSha256);
  assert.equal(parsed.signerSpkiSha256,pin);
  assert.throws(()=>validateIssue1968SignerRequest(request,'0'.repeat(64)),
    /ISSUE1968_SIGNER_SOCKET_SIGNER_PIN_MISMATCH/);
});
test('PROD and altered decision digests are rejected locally',()=>{
  const changed={...decision,environment:'PROD'};
  const raw=Buffer.from('CST_DEV_ISSUE1968_OWNER_DECISION_V1\0'+canonical(changed));
  assert.throws(()=>validateIssue1968SignerRequest({...request,signingBytes:raw.toString('base64url'),
    decisionSha256:sha(Buffer.from(canonical(changed)))},pin),/ISSUE1968_SIGNER_SOCKET_DECISION_SCOPE_MISMATCH/);
  assert.throws(()=>validateIssue1968SignerRequest({...request,decisionSha256:'0'.repeat(64)},pin),
    /ISSUE1968_SIGNER_SOCKET_DECISION_DIGEST_MISMATCH/);
});
test('client sends one framed request and accepts only a response bound to all digests',async()=>{
  await withServer(req=>{
    assert.deepEqual(req,request);
    const signature=sign(null,Buffer.from(req.signingBytes,'base64url'),pair.privateKey).toString('base64url');
    return {kind:'ISSUE1968_SIGNER_SIGNATURE_RESPONSE_V1',signatureBase64url:signature,
      signerSpkiSha256:pin,decisionSha256:req.decisionSha256,otpAttemptSha256:decision.otpAttemptSha256};
  },async p=>{
    const port=createIssue1968SignerSocketPort({socketPath:p,enabled:true,signerSpkiSha256:pin});
    const result=await port(request);
    assert.equal(result.signatureBase64url.length,86);
  });
});
test('remote fail-closed evidence error is propagated without retry',async()=>{
  let calls=0;
  await withServer(req=>{calls++;return {kind:'ISSUE1968_SIGNER_ERROR_V1',code:'SIGNED_REVIEW_RECEIPT_READBACK_REQUIRED'};},
    async p=>{
      const port=createIssue1968SignerSocketPort({socketPath:p,enabled:true,signerSpkiSha256:pin});
      await assert.rejects(port(request),/ISSUE1968_SIGNER_SOCKET_REMOTE_SIGNED_REVIEW_RECEIPT_READBACK_REQUIRED/);
    });
  assert.equal(calls,1);
});
test('mismatched signer response is rejected',async()=>{
  await withServer(req=>({kind:'ISSUE1968_SIGNER_SIGNATURE_RESPONSE_V1',
    signatureBase64url:'A'.repeat(86),signerSpkiSha256:pin,
    decisionSha256:'0'.repeat(64),otpAttemptSha256:decision.otpAttemptSha256}),
    async p=>{
      const port=createIssue1968SignerSocketPort({socketPath:p,enabled:true,signerSpkiSha256:pin});
      await assert.rejects(port(request),/ISSUE1968_SIGNER_SOCKET_RESPONSE_BINDING_INVALID/);
    });
});
test('invalid request is rejected before connecting to the socket',async()=>{
  const port=createIssue1968SignerSocketPort({socketPath:makeSocketPath(),enabled:true,signerSpkiSha256:pin});
  await assert.rejects(port({...request,kind:'WRONG'}),/ISSUE1968_SIGNER_SOCKET_REQUEST_SHAPE/);
});