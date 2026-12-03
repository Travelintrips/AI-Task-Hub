// Local in-memory protocol tests only: no network, hosted DB, OpenClaw or real credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  B005_INTERNAL_BASE,B005_EXTERNAL_ID,B005_ENQUEUE_SQL,B005_SOURCE_FILES,buildInitialSourceManifest,
  initialSourcePlan,initialPhase1Instruction,verifyInitialFailure,internalProducerClient,createInitialOrchestration,
} from './b00105-initial-orchestration.mjs';
import {B005_BATCH,B005_JOB,B005_SCENARIO,canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
import {failedFixture,SOURCE,NODE,ADMISSION} from './b00105-evidence-fixture.mjs';

const bridgeId='10000000-0000-4000-8000-000000000005',normalToken='20000000-0000-4000-8000-000000000005';
const dispatchToken='30000000-0000-4000-8000-000000000005',receiptId='40000000-0000-4000-8000-000000000005';
const at=Date.parse('2026-12-01T01:00:00.000Z');
const env={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',
  AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:B005_BATCH,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:'gpt02-dev-recovery',
  AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED:'true',AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID:ADMISSION,
  AI_TASK_DEV_B00105_INITIAL_EXECUTE:'true',AI_TASK_BRIDGE_TOKEN:'synthetic-producer-token-never-a-real-credential'};
const files=Object.fromEntries(B005_SOURCE_FILES.map(path=>[path,'// Synthetic source fixture: '+path+'\n']));
const manifest=buildInitialSourceManifest(SOURCE,files);
const plan=initialSourcePlan({sourceCommit:SOURCE,node:NODE,admissionId:ADMISSION,manifest});
const scope={batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:bridgeId,callbackId:'b00105-owner-'+bridgeId};
const ownerLink={...scope,status:'PENDING'};
const registration={accepted:true,created:true,task:{id:bridgeId,source:'OPENCLAW',external_id:B005_EXTERNAL_ID,status:'QUEUED',created_at:'2026-12-01T00:59:00.000Z'}};
function evidence(){
  const f=failedFixture(scope);
  const bytes=canonicalJson({kind:'B00105_CONTROLLED_FAILURE',scenarioId:B005_SCENARIO,operationId:bridgeId,sourceCommit:SOURCE,
    command:f.report.command,commandHash:f.report.commandHash,attempt:1,classification:'TRANSIENT',
    code:'CONTROLLED_TRANSIENT_EXIT75',exitCode:75,recordedAt:'2026-12-01T01:01:00.000Z'})+'\n';
  f.report.evidenceFile.sha256=evidenceHash(bytes);f.workerRun.result.payloads[0].text=JSON.stringify(f.report);
  return {workerRun:f.workerRun,observedEvidence:{path:f.report.evidenceFile.path,bytes,exitCode:75,secondAttemptAbsent:true}};
}
function fixture(overrides={}){
  const journal={value:null},calls=[];let clock=at;
  const request=async(method,path,body)=>{
    calls.push({method,path,body:structuredClone(body)});
    if(overrides.request){const result=await overrides.request(method,path,body);if(result!==undefined)return result;}
    if(path==='/api/bridge/jobs')return structuredClone(registration);
    if(path.includes('openclaw-batch-queue'))return {jobs:[{id:bridgeId,external_id:B005_EXTERNAL_ID,status:'QUEUED'}]};
    if(path.endsWith('/dispatch-claim'))return {batchId:B005_BATCH,jobKey:B005_JOB,leaseToken:dispatchToken};
    if(path.endsWith('/dispatch-confirm'))return {confirmed:true,batchId:B005_BATCH,jobKey:B005_JOB};
    if(path.endsWith('/claim'))return {accepted:true,task:{id:bridgeId,owner:'gpt02-dev',status:'RUNNING',lease_token:normalToken,lease_until:new Date(at+600000).toISOString()}};
    if(path.endsWith('/fail'))return {accepted:true,status:'FAILED',receiptId};
    throw Error('Unexpected synthetic request');
  };
  const options={env,plan,request,now:()=>clock,readPrivateState:async()=>structuredClone(journal.value),
    writePrivateState:async state=>{if(overrides.save)await overrides.save(state);journal.value=structuredClone(state);}};
  return {journal,calls,options,api:createInitialOrchestration(options),setClock:value=>{clock=value;}};
}
async function claimed(f){
  await f.api.register();await f.api.dispatch(ownerLink);return f.api.claim();
}

test('source manifest binds exact bytes and exact dependency list; instruction carries no authority',()=>{
  assert.equal(manifest.files.length,5);
  assert.notEqual(buildInitialSourceManifest(SOURCE,{...files,[B005_SOURCE_FILES[0]]:'changed'}).files[0].sha256,manifest.files[0].sha256);
  assert.throws(()=>buildInitialSourceManifest(SOURCE,{...files,'unreviewed.mjs':'extra'}),/SOURCE_FILES_REQUIRED/);
  assert.throws(()=>initialSourcePlan({...plan,manifest:{...manifest,sourceCommit:'b'.repeat(40)}}),/SOURCE_PLAN_REQUIRED/);
  assert.throws(()=>initialSourcePlan({...plan,manifest:{...manifest,files:[...manifest.files].reverse()}}),/SOURCE_PLAN_REQUIRED/);
  const instruction=initialPhase1Instruction(plan,bridgeId);
  assert.equal(instruction.callbackId,scope.callbackId);
  assert.equal(instruction.command.cwd,plan.sourceRoot);
  assert.equal(instruction.sourcePlan.manifestSha256,evidenceHash(canonicalJson(manifest)+'\n'));
  assert.ok(instruction.instructions.some(x=>x.includes('once')));
  assert.ok(!JSON.stringify(instruction).includes(env.AI_TASK_BRIDGE_TOKEN));
  assert.ok(!JSON.stringify(instruction).includes(normalToken));
  assert.equal(B005_ENQUEUE_SQL,"SELECT public.autonomous_batch_enqueue_verified_successor('"+B005_BATCH+"'::uuid,'B001-04','B001-05') AS enqueued;");
});
test('default-off and wrong admission stop before state, network or worker work',()=>{
  for(const bad of [{...env,AI_TASK_DEV_B00105_INITIAL_EXECUTE:undefined},{...env,APP_ENV:'production'},
    {...env,AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED:undefined},{...env,AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID:'another-admission'}]){
    assert.throws(()=>createInitialOrchestration({env:bad,plan,readPrivateState:()=>assert.fail(),writePrivateState:()=>assert.fail(),request:()=>assert.fail()}),/EXECUTION_DISABLED/);
  }
});
test('registration is idempotent and returns official receipt plus stable Owner callback only',async()=>{
  const f=fixture(),first=await f.api.register(),second=await f.api.register();
  assert.deepEqual(first,second);assert.deepEqual(first.registrationReceipt,registration);
  assert.equal(first.plan.callbackId,scope.callbackId);assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].body.idempotencyKey,B005_EXTERNAL_ID);
  assert.ok(!f.calls.some(x=>/claim|fail|dispatch/.test(x.path)));
  assert.ok(!JSON.stringify(first).includes(env.AI_TASK_BRIDGE_TOKEN));
});
test('Owner link mismatch stops before dispatch; successful path retains private leases only on VPS',async()=>{
  const f=fixture();await f.api.register();
  await assert.rejects(f.api.dispatch({...ownerLink,callbackId:'wrong'}),/OWNER_LINK_READBACK_REQUIRED/);
  assert.equal(f.calls.length,1);
  await f.api.dispatch(ownerLink);const first=await f.api.claim(),again=await f.api.claim();
  assert.equal(first.stage,'NORMAL_LEASE_HELD');assert.equal(first.phase1.bridgeJobId,bridgeId);
  assert.equal(again.stage,'NORMAL_LEASE_ALREADY_HELD');assert.equal(again.phase1,undefined);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/claim')).length,1);
  assert.equal(f.journal.value.normal.task.lease_token,normalToken);
  assert.equal(f.journal.value.dispatch.leaseToken,dispatchToken);
  for(const value of [first,again])for(const secret of [normalToken,dispatchToken,env.AI_TASK_BRIDGE_TOKEN])assert.ok(!JSON.stringify(value).includes(secret));
});
test('unknown normal claim cannot be retried after coordinator recreation',async()=>{
  const f=fixture({request:async(_method,path)=>{if(path.endsWith('/claim'))throw Error('synthetic lost response');}});
  await f.api.register();await f.api.dispatch(ownerLink);
  await assert.rejects(f.api.claim(),/lost response/);
  const restarted=createInitialOrchestration(f.options);
  await assert.rejects(restarted.claim(),/NORMAL_CLAIM_UNCERTAIN_RECONCILE/);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/claim')).length,1);
});
test('unknown dispatch confirm cannot acquire another dispatch lease',async()=>{
  const f=fixture({request:async(_method,path)=>{if(path.endsWith('/dispatch-confirm'))throw Error('synthetic lost confirm');}});
  await f.api.register();await assert.rejects(f.api.dispatch(ownerLink),/lost confirm/);
  await assert.rejects(createInitialOrchestration(f.options).dispatch(ownerLink),/DISPATCH_UNCERTAIN_RECONCILE/);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/dispatch-claim')).length,1);
});
test('durable intent must succeed before any request',async()=>{
  const f=fixture({save:async()=>{throw Error('synthetic storage failure');}});
  await assert.rejects(f.api.register(),/storage failure/);assert.equal(f.calls.length,0);
});
test('failed evidence must match actual bytes, measured exit, initial attempt and pinned command',()=>{
  const original=evidence();
  assert.equal(verifyInitialFailure(plan,scope,original.workerRun,original.observedEvidence).report.failure.exitCode,75);
  for(const changed of [{...original.observedEvidence,bytes:original.observedEvidence.bytes+' '},
    {...original.observedEvidence,exitCode:0},{...original.observedEvidence,secondAttemptAbsent:false}]){
    assert.throws(()=>verifyInitialFailure(plan,scope,original.workerRun,changed),/OBSERVED_FAILURE_REQUIRED/);
  }
  assert.throws(()=>verifyInitialFailure({...plan,sourceCommit:'b'.repeat(40)},scope,original.workerRun,original.observedEvidence),/INITIAL_SOURCE_MISMATCH/);
  const noNative=structuredClone(original.workerRun);delete noNative.result.meta;
  assert.throws(()=>verifyInitialFailure(plan,scope,noNative,original.observedEvidence),/NATIVE_RECEIPT_REQUIRED/);
});
test('real-shaped failure delivery is stable, replay-safe and never clears the normal lease',async()=>{
  const f=fixture();await claimed(f);const until=f.journal.value.normal.task.lease_until,input=evidence();
  const first=await f.api.reportFailure(input),second=await f.api.reportFailure(input);
  assert.deepEqual(first,second);assert.equal(first.ownerCheckpointInput.failureReceiptId,receiptId);
  assert.equal(first.ownerCheckpointInput.callbackId,scope.callbackId);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/fail')).length,1);
  assert.equal(f.journal.value.normal.task.lease_until,until);
  const sent=f.calls.find(x=>x.path.endsWith('/fail')).body;
  assert.equal(sent.eventId,'b00105-worker-failed:'+input.workerRun.runId);
  assert.equal(sent.leaseToken,normalToken);assert.equal(sent.owner,'gpt02-dev');
  assert.ok(!JSON.stringify(first).includes(normalToken));assert.ok(!JSON.stringify(first).includes(dispatchToken));
  assert.ok(!f.calls.some(x=>/\/ack|\/result|\/renew/.test(x.path)));
  await assert.rejects(f.api.reportFailure(evidence()),/CHANGED_FAILURE_REJECTED/);
});
test('expired normal lease stops fail report; the module never renews or fabricates expiry',async()=>{
  const f=fixture();await claimed(f);f.setClock(at+600001);
  await assert.rejects(f.api.reportFailure(evidence()),/NORMAL_LEASE_EXPIRED/);
  assert.equal(f.calls.filter(x=>x.path.endsWith('/fail')).length,0);
});
test('unknown or unexpected duplicate failure requires reconciliation without a second POST',async()=>{
  for(const response of [null,{accepted:true,duplicate:true,receiptId}]){
    const f=fixture({request:async(_method,path)=>{if(path.endsWith('/fail')){if(!response)throw Error('synthetic uncertain fail');return response;}}});
    await claimed(f);const input=evidence();
    await assert.rejects(f.api.reportFailure(input),/uncertain fail|FAILURE_RECEIPT_RECONCILE/);
    await assert.rejects(createInitialOrchestration(f.options).reportFailure(input),/FAILURE_DELIVERY_UNCERTAIN_RECONCILE/);
    assert.equal(f.calls.filter(x=>x.path.endsWith('/fail')).length,1);
  }
});
test('producer transport is fixed loopback, never follows redirects, retries, or exposes diagnostics',async()=>{
  const calls=[];
  const request=internalProducerClient(env,{fetchImpl:async(url,options)=>{calls.push({url,options});return {ok:true,status:200,text:async()=>JSON.stringify(registration)};}});
  await request('POST','/api/bridge/jobs',{source:'OPENCLAW'});
  assert.equal(calls[0].url,B005_INTERNAL_BASE+'/api/bridge/jobs');assert.equal(calls[0].options.redirect,'manual');
  assert.equal(calls[0].options.headers.Cookie,undefined);
  for(const path of ['https://other.invalid/api/bridge/jobs','/api/bridge/jobs/'+bridgeId+'/ack','/api/bridge/jobs/'+bridgeId+'/result',
    '/api/autonomous-batches/'+B005_BATCH+'/jobs/'+B005_JOB+'/bridge-link']){
    await assert.rejects(request('POST',path,{}),/PATH_DENIED/);
  }
  assert.equal(calls.length,1);
  let attempts=0;
  const uncertain=internalProducerClient(env,{fetchImpl:async()=>{attempts++;throw Error(env.AI_TASK_BRIDGE_TOKEN);}});
  await assert.rejects(uncertain('POST','/api/bridge/jobs',{}),e=>e.message==='B00105_DELIVERY_UNCERTAIN_RECONCILE');
  assert.equal(attempts,1);
  const redirect=internalProducerClient(env,{fetchImpl:async()=>({ok:false,status:302})});
  await assert.rejects(redirect('POST','/api/bridge/jobs',{}),/HTTP_302/);
});
