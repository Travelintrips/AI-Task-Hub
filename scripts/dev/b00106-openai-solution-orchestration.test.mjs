// Synthetic protocol adapter tests: no native worker, HTTP server, credential or hosted DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {B006_BATCH,B006_JOB,B006_WORKER,B006_PROJECT,scopeFor,canonicalJson,evidenceHash,sealProof,parseInitialFailure,parseSolver,parseExecution,functionalSummary,artifactPath} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {CONFIG,initialFixture,solverFixture,executionFixture} from './b00106-evidence-fixture.mjs';
import {POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_SOURCE_FILES,B006_EXTERNAL_ID,sourceManifest,sourcePlan,producerClient,workerInstruction,createB006Coordinator,receiverAck,assertBudget} from './b00106-openai-solution-orchestration.mjs';

const manifest=sourceManifest(CONFIG.sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(path=>[path,'Synthetic source bytes: '+path])));
function harness(options={}) {
  let entry={found:false},locked=false,clock=Date.now(),official={},staged=null;
  const calls=[],native=[],observed={},writes=[],scope=scopeFor(randomUUID());
  const tasks={initial:{id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),lease_until:new Date(clock+600000).toISOString()},
    remedial:{id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),lease_until:new Date(clock+900000).toISOString()}};
  const store={readEntry:async()=>structuredClone(entry),writeState:async value=>{entry={found:true,value:structuredClone(value)};writes.push(structuredClone(value));},
    withLock:async fn=>{assert.equal(locked,false);locked=true;try{return await fn();}finally{locked=false;}}};
  const preflight=()=>({scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope,config:CONFIG,bridgeStatus:official.execution?'WAITING_FOR_ACK':official.failure?'FAILED':'RUNNING',callbackRecorded:!!official.execution,
    recoveryEligible:options.eligible!==false,leaseExpiresAt:tasks.initial.lease_until,proofs:structuredClone(official)});
  const request=async(method,path,body)=>{
    calls.push({method,path,body:structuredClone(body)});
    if(method==='GET')return preflight();
    const key=path==='/api/bridge/jobs'?'register':path.endsWith('/dispatch-claim')?'dispatch-claim':path.endsWith('/dispatch-confirm')?'dispatch-confirm':
      path.endsWith('/openai-solution-claim')?'solution-claim':path.endsWith('/claim')?'initial-claim':
      path.endsWith('/openai-solution-failure')?'failure':path.endsWith('/openai-solution-plan')?'solution':'result';
    assert.equal(entry.value.steps[key].intent,true,'durable intent must precede POST');
    let result;
    if(key==='register')result={accepted:true,task:{id:scope.bridgeJobId,source:'OPENCLAW',external_id:B006_EXTERNAL_ID,status:'QUEUED'}};
    else if(key==='dispatch-claim')result={batchId:B006_BATCH,jobKey:B006_JOB,leaseToken:randomUUID()};
    else if(key==='dispatch-confirm')result={batchId:B006_BATCH,jobKey:B006_JOB,confirmed:true};
    else if(key==='initial-claim')result={accepted:true,task:tasks.initial};
    else if(key==='solution-claim')result={accepted:true,task:tasks.remedial,failureProof:official.failure,config:CONFIG};
    else {
      const kind=key==='failure'?'failure':key==='solution'?'solution':'execution';
      const parsed=key==='failure'?parseInitialFailure(body,scope,CONFIG):key==='solution'?parseSolver(body,scope,CONFIG,official.failure):parseExecution(body,scope,CONFIG,official.failure,official.solution);
      const inputHash=evidenceHash({native:parsed.native,observation:body.observation,leaseFenceHash:evidenceHash(body.leaseToken)}),receiptId=randomUUID();
      const extra=key==='failure'?{normalClaimReceiptId:randomUUID(),failureReceiptId:receiptId,observation:body.observation,previousCheckpoint:'Synthetic history'}:
        key==='solution'?{solution:parsed.solution,solutionBytes:parsed.solutionBytes,solutionHash:parsed.solutionHash,failureProofHash:official.failure.proofHash,claimReceiptId:randomUUID()}:
        {observation:body.observation,failureProofHash:official.failure.proofHash,solutionProofHash:official.solution.proofHash,claimReceiptId:randomUUID(),resultReceiptId:receiptId,summary:functionalSummary(parsed,official.failure,official.solution)};
      official[kind]=sealProof('B00106_'+kind.toUpperCase()+'_PROOF',{...scope,...CONFIG,recordedAt:new Date(clock).toISOString(),native:parsed.native,report:parsed.report,leaseFenceHash:evidenceHash(body.leaseToken),inputHash,...extra});
      result={recorded:true,status:kind==='execution'?'WAITING_FOR_ACK':'FAILED',proof:official[kind],...(key==='failure'?{failureReceiptId:receiptId}:key==='result'?{receiptId}:{})};
    }
    if(options.uncertain===key)throw Error('B00106_TRANSPORT_UNCERTAIN_RECONCILE');
    return structuredClone(result);
  };
  const fixture=instruction=>{
    const phase=instruction.phase,task=phase==='initial'?tasks.initial:tasks.remedial,args={scope,config:CONFIG,task,issuedAt:instruction.release.issuedAt};
    const result=phase==='initial'?initialFixture(args):phase==='solve'?solverFixture(official.failure,args):executionFixture(official.failure,official.solution,args);
    assert.equal(result.report.release.releaseHash,instruction.release.releaseHash);return {workerRun:result.workerRun,observation:result.observation};
  };
  const invokeWorker=async instruction=>{
    assert.equal(entry.value.steps['native-'+instruction.phase].intent,true,'durable native intent must precede adapter');
    native.push(structuredClone(instruction));
    assert.ok(!JSON.stringify(instruction).includes(tasks.initial.lease_token));assert.ok(!JSON.stringify(instruction).includes(tasks.remedial.lease_token));
    if(options.nativeUncertain===instruction.phase)throw Error('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE');
    observed[instruction.phase]=fixture(instruction);
    return options.pending?{pending:true,phase:instruction.phase}:observed[instruction.phase];
  };
  let stageCalls=0;
  const coordinator=createB006Coordinator({config:CONFIG,manifest,store,request,invokeWorker,observeWorker:async(_phase,capture)=>capture,now:()=>clock,
    stageSolutionFile:async value=>{
      assert.equal(entry.value.steps['stage-solution'].intent,true);stageCalls++;staged=structuredClone(value);
      if(options.stageUncertain)throw Error('B00106_SOLUTION_FILE_READBACK_REQUIRED');return {path:value.path,sha256:value.sha256};
    },readSolutionFile:async()=>options.badReadback?{path:staged.path,sha256:'f'.repeat(64)}:{path:staged.path,sha256:staged.sha256}});
  const prepare=async()=>{await coordinator.register();await coordinator.dispatch({...scope,status:'PENDING'});};
  return {coordinator,calls,native,observed,writes,tasks,scope,options,preflight,prepare,store,fixture,
    get entry(){return entry;},set entry(value){entry=structuredClone(value);},get staged(){return staged;},get stageCalls(){return stageCalls;},get official(){return official;},set clock(value){clock=value;}};
}

test('current acquired lease and explicit release are present from the first handoff without private authority',async()=>{
  const h=harness();await h.prepare();await h.coordinator.initial();
  const i=h.native[0];assert.equal(i.release.authorization,'EXECUTE_SCOPED_DEV_QA_NOW');assert.equal(i.release.phase,'initial');
  assert.equal(i.release.leaseExpiresAt,h.tasks.initial.lease_until);assert.equal(i.release.leaseFenceHash,evidenceHash(h.tasks.initial.lease_token));
  assert.match(i.instructions[0],/OTORISASI EKSEKUSI SUDAH AKTIF/);assert.equal(i.config.sourceCommit,CONFIG.sourceCommit);
  assert.deepEqual(h.calls.filter(x=>x.method==='POST').map(x=>x.path.split('/').at(-1)),['jobs','dispatch-claim','dispatch-confirm','claim','openai-solution-failure']);
});
test('post-native signed failure creates a distinct solver/execute instruction without inventing the original native run',()=>{
 const scope=scopeFor(randomUUID()),now=Date.now();
 const task={id:scope.bridgeJobId,status:'RUNNING',owner:B006_WORKER,
  lease_token:randomUUID(),lease_until:new Date(now+900000).toISOString()};
 const proof={kind:'B00106_POSTNATIVE_FAILURE_PROOF',...scope,
  sourceCommit:CONFIG.sourceCommit,proofHash:'a'.repeat(64),
  generationId:randomUUID(),originalNativeRunId:POSTNATIVE_RUN,
  anchorSha256:'d'.repeat(64),
  native:{kind:'B00106_SIGNED_NATIVE_RUN_REFERENCE',runId:randomUUID()},
  report:{kind:'B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT',
   inputSha256:evidenceHash('\uFEFF'+ '{"schemaVersion":1,"qaJob":"B001-06","items":[{"id":"qa-001","value":"ready"}]}\n'),
   failureCode:'JSON_PARSE_ERROR'}};
 const solve=workerInstruction({config:CONFIG,manifest,scope,phase:'solve',task,
  failureProof:proof,now});
 assert.equal(solve.failureProof.kind,'B00106_POSTNATIVE_FAILURE_PROOF');
 assert.equal(solve.failureProof.native.result,undefined);
 assert.equal(solve.resultContract.solution.failureProofHash,proof.proofHash);
 assert.equal(solve.resultContract.solution.inputSha256,proof.report.inputSha256);
 assert.ok(solve.openClaw.sessionKey.endsWith('-signed-postnative-'+proof.generationId));
 const solutionProof={kind:'B00106_SOLUTION_PROOF',solution:{action:'STRIP_UTF8_BOM_TO_NEW_FILE'},
  proofHash:'b'.repeat(64),solutionHash:'c'.repeat(64),solutionBytes:'synthetic'};
 const execute=workerInstruction({config:CONFIG,manifest,scope,phase:'execute',task,
  failureProof:proof,solutionProof,now});
 assert.ok(execute.openClaw.sessionKey.endsWith('-signed-postnative-'+proof.generationId));
 assert.equal(execute.resultContract.failureProofHash,proof.proofHash);
 for(const broken of [
  {...proof,report:{...proof.report,inputSha256:'f'.repeat(64)}},
  {...proof,native:{...proof.native,kind:'B00106_FABRICATED_LEGACY_WORKER_RUN'}},
  {...proof,native:{...proof.native,runId:'not-a-uuid'}},
  {...proof,sourceCommit:'f'.repeat(40)},
  {...proof,proofHash:'not-a-hash'},
  {...proof,originalNativeRunId:randomUUID()},
  {...proof,anchorSha256:'not-a-hash'},
  {...proof,generationId:'bad'}
 ])assert.throws(()=>workerInstruction({config:CONFIG,manifest,scope,phase:'solve',
   task,failureProof:broken,now}),/B00106_SIGNED_POSTNATIVE_FAILURE_CONTEXT_REQUIRED/);
});
test('full synthetic adapter chain keeps one job, exact solver file, three native phases and cached completion',async()=>{
  const h=harness();await h.prepare();await h.coordinator.initial();await h.coordinator.solve();const done=await h.coordinator.execute();
  assert.equal(done.status,'WAITING_FOR_ACK');assert.deepEqual(h.native.map(x=>x.phase),['initial','solve','execute']);
  assert.ok(h.native.every(x=>x.bridgeJobId===h.scope.bridgeJobId));assert.equal(new Set(Object.values(h.observed).map(x=>x.workerRun.runId)).size,3);
  assert.equal(h.staged.bytes,h.official.solution.solutionBytes);assert.equal(evidenceHash(h.staged.bytes),h.official.solution.solutionHash);
  assert.equal(h.native[2].release.leaseFenceHash,h.native[1].release.leaseFenceHash);assert.notEqual(h.native[0].release.leaseFenceHash,h.native[1].release.leaseFenceHash);
  const count=h.calls.length;assert.deepEqual(await h.coordinator.execute(),done);assert.equal(h.calls.length,count);assert.equal(h.stageCalls,1);assert.equal(h.native.length,3);
});
test('existing JSON null, false, arrays and malformed journal entries fail closed before any request',async()=>{
  const clean=harness();await clean.coordinator.register();const valid=clean.entry;
  const broken=[null,false,0,'',[],{}, {...valid.value,steps:null}, {...valid.value,steps:{register:null}},
    {...valid.value,steps:{register:false}}, {...valid.value,steps:{register:{...valid.value.steps.register,result:false}}},
    {...valid.value,steps:{extra:{...valid.value.steps.register}}}, {...valid.value,steps:{'native-initial':{...valid.value.steps.register,instruction:{}}}}];
  for(const value of broken){const h=harness();h.entry={found:true,value};await assert.rejects(h.coordinator.register(),/B00106_PRIVATE_/);assert.equal(h.calls.length,0);assert.equal(h.writes.length,0);}
  for(const value of [null,{},false,{found:false,value:null},{found:true}]){const h=harness();h.entry=value;await assert.rejects(h.coordinator.inspect(),/B00106_PRIVATE_ENTRY/);assert.equal(h.calls.length,0);}
});
test('uncertain registration or claim is never retried; durable intent survives restart',async()=>{
  for(const key of ['register','initial-claim','solution-claim']){
    const h=harness({uncertain:key});const fn=key==='register'?()=>h.coordinator.register():key==='initial-claim'?()=>h.coordinator.initial():()=>h.coordinator.solve();
    if(key!=='register')await h.prepare();if(key==='solution-claim')await h.coordinator.initial();
    await assert.rejects(fn(),/TRANSPORT_UNCERTAIN/);const calls=h.calls.length;h.options.uncertain=null;
    await assert.rejects(fn(),/B00106_UNRESOLVED_/);assert.equal(h.calls.length,calls);assert.equal(h.native.length,key==='solution-claim'?1:0);
  }
});
test('uncertain failure, plan and result reconcile only their actual readback without another POST',async()=>{
  for(const key of ['failure','solution','result']){
    const h=harness({uncertain:key});await h.prepare();if(key!=='failure')await h.coordinator.initial();if(key==='result')await h.coordinator.solve();
    const fn=key==='failure'?()=>h.coordinator.initial():key==='solution'?()=>h.coordinator.solve():()=>h.coordinator.execute();
    await assert.rejects(fn(),/TRANSPORT_UNCERTAIN/);const posts=h.calls.filter(x=>x.method==='POST').length,runs=h.native.length;
    const reconciled=await fn();assert.equal(reconciled.duplicate,true);assert.equal(h.calls.filter(x=>x.method==='POST').length,posts);assert.equal(h.native.length,runs);
  }
});
test('pending native handoff stops duplicate invocation and accepts only the exact observed release',async()=>{
  const h=harness({pending:true});await h.prepare();assert.equal((await h.coordinator.initial()).pending,true);
  await assert.rejects(h.coordinator.initial(),/NATIVE_DELIVERY_UNCERTAIN/);assert.equal(h.native.length,1);
  const wrong=initialFixture({scope:h.scope,task:{...h.tasks.initial,lease_token:randomUUID()}});
  await assert.rejects(h.coordinator.observe('initial',wrong),/NATIVE_RELEASE_MISMATCH/);
  await h.coordinator.observe('initial',h.observed.initial);await h.coordinator.initial();assert.equal(h.native.length,1);assert.ok(h.official.failure);
  await h.coordinator.observe('initial',h.observed.initial);
  const different=structuredClone(h.observed.initial);different.workerRun.result.payloads[0].text+=' ';
  await assert.rejects(h.coordinator.observe('initial',different),/NATIVE_RECONCILIATION_CONFLICT/);
});
test('uncertain native delivery without capture cannot reopen a model invocation',async()=>{
  const h=harness({nativeUncertain:'initial'});await h.prepare();await assert.rejects(h.coordinator.initial(),/NATIVE_DELIVERY_UNCERTAIN/);
  h.options.nativeUncertain=null;await assert.rejects(h.coordinator.initial(),/NATIVE_DELIVERY_UNCERTAIN/);assert.equal(h.native.length,1);assert.equal(h.official.failure,undefined);
});
test('waiting for natural expiry is read-only and insufficient lease time never creates a next phase intent',async()=>{
  const h=harness({eligible:false});await h.prepare();await h.coordinator.initial();const posts=h.calls.filter(x=>x.method==='POST').length;
  assert.equal((await h.coordinator.solve()).waiting,true);assert.equal(h.calls.filter(x=>x.method==='POST').length,posts);assert.equal(h.native.length,1);
  h.options.eligible=true;await h.coordinator.solve();h.clock=Date.parse(h.tasks.remedial.lease_until)-359999;
  await assert.rejects(h.coordinator.execute(),/INSUFFICIENT_LEASE_BUDGET/);assert.equal(h.stageCalls,0);assert.equal(h.native.length,2);assert.equal(h.entry.value.steps['native-execute'],undefined);
  assert.ok(h.calls.every(x=>!x.path.endsWith('/renew')));
});
test('uncertain solution file delivery uses independent exact-byte readback and never rewrites or reruns solver',async()=>{
  const h=harness({stageUncertain:true,badReadback:true});await h.prepare();await h.coordinator.initial();await h.coordinator.solve();
  await assert.rejects(h.coordinator.execute(),/SOLUTION_FILE_READBACK_REQUIRED/);await assert.rejects(h.coordinator.execute(),/SOLUTION_FILE_READBACK_REQUIRED/);
  assert.equal(h.stageCalls,1);assert.equal(h.native.length,2);h.options.badReadback=false;
  await h.coordinator.execute();assert.equal(h.stageCalls,1);assert.equal(h.native.length,3);assert.equal(h.staged.path,artifactPath(h.scope,'solution.json'));
});
test('independent receiver re-parses all three actual observations and cannot be the original worker',async()=>{
  const h=harness();await h.prepare();await h.coordinator.initial();await h.coordinator.solve();await h.coordinator.execute();
  const args={preflight:h.preflight(),observed:h.observed,receiver:'synthetic-independent-receiver'};
  const ack=receiverAck(args);assert.equal(ack.callbackId,h.scope.callbackId);assert.equal(ack.eventId,'b00106-receiver:'+h.observed.execute.workerRun.runId);
  assert.throws(()=>receiverAck({...args,receiver:B006_WORKER}),/INDEPENDENT_RECEIVER/);
  assert.throws(()=>receiverAck({...args,observed:{...h.observed,solve:null}}));
  const changed=structuredClone(h.observed);changed.solve.workerRun.result.payloads[0].text+=' ';
  assert.throws(()=>receiverAck({...args,observed:changed}),/RECEIVER_OBSERVATION_MISMATCH/);
});
test('producer adapter is default-off, fixed-loopback, and cannot acquire Owner, ACK or renewal authority',async()=>{
  const env={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_EXECUTE:'true',AI_TASK_DEV_B00106_PROJECT_REF:B006_PROJECT,
    AI_TASK_DEV_B00106_RELEASE_ID:CONFIG.releaseId,AI_TASK_DEV_B00106_SOURCE_COMMIT:CONFIG.sourceCommit,AI_TASK_DEV_B00106_OPENAI_MODEL:CONFIG.model,AI_TASK_DEV_B00106_NODE_BIN:CONFIG.node,AI_TASK_BRIDGE_TOKEN:'synthetic-fixture-credential-never-real'};
  assert.throws(()=>producerClient({...env,AI_TASK_DEV_B00106_EXECUTE:'false'}),/EXECUTION_DISABLED/);
  let calls=0;const id=randomUUID(),request=producerClient(env,{getBridgeId:async()=>id,fetchImpl:async(url,init)=>{calls++;assert.ok(url.startsWith('http://127.0.0.1:18181/api/'));assert.equal(init.redirect,'manual');return {ok:true,text:async()=>'{"accepted":true}'};}});
  for(const path of ['/api/bridge/jobs/'+id+'/ack','/api/bridge/jobs/'+id+'/renew','/api/autonomous-batches/'+B006_BATCH+'/jobs/'+B006_JOB+'/accept-verified-bridge','https://external.invalid'])await assert.rejects(request('POST',path,{}),/PRODUCER_PATH_DENIED/);
  assert.equal(calls,0);await request('POST','/api/bridge/jobs/'+id+'/claim',{});assert.equal(calls,1);
});
