import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {successorTransport,createSuccessorCoordinator} from './b00106-successor-coordinator.mjs';
import {parseSuccessorCliStage,selectExistingSuccessorTokens,completeSuccessorOnce,runSuccessorCli} from './b00106-successor-cli.mjs';
import {inspectSuccessorReceiverSocketProof,requireB00106SuccessorReceiverProof} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {sourceManifest,B006_SOURCE_FILES} from './b00106-openai-solution-orchestration.mjs';
import {canonicalJson,evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {REPLACEMENT_ID,REPLACEMENT_ARCHIVED_ID,replacementIdentity} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';

test('fixed DEV transport separates producer from receiver and never accepts arbitrary paths',async()=>{
 const calls=[],fetchImpl=async(url,opts)=>{calls.push({url,opts});return Response.json({ok:true})};
 const producer=successorTransport({kind:'producer',token:'p'.repeat(40),enabled:true,fetchImpl});
 const receiver=successorTransport({kind:'receiver',token:'r'.repeat(40),enabled:true,fetchImpl});
 await producer('reserve',{});await producer('preflight');
 await receiver('complete',{});await receiver('final-readback');
 for(const action of ['complete','final-readback','ack','/api/bridge/jobs','https://example.invalid/'])await assert.rejects(producer(action),/PRINCIPAL_PATH_DENIED/);
 for(const action of ['reserve','preflight','claim-initial','result'])await assert.rejects(receiver(action),/PRINCIPAL_PATH_DENIED/);
 assert.equal(calls.length,4);
 assert.ok(calls.every(c=>c.url.startsWith('http://127.0.0.1:18181/api/bridge/dev/batches/')));
 assert.deepEqual(calls.map(c=>c.opts.method),['POST','GET','POST','GET']);
 assert.notEqual(calls[0].opts.headers.Authorization,calls[2].opts.headers.Authorization);
 assert.throws(()=>successorTransport({kind:'producer',token:'p'.repeat(40),enabled:false}),/TRANSPORT_DISABLED/);
});
test('CLI requires exact operation and existing distinct service tokens',async()=>{
 assert.equal(parseSuccessorCliStage(['complete']),'complete');
 for(const args of [[],['ack'],['complete','--force'],['register']])assert.throws(()=>parseSuccessorCliStage(args));
 const p='p'.repeat(40),r='r'.repeat(40);
 assert.deepEqual(selectExistingSuccessorTokens('AI_TASK_BRIDGE_TOKEN='+p+'\nAI_TASK_BRIDGE_ACK_TOKEN="'+r+'"\n'),{producer:p,receiver:r});
 for(const t of ['AI_TASK_BRIDGE_TOKEN='+p,'AI_TASK_BRIDGE_TOKEN='+p+'\nAI_TASK_BRIDGE_ACK_TOKEN='+p,'AI_TASK_BRIDGE_TOKEN='+p+'\nAI_TASK_BRIDGE_TOKEN='+p+'\nAI_TASK_BRIDGE_ACK_TOKEN='+r])assert.throws(()=>selectExistingSuccessorTokens(t));
 await assert.rejects(runSuccessorCli(['inspect']),/ROOT_DEV_DEFAULT_OFF/);
});
function finalFixture(){
 const successorId=randomUUID(),h=x=>x.repeat(64);
 const p={kind:'B00106_SUCCESSOR_FINAL_READBACK_V1',version:1,environment:'CST-DEV',successorId,parentBridgeId:PARENT,
 candidateSha:'a'.repeat(40),mergeSha:'b'.repeat(40),configSha256:h('a'),exclusionSha256:h('b'),reservationSha256:h('c'),archiveManifestSha256:h('d'),adminReceiptSha256:h('e'),
 failureProofHash:h('1'),solutionProofHash:h('2'),executionProofHash:h('3'),resultReceiptId:randomUUID(),callbackId:'b00106-owner-'+successorId,
 summaryHash:h('4'),observedAt:new Date().toISOString(),independentDbAuthenticated:true,rootCustodyVerified:true,nativeAndQaCrossMatched:true,
 syntheticNativeAllowed:false,grantsClaim:false,grantsExecution:false,grantsAck:false,ackReceiptId:randomUUID(),acceptanceReceiptId:randomUUID(),
 acceptanceProofHash:h('5'),bridgeStatus:'COMPLETED',logicalStatus:'PASS',eventCount:8};
 return p;
}
test('final readback shape rejects synthetic native, wrong scope, changed receipt or stale clock; shape does not admit receiver',()=>{
 const p=finalFixture();assert.equal(inspectSuccessorReceiverSocketProof(p,{terminal:true}).logicalStatus,'PASS');
 for(const v of [{syntheticNativeAllowed:true},{rootCustodyVerified:false},{logicalStatus:'PENDING'},{ackReceiptId:p.resultReceiptId},{observedAt:new Date(Date.now()-130000).toISOString()}])
  assert.throws(()=>inspectSuccessorReceiverSocketProof({...p,...v},{terminal:true}),/B00106_/);
 assert.throws(()=>requireB00106SuccessorReceiverProof(p,{}),/AUTHENTICATED_RECEIVER_REQUIRED/);
});
test('receiver completion journals intent before POST; lost response only reconciles final readback',async()=>{
 const proof=finalFixture(),plan={successorId:proof.successorId,candidateSha:proof.candidateSha,mergeSha:proof.mergeSha,configSha256:proof.configSha256,exclusionSha256:proof.exclusionSha256};
 let value,posts=0,reads=0;
 const store={async readEntry(){return value?{found:true,value:structuredClone(value)}:{found:false}},async write(n,v){value=structuredClone(v)},async withLock(fn){return fn()}};
 const request=async action=>{
  if(action==='complete'){posts++;assert.equal(value.intent,true);throw Error('B00106_UNCERTAIN')}
  assert.equal(action,'final-readback');reads++;return proof;
 };
 await assert.rejects(completeSuccessorOnce({store,request,plan}),/UNCERTAIN/);
 const final=await completeSuccessorOnce({store,request,plan});
 assert.equal(final.acceptanceProofHash,proof.acceptanceProofHash);
 assert.equal(posts,1);assert.equal(reads,1);
});

test('409 stores only fixed denial labels and never retries the initial record',async()=>{
 const error='B00106_SUCCESSOR_LIFECYCLE_ACTIVE_EXACT_LEASE_REQUIRED';
 for(const [raw,status,suffix,length] of [
  [JSON.stringify({error}),409,'_LEASE'],
  ['{"error":"B00106_SUCCESSOR_CHECKPOINT_UNAVAILABLE"}',409,'_CHECKPOINT_UNAVAILABLE'],
  ['{"error":"B00106_SUCCESSOR_LIFECYCLE_OBSERVER_WINDOW_INSUFFICIENT"}',409,'_OBSERVER_WINDOW'],
  ['{"error":"B00106_SUCCESSOR_CHECKPOINT_EXACT_FRESH_PROOF_REQUIRED"}',409,'_CHECKPOINT_PROOF'],
  [JSON.stringify({error,secret:'sensitive'}),409,''],
  [JSON.stringify({error:error+'_SECRET'}),409,''],
  [JSON.stringify({error}),503,''],
  [JSON.stringify({error}),409,'','9999'],
  [JSON.stringify({error}),409,'','2'],
  ['invalid',409,'']
 ]){
  let calls=0;
  const request=successorTransport({kind:'producer',enabled:true,token:'p'.repeat(40),fetchImpl:async()=>{
   calls++;
   return new Response(raw,{status,headers:{'content-length':length??String(Buffer.byteLength(raw))}});
  }});
  await assert.rejects(request('failure',{}),{message:'B00106_SUCCESSOR_COORDINATOR_HTTP_'+status+suffix});
  assert.equal(calls,1);
 }
});

// A mock transport proves the existing coordinator can emit a correctly
// scoped worker handoff; it is NOT a reservation or a new consent adapter.
test('replacement-scoped existing worker handoff waits before consuming a claim, including old API',async()=>{
 const identity=replacementIdentity(),now=Date.now();
 const config={sourceCommit:'6'.repeat(40),releaseId:'isolated-replacement',provider:'openai',model:'gpt-6-astra',
  node:String.raw`C:\fixture\node.exe`};
 const manifest=sourceManifest(config.sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,'fixture '+p])));
 const hash='b'.repeat(64),calls=[];let readiness,state,handoff;
 const store={async readEntry(){return state?{found:true,value:structuredClone(state)}:{found:false}},
  async writeState(s){state=structuredClone(s)},async withLock(fn){return fn()}};
 const options={config,manifest,successorId:identity.operationId,store,now:()=>now,
  async request(action){
   calls.push(action);
   if(action==='reserve')return {successorId:REPLACEMENT_ID,reservationSha256:hash,receiptId:randomUUID(),grantsClaim:false,grantsExecution:false,grantsAck:false};
   if(action==='preflight')return {successorId:REPLACEMENT_ID,parentBridgeId:PARENT,reservationSha256:hash,
    config,bridgeStatus:'BLOCKED',eventCount:1,initialObserverWindowReady:readiness};
   if(action==='claim-initial')return {accepted:true,reservationSha256:hash,task:{id:REPLACEMENT_ID,status:'RUNNING',
    owner:B006_WORKER,lease_token:randomUUID(),lease_until:new Date(now+600000).toISOString()}};
   throw Error('UNEXPECTED_FIXTURE_ACTION');
  },
  async writeHandoff(phase,ins){assert.equal(phase,'initial');handoff=structuredClone(ins);return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')}}
 };
 for(const value of [undefined,false,'true']){
  readiness=value;
  assert.deepEqual(await createSuccessorCoordinator(options).initial(),{waiting:true,reason:'B00106_WAIT_FOR_OBSERVER_WINDOW'});
  assert.equal(state.steps['claim-initial'],undefined);
  assert.equal(handoff,undefined);
 }
 assert.equal(calls.filter(x=>x==='reserve').length,1);
 assert.equal(calls.filter(x=>x==='claim-initial').length,0);
 readiness=true;
 const result=await createSuccessorCoordinator(options).initial();
 assert.equal(result.pending,true);
 assert.equal(handoff.operationId,REPLACEMENT_ID);
 assert.equal(handoff.callbackId,identity.callbackId);
 assert.equal(handoff.successorReservation.reservationSha256,hash);
 assert.notEqual(handoff.operationId,REPLACEMENT_ARCHIVED_ID);
 assert.equal(calls.filter(x=>x==='claim-initial').length,1);
 await createSuccessorCoordinator(options).initial();
 assert.equal(calls.filter(x=>x==='claim-initial').length,1);
});
test('replacement callback identity fits the existing final-receiver shape but never authenticates it',()=>{
 const i=replacementIdentity();
 const p={...finalFixture(),successorId:i.operationId,callbackId:i.callbackId};
 assert.throws(()=>inspectSuccessorReceiverSocketProof(p,{terminal:true}),/B00106_/);
 assert.equal(inspectSuccessorReceiverSocketProof(p,{terminal:true,replacement:true}).successorId,REPLACEMENT_ID);
 assert.throws(()=>inspectSuccessorReceiverSocketProof({...p,callbackId:'b00106-owner-'+REPLACEMENT_ARCHIVED_ID},{terminal:true,replacement:true}),/B00106_/);
 assert.throws(()=>requireB00106SuccessorReceiverProof(p,{}),/AUTHENTICATED_RECEIVER_REQUIRED/);
});

