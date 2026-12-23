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

// Exact incident metadata is public recovery scope; no real lease, token,
// database, or native call. Reconstruct the pre-repair bytes in memory.
test('G3 consumed repair performs at most one synthetic retry and never reserves again',async()=>{
 const {G3_REPAIR:R}=await import('../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs');
 const {canonicalJson}=await import('../../artifacts/api-server/src/lib/b00106-openai-solution.mjs');
 const cfg={model:'gpt-6-astra',node:String.raw`C:\Users\user\AppData\Local\OpenClaw\deps\node24-compatible\node-v24.22.1-win-x64\node.exe`,provider:'openai',releaseId:'b00106-g3-pr569-3610241a',sourceCommit:R.priorHead};
 // Historical synthetic journal binds PR #569 bytes, not mutable test-checkout bytes.
 const historicalHashes=['86cff0cec44a411d9d3f328f9e0b9ae4167647c6fdbc565ae0f78d0e857bfcb8','5a54fbe9cdbda970ea26ead3bf43f9bcffeb735be5c30fb242c2c54c4257509a','e0c8110f84918b93dadaeb941d7f4300c34e203d254316b0b62bcdcd9d0599f4'];
 const mf={kind:'B00106_SOURCE_MANIFEST',sourceCommit:R.priorHead,files:B006_SOURCE_FILES.map((path,index)=>({path,sha256:historicalHashes[index]}))};
 assert.equal(evidenceHash(canonicalJson(mf)+'\n'),'7af229d68ec0fd8a563bf88186fc84cb4609eb85b279fbbe42a0ccebafb8c65d');
 const old={intent:true,inputHash:'769f156c5738cdcd82b051711fe2953fe4a23643b1b06c588446923cbd48e564',requestedAt:'2026-12-23T09:17:57.144Z',error:'B00106_SUCCESSOR_COORDINATOR_HTTP_409'};
 const fixture={version:1,planHash:'af064db0b675275493539ab1333637812b7fef6abcdbfb4e90a639d380bf6555',steps:{'claim-initial':old,reserve:{intent:true,inputHash:'6a55248be2d7a4e4ecac09e07daa984df6f97693e7451857fde8e503034fee0f',requestedAt:'2026-12-23T09:16:56.735Z',result:{authorizationManifestSha256:R.manifestSha256,grantsAck:false,grantsClaim:false,grantsExecution:false,grantsReservation:false,grantsResult:false,independentReservationVerified:true,kind:'B00106_GENERATION3_RESERVATION_COMMITTED',proofSha256:'aadcd998d1395031b371345fc851f00e7d8eb48637c77799319e9038a757f698',receiptId:R.receiptId,reservationSha256:R.reservationSha256,successorId:R.successorId}}}};
 assert.equal(evidenceHash(canonicalJson(fixture)+'\n'),R.journalSha256);
 for(const mode of ['success','uncertain','wrong-phase','not-ready']){
  const entries=new Map([['state.json',structuredClone(fixture)]]),calls=[];
  const store={async readEntry(k){return entries.has(k)?{found:true,value:structuredClone(entries.get(k))}:{found:false}},async write(k,v){entries.set(k,structuredClone(v))},async writeState(s){await this.write('state.json',s)},async withLock(fn){return fn()}};
  const at=Date.parse('2026-12-23T09:45:00Z');
  const c=createSuccessorCoordinator({config:cfg,manifest:mf,successorId:R.successorId,store,expectedManifestSha256:R.manifestSha256,repair:R,now:()=>at,
   async request(action){calls.push(action);
    if(action==='preflight')return {successorId:R.successorId,parentBridgeId:i.parentBridgeId,reservationSha256:R.reservationSha256,config:cfg,bridgeStatus:mode==='wrong-phase'?'RUNNING':'BLOCKED',eventCount:mode==='wrong-phase'?2:1,leaseExpiresAt:null,initialObserverWindowReady:mode!=='not-ready',fixtureOnly:false};
    assert.equal(action,'claim-initial');assert.equal(entries.get('initial-retry.json').intent,true);
    if(mode==='uncertain')throw Error('B00106_UNCERTAIN');
    return {accepted:true,fixtureOnly:false,reservationSha256:R.reservationSha256,task:{id:R.successorId,status:'RUNNING',owner:B006_WORKER,lease_token:randomUUID(),lease_until:new Date(at+600000).toISOString()}};
   },async writeHandoff(phase,ins){assert.equal(phase,'initial');return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')}}});
  if(mode==='success'){await c['retry-initial']();await c['retry-initial']();assert.equal(entries.get('state.json').steps['claim-initial'].error,old.error);assert.equal(calls.filter(a=>a==='claim-initial').length,1);}
  if(mode==='uncertain'){await assert.rejects(c['retry-initial'](),/UNCERTAIN/);await assert.rejects(c['retry-initial'](),/REPAIR_RETRY_UNRESOLVED/);assert.equal(calls.filter(a=>a==='claim-initial').length,1);assert.deepEqual(entries.get('state.json'),fixture);}
  if(mode==='wrong-phase'){await assert.rejects(c['retry-initial'](),/REPAIR_NO_EFFECT_REQUIRED/);assert.deepEqual(calls,['preflight']);}
  if(mode==='not-ready'){assert.equal((await c['retry-initial']()).waiting,true);assert.deepEqual(calls,['preflight']);}
  assert.ok(!calls.includes('reserve'));
 }
});
test('repair configuration remains default off and rejects incorrect original or new scope',async()=>{
 const {G3_REPAIR:R,generation3RepairSettings:f}=await import('../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs');
 const p='B00106_GENERATION3_',e=Object.fromEntries(Object.entries({REPAIR_REVIEW_PR:String(R.repairPr),REPAIR_REVIEW_HEAD:'a'.repeat(40),REPAIR_REVIEW_MERGE:'b'.repeat(40),RUNTIME_REVIEW_PR:String(R.priorPr),RUNTIME_REVIEW_HEAD:R.priorHead,RUNTIME_REVIEW_MERGE:R.priorMerge,CONSENT_PR:String(R.consentPr),CONSENT_HEAD:R.consentHead,CONSENT_BASE_SHA:R.priorMerge,CONSENT_DEPLOYED_SHA:R.priorDeployed,CONSENT_DEADLINE:R.deadline}).map(([k,v])=>[p+k,v]));
 assert.equal(f({}),null);assert.equal(f(e).prNumber,R.repairPr);
 for(const key of Object.keys(e)){const altered={...e,[key]:'wrong'};assert.equal(f(altered),false);}
});

test('G3 no-effect transport is producer-only and rejects caller evidence before fetch',async()=>{
 const calls=[],fetchImpl=async(url,opts)=>{calls.push({url,method:opts.method,body:opts.body});return Response.json({ok:true})};
 const make=(kind,generation)=>successorTransport({token:'t'.repeat(40),kind,enabled:true,generation,fetchImpl});
 await assert.rejects(make('receiver',3)('continue-native-noeffect',{}),/PRINCIPAL_PATH_DENIED/);
 await assert.rejects(make('producer',1)('continue-native-noeffect',{}),/PRINCIPAL_PATH_DENIED/);
 await assert.rejects(make('producer',3)('continue-native-noeffect',{receipt:{}}),/CALLER_AUTHORITY_FORBIDDEN/);
 assert.equal(calls.length,0);
 await make('producer',3)('continue-native-noeffect',{});
 assert.equal(calls.length,1);
 assert.ok(calls[0].url.startsWith('http://127.0.0.1:18181/api/bridge/dev/batches/'));
 assert.ok(calls[0].url.endsWith('/successor/generation3/continue-native-noeffect'));
 assert.equal(calls[0].method,'POST');assert.equal(calls[0].body,'{}');
 await assert.rejects(make('receiver',3)('continuation-readback'),/PRINCIPAL_PATH_DENIED/);
 await assert.rejects(make('producer',1)('continuation-readback'),/PRINCIPAL_PATH_DENIED/);
 await assert.rejects(make('producer',3)('continuation-readback',{}),/READ_ONLY_BODY_DENIED/);
 await make('producer',3)('continuation-readback');
 assert.equal(calls.length,2);assert.equal(calls[1].method,'GET');assert.equal(calls[1].body,undefined);assert.ok(calls[1].url.endsWith('/generation3/continuation-readback'));
});

test('coordinator rejects missing, substituted or unexpected renewal readback',async()=>{
 const {inspectGeneration3CoordinatorRenewalReadback}=await import('./b00106-generation3-coordinator-cli.mjs');
 const renewal={renewalProofSha256:'a'.repeat(64),renewalDeadline:'2026-12-23T16:00:00.000Z',renewalApprovalHead:'b'.repeat(40)};
 assert.deepEqual(inspectGeneration3CoordinatorRenewalReadback({renewalBinding:renewal},renewal),{renewalBinding:renewal});
 assert.deepEqual(inspectGeneration3CoordinatorRenewalReadback({},null),{});
 for(const result of [{},{renewalBinding:{...renewal,renewalApprovalHead:'c'.repeat(40)}},{renewalBinding:{...renewal,renewalDeadline:'2026-12-24T16:00:00.000Z'}}])
  assert.throws(()=>inspectGeneration3CoordinatorRenewalReadback(result,renewal),/RENEWAL_READBACK_CHANGED/);
 assert.throws(()=>inspectGeneration3CoordinatorRenewalReadback({renewalBinding:renewal},null),/RENEWAL_READBACK_CHANGED/);
});

test('transport recovery timeout cannot be selected via caller-forged review',()=>{
 const review={githubReadAuthenticated:true,renewal:{githubReadAuthenticated:true,statement:{transportRecovery:{}}}};
 for(const kind of ['producer','receiver']){
  assert.throws(()=>successorTransport({token:'t'.repeat(40),kind,enabled:true,generation:3,recoveryReview:review}),/RECOVERY_/);
 }
});
