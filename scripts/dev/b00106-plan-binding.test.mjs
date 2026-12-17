import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CONFIG as config} from './b00106-evidence-fixture.mjs';
import {sourceManifest,B006_SOURCE_FILES} from './b00106-openai-solution-orchestration.mjs';
import {createSuccessorCoordinator} from './b00106-successor-coordinator.mjs';
import {requireJournalBinding} from './b00106-plan-binding.qa.mjs';
import {B006_WORKER,B006_RETIRED_OPERATION as PARENT} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {randomUUID} from 'node:crypto';
const successorId=randomUUID(),reservationSha256='a'.repeat(64),changed='b'.repeat(64);
const manifest=sourceManifest(config.sourceCommit,Object.fromEntries(B006_SOURCE_FILES.map(p=>[p,'fixture '+p])));
let state;
const calls=[];
const coordinator=createSuccessorCoordinator({config,manifest,successorId,store:{withLock:f=>f(),readEntry:async()=>({found:false}),writeState:async s=>{state=s}},
request:async k=>{calls.push(k);
 if(k==='reserve')return {successorId,reservationSha256,receiptId:randomUUID(),grantsExecution:false,grantsClaim:false,grantsAck:false};
 if(k==='preflight')return {successorId,parentBridgeId:PARENT,reservationSha256,config,eventCount:1,bridgeStatus:'BLOCKED',initialObserverWindowReady:true};
 if(k==='claim-initial')return {accepted:true,reservationSha256,task:{id:successorId,owner:B006_WORKER,status:'RUNNING',lease_token:randomUUID(),lease_until:new Date(Date.now()+600000).toISOString()}};
 throw Error('UNEXPECTED_REQUEST')}});
await assert.rejects(coordinator.initial(),/HANDOFF_ADAPTER_REQUIRED/);
assert.deepEqual(calls,['reserve','preflight','claim-initial']);
const args={config,manifest,successorId,reservationSha256,state};
test('coordinator-generated prefix',()=>requireJournalBinding(args));
for(const [name,mutate,reason] of [
 ['valid hex alternate plan',x=>x.state.planHash=changed,/PLAN_CHANGED/],
 ['different manifest',x=>x.manifest.files[0].sha256=changed,/PLAN_CHANGED/],
 ['different config',x=>x.config.releaseId+='x',/PLAN_CHANGED/],
 ['different successor',x=>x.successorId=randomUUID(),/PLAN_CHANGED/],
 ['reserve digest',x=>x.state.steps.reserve.inputHash=changed,/RESERVE_CHANGED/],
 ['unexpected authority',x=>x.state.steps.reserve.result.grantsAck=true,/RESERVE_CHANGED/],
 ['different reservation',x=>x.reservationSha256=changed,/RESERVE_CHANGED/],
 ['initial digest',x=>x.state.steps['claim-initial'].inputHash=changed,/CLAIM_CHANGED/],
 ['claim rejected',x=>x.state.steps['claim-initial'].result.accepted=false,/CLAIM_CHANGED/],
 ['wrong claim scope',x=>x.state.steps['claim-initial'].result.reservationSha256=changed,/CLAIM_CHANGED/]
])test(name,()=>{const x=structuredClone(args);mutate(x);assert.throws(()=>requireJournalBinding(x),reason)});
