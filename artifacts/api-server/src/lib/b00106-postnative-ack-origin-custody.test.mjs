import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,chmodSync,writeFileSync,readFileSync,rmSync,
 symlinkSync,linkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,sign,createHash,createPublicKey,verify} from 'node:crypto';
import {makeSignedAckFixture} from './b00106-postnative-signed-ack-fixture.mjs';
import {inspectB00106PostnativeSignedAck} from './b00106-postnative-signed-receiver.mjs';
import {evidenceHash,canonicalJson,projectB006Native,B006_BATCH,B006_JOB}
 from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {verifyB00106IndependentOriginCustody as verifyOrigin,
 b00106SignedOriginBytes} from './b00106-postnative-ack-origin-custody.mjs';

process.env.NODE_ENV='test';process.env.APP_ENV='development';
const sha=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>Buffer.from(canonicalJson(x)+'\n','utf8');
const SID='S-1-5-21-123456789-987654321-111222333-1001';
function make(t,{p256=false}={}){
 const f=makeSignedAckFixture(),root=mkdtempSync(join(tmpdir(),'b00106-ack-origin-custody-'));
 chmodSync(root,0o700);t.after(()=>rmSync(root,{recursive:true,force:true}));
 const pair=p256?generateKeyPairSync('ec',{namedCurve:'prime256v1'}):
  generateKeyPairSync('ed25519');
 const pub=pair.publicKey.export({format:'pem',type:'spki'});
 const digest=sha(pair.publicKey.export({format:'der',type:'spki'}));
 const proof=inspectB00106PostnativeSignedAck({
  preflight:f.preflight,eventRows:f.eventRows,observed:f.observed,
  receiver:f.receiver,observerAttestation:f.observerAttestation,
  receiverAttestation:f.receiverAttestation,trustedPins:f.trustedPins,now:f.now
 });
 const independent={
  kind:'B00106_POSTNATIVE_DEDICATED_ACK_DB_READBACK',
  roleVerifiedByPostgreSQL:false,
  releaseDecision:'NO_GO',resultReceiptId:proof.resultReceiptId,
  dbHistorySha256:proof.dbHistorySha256,
  preflight:f.preflight,preflightSha256:evidenceHash(f.preflight)
 };
 const manifest={
  kind:'B00106_POSTNATIVE_INDEPENDENT_ORIGIN_TRUST_MANIFEST',
  version:p256?2:1,environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',
  bridgeJobId:B006_RECLAIM_BRIDGE,collectorSid:SID,spkiSha256:digest,
  ...(p256?{signatureAlgorithm:'ECDSA_P256_SHA256_P1363'}:{})
 };
 const claims={
  kind:p256?'B00106_POSTNATIVE_INDEPENDENT_OS_ORIGIN_V2':
    'B00106_POSTNATIVE_INDEPENDENT_OS_ORIGIN_V1',version:p256?2:1,
  environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',
  batchId:B006_BATCH,jobKey:B006_JOB,bridgeJobId:B006_RECLAIM_BRIDGE,
  generationId:proof.generationId,sourceCommit:POSTNATIVE_SOURCE,
  collectorSid:SID,receiver:f.receiver,resultReceiptId:proof.resultReceiptId,
  observedSha256:proof.observedSha256,
  dbHistorySha256:proof.dbHistorySha256,
  preflightSha256:independent.preflightSha256,
  observerSignatureSha256:proof.observerSignatureSha256,
  receiverSignatureSha256:proof.receiverSignatureSha256,
  solveNativeReceiptSha256:sha(canonical(projectB006Native(
    f.observed.solve.workerRun,'solve',f.preflight.config))),
  executeNativeReceiptSha256:sha(canonical(projectB006Native(
    f.observed.execute.workerRun,'execute',f.preflight.config))),
  nonce:f.common.nonce,
  issuedAt:new Date(f.now-1000).toISOString(),
  expiresAt:new Date(f.now+60000).toISOString()
 };
 const paths=['origin-fingerprints.json','origin-public.pem','sealed-origin.json'].map(x=>join(root,x));
 const write=(index,bytes)=>{writeFileSync(paths[index],bytes,{mode:0o600});chmodSync(paths[index],0o600)};
 const envelope=()=>({claims,
  signature:sign(p256?'sha256':null,b00106SignedOriginBytes(claims),
   p256?{key:pair.privateKey,dsaEncoding:'ieee-p1363'}:pair.privateKey
  ).toString('base64url')});
 const refresh=()=>{
  write(0,canonical(manifest));write(1,Buffer.from(pub));write(2,canonical(envelope()));
 };
 refresh();
 const options={proof,independent,observed:f.observed,
  receiver:f.receiver,trustedPins:f.trustedPins,now:f.now,
  root,ownerUid:process.getuid()};
 return {f,pair,pub,digest,proof,independent,manifest,claims,paths,
  write,refresh,options,root};
}
test('one valid third independently pinned signer and exact database/native source SHA grants only origin verification, never ACK',t=>{
 const v=make(t);
 const proof=verifyOrigin(v.options);
 assert.equal(proof.kind,'B00106_INDEPENDENT_ORIGIN_SIGNED_CUSTODY_VERIFIED');
 assert.equal(proof.collectorSid,SID);
 assert.equal(proof.resultReceiptId,v.proof.resultReceiptId);
 assert.equal(proof.nativeObservationVerified,true);
 assert.equal(proof.databaseCustodyVerified,true);
 assert.equal(proof.receiverPrincipalVerified,true);
 assert.equal(proof.collectorSignatureVerified,true);
 assert.equal(proof.distinctOriginCollectorKey,true);
 for(const k of ['grantsClaim','grantsExecution','grantsResult','grantsAck',
   'ownerAccepted'])assert.equal(proof[k],false);
 assert.equal(proof.releaseDecision,'NO_GO');
 assert.equal(proof.leaseToken,undefined);
 assert.equal(proof.privateKey,undefined);
});
test('signed source cannot be transported to an unapproved database or alternate result',t=>{
 const v=make(t);
 for(const [key,mutation] of [
  ['observed',x=>({...x,execute:{...x.execute,observation:{...x.execute.observation,exitCode:9}}})],
  ['independent',x=>({...x,dbHistorySha256:'f'.repeat(64)})],
  ['proof',x=>({...x,resultReceiptId:'00000000-0000-4000-8000-000000000099'})],
  ['receiver',()=> 'gpt02-dev']
 ]){
  assert.throws(()=>verifyOrigin({...v.options,[key]:mutation(v.options[key])}),
   /B00106_POSTNATIVE_ACK_ORIGIN_/,key);
 }
});
test('sealed root custody rejects changed or missing signed claim fields',t=>{
 const v=make(t);
 const changes=[
  x=>{x.claims.receiver='intruder'},
  x=>{x.claims.collectorSid='S-1-5-21-555-666-777-888'},
  x=>{x.claims.sourceCommit='a'.repeat(40)},
  x=>{x.claims.resultReceiptId='00000000-0000-4000-8000-000000000099'},
  x=>{x.claims.solveNativeReceiptSha256='0'.repeat(64)},
  x=>{x.claims.dbHistorySha256='0'.repeat(64)},
  x=>{x.claims.nonce='other-unauthorized-nonce-1234567890'},
  x=>{x.claims.issuedAt=new Date(v.options.now-40000).toISOString()},
  x=>{x.claims.expiresAt=new Date(v.options.now-1).toISOString()},
  x=>{x.claims.ownerAccepted=true}
 ];
 for(const fn of changes){
  const item=structuredClone(JSON.parse(readFileSync(v.paths[2])));
  fn(item);
  v.write(2,canonical(item));
  assert.throws(()=>verifyOrigin(v.options),/B00106_POSTNATIVE_ACK_ORIGIN_/);
  v.refresh();
 }
});
test('different origin signer key is mandatory, and signature tampering cannot pass',t=>{
 const v=make(t);
 let e=JSON.parse(readFileSync(v.paths[2]));
 e.signature='A'.repeat(86);
 v.write(2,canonical(e));
 assert.throws(()=>verifyOrigin(v.options),/COLLECTOR_SIGNATURE_INVALID/);
 v.refresh();
 v.manifest.spkiSha256=v.f.trustedPins.observer.spkiSha256;
 v.refresh();
 assert.throws(()=>verifyOrigin(v.options),/ORIGIN_MANIFEST_NOT_INDEPENDENT/);
});
test('root directory and files must be exact root-owned-style 0700/0600, no other content or links',t=>{
 const v=make(t);
 chmodSync(v.root,0o755);
 assert.throws(()=>verifyOrigin(v.options),/ROOT_DIRECTORY_UNTRUSTED/);
 chmodSync(v.root,0o700);
 chmodSync(v.paths[2],0o644);
 assert.throws(()=>verifyOrigin(v.options),/PROTECTED_ORIGIN_FILE_UNTRUSTED/);
 v.refresh();
 writeFileSync(join(v.root,'unexpected.txt'),'{}');
 assert.throws(()=>verifyOrigin(v.options),/EXACT_ORIGIN_CUSTODY_FILES_REQUIRED/);
 rmSync(join(v.root,'unexpected.txt'));
 const spare=join(tmpdir(),'b00106-untrusted-link-'+process.pid);
 try{
  writeFileSync(spare,readFileSync(v.paths[2]));
  rmSync(v.paths[2]);
  symlinkSync(spare,v.paths[2]);
  assert.throws(()=>verifyOrigin(v.options),/PROTECTED_ORIGIN_FILE_UNAVAILABLE|PROTECTED_ORIGIN_FILE_UNTRUSTED/);
 }finally{rmSync(v.paths[2],{force:true});rmSync(spare,{force:true})}
});
test('non-test runtime cannot redirect root path to a synthetic source or enable a fake signer',t=>{
 const v=make(t);
 const orig=process.env.NODE_ENV;
 try{
  process.env.NODE_ENV='development';
  assert.throws(()=>verifyOrigin(v.options),
   /LIVE_ORIGIN_FLAG_DISABLED|FIXED_ROOT_REQUIRED/);
 }finally{process.env.NODE_ENV=orig}
});
test('claims have exact signer domain and do not carry manual authorizations',t=>{
 const v=make(t);
 const bytes=b00106SignedOriginBytes(v.claims);
 assert.ok(bytes.toString('utf8').startsWith('CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V1\n'));
 assert.throws(()=>b00106SignedOriginBytes({...v.claims,grantsAck:true}),
  /NONCANONICAL_SOURCE_CLAIMS/);
});

test('third signer cannot authorize a forged native SHA even with a valid fresh Ed25519 signature',t=>{
 const v=make(t);
 for(const key of ['solveNativeReceiptSha256','executeNativeReceiptSha256']){
  v.claims[key]='f'.repeat(64);
  v.refresh(); // fresh signature from the real fixture private key
  assert.throws(()=>verifyOrigin(v.options),
    /ORIGIN_NOT_BOUND_TO_INDEPENDENT_RECEIVER_AND_DB/,key);
  v.claims[key]=sha(canonical(projectB006Native(
    v.f.observed[key==='solveNativeReceiptSha256'?'solve':'execute'].workerRun,
    key==='solveNativeReceiptSha256'?'solve':'execute',
    v.f.preflight.config)));
  v.refresh();
  assert.equal(verifyOrigin(v.options).collectorSignatureVerified,true);
 }
});
test('native bytes must be bound to verified OpenClaw solve/execute receipts, not freeform summaries',t=>{
 const v=make(t);
 const mismatched=structuredClone(v.options.observed);
 mismatched.solve.workerRun.runId='00000000-0000-4000-8000-000000000099';
 assert.throws(()=>verifyOrigin({...v.options,observed:mismatched}),
  /B00106_POSTNATIVE_ACK_ORIGIN_/);
});

test('CNG-compatible P-256 v2 independently pinned source signature verifies without signing privilege',t=>{
 const v=make(t,{p256:true});
 const verified=verifyOrigin(v.options);
 assert.equal(verified.kind,'B00106_INDEPENDENT_ORIGIN_SIGNED_CUSTODY_VERIFIED');
 assert.equal(verified.collectorSignatureVerified,true);
 assert.equal(verified.resultReceiptId,v.proof.resultReceiptId);
 assert.equal(verified.releaseDecision,'NO_GO');
 assert.equal(verified.ownerAccepted,false);
 assert.equal(verified.grantsAck,false);
 assert.equal(verified.grantsClaim,false);
});
test('P-256 signed origin refuses cross-version/downgrade and wrong algorithm declarations',t=>{
 const v=make(t,{p256:true});
 v.claims.version=1;
 assert.throws(()=>v.refresh(),/NONCANONICAL_SOURCE_CLAIMS/);
 v.claims.version=2;v.refresh();
 v.manifest.signatureAlgorithm='ED25519';
 v.refresh();
 assert.throws(()=>verifyOrigin(v.options),/ORIGIN_MANIFEST_NOT_INDEPENDENT/);
 v.manifest.signatureAlgorithm='ECDSA_P256_SHA256_P1363';v.refresh();
 assert.equal(verifyOrigin(v.options).collectorSignatureVerified,true);
 v.manifest.version=1;
 v.refresh();
 assert.throws(()=>verifyOrigin(v.options),/ORIGIN_MANIFEST_NOT_INDEPENDENT/);
});
test('P-256 signed source rejects valid cryptographic signature over false native receipt hashes',t=>{
 const v=make(t,{p256:true});
 v.claims.executeNativeReceiptSha256='a'.repeat(64);
 v.refresh();
 assert.throws(()=>verifyOrigin(v.options),/ORIGIN_NOT_BOUND_TO_INDEPENDENT_RECEIVER_AND_DB/);
});
test('P-256 signature must be canonical IEEE P1363; DER signatures are rejected',t=>{
 const v=make(t,{p256:true});
 const claims=v.claims;
 const der=sign('sha256',b00106SignedOriginBytes(claims),{
  key:v.pair.privateKey,dsaEncoding:'der'
 }).toString('base64url');
 v.write(2,canonical({claims,signature:der}));
 assert.throws(()=>verifyOrigin(v.options),/SIGNED_ORIGIN_ENVELOPE_INVALID|COLLECTOR_SIGNATURE_INVALID/);
});
test('P-256 pinned origin refuses other curves and Ed25519 keys regardless of matching fingerprint',t=>{
 const v=make(t,{p256:true});
 for(const pair of [
  generateKeyPairSync('ec',{namedCurve:'secp384r1'}),
  generateKeyPairSync('ed25519')
 ]){
  const pub=pair.publicKey.export({format:'pem',type:'spki'});
  v.manifest.spkiSha256=sha(pair.publicKey.export({format:'der',type:'spki'}));
  v.write(0,canonical(v.manifest));v.write(1,Buffer.from(pub));
  assert.throws(()=>verifyOrigin(v.options),/PINNED_COLLECTOR_ALGORITHM_OR_CURVE_MISMATCH/);
 }
});
test('legacy Ed25519 v1 origin remains supported while new v2 requires explicit pinned algorithm',t=>{
 const legacy=make(t);
 assert.equal(verifyOrigin(legacy.options).collectorSignatureVerified,true);
 legacy.manifest.signatureAlgorithm='ECDSA_P256_SHA256_P1363';legacy.refresh();
 assert.throws(()=>verifyOrigin(legacy.options),/ORIGIN_MANIFEST_NOT_INDEPENDENT/);
});

test('real Windows DELL CNG P-256 SHA256 IEEE-P1363 vector verifies in Node without importing a private key',()=>{
 const vector={
  kty:'EC',crv:'P-256',
  x:'XL5ymizsKwK4T3oYb_yyK0KAWZYoG3qlTmNgMmg6tCI',
  y:'rrUpwXePQmr4tdOQ3YdhBEDskiaDTBZHXsdNZxxHm1I'
 };
 const message=Buffer.from('Q1NULURFViBCMDAxMDYgQ05HIGNyb3NzLXJ1bnRpbWUgZXZpZGVuY2UgY29udHJhY3Q','base64url');
 const signature=Buffer.from('2bi4lbNVOdQ_fRKJphi9dAPkprvqrBc9HEqIfxjDwyi0gs2qTR39yCLeypZEhyU57eaISUYJJTEcP1WNjPv7hA','base64url');
 const key=createPublicKey({key:vector,format:'jwk'});
 assert.equal(key.asymmetricKeyType,'ec');
 assert.equal(key.asymmetricKeyDetails.namedCurve,'prime256v1');
 assert.equal(signature.length,64);
 assert.equal(verify('sha256',message,{key,dsaEncoding:'ieee-p1363'},signature),true);
 const modified=Buffer.from(message);modified[0]^=1;
 assert.equal(verify('sha256',modified,{key,dsaEncoding:'ieee-p1363'},signature),false);
 // This is an ephemeral public verification vector only. No operational
 // Windows SID, key handle, OS enrollment or signing authority is implied.
});
