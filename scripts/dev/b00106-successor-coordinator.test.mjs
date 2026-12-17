import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {successorTransport} from './b00106-successor-coordinator.mjs';
import {parseSuccessorCliStage,selectExistingSuccessorTokens,completeSuccessorOnce,runSuccessorCli} from './b00106-successor-cli.mjs';
import {inspectSuccessorReceiverSocketProof,requireB00106SuccessorReceiverProof} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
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
