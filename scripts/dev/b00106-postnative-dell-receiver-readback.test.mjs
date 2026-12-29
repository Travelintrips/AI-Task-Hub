// Source-only synthetic filesystem tests. No DELL, model, DB, network or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,link,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {B006_WORKER,B006_INPUT,B006_JSON,B006_EVIDENCE,
 B006_BATCH,scopeFor,evidenceHash,canonicalJson,projectB006Native}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from
 '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {makeSyntheticB00106AckFixture as signed}
 from '../../artifacts/api-server/src/lib/b00106-postnative-independent-receiver-fixture.mjs';
import {B006_SOURCE_FILES,sourceManifest,workerInstruction}
 from './b00106-openai-solution-orchestration.mjs';
import {readB00106DellPostnativeNativeEvidence as inspect}
 from './b00106-postnative-dell-receiver-readback.mjs';

process.env.NODE_ENV='test';
const canonical=v=>Buffer.from(canonicalJson(v)+'\n','utf8');
async function make(t){
 const root=await mkdtemp(join(tmpdir(),'b00106-dell-readonly-test-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const dir=join(root,B006_RECLAIM_BRIDGE);
 await mkdir(dir,{mode:0o700});
 const args=signed().args,preflight=args.preflight,config=preflight.config,
  scope=scopeFor(B006_RECLAIM_BRIDGE);
 const task={id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,
  lease_token:randomUUID(),lease_until:new Date(Date.now()+900000).toISOString()};
 const manifest=sourceManifest(config.sourceCommit,Object.fromEntries(
  B006_SOURCE_FILES.map(path=>[path,'synthetic source: '+path])));
 const inputs={};
 for(const phase of ['solve','execute']){
  const native=phase==='solve'?args.observed.solve.workerRun:args.observed.execute.workerRun;
  const official=phase==='solve'?preflight.proofs.solution:preflight.proofs.execution;
  const instruction=workerInstruction({phase,scope,config,manifest,task,
   failureProof:preflight.proofs.failure,
   solutionProof:preflight.proofs.solution,now:Date.now()});
  // Synthetic official release must be the EXACT release reported by the
  // native OpenClaw result, unlike an independently fabricated token.
  instruction.release=structuredClone(official.report.release);
  instruction.resultContract.release=structuredClone(official.report.release);
  inputs[phase]=instruction;
  const raw=Buffer.from(JSON.stringify(native),'utf8');
  const insBytes=canonical(instruction);
  const intent={kind:'B00106_NATIVE_ONCE_INTENT',phase,
   operationId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,
   instructionHash:evidenceHash(insBytes),releaseHash:instruction.release.releaseHash};
  const capture={...intent,kind:'B00106_NATIVE_CAPTURE',
   exitCode:0,uncertain:false,stdoutSha256:evidenceHash(raw)};
  const files={
   [phase+'-instruction.json']:insBytes,
   [phase+'-native-intent.json']:canonical(intent),
   [phase+'-native.stdout.json']:raw,
   [phase+'-native.capture.json']:canonical(capture),
   [phase+'-native.receipt.json']:canonical(projectB006Native(native,phase,config))
  };
  for(const [name,bytes] of Object.entries(files))
   await writeFile(join(dir,name),bytes,{flag:'wx',mode:0o600});
 }
 for(const [name,bytes] of [
  ['solution.json',Buffer.from(preflight.proofs.solution.solutionBytes,'utf8')],
  ['original.json',Buffer.from(B006_INPUT,'utf8')],
  ['repaired.json',Buffer.from(B006_JSON,'utf8')],
  ['attempt2.json',Buffer.from(args.observed.execute.observation.artifactBytes,'utf8')]
 ])await writeFile(join(dir,name),bytes,{flag:'wx',mode:0o600});
 const input={preflight,root,platform:'linux',now:Date.now()};
 return {root,dir,input,args,inputs};
}
test('independently read actual local solve+execute native captures and repaired bytes without an ACK',async t=>{
 const {input,dir,args}=await make(t);
 const prior=await stat(join(dir,'repaired.json'));
 const result=await inspect(input);
 assert.equal(result.kind,'B00106_DELL_POSTNATIVE_SOLVE_EXECUTE_READBACK');
 assert.equal(result.phaseCount,2);
 assert.equal(result.exactFileCount,14);
 assert.equal(result.generationId,args.preflight.proofs.failure.generationId);
 assert.equal(result.originalInputSha256,evidenceHash(B006_INPUT));
 assert.equal(result.repairedOutputSha256,evidenceHash(B006_JSON));
 assert.equal(result.observed.solve.workerRun.runId,args.observed.solve.workerRun.runId);
 assert.equal(result.observed.execute.workerRun.runId,args.observed.execute.workerRun.runId);
 // Match the exact canonical receipt bytes used by the independently
 // signed origin custody gate, not an untrusted JSON string serialization.
 const receiptSha=(phase)=>evidenceHash(canonical(projectB006Native(
   args.observed[phase].workerRun,phase,input.preflight.config)));
 assert.equal(result.solverNativeReceiptSha256,receiptSha('solve'));
 assert.equal(result.executionNativeReceiptSha256,receiptSha('execute'));
 for(const k of ['observerOsPrincipalAuthenticated','senderSignatureVerified',
  'runtimeTrajectoryAuthenticated','ackIssued','ownerAccepted','grantsAck',
  'grantsClaim','grantsExecution','grantsResult'])assert.equal(result[k],false);
 assert.equal(result.releaseDecision,'NO_GO');
 assert.equal(result.receiverToken,undefined);
 assert.equal(result.leaseToken,undefined);
 const after=await stat(join(dir,'repaired.json'));
 assert.equal(after.mtimeMs,prior.mtimeMs);
});
const tamper=[
 ['changed original BOM input','original.json',bytes=>Buffer.from('BOM removed\n')],
 ['modified repaired output','repaired.json',bytes=>Buffer.from('forged result\n')],
 ['solver plan altered','solution.json',bytes=>Buffer.from('{}\n')],
 ['execution artifact altered','attempt2.json',bytes=>Buffer.from('{}\n')],
 ['raw solve output altered','solve-native.stdout.json',bytes=>Buffer.concat([bytes,Buffer.from(' ' )])],
 ['raw execute output altered','execute-native.stdout.json',bytes=>Buffer.concat([bytes,Buffer.from(' ')])],
 ['native solve receipt altered','solve-native.receipt.json',bytes=>Buffer.from('{}\n')],
 ['native execute receipt altered','execute-native.receipt.json',bytes=>Buffer.from('{}\n')],
 ['solver capture altered','solve-native.capture.json',bytes=>Buffer.from('{}\n')],
 ['execution capture altered','execute-native.capture.json',bytes=>Buffer.from('{}\n')],
 ['solver initial instruction altered','solve-instruction.json',bytes=>Buffer.from('{}\n')],
 ['execution release instruction altered','execute-instruction.json',bytes=>Buffer.from('{}\n')],
 ['solver native intent altered','solve-native-intent.json',bytes=>Buffer.from('{}\n')],
 ['executor native intent altered','execute-native-intent.json',bytes=>Buffer.from('{}\n')]
];
for(const [name,file,change] of tamper)test('deny tampered independent native file: '+name,async t=>{
 const {dir,input}=await make(t),p=join(dir,file);
 const bytes=await readFile(p);
 await writeFile(p,change(bytes));
 await assert.rejects(()=>inspect(input),/B00106_/);
});
test('duplicate hardlink of native receipt is rejected',async t=>{
 const {dir,input}=await make(t);
 await link(join(dir,'execute-native.receipt.json'),join(dir,'hardlink'));
 await assert.rejects(()=>inspect(input),/UNTRUSTED_FILE_METADATA/);
});
test('symlink substituted for original file fails before observing results',async t=>{
 const {dir,input}=await make(t),p=join(dir,'original.json'),target=join(dir,'original-copy');
 await writeFile(target,await readFile(p));
 await rm(p);
 try{await symlink(target,p)}
 catch(e){
  // Windows without Developer Mode/SeCreateSymbolicLinkPrivilege cannot
  // construct a synthetic symlink. Do not weaken the Linux rejection test.
  if(process.platform==='win32'&&['EPERM','EACCES','ENOTSUP'].includes(e?.code)){
   t.skip('Windows ACL denies symlink creation before the reader is invoked');
   return;
  }
  throw e;
 }
 await assert.rejects(()=>inspect(input),/UNTRUSTED_FILE_METADATA/);
});
test('missing phase receipts must not be inferred from signed model claims',async t=>{
 const {dir,input}=await make(t);
 await rm(join(dir,'execute-native.receipt.json'));
 await assert.rejects(()=>inspect(input),/ENOENT|FILE_OPEN_NOFOLLOW_FAILED/);
});
test('worker evidence cannot substitute for independent host directory',async t=>{
 const {root,input}=await make(t);
 await assert.rejects(()=>inspect({...input,root:join(root,'missing')}),/ENOENT/);
});
test('source only rejects native runtime without an approved platform',async t=>{
 const {input}=await make(t);
 const node=process.env.NODE_ENV;
 try{
  process.env.NODE_ENV='production';
  await assert.rejects(()=>inspect(input),/ACTUAL_DELL_AND_SERVER_SCOPE_REQUIRED/);
 }finally{process.env.NODE_ENV=node}
});
test('model cannot redirect source to a different signed failure generation',async t=>{
 const {input}=await make(t),changed=structuredClone(input);
 changed.preflight.proofs.failure.generationId=randomUUID();
 await assert.rejects(()=>inspect(changed),/B00106_/);
});
