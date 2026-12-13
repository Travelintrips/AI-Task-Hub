import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedBatchAck,nextAfterVerifiedBridgeAck} from '../src/lib/autonomous-batch-bridge-identity.ts';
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
