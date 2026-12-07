import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {b00106HostWitnessSigningBytes,verifyB00106HostReviewWitness,
 issueB00106ReviewFromTrustedHost} from './b00106-trusted-host-review-admission.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {createB00106RootReviewNoncePort} from './b00106-root-review-nonce.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.NODE_ENV='test';

const sha=b=>createHash('sha256').update(b).digest('hex');
const now=1800000000000;
const ownerSid='S-1-5-21-3660050100-1077864255-3161680279-1001';
const custodianSid='S-1-5-21-3660050100-1077864255-3161680279-1007';
const sourceBytes=Buffer.from('// Exact review-source bytes used in offline fixture\nexport const sourceOnly=true;\n');
const sourceSha256=sha(sourceBytes);
const hostImageSha256=sha(Buffer.from('pinned-node.exe'));
const reviewRunId='12345678-1234-4234-8234-123456789abc';
const message=[
 'B00106_REVIEW_SOURCE_SHA256='+sourceSha256,
 'B00106_REVIEW_AGENT=cst-engineering-reviewer',
 'B00106_REVIEW_SCOPE=SOURCE_ONLY',
 'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
 'FORMAL_GITHUB_APPROVAL=false',
 'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false'
].join('\n');
const cli=()=>({runId:reviewRunId,status:'ok',summary:'completed',result:{
 payloads:[{text:message}],meta:{aborted:false,agentMeta:{terminalReceipt:{
  runId:reviewRunId,terminalDisposition:'visible',successfulToolNames:['read']
 }}}}
});
const cliStdoutBytes=Buffer.from(JSON.stringify(cli()));
const pair=()=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 return {privateKey,pin:{publicKeyPem:publicKey.export({type:'spki',format:'pem'}),
  spkiSha256:sha(publicKey.export({type:'spki',format:'der'}))}}};
const observer=pair(),custodian=pair();
const reviewSecret=randomBytes(32).toString('base64url');
const nonce=randomBytes(32).toString('hex');
function fixture(challengeNonce=nonce){
 const claims={kind:'B00106_HOST_REVIEW_WITNESSED_SOURCE_V1',version:1,
  environment:'CST-DEV',jobId:B006_RECLAIM_BRIDGE,scope:'SOURCE_ONLY',
  authorization:'NONE',nonce:challengeNonce,sourceSha256,
  cliStdoutSha256:sha(cliStdoutBytes),reviewRunId,
  hostPid:2348,hostStartedAtMs:now-12000,hostImageSha256,
  hostProcessSid:ownerSid,custodianSid,osTokenObservedByWitness:true,
  exitCode:0,witnessedAtMs:now-3000,expiresAtMs:now+60000};
 const stamp=(role,key)=>sign(null,b00106HostWitnessSigningBytes(role,claims),
  key.privateKey).toString('base64url');
 return {claims,hostWitnessSignature:stamp('host',observer),
  custodianSignature:stamp('custodian',custodian),
  trustedHostPin:observer.pin,trustedCustodianPin:custodian.pin,
  cliStdoutBytes,sourceBytes,expectedSourceSha256:sourceSha256,
  expectedHostImageSha256:hostImageSha256,expectedHostSid:ownerSid,
  expectedCustodianSid:custodianSid,expectedNonce:challengeNonce,nowMs:now};
}
test('two pinned independent signatures permit only SOURCE_ONLY review witness',()=>{
 const proof=verifyB00106HostReviewWitness(fixture());
 assert.equal(proof.twoDistinctPinnedSignaturesVerified,true);
 assert.equal(proof.osWitnessImplementationAuditedByThisModule,false);
 assert.equal(proof.ownerApprovalRecorded,false);
 assert.equal(proof.grantsWorker,false);
 assert.equal(proof.releaseDecision,'NO_GO');
});
test('a trusted one-shot nonce gate emits the existing 90-second HMAC format',async()=>{
 let charged=0;
 const out=await issueB00106ReviewFromTrustedHost({...fixture(),
  serverReviewSecretBase64url:reviewSecret,
  consumeChallengeOnce:async facts=>{
   charged++;
   assert.deepEqual(facts,{nonce,sourceSha256,reviewRunId});
   return true;
  }});
 assert.equal(charged,1);
 const proof=verifyB00106OpenClawReviewReceipt({
  review:out.review,receipt:out.reviewReceipt,nowMs:now,
  serverReviewSecretBase64url:reviewSecret});
 assert.equal(proof.cryptographicReceiptMacMatched,true);
 assert.equal(out.reviewReceipt.expiresAtMs-now,90000);
 assert.equal(out.ownerApprovalRecorded,false);
 assert.equal(out.grantsClaim,false);
 assert.equal(out.releaseDecision,'NO_GO');
});
test('missing or forged host witness cannot spend nonce',async()=>{
 let used=0;
 for(const bad of [
  {hostWitnessSignature:undefined},
  {hostWitnessSignature:'A'.repeat(86)},
  {custodianSignature:'B'.repeat(86)},
  {trustedHostPin:custodian.pin},
  {trustedCustodianPin:observer.pin}
 ]){
  await assert.rejects(issueB00106ReviewFromTrustedHost({...fixture(),...bad,
   serverReviewSecretBase64url:reviewSecret,
   consumeChallengeOnce:async()=>{used++;return true}}),
   /SIGNATURE_REQUIRED|SIGNATURE_INVALID|TRUST_PIN_MISMATCH|INDEPENDENT_SIGNERS_REQUIRED/);
 }
 assert.equal(used,0);
});
test('same key for host witness and custodian is forbidden',()=>{
 const a=fixture();
 a.trustedCustodianPin=a.trustedHostPin;
 assert.throws(()=>verifyB00106HostReviewWitness(a),/INDEPENDENT_SIGNERS_REQUIRED/);
});
test('tampering with signed identity, authorization, nonce or exit is denied',()=>{
 for(const [field,value] of [
  ['environment','PROD'],['authorization','CLAIM'],['osTokenObservedByWitness',false],
  ['hostPid',9999],['sourceSha256','f'.repeat(64)],['reviewRunId','f'.repeat(36)],
  ['nonce',randomBytes(32).toString('hex')],['exitCode',1]
 ]){
  const a=fixture();a.claims={...a.claims,[field]:value};
  assert.throws(()=>verifyB00106HostReviewWitness(a),
   /MISMATCH|INVALID|REQUIRED|SIGNATURE|REVIEW_RUN_NOT_BOUND/);
 }
});
test('server pinned host process identity and image cannot be substituted',()=>{
 for(const bad of [
  {expectedHostSid:custodianSid},
  {expectedCustodianSid:ownerSid},
  {expectedHostImageSha256:'b'.repeat(64)},
  {expectedNonce:randomBytes(32).toString('hex')}
 ]){
  assert.throws(()=>verifyB00106HostReviewWitness({...fixture(),...bad}),
   /SOURCE_SESSION_OR_HOST_MISMATCH/);
 }
});
test('altered captured CLI bytes or source cannot be reused',()=>{
 for(const bad of [
  {sourceBytes:Buffer.from(sourceBytes.toString().replace('true','false'))},
  {cliStdoutBytes:Buffer.from(cliStdoutBytes.toString().replace('completed','pending'))},
  {expectedSourceSha256:sha(Buffer.from('attacker source'))}
 ]){
  assert.throws(()=>verifyB00106HostReviewWitness({...fixture(),...bad}),
   /SOURCE_SESSION_OR_HOST_MISMATCH/);
 }
});
test('expired, future, or inflated witness lifetime is denied',()=>{
 for(const change of [
  {witnessedAtMs:now-90000,expiresAtMs:now+2000},
  {witnessedAtMs:now+8000,expiresAtMs:now+80000},
  {expiresAtMs:now+200000},
  {expiresAtMs:now+10000},
  {hostStartedAtMs:now+100}
 ]){
  const a=fixture();a.claims={...a.claims,...change};
  assert.throws(()=>verifyB00106HostReviewWitness(a),
   /HOST_WITNESS_STALE_OR_EXPIRED/);
 }
});
test('without trusted nonce consumer HMAC issuance is blocked',async()=>{
 await assert.rejects(issueB00106ReviewFromTrustedHost({...fixture(),
  serverReviewSecretBase64url:reviewSecret}),/TRUSTED_ATOMIC_NONCE_CONSUMER_REQUIRED/);
});
test('replayed or unpersisted nonce blocks issuance',async()=>{
 let used=false;
 const consumeChallengeOnce=async()=>{if(used)return false;used=true;return true};
 const a={...fixture(),consumeChallengeOnce,serverReviewSecretBase64url:reviewSecret};
 const first=await issueB00106ReviewFromTrustedHost(a);
 assert.equal(first.challengeConsumedByTrustedPort,true);
 await assert.rejects(issueB00106ReviewFromTrustedHost(a),
  /CHALLENGE_NOT_ATOMICALLY_CONSUMED/);
});
test('process-local / malformed nonce-consumer acknowledgement is rejected',async()=>{
 for(const v of [null,1,{ok:true},'true',false]){
  await assert.rejects(issueB00106ReviewFromTrustedHost({...fixture(),
   consumeChallengeOnce:async()=>v,serverReviewSecretBase64url:reviewSecret}),
   /CHALLENGE_NOT_ATOMICALLY_CONSUMED/);
 }
});
test('syntactically plausible but fake OpenClaw CLI review does not get a HMAC',async()=>{
 const a=fixture();
 const bad={...cli(),result:{...cli().result,meta:{aborted:true,agentMeta:{
  terminalReceipt:{runId:reviewRunId,terminalDisposition:'visible',successfulToolNames:['read']}
 }}}};
 const badBytes=Buffer.from(JSON.stringify(bad));
 a.cliStdoutBytes=badBytes;
 a.claims={...a.claims,cliStdoutSha256:sha(badBytes)};
 a.hostWitnessSignature=sign(null,b00106HostWitnessSigningBytes('host',a.claims),
  observer.privateKey).toString('base64url');
 a.custodianSignature=sign(null,b00106HostWitnessSigningBytes('custodian',a.claims),
  custodian.privateKey).toString('base64url');
 let calls=0;
 await assert.rejects(issueB00106ReviewFromTrustedHost({...a,
  serverReviewSecretBase64url:reviewSecret,
  consumeChallengeOnce:async()=>{calls++;return true}}),
  /TRUSTED_CLI_RESULT_NOT_PROVEN/);
 assert.equal(calls,0);
});

test('two signed host proofs + durable file challenge permit exactly one HMAC candidate',async()=>{
 const baseDir=mkdtempSync(join(tmpdir(),'b00106-host-root-challenge-'));
 try{
  const port=createB00106RootReviewNoncePort({
   baseDir,fixture:true,now:()=>now});
  const issued=port.issueChallengeOnce({sourceSha256,reviewRunId});
  const args={...fixture(issued.nonce),consumeChallengeOnce:port.consumeChallengeOnce,
   serverReviewSecretBase64url:reviewSecret};
  const out=await issueB00106ReviewFromTrustedHost(args);
  assert.equal(out.challengeConsumedByTrustedPort,true);
  assert.equal(out.review.sourceCommit,sourceSha256);
  assert.equal(out.reviewReceipt.expiresAtMs-now,90000);
  await assert.rejects(issueB00106ReviewFromTrustedHost(args),
   /CHALLENGE_NOT_ATOMICALLY_CONSUMED/);
 }finally{rmSync(baseDir,{recursive:true,force:true})}
});
