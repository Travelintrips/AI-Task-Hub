// Synthetic-only fixture for CI. No hosted credentials or runtime side effects.
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
import {fixture,iso} from './b00106-postnative-generation-test-fixture.mjs';
import {verifyPostnativeInitialObservation} from './b00106-postnative-initial-observer.mjs';
import {pinnedPostnativeQaExecCommand} from './b00106-postnative-evidence-binding.mjs';
import {postnativeSignedBytes,postnativeStableDbReadbackSha256,
 verifyPostnativeSignedProvenance as verify} from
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
export async function make(outcome='FAILED'){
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
  currentDbReadbackSha256:postnativeStableDbReadbackSha256(currentDbReadback),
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
