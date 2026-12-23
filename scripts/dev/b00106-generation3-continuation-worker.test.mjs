import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalJson,evidenceHash,scopeFor,B006_INPUT} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as p} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {workerInstruction} from './b00106-openai-solution-orchestration.mjs';
import {CONFIG,fixtureTask,initialFixture,fixtureNative} from './b00106-evidence-fixture.mjs';
import {prepareGeneration3ContinuationInstruction,captureGeneration3ContinuationFixture,continuationNativeIntent,G3_OLD_NATIVE_RUN,G3_OLD_NATIVE_SESSION,generation3ContinuationWorkerConfigured,runGeneration3ContinuationWorker} from './b00106-generation3-continuation-worker.mjs';
import {inspectSuccessorNativePhase,readSuccessorDellPhase} from './b00106-successor-native-readback.mjs';
const enc=v=>Buffer.from(canonicalJson(v)+'\n');
function fixture(){
 const i=generation3Identity(),scope=scopeFor(i.bridgeJobId),config={...CONFIG,sourceCommit:G3_REPAIR.priorHead},task=fixtureTask(scope),now=Date.now();
 const reservation={parentBridgeId:i.parentBridgeId,successorId:i.bridgeJobId,reservationSha256:G3_REPAIR.reservationSha256};
 const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const base=workerInstruction({config,manifest,scope,phase:'initial',task,successorReservation:reservation,now});
 const context={reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,oldClaimReceiptId:randomUUID(),newClaimReceiptId:randomUUID(),oldLeaseFenceHash:'a'.repeat(64),newLeaseFenceHash:evidenceHash(task.lease_token),noEffectReceiptSha256:'b'.repeat(64)};
 const instruction=prepareGeneration3ContinuationInstruction(base,context,now);
 const initial=initialFixture({scope,config,task,issuedAt:base.release.issuedAt});
 return {scope,config,task,reservation,base,context,instruction,initial,now};
}
test('continuation wrapper retains historical QA command, binds new fence and denies old session',()=>{
 const v=fixture();
 assert.deepEqual(v.instruction.command,v.base.command);
 assert.deepEqual(v.instruction.sourcePlan,v.base.sourcePlan);
 assert.notEqual(v.instruction.openClaw.sessionKey,v.base.openClaw.sessionKey);
 for(const patch of [{newLeaseFenceHash:v.context.oldLeaseFenceHash},{newClaimReceiptId:v.context.oldClaimReceiptId},{receiptId:randomUUID()}])
  assert.throws(()=>prepareGeneration3ContinuationInstruction(v.base,{...v.context,...patch},v.now),/B00106_/);
 assert.throws(()=>prepareGeneration3ContinuationInstruction({...v.base,openClaw:{...v.base.openClaw,sessionKey:'wrong'}},v.context,v.now),/HANDOFF/);
});
test('continuation capture is once-only with original legacy files unchanged; receiver requires exact fresh claim',async t=>{
 const root=await mkdtemp(join(tmpdir(),'g3-continuation-native-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const v=fixture(),old=['initial-instruction.json','initial-native-intent.json','initial-native.capture.json','initial-native.stdout.json'];
 for(const name of old)await writeFile(join(root,name),'legacy fixture '+name);
 let calls=0;const invoke=async({sessionKey,instruction})=>{
  calls++;assert.equal(sessionKey,v.instruction.openClaw.sessionKey);assert.deepEqual(instruction,v.instruction);
  await new Promise(r=>setTimeout(r,60));
  return {exitCode:0,uncertain:false,stdout:enc(v.initial.workerRun)};
 };
 const opts={root,instruction:v.instruction,context:v.context,invoke,now:v.now};
 const results=await Promise.allSettled([captureGeneration3ContinuationFixture(opts),captureGeneration3ContinuationFixture(opts)]);
 assert.equal(calls,1);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const capture=await captureGeneration3ContinuationFixture(opts);assert.equal(capture.cached,true);assert.equal(calls,1);
 for(const name of old)assert.equal(await readFile(join(root,name),'utf8'),'legacy fixture '+name);
 assert.equal((await readdir(root)).length,9);
 const bytes={};
 for(const [name,path] of Object.entries(capture.paths))bytes['initial-'+name]=await readFile(path);
 bytes['original.json']=Buffer.from(B006_INPUT);
 bytes['attempt1.json']=Buffer.from(v.initial.observation.artifactBytes);
 bytes['initial-intent.json']=enc({kind:'B00106_INITIAL_INTENT',operationId:v.scope.operationId,sourceCommit:v.config.sourceCommit,inputSha256:evidenceHash(B006_INPUT)});
 const bundle={kind:'B00106_SUCCESSOR_PHASE_BYTES_V1',version:1,phase:'initial',successorId:v.scope.operationId,sourceCommit:v.config.sourceCommit,reservationSha256:v.reservation.reservationSha256,
  capturedAt:new Date(v.now+1000).toISOString(),initialOutputAbsent:true,files:Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,b.toString('base64')])),
  filesSha256:Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,evidenceHash(b)]))};
 const args={bundle,phase:'initial',config:v.config,reservation:v.reservation};
 assert.throws(()=>inspectSuccessorNativePhase(args),/CONTINUATION_CONTEXT_REQUIRED/);
 const proof=inspectSuccessorNativePhase({...args,continuationContext:v.context});
 assert.equal(proof.parsed.native.runId,capture.runId);assert.equal(proof.parsed.report.outcome,'FAILED');
 assert.equal(proof.independentOriginAuthenticated,false);assert.ok(proof.continuationBindingSha256);
 for(const patch of [{newLeaseFenceHash:'c'.repeat(64)},{noEffectReceiptSha256:'c'.repeat(64)},{newClaimReceiptId:randomUUID()}])
  assert.throws(()=>inspectSuccessorNativePhase({...args,continuationContext:{...v.context,...patch}}),/B00106_/);
});
test('native result that reuses old run/session fails closed and never re-invokes',async t=>{
 const root=await mkdtemp(join(tmpdir(),'g3-continuation-replay-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const v=fixture();let calls=0;
 const invoke=async()=>{calls++;return {exitCode:0,uncertain:false,stdout:enc(fixtureNative(v.initial.report,'initial',{config:v.config,runId:G3_OLD_NATIVE_RUN,sessionId:G3_OLD_NATIVE_SESSION}))}};
 const opts={root,instruction:v.instruction,context:v.context,invoke,now:v.now};
 await assert.rejects(captureGeneration3ContinuationFixture(opts),/OLD_NATIVE_REPLAY/);
 await assert.rejects(captureGeneration3ContinuationFixture(opts),/OLD_NATIVE_REPLAY/);
 assert.equal(calls,1);assert.ok(!(await readdir(root)).some(n=>n.endsWith('native.receipt.json')));
});

test('DELL collector selects only continuation native filenames and never falls back to historical initial bytes',async t=>{
 const root=await mkdtemp(join(tmpdir(),'g3-continuation-collector-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const v=fixture(),dir=join(root,v.scope.operationId);await mkdir(dir);
 const intent=continuationNativeIntent(v.instruction,v.context,v.now),raw=enc(v.initial.workerRun);
 const nativeFiles={'instruction.json':enc(v.instruction),'native-intent.json':enc(intent),
  'native.stdout.json':raw,'native.capture.json':enc({...intent,kind:'B00106_NATIVE_CAPTURE',exitCode:0,uncertain:false,stdoutSha256:evidenceHash(raw)}),
  'native.receipt.json':raw};
 for(const [name,bytes] of Object.entries(nativeFiles)){
  await writeFile(join(dir,'initial-'+name),'historical-'+name);
  await writeFile(join(dir,'initial-continuation-'+name),bytes);
 }
 await writeFile(join(dir,'original.json'),B006_INPUT);
 await writeFile(join(dir,'attempt1.json'),v.initial.observation.artifactBytes);
 await writeFile(join(dir,'initial-intent.json'),enc({kind:'B00106_INITIAL_INTENT',operationId:v.scope.operationId,sourceCommit:v.config.sourceCommit,inputSha256:evidenceHash(B006_INPUT)}));
 const opts={phase:'initial-continuation',successorId:v.scope.operationId,root};
 const b=await readSuccessorDellPhase(opts);
 assert.equal(b.phase,'initial');assert.equal(b.filesSha256['initial-instruction.json'],evidenceHash(nativeFiles['instruction.json']));
 assert.equal(inspectSuccessorNativePhase({bundle:b,phase:'initial',config:v.config,reservation:v.reservation,continuationContext:v.context}).parsed.report.outcome,'FAILED');
 await rm(join(dir,'initial-continuation-native.stdout.json'));
 await assert.rejects(readSuccessorDellPhase(opts));
 assert.equal(await readFile(join(dir,'initial-native.stdout.json'),'utf8'),'historical-native.stdout.json');
});

test('live DELL wrapper defaults OFF and denies wrong platform, review and expired original consent',async()=>{
 const e={NODE_ENV:'development',AI_TASK_DEV_B00106_WORKER_EXECUTE:'true',B00106_GENERATION3_CONTINUATION_WORKER_ENABLED:'true',
 B00106_GENERATION3_CONTINUATION_REVIEW_PR:'574',B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:'a'.repeat(40),
 B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:'b'.repeat(40),B00106_GENERATION3_CONSENT_DEADLINE:G3_REPAIR.deadline};
 const at=Date.parse(G3_REPAIR.deadline)-1000;
 assert.equal(generation3ContinuationWorkerConfigured(e,'win32',at),true);
 assert.equal(generation3ContinuationWorkerConfigured(e,'linux',at),false);
 assert.equal(generation3ContinuationWorkerConfigured(e,'win32',at+1000),false);
 for(const k of Object.keys(e))assert.notEqual(generation3ContinuationWorkerConfigured({...e,[k]:undefined},'win32',at),true,k);
 await assert.rejects(runGeneration3ContinuationWorker(),/LIVE_DEFAULT_OFF/);
});
