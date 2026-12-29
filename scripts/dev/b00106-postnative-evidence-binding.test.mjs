import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
import {fixture,iso} from './b00106-postnative-generation-test-fixture.mjs';
import {verifyPostnativeInitialObservation} from './b00106-postnative-initial-observer.mjs';
import {pinnedPostnativeQaExecCommand,verifyPostnativeEvidenceBinding as verify} from
 './b00106-postnative-evidence-binding.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
async function make(outcome='FAILED'){
 const f=await fixtureEvidence({outcome});
 const instruction=JSON.parse(f.input.instructionBytes);
 const qa=JSON.parse(f.input.artifactBytes);
 const old=fixture();
 const observation=verifyPostnativeInitialObservation(f.input,{observationAt:f.now});
 const currentDbReadback={...old.readback,observedAt:iso(f.now)};
 const witness={
  kind:'B00106_POSTNATIVE_DIRECT_CHILD_EXIT_WITNESS',version:1,
  generationId:instruction.generationId,bridgeJobId:instruction.bridgeJobId,
  sourceCommit:instruction.sourceCommit,oldNativeRunId:instruction.oldNativeRunId,
  sessionKey:instruction.sessionKey,
  rootReleaseSha256:instruction.release.rootReleaseSha256,
  instructionSha256:sha(f.input.instructionBytes),
  qaArtifactSha256:sha(f.input.artifactBytes),
  originalSha256:sha(f.input.originalBytes),
  recordedAt:iso(Date.parse(qa.recordedAt)+1000),
  childExitCode:65,wrapperPlannedExitCode:65,
  measurementSource:'PINNED_WINDOWS_POWERSHELL_WRAPPER',
  nativeToolExecExitVerified:false,grantsClaim:false,
  grantsResult:false,grantsAck:false,releaseDecision:'NO_GO'
 };
 const trajectory={
  kind:'B00106_NATIVE_TOOL_TRAJECTORY_READBACK',
  state:'STRUCTURED_NATIVE_TOOL_EXIT65_OBSERVED_NOT_AUTHENTICATED',
  generationId:instruction.generationId,
  sessionIdSha256:sha(observation.sessionId),
  sessionKeySha256:sha(instruction.sessionKey),
  runIdSha256:sha(observation.newNativeRunId),
  toolCallIdSha256:sha('test-tool-call'),
  commandSha256:sha(pinnedPostnativeQaExecCommand(instruction)),
  toolCallEventSha256:sha('test-exec-call-event'),
  toolResultEventSha256:sha('test-exec-result-event'),
  numericToolExitCode:65,
  nativeToolReceiptAuthenticated:false,
  nativeToolChildExitVerified:false,workerResultAccepted:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO'
 };
 return {
  f,old,instruction,witness,observation,trajectory,
  args:{
   observation,trajectory,now:f.now,
   releaseReadbackBytes:canonicalBytes(old.readback),
   currentDbReadback,
   instructionBytes:f.input.instructionBytes,
   artifactBytes:f.input.artifactBytes,
   originalBytes:f.input.originalBytes,
   witnessBytes:canonicalBytes(witness)
  }
 };
}
test('cross-bound native exec exit65 and independent DB/OS evidence remain NO_GO',async()=>{
 const {args,trajectory,instruction}=await make();
 assert.ok(instruction.instructions.includes(
  'Native OpenClaw exec exact command: '+pinnedPostnativeQaExecCommand(instruction)));
 const result=verify(args);
 assert.equal(result.kind,'B00106_POSTNATIVE_EVIDENCE_CROSS_BOUND');
 assert.equal(result.observedNativeExecExitCode,65);
 assert.equal(result.traceEventHashesMatchedToGeneration,true);
 assert.equal(result.rootReleaseReadbackHashMatched,true);
 assert.equal(result.classification,'PROVISIONAL_FAILURE_NOT_AUTHENTICATED');
 assert.equal(result.claimLeaseActiveAtInspection,true);
 assert.equal(result.dbReadbackAuthenticated,false);
 assert.equal(result.nativeToolReceiptAuthenticated,false);
 assert.equal(result.workerFailureAccepted,false);
 assert.equal(result.receiverAckVerified,false);
 for(const p of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(result[p],false);
 assert.equal(result.releaseDecision,'NO_GO');
 assert.equal(result.claimEventId,undefined);
 assert.equal(result.leaseToken,undefined);
 assert.equal(result.toolCallId,undefined);
 assert.equal(trajectory.sessionKey,undefined);
});
test('legacy instruction retains its exact historical native command pin',async()=>{
 const {instruction}=await make();
 const newCommand=pinnedPostnativeQaExecCommand(instruction);
 assert.ok(newCommand.startsWith('& powershell.exe '));
 assert.ok(newCommand.endsWith('; exit $LASTEXITCODE'));
 const legacy='powershell.exe '+newCommand.slice('& powershell.exe '.length,-'; exit $LASTEXITCODE'.length);
 const original='Native OpenClaw exec exact command: '+newCommand;
 const historical={...instruction,instructions:instruction.instructions.map(x=>x===original?'Native OpenClaw exec exact command: '+legacy:x)};
 assert.equal(pinnedPostnativeQaExecCommand(historical),legacy);
 assert.throws(()=>pinnedPostnativeQaExecCommand({...historical,instructions:[...historical.instructions,original]}),/NATIVE_EXEC_COMMAND_PIN_AMBIGUOUS/);
 assert.throws(()=>pinnedPostnativeQaExecCommand({...historical,instructions:historical.instructions.map(x=>x.startsWith('Native OpenClaw exec exact command: ')?'Native OpenClaw exec exact command: arbitrary.exe':x)}),/NATIVE_EXEC_COMMAND_PIN_CHANGED/);
});
test('model BLOCKED remains BLOCKED despite a structurally observed tool exit65',async()=>{
 const {args}=await make('BLOCKED');
 const r=verify(args);
 assert.equal(r.classification,'MODEL_BLOCKED_NOT_PROMOTED');
 assert.equal(r.modelOutcome,'BLOCKED');
 assert.equal(r.workerFailureAccepted,false);
 assert.equal(r.grantsAck,false);
});
const attacks=[
 ['foreign session ID',a=>a.trajectory.sessionIdSha256=sha('foreign-session')],
 ['foreign native run',a=>a.trajectory.runIdSha256=sha('foreign-run')],
 ['foreign session key',a=>a.trajectory.sessionKeySha256=sha('foreign-key')],
 ['unbound QA exec command hash',a=>a.trajectory.commandSha256=sha('different-command')],
 ['missing native exit',a=>a.trajectory.numericToolExitCode=null],
 ['masked native exit zero',a=>a.trajectory.numericToolExitCode=0],
 ['forged tool acceptance',a=>a.trajectory.nativeToolReceiptAuthenticated=true],
 ['forged result acceptance',a=>a.trajectory.workerResultAccepted=true],
 ['forged native OS exit attribution',a=>a.trajectory.nativeToolChildExitVerified=true],
 ['trace claims ACK',a=>a.trajectory.grantsAck=true],
 ['unexpected trace key',a=>a.trajectory.ownerApproved=true],
 ['foreign generation',a=>a.trajectory.generationId='00000000-0000-4000-8000-000000000777'],
 ['missing event hash',a=>a.trajectory.toolResultEventSha256='bad'],
 ['different root release snapshot',a=>a.releaseReadbackBytes=canonicalBytes({...a.currentDbReadback,observedAt:iso(a.now-1000)})],
 ['stale current DB readback',a=>a.currentDbReadback.observedAt=iso(a.now-31000)],
 ['different independent claim ID',a=>a.currentDbReadback.claimReceiptId='00000000-0000-4000-8000-000000000123'],
 ['different claim fence',a=>a.currentDbReadback.leaseFenceSha256='f'.repeat(64)],
 ['database shows result',a=>a.currentDbReadback.resultRecorded=true],
 ['database shows ACK',a=>a.currentDbReadback.ackRecorded=true],
 ['cross-job OS witness',a=>{const w=JSON.parse(a.witnessBytes);w.bridgeJobId='00000000-0000-4000-8000-000000000111';a.witnessBytes=canonicalBytes(w)}],
 ['OS wrapper masks exit 0',a=>{const w=JSON.parse(a.witnessBytes);w.wrapperPlannedExitCode=0;a.witnessBytes=canonicalBytes(w)}],
 ['witness from other run',a=>{const w=JSON.parse(a.witnessBytes);w.sessionKey='foreign';a.witnessBytes=canonicalBytes(w)}],
 ['model forged native run',a=>a.observation={...a.observation,newNativeRunId:'00000000-0000-4000-8000-000000000888'}],
 ['model claims worker acceptance',a=>a.observation={...a.observation,grantsResult:true}],
 ['changed historical input',a=>a.originalBytes=Buffer.from('tampered')],
 ['changed QA attempt',a=>a.artifactBytes=Buffer.from('{}')],
 ['noncanonical root release readback',a=>a.releaseReadbackBytes=Buffer.from(JSON.stringify(JSON.parse(a.releaseReadbackBytes)))],
 ['expired readback but not fresh',a=>a.now+=36000]
];
for(const [name,attack] of attacks)test('deny cross-binding: '+name,async()=>{
 const {args}=await make();
 attack(args);
 assert.throws(()=>verify(args),/B00106_POSTNATIVE_(CROSS_BINDING|SERVER_PREFLIGHT|OS_WITNESS)_/);
});
test('reject noncanonical or swapped QA command before accepting trace hash',async()=>{
 const {instruction}=await make();
 const altered={...instruction,qaCommand:{...instruction.qaCommand,args:[...instruction.qaCommand.args]}};
 altered.qaCommand.args[5]='C:\\untrusted.ps1';
 assert.throws(()=>pinnedPostnativeQaExecCommand(altered),/QA_COMMAND_NOT_PINNED/);
 assert.throws(()=>pinnedPostnativeQaExecCommand({...instruction,generationId:'not-a-uuid'}),/UNTRUSTED_GENERATION_INSTRUCTION/);
});
