import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {successorTransport,createSuccessorCoordinator} from './b00106-successor-coordinator.mjs';
import {inspectGeneration3CoordinatorPlan,runGeneration3Coordinator,completeGeneration3Once} from './b00106-generation3-coordinator-cli.mjs';
import {sourceManifest,B006_SOURCE_FILES} from './b00106-openai-solution-orchestration.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {evidenceHash,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const i=generation3Identity(),now=Date.now(),h='a'.repeat(64);
const config={sourceCommit:'1'.repeat(40),releaseId:'g3-test',provider:'openai',model:'qa-model',node:'C:\\qa\\node.exe'};
const settings={review:{candidateSha:config.sourceCommit,expectedMergeSha:'2'.repeat(40)},consent:{prNumber:562,approvalHead:'3'.repeat(40),deadline:new Date(now+3600000).toISOString()}};
const plan={kind:'CST_DEV_B00106_GENERATION3_COORDINATOR_PLAN_V1',successorId:i.bridgeJobId,generation:3,environment:'CST-DEV',candidateSha:config.sourceCommit,
 mergeSha:settings.review.expectedMergeSha,manifestSha256:h,reviewEvidenceSha256:h,configSha256:evidenceHash(config),exclusionSha256:h,
 consentPr:settings.consent.prNumber,consentHead:settings.consent.approvalHead,deadline:settings.consent.deadline};
test('G3 transport fixed paths with independent producer/receiver and no fallback',async()=>{
 const calls=[],fetchImpl=async(url,opts)=>{calls.push([url,opts.method]);return Response.json({ok:true})};
 const p=successorTransport({token:'p'.repeat(40),kind:'producer',enabled:true,generation:3,fetchImpl});
 const r=successorTransport({token:'r'.repeat(40),kind:'receiver',enabled:true,generation:3,fetchImpl});
 await p('reserve',{});await r('final-readback');
 assert.ok(calls.every(([u])=>u.includes('/successor/generation3/')));
 await assert.rejects(p('complete',{}),/PRINCIPAL_PATH_DENIED/);
 await assert.rejects(r('reserve',{}),/PRINCIPAL_PATH_DENIED/);
 assert.throws(()=>successorTransport({token:'p'.repeat(40),kind:'producer',enabled:true,generation:2,fetchImpl}));
 await assert.rejects(runGeneration3Coordinator(['inspect']),/ROOT_DEFAULT_OFF/);
});
test('G3 coordinator never retries reservation and binds native handoff to exact authorized manifest',async()=>{
 const manifest=sourceManifest(config.sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,'fixture '+p])));
 for(const bad of [true,false]){
  let state,ins;const calls=[];
  const store={async readEntry(){return state?{found:true,value:structuredClone(state)}:{found:false}},
   async writeState(s){state=structuredClone(s)},async withLock(fn){return fn()}};
  const o={config,manifest,successorId:i.bridgeJobId,store,expectedManifestSha256:h,now:()=>now,
   async request(action){calls.push(action);
    if(action==='reserve')return {successorId:i.bridgeJobId,reservationSha256:h,receiptId:randomUUID(),authorizationManifestSha256:bad?'b'.repeat(64):h,
     independentReservationVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
    if(action==='preflight')return {successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,reservationSha256:h,config,bridgeStatus:'BLOCKED',eventCount:1,initialObserverWindowReady:true};
    if(action==='claim-initial')return {accepted:true,reservationSha256:h,task:{id:i.bridgeJobId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),lease_until:new Date(now+600000).toISOString()}};
    throw Error('unexpected');
   },
   async writeHandoff(phase,x){ins=x;const {canonicalJson}=await import('../../artifacts/api-server/src/lib/b00106-openai-solution.mjs');return {instructionSha256:evidenceHash(canonicalJson(x)+'\n')}}
  };
  const c=createSuccessorCoordinator(o);
  if(bad){await assert.rejects(c.initial(),/RESERVATION_READBACK_REQUIRED/);await assert.rejects(c.initial(),/UNRESOLVED_RESERVE/);assert.deepEqual(calls,['reserve']);}
  else {const r=await c.initial();assert.equal(r.successorId,i.bridgeJobId);assert.equal(ins.release.operationId,i.bridgeJobId);assert.deepEqual(calls,['reserve','preflight','claim-initial']);}
 }
});
test('G3 coordinator protected plan and one-shot ACK journal reject changed scope',async()=>{
 assert.equal(inspectGeneration3CoordinatorPlan(plan,settings,config).generation,3);
 for(const v of [{successorId:i.archivedSuccessorId},{consentHead:'4'.repeat(40)},{configSha256:h}])assert.throws(()=>inspectGeneration3CoordinatorPlan({...plan,...v},settings,config));
 let value,post=0,read=0;
 const store={async readEntry(){return value?{found:true,value}:{found:false}},async write(_,v){value=v},async withLock(fn){return fn()}};
 const request=async action=>{if(action==='complete'){post++;assert.equal(value.intent,true);throw Error('UNCERTAIN')}read++;throw Error('READBACK_NOT_READY')};
 await assert.rejects(completeGeneration3Once({store,request,plan,settings,config}),/UNCERTAIN/);
 await assert.rejects(completeGeneration3Once({store,request,plan,settings,config}),/READBACK_NOT_READY/);
 assert.equal(post,1);assert.equal(read,1);
});

test('G3 no-effect reconciliation reads exact existing reservation and preserves failed intent without replay',async()=>{
 const manifest=sourceManifest(config.sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,'fixture '+p])));
 let state,mode='exact';const calls=[];const receiptId=randomUUID();
 const store={async readEntry(){return state?{found:true,value:structuredClone(state)}:{found:false}},async writeState(s){state=structuredClone(s)},async withLock(fn){return fn()}};
 const c=createSuccessorCoordinator({config,manifest,successorId:i.bridgeJobId,store,expectedManifestSha256:h,now:()=>now,
  async request(action){calls.push(action);if(action==='reserve')return {successorId:i.bridgeJobId,reservationSha256:h,receiptId,authorizationManifestSha256:h,independentReservationVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
   if(action==='claim-initial')throw Error('B00106_SUCCESSOR_COORDINATOR_HTTP_409');
   if(action==='preflight')return {successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,reservationSha256:mode==='wrong-reservation'?'b'.repeat(64):h,config,bridgeStatus:mode==='claimed'?'RUNNING':'BLOCKED',eventCount:mode==='claimed'?2:1,leaseExpiresAt:mode==='claimed'?new Date(now+600000).toISOString():null,initialObserverWindowReady:true,fixtureOnly:mode==='fixture'};
   throw Error('unexpected');}});
 await assert.rejects(c.initial(),/HTTP_409/);const snapshot=structuredClone(state);
 const r=await c['reconcile-initial']();assert.equal(r.reconciliation.receiptId,receiptId);assert.equal(r.reconciliation.grantsClaim,false);assert.equal(r.waiting,true);assert.deepEqual(state,snapshot);
 for(const m of ['claimed','wrong-reservation','fixture']){mode=m;await assert.rejects(c['reconcile-initial'](),/B00106_/);assert.deepEqual(state,snapshot)}
 await assert.rejects(c.initial(),/UNRESOLVED_CLAIM_INITIAL/);assert.equal(calls.filter(a=>a==='reserve').length,1);assert.equal(calls.filter(a=>a==='claim-initial').length,1);
});
test('G3 conflict labels preserve only known public codes',async()=>{
 for(const [error,label] of [['B00106_GENERATION3_OPERATIONAL_CHECKPOINT_BINDING','G3_CHECKPOINT_BINDING'],['B00106_G3_LIFECYCLE_CLAIM_BINDING','G3_CLAIM_BINDING'],['B00106_G3_LIFECYCLE_CONSENT_WINDOW','G3_CONSENT_WINDOW']]){
 const raw=JSON.stringify({error});const request=successorTransport({kind:'producer',token:'p'.repeat(40),enabled:true,generation:3,fetchImpl:async()=>new Response(raw,{status:409,headers:{'content-length':String(Buffer.byteLength(raw))}})});await assert.rejects(request('claim-initial',{}),{message:'B00106_SUCCESSOR_COORDINATOR_HTTP_409_'+label});}
});
