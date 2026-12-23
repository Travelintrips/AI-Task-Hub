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
function fixture(now=Date.now(),includeInitial=true){
 const i=generation3Identity(),scope=scopeFor(i.bridgeJobId),config={...CONFIG,sourceCommit:G3_REPAIR.priorHead},task={...fixtureTask(scope),lease_until:new Date(now+600000).toISOString()};
 const reservation={parentBridgeId:i.parentBridgeId,successorId:i.bridgeJobId,reservationSha256:G3_REPAIR.reservationSha256};
 const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const base=workerInstruction({config,manifest,scope,phase:'initial',task,successorReservation:reservation,now});
 const context={reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,oldClaimReceiptId:randomUUID(),newClaimReceiptId:randomUUID(),oldLeaseFenceHash:'a'.repeat(64),newLeaseFenceHash:evidenceHash(task.lease_token),noEffectReceiptSha256:'b'.repeat(64)};
 const instruction=prepareGeneration3ContinuationInstruction(base,context,now);
 const initial=includeInitial?initialFixture({scope,config,task,issuedAt:base.release.issuedAt}):undefined;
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

test('renewed DELL handoff requires an administrator-pinned digest and exact independent review and lease',async()=>{
 const {buildGeneration3RenewalHandoff,inspectGeneration3RenewalHandoff}=await import('./b00106-generation3-continuation-worker.mjs');
 const {generation3ContinuationRenewalStatement,generation3ContinuationRenewalSettings}=await import('../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs');
 const at=Date.parse('2026-12-23T15:00:00.000Z'),iso=x=>new Date(x).toISOString(),v=fixture(at,false);
 const release={prNumber:575,candidateSha:'c'.repeat(40),mergeSha:'d'.repeat(40),baseSha:'9816e9d72b9813dc452719fbd2d628a772f7415e'};
 const statement=generation3ContinuationRenewalStatement({release,deadline:iso(at+3600000)});
 const core={kind:'B00106_G3_CONTINUATION_RENEWAL_REVIEW_BINDING_ONLY',statement,prNumber:576,approvalHead:'e'.repeat(40),reviewId:'5',reviewedAt:iso(at-1000),artifactSha256:evidenceHash(canonicalJson(statement)+'\n')};
 const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
 const review={kind:'B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY',candidateSha:'9d2e56791cd4286fe483b491f9ebae2f3ad3e084',mergeSha:release.baseSha,deadline:G3_REPAIR.deadline,githubReadAuthenticated:true,...ng,
 renewal:{...core,proofSha256:evidenceHash(core),githubReadAuthenticated:true,...ng}};
 const handoff=buildGeneration3RenewalHandoff(v.instruction,review,at),pin=evidenceHash(canonicalJson(handoff)+'\n');
 const e={NODE_ENV:'development',AI_TASK_DEV_B00106_WORKER_EXECUTE:'true',B00106_GENERATION3_CONTINUATION_WORKER_ENABLED:'true',
 B00106_GENERATION3_RUNTIME_REVIEW_HEAD:G3_REPAIR.priorHead,B00106_GENERATION3_CONSENT_HEAD:G3_REPAIR.consentHead,
 B00106_GENERATION3_REPAIR_REVIEW_PR:String(G3_REPAIR.repairPr),
 B00106_GENERATION3_CONSENT_DEADLINE:G3_REPAIR.deadline,B00106_GENERATION3_CONTINUATION_REVIEW_PR:'574',
 B00106_GENERATION3_CONTINUATION_REVIEW_HEAD:review.candidateSha,B00106_GENERATION3_CONTINUATION_REVIEW_MERGE:review.mergeSha,
 B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_PR:'575',B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_HEAD:release.candidateSha,
 B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_MERGE:release.mergeSha,B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_PR:'576',
 B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_HEAD:core.approvalHead,B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE:statement.deadline,
 B00106_GENERATION3_CONTINUATION_RENEWAL_HANDOFF_SHA256:pin};
 const settings=generation3ContinuationRenewalSettings(e),input={handoff,instruction:v.instruction,settings,expectedSha256:pin,now:at};
 assert.equal(generation3ContinuationWorkerConfigured(e,'win32',at),true);
 assert.equal(inspectGeneration3RenewalHandoff(input).grantsExecution,false);
 assert.equal(generation3ContinuationWorkerConfigured({...e,B00106_GENERATION3_CONTINUATION_RENEWAL_HANDOFF_SHA256:undefined},'win32',at),false);
 assert.equal(generation3ContinuationWorkerConfigured(e,'linux',at),false);
 assert.equal(generation3ContinuationWorkerConfigured(e,'win32',at+3600000),false);
 for(const change of [{expectedSha256:'0'.repeat(64)},{handoff:{...handoff,grantsExecution:true}},
 {instruction:{...v.instruction,continuation:{...v.context,newClaimReceiptId:randomUUID()}}},{now:at+3600000},
 {settings:{...settings,approvalHead:'f'.repeat(40)}}])
  assert.throws(()=>inspectGeneration3RenewalHandoff({...input,...change}));
 const forged={...handoff,grantsExecution:true};
 assert.throws(()=>inspectGeneration3RenewalHandoff({...input,handoff:forged,expectedSha256:evidenceHash(canonicalJson(forged)+'\n')}));
});
