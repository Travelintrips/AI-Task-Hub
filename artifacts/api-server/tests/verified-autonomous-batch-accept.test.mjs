import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateVerifiedAutonomousBatchAcceptance as verify} from '../src/lib/verified-autonomous-batch-accept.mjs';
const id='cca69bba-0582-474b-aec8-1c478afbf09e', job='B001-01';
const original='94df42e8-f6ca-4cc6-a619-9f6f7789f47c';
const callback='b00101-dell-audit-48b344a8-e27f-4ec5-a67b-bda036229960';
const valid=()=>({
 devOnly:true,batchId:id,jobKey:job,tenant:'default',companyId:'default',
 batchStatus:'PARTIAL',evidence:['original historical evidence'],bridgeJobId:original,bridgeCallbackId:callback,
 bridge:{id:original,source:'OPENCLAW',external_id:`batch:${id}:job:${job}`,status:'COMPLETED',
  callback_id:callback,owner:'cst-dev-openclaw-b00101-audit-relay',
  result_verified_at:'2026-12-01T15:38:13Z',callback_received_at:'2026-12-01T15:38:13Z'},
 events:{resultCount:1,ackCount:1,receiverIndependent:true}
});
test('accept exact verified original bridge and independent ACK',()=>{
 const r=verify(valid());assert.equal(r.allowed,true);assert.equal(r.reason,'ORIGINAL_BRIDGE_RESULT_AND_RECEIVER_VERIFIED');
});
test('accept an originally PENDING job only when the original bridge and independent receiver proof are complete',()=>{
 const a=valid();a.batchStatus='PENDING';
 assert.equal(verify(a).allowed,true);
 a.events.ackCount=0;assert.equal(verify(a).allowed,false);
});
test('idempotent already PASS is acceptable only with the same real proof',()=>{
 const a=valid();a.batchStatus='PASS';assert.equal(verify(a).allowed,true);
 a.events.ackCount=0;assert.equal(verify(a).allowed,false);
});
const bad=[
 ['production is always blocked',a=>a.devOnly=false],
 ['invalid job',a=>a.jobKey='../../B001-01'],
 ['wrong tenant',a=>a.companyId='another-company'],
  ['missing historical evidence',a=>a.evidence=[]],
 ['unknown bridge id',a=>a.bridgeJobId='ffffffff-ffff-4fff-8fff-ffffffffffff'],
 ['wrong external id',a=>a.bridge.external_id='batch:'+id+':job:B001-02'],
 ['different source',a=>a.bridge.source='AI_CORE'],
 ['not completed',a=>a.bridge.status='WAITING_FOR_ACK'],
 ['no verified receiver timestamp',a=>a.bridge.callback_received_at=null],
 ['no verification timestamp',a=>a.bridge.result_verified_at=null],
 ['callback mismatch',a=>a.bridgeCallbackId='different'],
 ['no result',a=>a.events.resultCount=0],
 ['duplicate result',a=>a.events.resultCount=2],
 ['no receiver ACK',a=>a.events.ackCount=0],
 ['duplicate receiver ACK',a=>a.events.ackCount=2],
 ['receiver same as producer',a=>a.events.receiverIndependent=false],
];
for(const [name,mutate] of bad){
 test('fail closed: '+name,()=>{const a=valid();mutate(a);assert.equal(verify(a).allowed,false)});
}
console.log('B00101_VERIFIED_OWNER_ACCEPTANCE_NEGATIVE_CONTRACT_LOADED');
