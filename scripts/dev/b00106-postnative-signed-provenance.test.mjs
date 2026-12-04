import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
import {fixture,iso} from './b00106-postnative-generation-test-fixture.mjs';
import {verifyPostnativeInitialObservation} from './b00106-postnative-initial-observer.mjs';
import {pinnedPostnativeQaExecCommand} from './b00106-postnative-evidence-binding.mjs';
import {postnativeSignedBytes,verifyPostnativeSignedProvenance as verify} from
 './b00106-postnative-signed-provenance.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const nativeRole='B00106_POSTNATIVE_NATIVE_OBSERVER_ATTESTATION_V1';
const custodianRole='B00106_POSTNATIVE_DB_CUSTODIAN_ATTESTATION_V1';
const newKeys=()=>{
 const kp=generateKeyPairSync('ed25519');
 return {privateKey:kp.privateKey,
  publicKeyPem:kp.publicKey.export({format:'pem',type:'spki'}),
  spkiSha256:sha(kp.publicKey.export({format:'der',type:'spki'}))};
};
async function make(outcome='FAILED'){
 const f=await fixtureEvidence({outcome});
 const ins=JSON.parse(f.input.instructionBytes);
 const qa=JSON.parse(f.input.artifactBytes);
 const old=fixture();
 const observation=verifyPostnativeInitialObservation(f.input,{observationAt:f.now});
 const currentDbReadback={...old.readback,observedAt:iso(f.now)};
 const witness={
  kind:'B00106_POSTNATIVE_DIRECT_CHILD_EXIT_WITNESS',version:1,
  generationId:ins.generationId,bridgeJobId:ins.bridgeJobId,
  sourceCommit:ins.sourceCommit,oldNativeRunId:ins.oldNativeRunId,
  sessionKey:ins.sessionKey,rootReleaseSha256:ins.release.rootReleaseSha256,
  instructionSha256:sha(f.input.instructionBytes),
  qaArtifactSha256:sha(f.input.artifactBytes),
  originalSha256:sha(f.input.originalBytes),
  recordedAt:iso(Date.parse(qa.recordedAt)+1000),
  childExitCode:65,wrapperPlannedExitCode:65,
  measurementSource:'PINNED_WINDOWS_POWERSHELL_WRAPPER',
  nativeToolExecExitVerified:false,grantsClaim:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO'
 };
 const trajectory={
  kind:'B00106_NATIVE_TOOL_TRAJECTORY_READBACK',
  state:'STRUCTURED_NATIVE_TOOL_EXIT65_OBSERVED_NOT_AUTHENTICATED',
  generationId:ins.generationId,
  sessionIdSha256:sha(observation.sessionId),
  sessionKeySha256:sha(ins.sessionKey),
  runIdSha256:sha(observation.newNativeRunId),
  toolCallIdSha256:sha('synthetic-tool-call'),
  commandSha256:sha(pinnedPostnativeQaExecCommand(ins)),
  toolCallEventSha256:sha('synthetic-tool-call-event'),
  toolResultEventSha256:sha('synthetic-tool-result-event'),
  numericToolExitCode:65,nativeToolReceiptAuthenticated:false,
  nativeToolChildExitVerified:false,workerResultAccepted:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO'
 };
 const bundle={
  observation,trajectory,instructionBytes:f.input.instructionBytes,
  releaseReadbackBytes:canonicalBytes(old.readback),
  currentDbReadback,artifactBytes:f.input.artifactBytes,
  originalBytes:f.input.originalBytes,witnessBytes:canonicalBytes(witness)
 };
 const first=newKeys(),second=newKeys();
 const issuedAt=iso(f.now+1000),expiresAt=iso(f.now+90000);
 const unsigned={
  version:1,environment:'CST-DEV',sourceCommit:ins.sourceCommit,
  batchId:ins.batchId,bridgeJobId:ins.bridgeJobId,jobKey:'B001-06',
  generationId:ins.generationId,oldNativeRunId:ins.oldNativeRunId,
  newNativeRunId:observation.newNativeRunId,
  claimReceiptId:currentDbReadback.claimReceiptId,
  leaseFenceSha256:currentDbReadback.leaseFenceSha256,
  rootReleaseSha256:ins.release.rootReleaseSha256,
  releaseReadbackSha256:sha(bundle.releaseReadbackBytes),
  observationSha256:sha(canonicalBytes(observation)),
  trajectorySha256:sha(canonicalBytes(trajectory)),
  witnessSha256:sha(bundle.witnessBytes),
  currentDbReadbackSha256:sha(canonicalBytes(currentDbReadback)),
  nonce:'nonce_postnative_B00106_1234567890',issuedAt,expiresAt
 };
 function signed(role,claims,key){
  return {claims,signature:sign(null,postnativeSignedBytes(role,claims),
    key.privateKey).toString('base64url')};
 }
 const args={
  bundle,now:f.now+2000,
  nativeAttestation:signed('native',{kind:nativeRole,...unsigned},first),
  custodianAttestation:signed('custodian',{kind:custodianRole,...unsigned},second),
  trustedPins:{
   native:{publicKeyPem:first.publicKeyPem,spkiSha256:first.spkiSha256},
   custodian:{publicKeyPem:second.publicKeyPem,spkiSha256:second.spkiSha256}
  }
 };
 return {args,first,second,signed};
}
test('two distinct scoped Ed25519 attestations verify the same generation but NEVER authorize result',async()=>{
 const {args}=await make();
 const r=verify(args);
 assert.equal(r.kind,'B00106_POSTNATIVE_SIGNED_PROVENANCE_REVIEW');
 assert.equal(r.nativeObserverSignatureVerified,true);
 assert.equal(r.independentCustodianSignatureVerified,true);
 assert.equal(r.distinctPinnedSignerKeysVerified,true);
 assert.equal(r.serverDedicatedDbPrincipalVerified,false);
 assert.equal(r.nonceAtomicallyConsumed,false);
 assert.equal(r.workerFailureAccepted,false);
 assert.equal(r.receiverAckVerified,false);
 for(const k of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[k],false);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.equal(r.leaseToken,undefined);
 assert.equal(r.signedPrivateKey,undefined);
});
test('model outcome BLOCKED is not promoted by correct signatures or numeric tool exit65',async()=>{
 const {args}=await make('BLOCKED');
 assert.throws(()=>verify(args),/B00106_POSTNATIVE_SIGNED_PROVENANCE_NATIVE_FAILURE_NOT_PROVEN/);
});
test('same pinned key for native and custodian denies independence',async()=>{
 const {args}=await make();
 args.trustedPins.custodian={...args.trustedPins.native};
 assert.throws(()=>verify(args),/INDEPENDENT_SIGNER_KEYS_REQUIRED/);
});
test('swapping independent signatures fails with domain separation',async()=>{
 const {args}=await make();
 args.nativeAttestation.signature=args.custodianAttestation.signature;
 assert.throws(()=>verify(args),/SIGNATURE_INVALID/);
});
const attacks=[
 ['untrusted public key embedded in receipt',a=>a.nativeAttestation.publicKeyPem=a.trustedPins.native.publicKeyPem],
 ['tampered signature',a=>a.nativeAttestation.signature='A'.repeat(86)],
 ['mismatched expected native run',a=>a.nativeAttestation.claims.newNativeRunId='00000000-0000-4000-8000-000000000988'],
 ['mismatched fourth claim',a=>a.nativeAttestation.claims.claimReceiptId='00000000-0000-4000-8000-000000000987'],
 ['changed original native run',a=>a.nativeAttestation.claims.oldNativeRunId='00000000-0000-4000-8000-000000000986'],
 ['foreign signed bridge',a=>a.nativeAttestation.claims.bridgeJobId='00000000-0000-4000-8000-000000000985'],
 ['wrong source commit',a=>a.nativeAttestation.claims.sourceCommit='f'.repeat(40)],
 ['wrong environment',a=>a.nativeAttestation.claims.environment='PROD'],
 ['wrong observation hash',a=>a.nativeAttestation.claims.observationSha256='f'.repeat(64)],
 ['wrong tool trajectory hash',a=>a.nativeAttestation.claims.trajectorySha256='f'.repeat(64)],
 ['wrong DB readback hash',a=>a.custodianAttestation.claims.currentDbReadbackSha256='f'.repeat(64)],
 ['wrong witness hash',a=>a.nativeAttestation.claims.witnessSha256='f'.repeat(64)],
 ['wrong root release',a=>a.nativeAttestation.claims.rootReleaseSha256='f'.repeat(64)],
 ['wrong claim fence',a=>a.custodianAttestation.claims.leaseFenceSha256='f'.repeat(64)],
 ['reuse native signature for custodian',a=>a.custodianAttestation.signature=a.nativeAttestation.signature],
 ['wrong custodian trust anchor',a=>a.trustedPins.custodian.spkiSha256='f'.repeat(64)],
 ['missing server manifest',a=>delete a.trustedPins],
 ['unexpected signer role field',a=>a.nativeAttestation.claims.ownerApproved=true],
 ['missing nonce',a=>delete a.nativeAttestation.claims.nonce],
 ['different signed nonce',a=>a.custodianAttestation.claims.nonce='nonce_postnative_B00106_altered'],
 ['different receipt timestamp',a=>a.custodianAttestation.claims.issuedAt=iso(a.now+1200)],
 ['future signed receipt',a=>{const t=iso(a.now+10000);a.nativeAttestation.claims.issuedAt=t;a.custodianAttestation.claims.issuedAt=t;}],
 ['expired signed receipt',a=>a.now+=180000],
 ['tampered observed native exit',a=>a.bundle.trajectory.numericToolExitCode=0],
 ['fabricated ACK in DB',a=>a.bundle.currentDbReadback.ackRecorded=true],
 ['cross generation observation',a=>a.bundle.observation={...a.bundle.observation,newNativeRunId:'00000000-0000-4000-8000-000000000999'}]
];
for(const [label,change] of attacks)test('deny signed evidence: '+label,async()=>{
 const {args}=await make();
 change(args);
 assert.throws(()=>verify(args),/B00106_POSTNATIVE_(SIGNED_PROVENANCE|CROSS_BINDING|SERVER_PREFLIGHT|OS_WITNESS)_/);
});
test('a freshly but incorrectly signed claim cannot replace the pinned server-observed bytes',async()=>{
 const {args,first,signed}=await make();
 const claims={...args.nativeAttestation.claims,observationSha256:sha('fake-signed-observation')};
 args.nativeAttestation=signed('native',claims,first);
 assert.throws(()=>verify(args),/SIGNED_EVIDENCE_OR_LEASE_MISMATCH/);
});
test('a newly signed post-lease claim is refused even with both valid independent keys',async()=>{
 const {args,first,second,signed}=await make();
 const lease=Date.parse(args.bundle.currentDbReadback.leaseUntil);
 const stamp=iso(lease+1000),expiry=iso(lease+80000);
 args.nativeAttestation=signed('native',{...args.nativeAttestation.claims,issuedAt:stamp,expiresAt:expiry},first);
 args.custodianAttestation=signed('custodian',{...args.custodianAttestation.claims,issuedAt:stamp,expiresAt:expiry},second);
 assert.throws(()=>verify(args),/SIGNATURE_OR_LEASE_EXPIRED/);
});
