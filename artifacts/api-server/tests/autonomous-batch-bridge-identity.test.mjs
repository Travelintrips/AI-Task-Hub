import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedBatchAck,nextAfterVerifiedBridgeAck,planNextVerifiedBatchJob} from '../src/lib/autonomous-batch-bridge-identity.ts';
const identity={batchId:'batch-a',companyId:'tenant-a',jobKey:'B001-01',bridgeJobId:'bridge-1',callbackId:'callback-1'};
const ack={bridgeJobId:'bridge-1',callbackId:'callback-1',status:'COMPLETED',verifiedAt:'2026-11-30T00:00:00Z'};
const jobs=[{job_key:'B001-01',status:'PASS'},{job_key:'B001-02',status:'PENDING'}];
test('accepts exact verified bridge ACK',()=>assert.equal(verifiedBatchAck(identity,ack),true));
test('rejects wrong job',()=>assert.equal(verifiedBatchAck(identity,{...ack,bridgeJobId:'bridge-2'}),false));
test('rejects wrong callback',()=>assert.equal(verifiedBatchAck(identity,{...ack,callbackId:'callback-2'}),false));
test('rejects unverified and pending ACK',()=>{assert.equal(verifiedBatchAck(identity,{...ack,verifiedAt:null}),false);assert.equal(verifiedBatchAck(identity,{...ack,status:'WAITING_FOR_ACK'}),false)});
test('selects successor only after exact ACK and persisted PASS',()=>assert.equal(nextAfterVerifiedBridgeAck(identity,ack,jobs),'B001-02'));
test('blocks on partial job',()=>assert.equal(nextAfterVerifiedBridgeAck(identity,ack,[...jobs,{job_key:'B001-03',status:'PARTIAL'}]),null));
test('sorts unordered input before advancing',()=>assert.equal(nextAfterVerifiedBridgeAck(identity,ack,[jobs[1],jobs[0]]),'B001-02'));
test('verified ACK cannot skip earlier incomplete job',()=>{
 const rows=[{job_key:'B001-05',status:'PENDING'},{job_key:'B001-06',status:'PASS'},{job_key:'B001-07',status:'PENDING'}];
 assert.equal(nextAfterVerifiedBridgeAck({...identity,jobKey:'B001-06'},ack,rows),null);
});
test('verified ACK cannot advance from stale completed predecessor',()=>{
 assert.equal(nextAfterVerifiedBridgeAck(identity,ack,[jobs[0],{...jobs[1],status:'PASS'},{job_key:'B001-03',status:'PENDING'}]),null);
});
test('verified ACK rejects duplicate job identity',()=>assert.equal(nextAfterVerifiedBridgeAck(identity,ack,[...jobs,jobs[0]]),null));
test('B001-07 synthetic selection requires persisted B001-06 PASS and matching verified ACK',()=>{
 const rows=Array.from({length:8},(_,i)=>({job_key:'B001-0'+(i+1),status:i<6?'PASS':'PENDING'}));
 const target={...identity,jobKey:'B001-06'};
 assert.equal(nextAfterVerifiedBridgeAck(target,ack,rows),'B001-07');
 assert.equal(nextAfterVerifiedBridgeAck(target,{...ack,verifiedAt:null},rows),null);
 assert.equal(nextAfterVerifiedBridgeAck(target,{...ack,callbackId:'different'},rows),null);
 assert.equal(nextAfterVerifiedBridgeAck(target,ack,rows.map(j=>j.job_key==='B001-06'?{...j,status:'PENDING'}:j)),null);
});

const syntheticPlan=()=>{
 const scope={batchId:'batch-a',companyId:'tenant-a'};
 return {scope,snapshot:{...scope,jobs:Array.from({length:8},(_,i)=>({
  job_key:'B001-0'+(i+1),status:i<6?'PASS':'PENDING',evidence:i<6?['synthetic persisted proof']:[],
  bridge_job_id:i===5?identity.bridgeJobId:null,bridge_callback_id:i===5?identity.callbackId:null}))},
  identity:{...identity,jobKey:'B001-06'},ack:{...ack}};
};
test('advisory B001-07 plan binds predecessor, successor and persisted tenant scope',()=>{
 const p=syntheticPlan();
 assert.deepEqual(planNextVerifiedBatchJob(p),{...p.scope,predecessor:'B001-06',nextJobKey:'B001-07'});
});
test('advisory plan rejects cross-tenant and cross-batch readback or identity',()=>{
 for(const field of ['batchId','companyId'])for(const part of ['snapshot','identity']){
  const p=syntheticPlan();p[part][field]='other';assert.equal(planNextVerifiedBatchJob(p),null);
 }
});
test('advisory plan rejects missing persisted evidence even with matching ACK',()=>{
 for(const evidence of [[],['  ']]){
  const p=syntheticPlan();p.snapshot.jobs[4].evidence=evidence;assert.equal(planNextVerifiedBatchJob(p),null);
 }
});
test('advisory plan rejects unaccepted B001-06 and invalid ACK',()=>{
 const p=syntheticPlan();p.snapshot.jobs[5].status='PENDING';assert.equal(planNextVerifiedBatchJob(p),null);
 const q=syntheticPlan();q.ack.callbackId='wrong';assert.equal(planNextVerifiedBatchJob(q),null);
});
test('advisory plan is read-only and deterministic on duplicate delivery',()=>{
 const p=syntheticPlan(),before=JSON.stringify(p);
 assert.deepEqual(planNextVerifiedBatchJob(p),planNextVerifiedBatchJob(p));
 assert.equal(JSON.stringify(p),before);
});

test('advisory plan requires persisted predecessor bridge and callback link',()=>{
 for(const field of ['bridge_job_id','bridge_callback_id'])for(const value of [null,'other']){
  const p=syntheticPlan();p.snapshot.jobs[5][field]=value;
  assert.equal(planNextVerifiedBatchJob(p),null);
 }
});
