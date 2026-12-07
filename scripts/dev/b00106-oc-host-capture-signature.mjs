// B001-06: Verify a host child-capture signature against an independently
// pinned Ed25519 public key. No signer, key provision, receipt minting, or release.
import {createHash,createPublicKey,timingSafeEqual,verify as edVerify} from 'node:crypto';
const fail=x=>{throw Error('B00106_CAPTURE_SIGNATURE_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const H64=/^[a-f0-9]{64}$/;
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...fields].sort().join('|');
const FIELDS=['kind','nonce','pid','executableSha256','argvSha256','stdoutSha256',
 'stderrSha256','exitCode','exitSignal','spawnError','timedOut','overflow','success',
 'hostInvocationObserved','hostIdentityCryptographicallyAuthenticated',
 'terminalReceiptValidated','reviewerIndependentProven','sourceReadValidated',
 'receiptMinted','grantsClaim','grantsLease','grantsWorker','grantsAck','releaseDecision'];
const DOMAIN='CST_DEV_B00106_LOCAL_HOST_CAPTURE_SIGNATURE_V1\n';
export function hostCaptureSigningBytes(report){
 if(!exact(report,FIELDS)||report.kind!=='B00106_LOCAL_CHILD_HOST_CAPTURE_V1'||
  typeof report.nonce!=='string'||!/^[-a-f0-9]{36}$/.test(report.nonce)||
  !Number.isSafeInteger(report.pid)||report.pid<=0||
  !['executableSha256','argvSha256','stdoutSha256','stderrSha256'].every(k=>H64.test(report[k]))||
  report.exitCode!==0||report.exitSignal!==null||report.spawnError!==null||
  report.timedOut!==false||report.overflow!==false||
  report.success!==true||report.hostInvocationObserved!==true||
  ['hostIdentityCryptographicallyAuthenticated','terminalReceiptValidated',
   'reviewerIndependentProven','sourceReadValidated','receiptMinted','grantsClaim',
   'grantsLease','grantsWorker','grantsAck'].some(k=>report[k]!==false)||
  report.releaseDecision!=='NO_GO')fail('INVALID_HOST_CAPTURE');
 return Buffer.from(DOMAIN+JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,report[k]])))+'\n');
}
export function verifyHostCaptureSignature({report,signatureBase64url,trustedPublicKeyPem,
 trustedSpkiSha256}={}){
 const bytes=hostCaptureSigningBytes(report);
 if(typeof trustedPublicKeyPem!=='string'||!H64.test(trustedSpkiSha256))
  fail('INDEPENDENT_TRUST_PIN_REQUIRED');
 let key;
 try{key=createPublicKey(trustedPublicKeyPem)}catch{fail('INVALID_PUBLIC_KEY')}
 if(key.asymmetricKeyType!=='ed25519')fail('ED25519_REQUIRED');
 const digest=Buffer.from(sha(key.export({format:'der',type:'spki'})),'hex');
 if(!timingSafeEqual(digest,Buffer.from(trustedSpkiSha256,'hex')))fail('TRUST_PIN_MISMATCH');
 if(typeof signatureBase64url!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signatureBase64url))
  fail('SIGNATURE_MISSING');
 const signature=Buffer.from(signatureBase64url,'base64url');
 if(signature.length!==64||signature.toString('base64url')!==signatureBase64url||
  !edVerify(null,bytes,key,signature))fail('SIGNATURE_INVALID');
 return Object.freeze({
  kind:'B00106_CAPTURE_SIGNATURE_LOCAL_VERIFICATION',
  signedCaptureSha256:sha(bytes),publicKeySpkiSha256:trustedSpkiSha256,
  signatureCryptographicallyVerified:true,
  hostIdentityIndependentlyAuthenticated:false,
  pinSourceIndependentlyAuthenticatedByThisVerifier:false,
  reviewerReadContentVerifiedByThisVerifier:false,
  trustedProductionReceiptMinted:false,
  grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
