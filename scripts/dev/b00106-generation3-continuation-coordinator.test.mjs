import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalJson,evidenceHash,scopeFor,B006_INPUT,sealProof} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as p,generation3ContinuationNamespace} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {workerInstruction,sourcePlan} from './b00106-openai-solution-orchestration.mjs';
import {CONFIG,fixtureTask,initialFixture} from './b00106-evidence-fixture.mjs';
import {openPrivateStore} from './b00105-initial-cli.mjs';
import {continueGeneration3FixtureLocked,continueGeneration3TransportLocked,inspectGeneration3TransportHandoff,reconcileGeneration3TransportFixtureLocked,G3_TRANSPORT_JOURNAL,G3_TRANSPORT_RECOVERY_QA_JOURNAL} from './b00106-generation3-continuation-coordinator.mjs';
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'g3-sidecar-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const store=await openPrivateStore(root,{owner:{uid:process.getuid(),gid:process.getgid()}});
 const scope=scopeFor(generation3Identity().bridgeJobId),config={...CONFIG,sourceCommit:G3_REPAIR.priorHead},now=Date.now();
 const task=fixtureTask(scope),old={...task,lease_token:randomUUID(),lease_until:new Date(now-1000).toISOString()};
 const reservation={parentBridgeId:generation3Identity().parentBridgeId,successorId:scope.operationId,reservationSha256:G3_REPAIR.reservationSha256};
 const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const buildBase=task=>workerInstruction({config,manifest,scope,phase:'initial',task,successorReservation:reservation,now});
 const oldInstruction={historical:true},originalJournal={steps:{reserve:{result:{...reservation,receiptId:G3_REPAIR.receiptId}},
  'claim-initial':{result:{task:old}},'handoff-initial':{instruction:oldInstruction,result:{instructionSha256:evidenceHash(canonicalJson(oldInstruction)+'\n')}}}};
 await store.writeState(originalJournal);
 const receipt={kind:'B00106_G3_NOEFFECT_SYNTHETIC_RECEIPT',fixtureOnly:true,independentOriginAuthenticated:false,successorId:scope.operationId,
  reservationSha256:reservation.reservationSha256,reservationReceiptId:G3_REPAIR.receiptId,oldClaimReceiptId:randomUUID(),oldLeaseFenceHash:evidenceHash(old.lease_token),oldLeaseExpiresAt:old.lease_until,
  commandExecuted:false,qaArtifactAbsent:true,sourceCommit:config.sourceCommit,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const claim={accepted:true,fixtureOnly:true,reservationSha256:reservation.reservationSha256,claimReceiptId:randomUUID(),task};
 const context={reservationSha256:receipt.reservationSha256,receiptId:receipt.reservationReceiptId,oldClaimReceiptId:receipt.oldClaimReceiptId,
  newClaimReceiptId:claim.claimReceiptId,oldLeaseFenceHash:receipt.oldLeaseFenceHash,newLeaseFenceHash:evidenceHash(task.lease_token),noEffectReceiptSha256:evidenceHash(receipt)};
 const observed={fixtureOnly:true,independentOriginAuthenticated:false,physicalEventCount:4,status:'RUNNING',continuationContext:context,
  continuationBindingSha256:generation3ContinuationNamespace(context).bindingSha256,leaseExpiresAt:task.lease_until};
 let posts=0,reads=0,handoffs=0;
 const opts={store,originalJournal,receipt,now:()=>now,buildBase,postOnce:async()=>{posts++;return claim},readCommitted:async()=>{reads++;return observed},
  writeHandoff:async(n,ins)=>{handoffs++;assert.equal(ins.openClaw.sessionKey,n.sessionKey);return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')}}};
 return {opts,store,originalJournal,counts:()=>[posts,reads,handoffs],observed,run:(patch={})=>store.withLock(()=>continueGeneration3FixtureLocked({...opts,...patch}))};
}
test('durable intent precedes single claim; cached handoff is not reissued and original journal is unchanged',async t=>{
 const v=await fixture(t),a=await v.run(),b=await v.run();
 assert.equal(a.pending,true);assert.deepEqual(a,b);assert.deepEqual(v.counts(),[1,2,1]);assert.deepEqual(await v.store.readState(),v.originalJournal);
 assert.equal(a.grantsExecution,false);assert.equal(JSON.stringify(a).includes('lease_token'),false);
});
test('lost POST response may be observed but token absence prevents handoff or another POST',async t=>{
 const v=await fixture(t);let calls=0;const postOnce=async()=>{calls++;throw Error('lost response')};
 assert.match((await v.run({postOnce})).reason,/UNCERTAIN/);
 assert.match((await v.run({postOnce})).reason,/TOKEN_UNAVAILABLE/);
 assert.equal(calls,1);assert.deepEqual(v.counts(),[0,1,0]);assert.deepEqual(await v.store.readState(),v.originalJournal);
});
test('wrong readback stops handoff; valid readback resumes without claim replay; changed receipt denied',async t=>{
 const v=await fixture(t);
 await assert.rejects(v.run({readCommitted:async()=>({...v.observed,physicalEventCount:2})}),/INDEPENDENT_READBACK/);
 assert.equal((await v.run()).pending,true);
 await assert.rejects(v.run({receipt:{...v.opts.receipt,oldClaimReceiptId:randomUUID()}}),/JOURNAL_CHANGED/);
 assert.deepEqual(v.counts(),[1,1,1]);
});

async function transportFixture(t){
 const f=await fixture(t),{store,originalJournal,buildBase,now,writeHandoff}=f.opts;
 const claim={...(await f.opts.postOnce()),fixtureOnly:false,dispositionId:randomUUID()};
 const common={fixtureOnly:false,independentDbAuthenticated:true,rootCustodyVerified:true,status:'RUNNING',
 reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,
 grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
 const after={...f.observed,...common},before={...common,physicalEventCount:2};
 let posts=0,reads=0,committed=false;
 const request=async(action,body)=>{
  if(action==='continuation-readback'){assert.equal(body,undefined);reads++;return committed?after:before}
  assert.equal(action,'continue-native-noeffect');assert.deepEqual(body,{});posts++;committed=true;return claim;
 };
 const opts={store,originalJournal,buildBase,now,writeHandoff,request};
 return {f,opts,before,after,claim,request,counts:()=>[posts,reads],run:(patch={})=>store.withLock(()=>continueGeneration3TransportLocked({...opts,...patch}))};
}
test('authenticated transport writes new sidecar, exactly one POST, no historical edit or exposed token',async t=>{
 const v=await transportFixture(t),a=await v.run(),b=await v.run();
 assert.equal(a.pending,true);assert.deepEqual(a,b);assert.deepEqual(v.counts(),[1,3]);
 assert.deepEqual(await v.f.store.readState(),v.f.originalJournal);
 assert.equal(JSON.stringify(a).includes('lease_token'),false);
});
test('transport denies unauthenticated readback before intent and an already committed state without token',async t=>{
 const v=await transportFixture(t);
 await assert.rejects(v.run({request:async()=>({...v.before,rootCustodyVerified:false})}),/TRANSPORT_READBACK/);
 assert.equal((await v.f.store.readEntry('native-continuation-transport.json')).found,false);
 const result=await v.run({request:async()=>v.after});assert.match(result.reason,/ALREADY_COMMITTED/);
 assert.equal((await v.f.store.readEntry('native-continuation-transport.json')).found,false);
});
test('lost transport response never replays and wrong fence cannot publish handoff',async t=>{
 const v=await transportFixture(t);
 let calls=0;
 const request=async(action,body)=>{if(action==='continue-native-noeffect'){calls++;await v.request(action,body);throw Error('lost')}return v.request(action,body)};
 assert.match((await v.run({request})).reason,/UNCERTAIN/);
 assert.match((await v.run({request})).reason,/TOKEN_UNAVAILABLE/);
 assert.equal(calls,1);
 const w=await transportFixture(t);
 const bad=async(action,body)=>{const r=await w.request(action,body);return action==='continuation-readback'&&r.physicalEventCount===4?{...r,continuationContext:{...r.continuationContext,newLeaseFenceHash:'a'.repeat(64)}}:r};
 await assert.rejects(w.run({request:bad}),/TRANSPORT_COMMIT_BINDING/);
 assert.equal((await w.run()).pending,true);assert.equal(w.counts()[0],1);
});

test('recording uses independently bound continuation handoff and new token, never the expired original claim',async t=>{
 const v=await transportFixture(t);await v.run();
 const j=(await v.f.store.readEntry('native-continuation-transport.json')).value,old=structuredClone(v.f.originalJournal);
 const result=inspectGeneration3TransportHandoff(old,j);
 assert.equal(result.task.lease_token,v.claim.task.lease_token);assert.notEqual(result.task.lease_token,old.steps['claim-initial'].result.task.lease_token);
 assert.equal(result.context.newClaimReceiptId,v.claim.claimReceiptId);
 const advanced={...old,steps:{...old.steps,failure:{intent:true}}};
 assert.deepEqual(inspectGeneration3TransportHandoff(advanced,j),result);
 for(const delta of [{binding:{...j.binding,journalSha256:'f'.repeat(64)}},{handoff:{instructionSha256:'f'.repeat(64)}},
 {claim:{...j.claim,task:{...j.claim.task,lease_token:randomUUID()}}}])
  assert.throws(()=>inspectGeneration3TransportHandoff(old,{...j,...delta}),/TRANSPORT_RECORD_BINDING/);
});

import {createSuccessorCoordinator} from './b00106-successor-coordinator.mjs';
import {captureGeneration3ContinuationFixture} from './b00106-generation3-continuation-worker.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
test('coordinator transport, exclusive native capture, receiver byte parsing and failure recording use fresh fence end-to-end',async t=>{
 const v=await transportFixture(t),store=v.f.store,identity=generation3Identity(),scope=scopeFor(identity.bridgeJobId);
 const base=v.opts.buildBase(v.claim.task),{config}=base,manifest=base.sourcePlan.manifest,at=v.opts.now();
 const original={version:1,planHash:evidenceHash({config,plan:sourcePlan(config,manifest),identity,expectedManifestSha256:G3_REPAIR.manifestSha256}),steps:structuredClone(v.f.originalJournal.steps)};
 for(const [k,e] of Object.entries(original.steps)){e.intent=true;e.requestedAt=new Date(at-5000).toISOString();e.inputHash=evidenceHash(e.instruction??{key:k})}
 await store.writeState(original);let handoff,bundle,posts=0,proof;
 const coordinator=createSuccessorCoordinator({config,manifest,successorId:identity.bridgeJobId,store,expectedManifestSha256:G3_REPAIR.manifestSha256,repair:G3_REPAIR,continuationTransport:true,now:()=>at,
  writeHandoff:async(phase,ins)=>{assert.equal(phase,'initial-continuation');handoff=ins;return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')}},
  readBundle:async phase=>{assert.equal(phase,'initial-continuation');return bundle},
  request:async(action,body)=>{
   if(action!=='failure')return v.request(action,body);
   posts++;assert.equal(body.leaseToken,v.claim.task.lease_token);
   const c=inspectSuccessorNativePhase({bundle,phase:'initial',config,reservation:handoff.successorReservation,continuationContext:handoff.continuation});
   proof=sealProof('B00106_FAILURE_PROOF',{...scope,...config,recordedAt:new Date(at).toISOString(),native:c.parsed.native,report:c.parsed.report,observation:c.observed.observation,
    normalClaimReceiptId:v.claim.claimReceiptId,failureReceiptId:randomUUID(),leaseFenceHash:evidenceHash(body.leaseToken),
    inputHash:evidenceHash({native:c.parsed.native,observation:c.observed.observation,leaseFenceHash:evidenceHash(body.leaseToken)}),previousCheckpoint:null});
   return {recorded:true,proof,status:'FAILED'};
  }});
 assert.equal((await coordinator['continue-native-noeffect']()).pending,true);
 const root=await mkdtemp(join(tmpdir(),'g3-integrated-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const initial=initialFixture({scope,config,task:v.claim.task,issuedAt:handoff.release.issuedAt});
 const captured=await captureGeneration3ContinuationFixture({root,instruction:handoff,context:handoff.continuation,now:at,
  invoke:async()=>({exitCode:0,uncertain:false,stdout:Buffer.from(canonicalJson(initial.workerRun)+'\n')})});
 const bytes=Object.fromEntries(await Promise.all(Object.entries(captured.paths).map(async([k,path])=>['initial-'+k,await readFile(path)])));
 bytes['original.json']=Buffer.from(B006_INPUT);bytes['attempt1.json']=Buffer.from(initial.observation.artifactBytes);
 bytes['initial-intent.json']=Buffer.from(canonicalJson({kind:'B00106_INITIAL_INTENT',operationId:scope.operationId,sourceCommit:config.sourceCommit,inputSha256:evidenceHash(B006_INPUT)})+'\n');
 bundle={kind:'B00106_SUCCESSOR_PHASE_BYTES_V1',version:1,phase:'initial',successorId:scope.operationId,sourceCommit:config.sourceCommit,reservationSha256:G3_REPAIR.reservationSha256,capturedAt:new Date(at+1000).toISOString(),initialOutputAbsent:true,
 files:Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,b.toString('base64')])),filesSha256:Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,evidenceHash(b)]))};
 const recorded=await coordinator['record-initial']();assert.equal(recorded.proof.normalClaimReceiptId,v.claim.claimReceiptId);
 assert.equal((await coordinator['record-initial']()).proof.proofHash,proof.proofHash);assert.equal(posts,1);
 const saved=await store.readState();for(const k of Object.keys(original.steps))assert.deepEqual(saved.steps[k],original.steps[k]);
 assert.equal(v.counts()[0],1);
});


async function recoveryFixture(t){
 const v=await transportFixture(t),store=v.f.store,originalJournal=v.f.originalJournal;
 const r=originalJournal.steps.reserve.result;
 const binding={journalSha256:evidenceHash(originalJournal),reservationSha256:r.reservationSha256,receiptId:r.receiptId};
 const intent={version:1,binding,requestedAt:new Date(v.opts.now()-10000).toISOString()};
 await store.write(G3_TRANSPORT_JOURNAL,intent);
 const recoveryFixture={kind:'B00106_G3_RECOVERY_QA_FIXTURE',fixtureOnly:true,originalIntentSha256:evidenceHash(intent),...binding,
  grantsClaim:false,grantsExecution:false,grantsAck:false};
 return {...v,store,intent,recoveryFixture,runRecovery:patch=>store.withLock(()=>reconcileGeneration3TransportFixtureLocked({...v.opts,recoveryFixture,...patch}))};
}
test('QA recovery preserves original intent and historical state; one synthetic claim only',async t=>{
 const v=await recoveryFixture(t);
 assert.match((await v.run()).reason,/UNRESOLVED/);
 assert.equal(v.counts()[0],0);
 const a=await v.runRecovery(),b=await v.runRecovery();
 assert.equal(a.pending,true);assert.deepEqual(a,b);assert.equal(v.counts()[0],1);
 assert.deepEqual((await v.store.readEntry(G3_TRANSPORT_JOURNAL)).value,v.intent);
 assert.deepEqual(await v.store.readState(),v.f.originalJournal);
 assert.equal((await v.store.readEntry(G3_TRANSPORT_RECOVERY_QA_JOURNAL)).found,true);
});
test('QA recovery denies changed approval, unauthenticated evidence and already committed phase',async t=>{
 const v=await recoveryFixture(t);
 await assert.rejects(v.runRecovery({recoveryFixture:{...v.recoveryFixture,originalIntentSha256:'a'.repeat(64)}}),/RECOVERY_FIXTURE_BINDING/);
 await assert.rejects(v.runRecovery({request:async()=>({...v.before,independentDbAuthenticated:false})}),/TRANSPORT_READBACK/);
 assert.match((await v.runRecovery({request:async()=>v.after})).reason,/ALREADY_COMMITTED/);
 assert.equal((await v.store.readEntry(G3_TRANSPORT_RECOVERY_QA_JOURNAL)).found,false);
 assert.equal(v.counts()[0],0);
});
test('QA recovery loss of response remains fail closed without a second retry',async t=>{
 const v=await recoveryFixture(t);let attempts=0;
 const request=async(action,body)=>{if(action==='continue-native-noeffect'){attempts++;throw Error('synthetic failure')}return v.request(action,body)};
 assert.match((await v.runRecovery({request})).reason,/UNCERTAIN/);
 assert.match((await v.runRecovery({request})).reason,/UNRESOLVED/);
 assert.equal(attempts,1);
 assert.deepEqual((await v.store.readEntry(G3_TRANSPORT_JOURNAL)).value,v.intent);
});

test('QA recovered handoff uses existing fresh-fence inspector; historical intent cannot serve as handoff',async t=>{
 const v=await recoveryFixture(t);
 await v.runRecovery();
 const entry=(await v.store.readEntry(G3_TRANSPORT_RECOVERY_QA_JOURNAL)).value;
 const inspected=inspectGeneration3TransportHandoff(v.f.originalJournal,entry.transport);
 assert.equal(inspected.task.lease_token,v.claim.task.lease_token);
 assert.notEqual(inspected.task.lease_token,v.f.originalJournal.steps['claim-initial'].result.task.lease_token);
 assert.equal(inspected.context.newClaimReceiptId,v.claim.claimReceiptId);
 assert.throws(()=>inspectGeneration3TransportHandoff(v.f.originalJournal,v.intent),/TRANSPORT_RECORD_BINDING/);
 assert.throws(()=>inspectGeneration3TransportHandoff(v.f.originalJournal,{...entry.transport,handoff:{instructionSha256:'f'.repeat(64)}}),/TRANSPORT_RECORD_BINDING/);
});
test('QA recovery denies changed persisted binding and changed historical intent without additional POST',async t=>{
 const v=await recoveryFixture(t);
 await v.runRecovery();
 const entry=(await v.store.readEntry(G3_TRANSPORT_RECOVERY_QA_JOURNAL)).value;
 await v.store.write(G3_TRANSPORT_RECOVERY_QA_JOURNAL,{...entry,recoveryBinding:'a'.repeat(64)});
 await assert.rejects(v.runRecovery(),/RECOVERY_JOURNAL_CHANGED/);
 await v.store.write(G3_TRANSPORT_RECOVERY_QA_JOURNAL,entry);
 await v.store.write(G3_TRANSPORT_JOURNAL,{...v.intent,requestedAt:new Date(v.opts.now()-20000).toISOString()});
 await assert.rejects(v.runRecovery(),/RECOVERY_FIXTURE_BINDING/);
 assert.equal(v.counts()[0],1);
});

import {classifySpentRecovery,rejectSpentContinuation} from '../../artifacts/api-server/src/lib/b00106-generation3-spent-recovery.mjs';
import {reconcileGeneration3TransportLocked} from './b00106-generation3-continuation-coordinator.mjs';
import {successorTransport} from './b00106-successor-coordinator.mjs';

test('spent #587 stays HOLD across missing journals, concurrent calls and changed approvals',async()=>{
 let effects=0;
 const unexpected=()=>{effects++;throw Error('unexpected write or delivery')};
 for(const found of [true,false]){
  const store={readEntry:unexpected,write:unexpected,writeState:unexpected};
  const calls=Array.from({length:6},()=>assert.rejects(reconcileGeneration3TransportLocked({
   store,originalJournal:{steps:{}},request:unexpected,writeHandoff:unexpected,buildBase:unexpected,
   review:{approvalHead:randomUUID()},requestId:randomUUID()}),/TRANSPORT_RECOVERY_AUTHENTICATED_REQUIRED/));
  await Promise.all(calls);
  {
   const result=classifySpentRecovery(found?{stateHash:'changed',intentHash:'changed',recoveryHash:'changed'}:{});
   assert.equal(result.reason,'RECOVERY_EVIDENCE_MISSING_OR_CHANGED');
   assert.equal(result.remainingAttempts,0);
   assert.equal(result.decision,'HOLD');
  }
 }
 assert.equal(effects,0);
});

test('spent producer refuses POST before fetch and preserves read-only transport',async()=>{
 const calls=[];
 const request=successorTransport({token:'x'.repeat(40),kind:'producer',enabled:true,generation:3,
  fetchImpl:async(url,opts)=>{calls.push(opts.method);return {ok:true,text:async()=>'{}'}}});
 await assert.rejects(request('continue-native-noeffect',{}),/SPENT_CONTINUATION_HOLD/);
 await request('continuation-readback');
 assert.deepEqual(calls,['GET']);
});

test('spent #587 archive cannot confer a new attempt or handoff',()=>{
 const archive={
  stateHash:'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
  intentHash:'7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
  recoveryHash:'996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0'
 };
 const exact=classifySpentRecovery(archive);
 assert.equal(exact.reason,'UNRESOLVED_PRIOR_INTENT');
 assert.deepEqual(exact,classifySpentRecovery({...archive,requestId:'different'}));
 for(const key of Object.keys(archive)){
  const drift=classifySpentRecovery({...archive,[key]:null});
  assert.equal(drift.reason,'RECOVERY_EVIDENCE_MISSING_OR_CHANGED');
  for(const r of [exact,drift]){
   assert.equal(r.decision,'HOLD');
   assert.equal(r.remainingAttempts,0);
   assert.equal(r.commitOutcome,'UNDETERMINED');
   for(const k of ['Reservation','Claim','Execution','Result','Ack'])assert.equal(r['grants'+k],false);
  }
 }
});

test('locked writer rejects spent identity even on partial substitution',()=>{
 const original={identity:{bridgeJobId:'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'},
  receiptId:'1b0c7f86-eb73-483d-8542-992b9f0f8ea8',
  reservationSha256:'83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879'};
 const unrelated={identity:{bridgeJobId:'another'},receiptId:'other',reservationSha256:'e'.repeat(64)};
 assert.doesNotThrow(()=>rejectSpentContinuation(unrelated));
 assert.throws(()=>rejectSpentContinuation({}),/MISSING_IDENTITY/);
 for(const k of Object.keys(original))
  assert.throws(()=>rejectSpentContinuation({...unrelated,[k]:original[k]}),/SPENT_CONTINUATION_HOLD/);
 assert.throws(()=>rejectSpentContinuation(original),/SPENT_CONTINUATION_HOLD/);
});
