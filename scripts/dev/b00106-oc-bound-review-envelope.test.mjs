import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureHostChild} from './b00106-oc-host-process-capture.mjs';
import {hostCaptureSigningBytes} from './b00106-oc-host-capture-signature.mjs';
import {makeBoundEnvelopeClaims,boundEnvelopeSigningBytes,inspectSignedBoundEnvelope,inspectChallengeBoundEnvelope} from './b00106-oc-bound-review-envelope.mjs';
const cwd=dirname(fileURLToPath(import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const trustedPublicKeyPem=publicKey.export({format:'pem',type:'spki'});
const trustedSpkiSha256=sha(publicKey.export({format:'der',type:'spki'}));
const signB=b=>sign(null,b,privateKey).toString('base64url');
const sourceBytes=Buffer.from('B00106_PINNED_SOURCE');
const expectedSha256=sha(sourceBytes);
const sessionId='c4f7daef-2c8f-4495-a5ed-821942cc8ce3';
const cli=()=>({ok:true,status:'ok',sessionId,codeModeEngaged:false,toolSummary:{calls:1,tools:['read'],failures:0}});
const events=()=>[
 {id:1,stage:'received_openclaw',tools:['read'],afterRead:false},
 {id:1,stage:'ollama_response',calls:[{name:'read',arguments:'{"path":"review-source.mjs"}'}],done:true},
 {id:2,stage:'received_openclaw',tools:['read'],afterRead:true,toolSha256:expectedSha256},
 {id:2,stage:'ollama_response',calls:[],done:true}
];
async function fixture(challengeNonce){
 const bytes=Buffer.from(JSON.stringify(cli()));
 const {report,stdout}=await captureHostChild({executable:process.execPath,cwd,
  args:['-e','process.stdout.write(Buffer.from(process.argv[1],"base64").toString("utf8"))',bytes.toString('base64')],
  timeoutMs:3000,challengeNonce});
 const bridgeLogBytes=Buffer.from(events().map(e=>JSON.stringify(e)).join('\n')+'\n');
 const claims=makeBoundEnvelopeClaims({sourceBytes,bridgeLogBytes,cliStdoutBytes:stdout,
  hostCapture:report,reviewSessionId:sessionId});
 return {claims,signatureBase64url:signB(boundEnvelopeSigningBytes(claims)),trustedPublicKeyPem,
 trustedSpkiSha256,sourceBytes,bridgeLogBytes,cliStdoutBytes:stdout,hostCapture:report,
 hostCaptureSignatureBase64url:signB(hostCaptureSigningBytes(report)),expectedSha256};
}
test('full QA bundle signatures verify, release remains NO_GO',async()=>{
 const out=inspectSignedBoundEnvelope(await fixture());
 assert.equal(out.allArtifactDigestsMatched,true);
 assert.equal(out.envelopeSignatureVerified,true);
 for(const k of ['independentlyAuthenticatedHost','independentlyPinnedTrustAnchor',
  'authenticatedBridgeOrigin','advisoryReviewReceiptIssued',
  'grantsClaim','grantsLease','grantsWorker','grantsAck'])assert.equal(out[k],false,k);
 assert.equal(out.releaseDecision,'NO_GO');
});
test('swapping bridge log with identical source is rejected',async()=>{
 const a=await fixture();
 a.bridgeLogBytes=Buffer.from(a.bridgeLogBytes.toString().replace('"id":1','"id":9'));
 assert.throws(()=>inspectSignedBoundEnvelope(a),/ARTIFACT_SUBSTITUTION/);
});
test('modifying signed bundle, source, stdout or host capture is rejected',async()=>{
 const a=await fixture();
 for(const changed of [
  {...a,claims:{...a.claims,captureNonce:'12345678-1234-4234-8234-123456789abc'}},
  {...a,sourceBytes:Buffer.from('changed')},
  {...a,cliStdoutBytes:Buffer.from('bad')},
  {...a,hostCapture:{...a.hostCapture,pid:a.hostCapture.pid+1}}]){
   assert.throws(()=>inspectSignedBoundEnvelope(changed),/ARTIFACT_SUBSTITUTION|SIGNATURE_INVALID/);
 }
});
test('wrong trust pin and different signer rejected',async()=>{
 const a=await fixture();
 assert.throws(()=>inspectSignedBoundEnvelope({...a,trustedSpkiSha256:'f'.repeat(64)}),/TRUST_PIN_MISMATCH/);
 const alternative=generateKeyPairSync('ed25519');
 const forged=sign(null,boundEnvelopeSigningBytes(a.claims),alternative.privateKey).toString('base64url');
 assert.throws(()=>inspectSignedBoundEnvelope({...a,signatureBase64url:forged}),/SIGNATURE_INVALID/);
});
test('reject any authorized release claim',async()=>{
 const a=await fixture();
 assert.throws(()=>boundEnvelopeSigningBytes({...a.claims,authorization:'CLAIM'}),/CLAIMS_INVALID/);
});
test('cannot replay bundle against distinct host process',async()=>{
 const a=await fixture(),b=await fixture();
 assert.notEqual(a.hostCapture.nonce,b.hostCapture.nonce);
 assert.throws(()=>inspectSignedBoundEnvelope({...a,hostCapture:b.hostCapture}),/ARTIFACT_SUBSTITUTION/);
});

test('strict external challenge succeeds only for the expected source-run nonce and session',async()=>{
 const expectedCaptureNonce=randomUUID();
 const a=await fixture(expectedCaptureNonce);
 assert.equal(a.hostCapture.nonce,expectedCaptureNonce);
 const result=inspectChallengeBoundEnvelope({
  ...a,expectedCaptureNonce,expectedReviewSessionId:sessionId});
 assert.equal(result.suppliedChallengeMatched,true);
 assert.equal(result.challengeIssuanceAuthenticated,false);
 assert.equal(result.replayConsumptionVerified,false);
 assert.equal(result.hostIdentityVerified,false);
 assert.equal(result.releaseDecision,'NO_GO');
 assert.equal(result.grantsClaim,false);
});

test('strict external challenge is required and cannot be substituted',async()=>{
 const challenge=randomUUID(),a=await fixture(challenge);
 for(const changes of [
  {},
  {expectedCaptureNonce:randomUUID(),expectedReviewSessionId:sessionId},
  {expectedCaptureNonce:challenge,expectedReviewSessionId:randomUUID()},
  {expectedCaptureNonce:'bad',expectedReviewSessionId:sessionId},
  {expectedCaptureNonce:challenge,expectedReviewSessionId:'bad'},
 ])assert.throws(()=>inspectChallengeBoundEnvelope({...a,...changes}),
  /EXTERNAL_CHALLENGE_REQUIRED|EXTERNAL_CHALLENGE_MISMATCH/);
});

test('a signed prior capture cannot satisfy the next distinct external challenge',async()=>{
 const prior=randomUUID(),next=randomUUID();
 const a=await fixture(prior);
 const b=await fixture(next);
 assert.throws(()=>inspectChallengeBoundEnvelope({
  ...a,expectedCaptureNonce:next,expectedReviewSessionId:sessionId}),
  /EXTERNAL_CHALLENGE_MISMATCH/);
 assert.equal(inspectChallengeBoundEnvelope({
  ...b,expectedCaptureNonce:next,expectedReviewSessionId:sessionId}).releaseDecision,'NO_GO');
});
