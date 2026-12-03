import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {
  inspectNativeExitEvidence,reconcileChildExit,observeChildProcessExit
} from './b00106-native-exit-contract.mjs';
const h=s=>createHash('sha256').update(s).digest('hex');
const blocked=()=>({
  operationId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',
  sourceCommit:'3f4fd7d8bdfd9254e987b462eb93dc56da718299',
  nativeCaptureExitCode:0,nativeReportOutcome:'BLOCKED',
  nativeReportExitCode:0,nativeFailureCode:'EXIT_CODE_OBSERVATION_MISMATCH',
  qaArtifactExitCode:65,qaFailureCode:'JSON_PARSE_ERROR',qaArtifactSha256:h('synthetic actual QA failure'),
  initialNativeIntentPresent:true,nativeReceiptPresent:true,rawNativePresent:true,
  qaOriginalPresent:true,repairedAbsent:true,attempt2Absent:true
});
test('actual-shaped BLOCKED mismatch requires reconciliation rather than promoting failure',()=>{
  const result=inspectNativeExitEvidence(blocked());
  assert.equal(result.decision,'NO_GO');
  assert.equal(result.actualNativeRunPreserved,true);
  assert.equal(result.grantsNewClaim,false);
  assert.equal(result.grantsWorkerRetry,false);
  assert.equal(result.grantsAck,false);
  assert.equal(result.grantsOwnerAcceptance,false);
});
for(const [name,key,val] of [
 ['changed bridge','operationId','ffffffff-ffff-4fff-8fff-ffffffffffff'],
 ['changed source','sourceCommit','a'.repeat(40)],
 ['fabricated model outcome','nativeReportOutcome','FAILED'],
 ['altered model exit','nativeReportExitCode',65],
 ['artifact not actually 65','qaArtifactExitCode',0],
 ['missing artifact hash','qaArtifactSha256',undefined],
 ['missing native intent','initialNativeIntentPresent',false],
 ['missing native receipt','nativeReceiptPresent',false],
 ['missing raw native','rawNativePresent',false],
 ['unexpected repaired output','repairedAbsent',false],
 ['unexpected final attempt','attempt2Absent',false],
 ['unknown native exit','nativeCaptureExitCode',null],
 ['no original input','qaOriginalPresent',false],
])test('BLOCKED readback fails closed: '+name,()=>{
  assert.throws(()=>inspectNativeExitEvidence({...blocked(),[key]:val}),/B00106_EXIT_/);
});
const exitInput=()=>({childExitCode:65,execToolExitCode:65,agentReportedExitCode:65,
 artifactExitCode:65,childStdoutSha256:h('exit65'),workerReceiptSha256:h('sample')});
test('consistent OS exit65 remains non-authorizing probe',()=>{
  const r=reconcileChildExit(exitInput());
  assert.equal(r.outcome,'EXIT_CODE_CONSISTENT');
  assert.equal(r.decision,'PROBE_ONLY');
  assert.equal(r.grantsRetry,false);
  assert.equal(r.grantsAck,false);
});
test('masked tool exit0 is rejected even if stdout and QA say 65',()=>{
  const r=reconcileChildExit({...exitInput(),execToolExitCode:0,agentReportedExitCode:0});
  assert.equal(r.outcome,'CHILD_EXIT_MASKED_BY_WRAPPER');
  assert.equal(r.decision,'NO_GO');
});
test('model narrative 65 cannot override OS exit0',()=>{
  const r=reconcileChildExit({...exitInput(),childExitCode:0});
  assert.equal(r.outcome,'CHILD_AND_ARTIFACT_DIFFER');
  assert.equal(r.grantsRetry,false);
});
test('empty receipt or impossible status is rejected',()=>{
  assert.throws(()=>reconcileChildExit({...exitInput(),workerReceiptSha256:null}),/B00106_EXIT_/);
  assert.throws(()=>reconcileChildExit({...exitInput(),childExitCode:999}),/B00106_EXIT_/);
});
test('direct spawn without shell preserves actual child exit65',async()=>{
  const r=await observeChildProcessExit({
    executable:process.execPath,args:['-e','process.stdout.write("sample");process.exit(65)'],
    cwd:tmpdir()
  });
  assert.equal(r.exitCode,65);
  assert.equal(r.stdoutSha256,h('sample'));
  assert.equal(r.shell,false);
});
test('a wrapper that always exits0 masks a true child65 and is never accepted',async()=>{
  const cmd="const {spawnSync}=require('node:child_process');const x=spawnSync(process.execPath,['-e','process.exit(65)']);process.stdout.write(String(x.status));process.exit(0);";
  const r=await observeChildProcessExit({executable:process.execPath,args:['-e',cmd],cwd:tmpdir()});
  assert.equal(r.exitCode,0);
  const result=reconcileChildExit({...exitInput(),execToolExitCode:r.exitCode,agentReportedExitCode:r.exitCode});
  assert.equal(result.outcome,'CHILD_EXIT_MASKED_BY_WRAPPER');
});
test('a wrapper which forwards child status returns 65 (not 0)',async()=>{
  const cmd="const {spawnSync}=require('node:child_process');const x=spawnSync(process.execPath,['-e','process.exit(65)']);process.exit(x.status);";
  const r=await observeChildProcessExit({executable:process.execPath,args:['-e',cmd],cwd:tmpdir()});
  assert.equal(r.exitCode,65);
});
test('rejects arbitrary arguments and unsafe inherited shell mode',async()=>{
  await assert.rejects(observeChildProcessExit({executable:process.execPath,
   args:['-e','process.exit(0)','bad\0arg'],cwd:tmpdir()}),/B00106_EXIT_/);
});
