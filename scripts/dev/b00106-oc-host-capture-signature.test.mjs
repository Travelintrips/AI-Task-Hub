import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {captureHostChild} from './b00106-oc-host-process-capture.mjs';
import {hostCaptureSigningBytes,verifyHostCaptureSignature} from './b00106-oc-host-capture-signature.mjs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const cwd=dirname(fileURLToPath(import.meta.url));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const publicKeyPem=publicKey.export({format:'pem',type:'spki'});
const spkiSha256=createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex');
const input=async()=> {
 const {report}=await captureHostChild({executable:process.execPath,args:['-e',"process.stdout.write('SAFE')"],cwd,timeoutMs:3000});
 return report;
};
const signed=report=>sign(null,hostCaptureSigningBytes(report),privateKey).toString('base64url');
const verify=(report,signatureBase64url=signed(report),other={})=>
 verifyHostCaptureSignature({report,signatureBase64url,trustedPublicKeyPem:publicKeyPem,trustedSpkiSha256:spkiSha256,...other});
test('ephemeral locally signed host child proof verifies but stays NO_GO',async()=>{
 const report=await input();
 const result=verify(report);
 assert.equal(result.signatureCryptographicallyVerified,true);
 for(const field of ['hostIdentityIndependentlyAuthenticated','pinSourceIndependentlyAuthenticatedByThisVerifier','reviewerReadContentVerifiedByThisVerifier','trustedProductionReceiptMinted','grantsClaim','grantsLease','grantsWorker','grantsAck'])
  assert.equal(result[field],false,field);
 assert.equal(result.releaseDecision,'NO_GO');
});
test('tampering output digest, PID, nonce, or executable rejects signature',async()=>{
 const report=await input(),sig=signed(report);
 for(const altered of [
  {...report,stdoutSha256:'a'.repeat(64)},
  {...report,pid:report.pid+1},
  {...report,nonce:'12345678-1234-4234-8234-123456789abc'},
  {...report,executableSha256:'f'.repeat(64)}])
 assert.throws(()=>verify(altered,sig),/SIGNATURE_INVALID/);
});
test('different public key, fake pin, missing pin, missing signature denied',async()=>{
 const report=await input(),sig=signed(report);
 const other=generateKeyPairSync('ed25519').publicKey;
 assert.throws(()=>verify(report,sig,{trustedSpkiSha256:'f'.repeat(64)}),/TRUST_PIN_MISMATCH/);
 assert.throws(()=>verify(report,sig,{trustedPublicKeyPem:other.export({format:'pem',type:'spki'}),trustedSpkiSha256:createHash('sha256').update(other.export({format:'der',type:'spki'})).digest('hex')}),/SIGNATURE_INVALID/);
 assert.throws(()=>verify(report,sig,{trustedPublicKeyPem:undefined}),/INDEPENDENT_TRUST_PIN_REQUIRED/);
 assert.throws(()=>verify(report,''),/SIGNATURE_MISSING/);
});
test('false or elevated release flags never yield valid signed input',async()=>{
 const report=await input();
 for(const altered of [
 {...report,grantsAck:true},{...report,releaseDecision:'GO'},
 {...report,hostIdentityCryptographicallyAuthenticated:true},
 {...report,exitCode:1},{...report,timedOut:true},
 {...report,reviewerIndependentProven:true}])
 assert.throws(()=>hostCaptureSigningBytes(altered),/INVALID_HOST_CAPTURE/);
});
test('signature cannot be reused across two host captures',async()=>{
 const a=await input(),b=await input();
 assert.notEqual(a.nonce,b.nonce);
 assert.throws(()=>verify(b,signed(a)),/SIGNATURE_INVALID/);
});
