import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createRecoveredCoordinator} from './b00106-reclaimed-coordinator.mjs';
import {CONFIG} from './b00106-evidence-fixture.mjs';
import {sourceManifest,sourcePlan,B006_SOURCE_FILES} from './b00106-openai-solution-orchestration.mjs';
import {scopeFor,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const sha=x=>createHash('sha256').update(x).digest('hex');

function harness() {
  const at=Date.now();
  const scope=scopeFor(BRIDGE);
  const token=randomUUID();
  const sources=Object.fromEntries(B006_SOURCE_FILES.map(f=>[f,Buffer.from('synthetic fixture '+f)]));
  const manifest=sourceManifest(CONFIG.sourceCommit,sources);
  const plan=sourcePlan(CONFIG,manifest);
  const requestAt=new Date(at-900).toISOString();
  const state={
    version:1,planHash:evidenceHash({config:CONFIG,plan}),
    steps:{
      register:{intent:true,inputHash:evidenceHash({externalId:'batch:'+scope.batchId+':job:'+scope.jobKey}),requestedAt:requestAt,
        result:{accepted:true,task:{id:BRIDGE,source:'OPENCLAW',status:'QUEUED'}}},
      'dispatch-claim':{intent:true,inputHash:evidenceHash(scope),requestedAt:requestAt,error:'B00106_HTTP_409'},
      'dispatch-confirm':{intent:true,inputHash:'d'.repeat(64),requestedAt:requestAt,result:{confirmed:true,batchId:scope.batchId,jobKey:scope.jobKey}},
      'initial-claim':{intent:true,inputHash:evidenceHash(scope),requestedAt:requestAt,
        result:{accepted:true,task:{id:BRIDGE,status:'RUNNING',owner:'gpt02-dev',lease_token:token,
          lease_until:new Date(at+900000).toISOString()}}}
    }
  };
  const originalHash='f'.repeat(64),fence=sha(token);
  const contents={
    'state.json':structuredClone(state),
    'reclaim-lineage.json':{kind:'B00106_RECLAIM_OVERLAY_LINEAGE',bridgeId:BRIDGE,
      sourceCommit:CONFIG.sourceCommit,originalJournalSha256:originalHash,newFenceSha256:fence},
  };
  const calls=[];
  const store={
    read:async name=>structuredClone(contents[name]),
    readEntry:async name=>contents[name]===undefined?{found:false}:{found:true,value:structuredClone(contents[name])},
    write:async(name,data)=>{assert.equal(contents[name],undefined);contents[name]=structuredClone(data);calls.push('write:'+name)},
    writeState:async data=>{contents['state.json']=structuredClone(data);calls.push('writeState')},
    withLock:async fn=>fn()
  };
  const rootReleaseMetadata={originalJournalSha256:originalHash,newLeaseFenceSha256:fence,
    expiresAt:new Date(at+300000).toISOString()};
  return {store,config:CONFIG,manifest,rootReleaseMetadata,originalSha:originalHash,at,scope,contents,calls,token,state};
}

test('recovery coordinator prepares one immutable initial handoff with no producer or worker call',async()=>{
  const h=harness(),orig=structuredClone(h.state),producer=[];
  const coordinator=await createRecoveredCoordinator({
    store:h.store,config:h.config,manifest:h.manifest,
    originalSha:h.originalSha,rootReleaseMetadata:h.rootReleaseMetadata,
    now:()=>h.at,request:async(...args)=>{producer.push(args);throw Error('NO_PRODUCER_IN_THIS_PHASE')}
  });
  const before=await coordinator.run('inspect');
  assert.equal(before.steps['initial-claim'].completed,true);
  assert.equal(before.steps['native-initial'],undefined);
  const outcome=await coordinator.run('initial');
  assert.equal(outcome.pending,true);
  assert.equal(producer.length,0);
  assert.equal(h.contents['handoff-initial.json'].phase,'initial');
  assert.equal(h.contents['handoff-initial.json'].operationId,BRIDGE);
  assert.equal(h.contents['handoff-initial.json'].sourcePlan.manifest.sourceCommit,h.config.sourceCommit);
  assert.equal(h.contents['state.json'].steps['native-initial'].intent,true);
  assert.equal(h.contents['state.json'].steps['native-initial'].result,undefined);
  assert.deepEqual(h.state,orig);
  assert.deepEqual(h.calls,['writeState','write:handoff-initial.json','writeState']);
});

test('wrong original lineage blocks before any handoff or state write',async()=>{
  const h=harness();
  h.contents['reclaim-lineage.json'].originalJournalSha256='a'.repeat(64);
  await assert.rejects(()=>createRecoveredCoordinator({
    store:h.store,config:h.config,manifest:h.manifest,
    originalSha:h.originalSha,rootReleaseMetadata:h.rootReleaseMetadata,
    now:()=>h.at,request:async()=>{throw Error('not allowed')}
  }),/B00106_RECOVERED_COORD_ORIGINAL_LINEAGE_CHANGED/);
  assert.equal(h.calls.length,0);
});

test('wrong new lease fence blocks before any handoff',async()=>{
  const h=harness();
  h.rootReleaseMetadata.newLeaseFenceSha256='0'.repeat(64);
  await assert.rejects(()=>createRecoveredCoordinator({
    store:h.store,config:h.config,manifest:h.manifest,
    originalSha:h.originalSha,rootReleaseMetadata:h.rootReleaseMetadata,
    now:()=>h.at,request:async()=>{throw Error('not allowed')}
  }),/B00106_RECOVERED_COORD_ORIGINAL_LINEAGE_CHANGED/);
  assert.equal(h.calls.length,0);
});

test('reused initial invocation cannot spawn another handoff or remote call',async()=>{
  const h=harness(),producer=[];
  const coordinator=await createRecoveredCoordinator({
    store:h.store,config:h.config,manifest:h.manifest,
    originalSha:h.originalSha,rootReleaseMetadata:h.rootReleaseMetadata,
    now:h.at,request:async(...args)=>{producer.push(args);throw Error('NOT_ALLOWED')}
  });
  const first=await coordinator.run('initial');
  assert.equal(first.pending,true);
  await assert.rejects(coordinator.run('initial'),/B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE/);
  assert.equal(producer.length,0);
  assert.deepEqual(h.calls,['writeState','write:handoff-initial.json','writeState']);
});

test('expired root release prevents first handoff and leaves no native intent',async()=>{
  const h=harness();
  h.rootReleaseMetadata.expiresAt=new Date(h.at-5000).toISOString();
  const coordinator=await createRecoveredCoordinator({
    store:h.store,config:h.config,manifest:h.manifest,
    originalSha:h.originalSha,rootReleaseMetadata:h.rootReleaseMetadata,
    now:h.at,request:async()=>{throw Error('NOT_ALLOWED')}
  });
  await assert.rejects(coordinator.run('initial'),/B00106_RECOVERED_COORD_ROOT_RELEASE_EXPIRED/);
  assert.equal(h.contents['handoff-initial.json'],undefined);
  assert.equal(h.contents['state.json'].steps['native-initial'].result,undefined);
});
