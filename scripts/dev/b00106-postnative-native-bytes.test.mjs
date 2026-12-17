import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {verifyPostNativeBlockedCapture,verifyExitEnvelope} from './b00106-postnative-native-bytes.mjs';
const B='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const S='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=o=>Buffer.from(JSON.stringify(o)+'\n');
function fixture() {
 const run=randomUUID();
 const instruction={kind:'B00106_WORKER_INSTRUCTION',phase:'initial',operationId:B,
  config:{sourceCommit:S},release:{releaseHash:'b'.repeat(64),leaseFenceHash:'c'.repeat(64),
   issuedAt:'2026-12-03T15:46:00Z',leaseExpiresAt:'2026-12-03T15:55:00Z'}};
 const instructionBytes=bytes(instruction);
 const intent={kind:'B00106_NATIVE_ONCE_INTENT',phase:'initial',operationId:B,sourceCommit:S,
  instructionHash:sha(instructionBytes),releaseHash:instruction.release.releaseHash};
 const originalBytes=Buffer.from('bad JSON\n');
 const artifact={kind:'B00106_QA_FAILURE',operationId:B,sourceCommit:S,exitCode:65,
  failureCode:'JSON_PARSE_ERROR',inputSha256:sha(originalBytes),recordedAt:'2026-12-03T15:48:58Z'};
 const model={kind:'B00106_FAILED_ATTEMPT',outcome:'BLOCKED',exitCode:0,
  validatorReportedExitCode:65,validatorFailureCode:'JSON_PARSE_ERROR',
  failureCode:'EXIT_CODE_OBSERVATION_MISMATCH',sourceCommit:S,operationId:B,
  release:{releaseHash:instruction.release.releaseHash}};
 const raw={status:'ok',runId:run,result:{payloads:[{text:JSON.stringify(model)}]}};
 const capture={kind:'B00106_NATIVE_CAPTURE',phase:'initial',operationId:B,sourceCommit:S,
  instructionHash:intent.instructionHash,releaseHash:intent.releaseHash,
  stdoutSha256:sha(bytes(raw)),exitCode:0,uncertain:false};
 const receipt={status:'ok',runId:run,result:raw.result};
 const root={releaseDecision:'NO_GO',stage:'DIAGNOSTIC_READBACK_ONLY',modelOutcome:'BLOCKED',
  qaArtifactExitCode:65,modelReportedExitCode:0,grantsClaim:false,grantsExecution:false,
  grantsAck:false,workerResultVerified:false,nativeRunId:run};
 const state={steps:{'native-initial':{intent:true},
  'initial-claim':{result:{task:{id:B}}}}};
 const operationFiles=['initial-instruction.json','initial-native-intent.json',
  'initial-native.stdout.json','initial-native.capture.json','initial-native.receipt.json',
  'original.json','attempt1.json'];
 const obj={instructionBytes,intentBytes:bytes(intent),rawBytes:bytes(raw),
  captureBytes:bytes(capture),receiptBytes:bytes(receipt),artifactBytes:bytes(artifact),
  originalBytes,successorStateBytes:bytes(state),rootReadbackBytes:bytes(root),
  operationFiles};
 return {obj,model,run,instructionHash:sha(instructionBytes)};
}
const validate=f=>verifyPostNativeBlockedCapture(f.obj,{
 now:Date.parse('2026-12-03T15:52:00Z'),
 expectedRunId:f.run,expectedInstructionSha256:f.instructionHash});
test('verified real-shaped BLOCKED native receipt never grants a retry or ACK',()=>{
 const f=fixture(),r=validate(f);
 assert.equal(r.modelOutcome,'BLOCKED');assert.equal(r.wrapperExitCode,0);
 assert.equal(r.qaArtifactExitCode,65);assert.equal(r.releaseDecision,'NO_GO');
 for(const x of ['grantsClaim','grantsExecution','grantsAck',
   'nativeResultValid','noEffectRecoveryEligible'])assert.equal(r[x],false);
 assert.equal(Object.keys(r.evidenceHashes).length,9);
});
const mutate=[
 ['modified instruction',o=>{o.instructionBytes=Buffer.from(o.instructionBytes.toString().replace('B00106_WORKER_INSTRUCTION','REPLACED'))}],
 ['modified original native intent',o=>{const j=JSON.parse(o.intentBytes);j.instructionHash='f'.repeat(64);o.intentBytes=bytes(j)}],
 ['modified raw stdout',o=>{o.rawBytes=Buffer.concat([o.rawBytes,Buffer.from(' ')])}],
 ['modified capture hash',o=>{const j=JSON.parse(o.captureBytes);j.stdoutSha256='f'.repeat(64);o.captureBytes=bytes(j)}],
 ['native capture uncertain',o=>{const j=JSON.parse(o.captureBytes);j.uncertain=true;o.captureBytes=bytes(j)}],
 ['native receipt tampered',o=>{const j=JSON.parse(o.receiptBytes);j.runId=randomUUID();o.receiptBytes=bytes(j)}],
 ['qa failed with exit zero',o=>{const j=JSON.parse(o.artifactBytes);j.exitCode=0;o.artifactBytes=bytes(j)}],
 ['qa original input changed',o=>{o.originalBytes=Buffer.from('other input')}],
 ['repaired output exists',o=>{o.operationFiles.push('repaired.json')}],
 ['old native result already present',o=>{const j=JSON.parse(o.successorStateBytes);j.steps['native-initial'].result={done:true};o.successorStateBytes=bytes(j)}],
 ['root grants ACK',o=>{const j=JSON.parse(o.rootReadbackBytes);j.grantsAck=true;o.rootReadbackBytes=bytes(j)}],
 ['root grants new claim',o=>{const j=JSON.parse(o.rootReadbackBytes);j.grantsClaim=true;o.rootReadbackBytes=bytes(j)}],
 ['missing native receipt',o=>{o.operationFiles=o.operationFiles.filter(v=>v!=='initial-native.receipt.json')}],
 ['native run changed',o=>{const j=JSON.parse(o.rawBytes);j.runId=randomUUID();o.rawBytes=bytes(j)}],
 ['actual QA corrected to success',o=>{const j=JSON.parse(o.artifactBytes);j.failureCode='SUCCESS';o.artifactBytes=bytes(j)}]
];
for(const [name,change] of mutate)test('fail closed: '+name,()=>{
 const f=fixture();change(f.obj);
 assert.throws(()=>validate(f),/B00106_POSTNATIVE_/);
});
const e={childProcessExitCode:65,wrapperExitCode:65,recordedChildExitCode:65,
 commandCompleted:true,childExitEvidenceSha256:'a'.repeat(64)};
test('child 65 propagates intact through wrapper',()=>{
 assert.equal(verifyExitEnvelope(e).childExitCode,65);
});
test('wrapper masking 65 as zero is a hard error',()=>{
 assert.throws(()=>verifyExitEnvelope({...e,wrapperExitCode:0}),/WRAPPER_EXIT_MASKED/);
});
test('forged child receipt 0 cannot authorize original exit 65',()=>{
 assert.throws(()=>verifyExitEnvelope({...e,recordedChildExitCode:0}),/CHILD_EXIT_PROOF_MISMATCH/);
});
test('missing actual child evidence cannot become a report',()=>{
 assert.throws(()=>verifyExitEnvelope({...e,childExitEvidenceSha256:null}),/EXIT_ENVELOPE_INVALID/);
});
