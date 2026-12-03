import test from 'node:test';
import assert from 'node:assert/strict';
import {FILES,canonicalJson,sha256,reconcileDeliveredDispatch} from './b00106-dispatch-delivery-reconcile.mjs';

// Isolated in-memory custody and GET responses only; no runtime, journal, credentials or DELL access.
const NOW=Date.parse('2026-12-03T12:00:00.000Z');
const at=delta=>new Date(NOW+delta).toISOString();
const bytes=value=>Buffer.from(canonicalJson(value)+'\n');
const code=suffix=>error=>error?.message==='B00106_DISPATCH_RECONCILE_'+suffix;
const clone=value=>structuredClone(value);

function fixture() {
  const scope={batchId:'11111111-1111-4111-8111-111111111111',jobKey:'B001-06',
    bridgeJobId:'22222222-2222-4222-8222-222222222222',callbackId:'b00106-owner-22222222-2222-4222-8222-222222222222',
    operationId:'22222222-2222-4222-8222-222222222222'};
  const config={releaseId:'isolated-dispatch-test',sourceCommit:'6'.repeat(40),provider:'openai',model:'gpt-6-astra',node:'C:\\unit-only\\node.exe'};
  const externalId='batch:'+scope.batchId+':job:'+scope.jobKey;
  const pins={scope,config,helperCommit:'7'.repeat(40),helperSha256:'8'.repeat(64),planHash:'9'.repeat(64)};
  const plan={config,manifest:{kind:'ISOLATED_SYNTHETIC_SOURCE'}};
  const journal={version:1,planHash:pins.planHash,steps:{
    register:{intent:true,inputHash:sha256({externalId}),requestedAt:at(-60000),result:{accepted:true,task:{id:scope.bridgeJobId,source:'OPENCLAW',external_id:externalId,status:'QUEUED'}}},
    'dispatch-claim':{intent:true,inputHash:sha256(scope),requestedAt:at(-30000),error:'B00106_HTTP_409'},
  }};
  const owner={batchId:scope.batchId,jobKey:scope.jobKey,bridgeJobId:scope.bridgeJobId,callbackId:scope.callbackId,status:'PENDING'};
  const db={kind:'B00106_DISPATCH_DELIVERY_READBACK',version:1,verifier:'cst-dev-independent-source-verifier',scope,observedAt:at(-10000),
    batch:{status:'PENDING',evidenceCount:0,bridgeJobId:scope.bridgeJobId,callbackId:scope.callbackId},
    bridge:{id:scope.bridgeJobId,source:'OPENCLAW',externalId,status:'QUEUED',owner:null,leasePresent:false,leaseUntil:null,callbackId:null,
      callbackReceivedAt:null,resultVerifiedAt:null,createdAt:at(-55000)},
    outbox:{status:'DELIVERED',triggerJobKey:'B001-05',leasePresent:true,leaseUntil:null,createdAt:at(-50000),deliveredAt:at(-40000)},
    receipts:[{id:'33333333-3333-4333-8333-333333333333',kind:'JOB_CREATED',sender:'OPENCLAW',receivedAt:at(-55000)}]};
  const release={kind:'B00106_DISPATCH_RECONCILIATION_RELEASE',version:1,authorization:'ROOT_REVIEWED_DISPATCH_ADOPTION_ONLY',scope,
    sourceCommit:config.sourceCommit,helperCommit:pins.helperCommit,helperSha256:pins.helperSha256,issuedAt:at(-5000),expiresAt:at(60000)};
  const files=new Map([[FILES.plan,bytes(plan)],[FILES.state,bytes(journal)],[FILES.owner,bytes(owner)],[FILES.db,bytes(db)],[FILES.release,bytes(release)]]);
  const queue={jobs:[{id:scope.bridgeJobId,external_id:externalId,status:'QUEUED'}]};
  const preflight={scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope,config,workerId:'gpt02-dev',batchStatus:'PENDING',bridgeStatus:'QUEUED',
    leaseExpiresAt:null,callbackRecorded:false,receiverVerified:false,recoveryEligible:false,proofs:{}};
  const h={scope,config,pins,files,queue,preflight,clock:NOW,reads:[],gets:[],writes:[],stateWrites:0,runtimeChecks:0};
  h.seal=()=>{
    pins.beforeJournalSha256=sha256(files.get(FILES.state));pins.ownerLinkSha256=sha256(files.get(FILES.owner));
    const r=JSON.parse(files.get(FILES.release));
    Object.assign(r,{beforeJournalSha256:pins.beforeJournalSha256,ownerLinkSha256:pins.ownerLinkSha256,
      planSha256:sha256(files.get(FILES.plan)),dbReadbackSha256:sha256(files.get(FILES.db))});
    files.set(FILES.release,bytes(r));
  };
  h.edit=(name,edit,repin=true)=>{const value=JSON.parse(files.get(name));edit(value);files.set(name,bytes(value));if(repin)h.seal();};
  let tail=Promise.resolve();
  h.deps={
    withLock:async fn=>{const previous=tail;let unlock;tail=new Promise(resolve=>{unlock=resolve;});await previous;try{return await fn();}finally{unlock();}},
    read:async name=>{h.reads.push(name);return files.has(name)?{found:true,bytes:Buffer.from(files.get(name))}:{found:false};},
    writeExclusive:async(name,value)=>{if(files.has(name))throw Error('synthetic exclusive conflict');h.writes.push(name);files.set(name,Buffer.from(value));},
    writeState:async(value,expected)=>{if(sha256(files.get(FILES.state))!==expected)throw Error('B00106_DISPATCH_RECONCILE_JOURNAL_RACE');h.stateWrites++;files.set(FILES.state,Buffer.from(value));},
    get:async path=>{h.gets.push(path);if(path==='/api/bridge/dev/openclaw-batch-queue?batchId='+scope.batchId)return clone(queue);
      if(path==='/api/bridge/dev/batches/'+scope.batchId+'/jobs/'+scope.jobKey+'/openai-solution-preflight')return clone(preflight);
      assert.fail('unexpected transport path');},
    assertRuntime:async()=>{h.runtimeChecks++;},now:()=>h.clock,
  };
  h.seal();
  return h;
}
const run=h=>reconcileDeliveredDispatch(h.deps,h.pins);
function untouched(h,before) {assert.deepEqual(h.files.get(FILES.state),before);assert.equal(h.stateWrites,0);assert.deepEqual(h.writes,[]);}

test('adopts only authenticated delivered readback, preserves exact original bytes and original failed intent',async()=>{
  const h=fixture();
  h.files.set(FILES.state,Buffer.from(JSON.stringify(JSON.parse(h.files.get(FILES.state)),null,3)+'\r\n'));h.seal();
  const original=Buffer.from(h.files.get(FILES.state)),prior=JSON.parse(original),receipt=await run(h),next=JSON.parse(h.files.get(FILES.state));
  assert.equal(receipt.status,'DELIVERED_ADOPTED_FROM_READBACK');
  assert.equal(receipt.httpMutationSent,false);assert.equal(receipt.workerClaimed,false);
  assert.equal(receipt.originalClaimErrorPreserved,true);assert.equal(h.runtimeChecks,1);assert.equal(h.stateWrites,1);
  assert.deepEqual(h.gets,['/api/bridge/dev/openclaw-batch-queue?batchId='+h.scope.batchId,
    '/api/bridge/dev/batches/'+h.scope.batchId+'/jobs/B001-06/openai-solution-preflight']);
  assert.deepEqual(h.files.get(FILES.before),original);
  assert.deepEqual(next.steps.register,prior.steps.register);
  assert.deepEqual(next.steps['dispatch-claim'],prior.steps['dispatch-claim']);
  assert.deepEqual(Object.keys(next.steps).sort(),['dispatch-claim','dispatch-confirm','register']);
  assert.equal(next.steps['dispatch-confirm'].result.provenance,'AUTHENTICATED_DELIVERED_QUEUE_READBACK');
  assert.equal(next.steps['dispatch-confirm'].result.reconciliationEvidenceSha256,sha256(h.files.get(FILES.evidence)));
  assert.equal(receipt.beforeJournalSha256,sha256(original));assert.equal(receipt.afterJournalSha256,sha256(h.files.get(FILES.state)));
  assert.equal(receipt.evidenceSha256,sha256(h.files.get(FILES.evidence)));
  assert.deepEqual(JSON.parse(h.files.get(FILES.receipt)),receipt);
  assert.deepEqual(h.writes,[FILES.intent,FILES.before,FILES.evidence,FILES.receipt]);
});

test('each missing protected input and malformed read entry stops before any audit or journal write',async()=>{
  for(const name of [FILES.plan,FILES.state,FILES.owner,FILES.release,FILES.db]){
    const h=fixture(),original=Buffer.from(h.files.get(FILES.state));h.files.delete(name);
    await assert.rejects(run(h),code('REQUIRED_FILE_MISSING'));
    assert.equal(h.stateWrites,0);assert.deepEqual(h.writes,[]);assert.deepEqual(h.gets,[]);
    if(name!==FILES.state)assert.deepEqual(h.files.get(FILES.state),original);
  }
  for(const entry of [null,{found:true,bytes:'not bytes'},{found:false,bytes:Buffer.alloc(0)},{found:true,bytes:Buffer.from([0xff])}]){
    const h=fixture(),before=Buffer.from(h.files.get(FILES.state));h.deps.read=async()=>entry;
    await assert.rejects(run(h),/^Error: B00106_DISPATCH_RECONCILE_(READ_ENTRY_INVALID|PROTECTED_BYTES_INVALID)$/);
    untouched(h,before);
  }
});

test('changed raw bytes and corrupt JSON fail closed even when JSON remains semantically equal',async()=>{
  for(const name of [FILES.plan,FILES.state,FILES.owner,FILES.db]){
    const h=fixture();h.files.set(name,Buffer.concat([h.files.get(name),Buffer.from(' ')]));
    const before=Buffer.from(h.files.get(FILES.state));
    await assert.rejects(run(h),code('INPUT_BYTES_CHANGED'));untouched(h,before);assert.deepEqual(h.gets,[]);
  }
  for(const name of [FILES.plan,FILES.state,FILES.owner,FILES.release,FILES.db]){
    const h=fixture();h.files.set(name,Buffer.from('{not-json'));const before=Buffer.from(h.files.get(FILES.state));
    await assert.rejects(run(h),code('INVALID_JSON'));untouched(h,before);
  }
});

test('release scope, source, helper, authorization and bounded lifetime are enforced before transport',async()=>{
  for(const [edit,error] of [
    [r=>{r.scope.bridgeJobId='44444444-4444-4444-8444-444444444444';},'SCOPE_MISMATCH'],
    [r=>{r.sourceCommit='0'.repeat(40);},'RELEASE_INVALID'],
    [r=>{r.helperSha256='0'.repeat(64);},'RELEASE_INVALID'],
    [r=>{r.authorization='UNAPPROVED';},'RELEASE_INVALID'],
    [r=>{r.expiresAt=at(0);},'RELEASE_EXPIRED'],
    [r=>{r.expiresAt=at(300001);},'RELEASE_EXPIRED'],
    [r=>{r.issuedAt=at(5001);},'RELEASE_EXPIRED'],
  ]){
    const h=fixture();h.edit(FILES.release,edit);const before=Buffer.from(h.files.get(FILES.state));
    await assert.rejects(run(h),code(error));untouched(h,before);assert.deepEqual(h.gets,[]);
  }
});

test('foreign plan, registration, Owner prelink and journal that already started a claim cannot be adopted',async()=>{
  for(const [file,edit,error] of [
    [FILES.plan,p=>{p.config.model='different';},'CONFIG_MISMATCH'],
    [FILES.owner,p=>{p.callbackId='foreign';},'OWNER_LINK_MISMATCH'],
    [FILES.state,j=>{j.steps.register.result.task.external_id='foreign';},'REGISTRATION_INVALID'],
    [FILES.state,j=>{j.steps.register.inputHash='0'.repeat(64);},'REGISTRATION_INVALID'],
    [FILES.state,j=>{j.steps['dispatch-claim'].error='B00106_HTTP_503';},'FAILED_INTENT_REQUIRED'],
    [FILES.state,j=>{j.steps['dispatch-claim'].result={claimToken:'synthetic'};},'FAILED_INTENT_REQUIRED'],
    [FILES.state,j=>{j.steps.initial={intent:true};},'JOURNAL_INVALID'],
  ]){
    const h=fixture();h.edit(file,edit);const before=Buffer.from(h.files.get(FILES.state));
    await assert.rejects(run(h),code(error));untouched(h,before);assert.deepEqual(h.gets,[]);
  }
});

test('independent DB readback must prove exact unstarted bridge and delivered predecessor outbox',async()=>{
  for(const [edit,error] of [
    [d=>{d.verifier='producer';},'DATABASE_READBACK_INVALID'],
    [d=>{d.scope.operationId='foreign';},'SCOPE_MISMATCH'],
    [d=>{d.observedAt=at(-120001);},'STALE_READBACK'],
    [d=>{d.bridge.owner='gpt02-dev';},'WORK_ALREADY_STARTED'],
    [d=>{d.bridge.leasePresent=true;},'WORK_ALREADY_STARTED'],
    [d=>{d.batch.evidenceCount=1;},'WORK_ALREADY_STARTED'],
    [d=>{d.outbox.status='PENDING';},'DELIVERY_NOT_PROVEN'],
    [d=>{d.outbox.triggerJobKey='B001-04';},'DELIVERY_NOT_PROVEN'],
    [d=>{d.outbox.deliveredAt=at(-20000);},'DELIVERY_NOT_PROVEN'],
    [d=>{d.receipts.push({kind:'JOB_CLAIMED'});},'UNEXPECTED_RECEIPTS'],
  ]){
    const h=fixture();h.edit(FILES.db,edit);const before=Buffer.from(h.files.get(FILES.state));
    await assert.rejects(run(h),code(error));untouched(h,before);assert.deepEqual(h.gets,[]);
  }
});

test('protected-read, runtime and either GET failures expose only safe reconciliation codes and never mutate',async()=>{
  for(const where of ['read','runtime','first-get','second-get']){
    const h=fixture(),before=Buffer.from(h.files.get(FILES.state)),secretError=Error('synthetic-private-token-do-not-emit');
    if(where==='read')h.deps.read=async()=>{throw secretError;};
    if(where==='runtime')h.deps.assertRuntime=async()=>{throw secretError;};
    if(where.endsWith('get')){const get=h.deps.get;h.deps.get=async path=>{if(where==='first-get'||path.endsWith('/openai-solution-preflight'))throw secretError;return get(path);};}
    const error=await run(h).then(()=>assert.fail('expected rejection'),e=>e);
    assert.match(error.message,/^B00106_DISPATCH_RECONCILE_[A-Z0-9_]+$/);assert.equal(error.message.includes('synthetic-private'),false);
    untouched(h,before);
  }
});

test('fresh authenticated queue and preflight must still match after offline custody checks',async()=>{
  for(const edit of [
    h=>{h.queue.jobs=[];},h=>{h.queue.jobs.push(clone(h.queue.jobs[0]));},h=>{h.queue.jobs[0].id='foreign';},
    h=>{h.preflight.config={...h.config,sourceCommit:'0'.repeat(40)};},h=>{h.preflight.bridgeStatus='RUNNING';},
    h=>{h.preflight.leaseExpiresAt=at(60000);},h=>{h.preflight.proofs={failure:{}};},
  ]){
    const h=fixture();edit(h);const before=Buffer.from(h.files.get(FILES.state));
    await assert.rejects(run(h),/^Error: B00106_DISPATCH_RECONCILE_(QUEUE_MISMATCH|PREFLIGHT_MISMATCH)$/);untouched(h,before);
  }
  const h=fixture(),before=Buffer.from(h.files.get(FILES.state)),get=h.deps.get;
  h.deps.get=async path=>{const value=await get(path);if(path.endsWith('/openai-solution-preflight'))h.clock=NOW+60001;return value;};
  await assert.rejects(run(h),code('RELEASE_EXPIRED'));untouched(h,before);
});

test('any prior intent or audit artifact denies replay before runtime or network and preserves its actual bytes',async()=>{
  for(const name of [FILES.intent,FILES.before,FILES.evidence,FILES.receipt]){
    const h=fixture(),before=Buffer.from(h.files.get(FILES.state)),prior=Buffer.from('preserved synthetic prior artifact\r\n');h.files.set(name,prior);
    await assert.rejects(run(h),code('ALREADY_ATTEMPTED'));untouched(h,before);assert.deepEqual(h.files.get(name),prior);assert.deepEqual(h.gets,[]);
  }
  const h=fixture();await run(h);const snapshot=new Map([...h.files].map(([k,v])=>[k,Buffer.from(v)])),getCount=h.gets.length;
  await assert.rejects(run(h),code('ALREADY_ATTEMPTED'));assert.equal(h.stateWrites,1);assert.equal(h.gets.length,getCount);
  assert.deepEqual(h.files,snapshot);
});

test('simultaneous callers under the existing lock have one state-write winner and one closed replay',async()=>{
  const h=fixture();
  const outcomes=await Promise.allSettled([run(h),run(h)]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outcomes.filter(r=>r.status==='rejected'&&code('ALREADY_ATTEMPTED')(r.reason)).length,1);
  assert.equal(h.stateWrites,1);assert.equal(h.gets.length,2);
  assert.equal(h.writes.filter(name=>name===FILES.intent).length,1);
});

test('uncertain intent or journal-write outcome stays durable and never authorizes an automatic repeat',async()=>{
  for(const stage of ['intent','state']){
    const h=fixture(),before=Buffer.from(h.files.get(FILES.state));
    if(stage==='intent'){
      const write=h.deps.writeExclusive;h.deps.writeExclusive=async(name,value)=>{await write(name,value);if(name===FILES.intent)throw Error('synthetic uncertain commit');};
    }else{
      const write=h.deps.writeState;h.deps.writeState=async(value,expected)=>{await write(value,expected);throw Error('synthetic uncertain state commit');};
    }
    await assert.rejects(run(h),code('FAILED_RECONCILE_MANUALLY'));
    assert.ok(h.files.has(FILES.intent));assert.equal(h.files.has(FILES.receipt),false);
    if(stage==='intent')assert.deepEqual(h.files.get(FILES.state),before);
    else{assert.deepEqual(h.files.get(FILES.before),before);assert.ok(h.files.has(FILES.evidence));assert.equal(h.stateWrites,1);}
    const writes=h.writes.length,gets=h.gets.length,stateWrites=h.stateWrites;
    await assert.rejects(run(h),code('ALREADY_ATTEMPTED'));
    assert.equal(h.writes.length,writes);assert.equal(h.gets.length,gets);assert.equal(h.stateWrites,stateWrites);
  }
});

test('CAS race or post-write mismatch preserves immutable before/evidence and requires manual reconciliation',async()=>{
  for(const mode of ['cas','readback']){
    const h=fixture(),before=Buffer.from(h.files.get(FILES.state)),write=h.deps.writeState;
    h.deps.writeState=async(value,expected)=>{
      if(mode==='cas')h.files.set(FILES.state,Buffer.concat([before,Buffer.from(' ')]));
      await write(value,expected);
      if(mode==='readback')h.files.set(FILES.state,Buffer.concat([value,Buffer.from(' ')]));
    };
    await assert.rejects(run(h),code(mode==='cas'?'JOURNAL_RACE':'AFTER_JOURNAL_MISMATCH'));
    assert.deepEqual(h.files.get(FILES.before),before);assert.ok(h.files.has(FILES.evidence));assert.equal(h.files.has(FILES.receipt),false);
    const after=Buffer.from(h.files.get(FILES.state));await assert.rejects(run(h),code('ALREADY_ATTEMPTED'));assert.deepEqual(h.files.get(FILES.state),after);
  }
});
