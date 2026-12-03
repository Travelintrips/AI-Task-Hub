import test from 'node:test';
import assert from 'node:assert/strict';
import { B00104_BATCH_ID, canLinkB00104Bridge, resolveB00104BridgeLink, isB00104BridgeLinkConfirmed } from '../src/lib/b00104-owner-bridge-link.ts';

const hostname='dev-ai-task.cstlogistic.co.id';
const job={job_key:'B001-04',status:'PENDING',bridge_job_id:null,bridge_callback_id:null};
const id='11111111-1111-4111-8111-111111111111';
const bridge={id,source:'OPENCLAW',external_id:`batch:${B00104_BATCH_ID}:job:B001-04`,status:'QUEUED'};
const resolve=rows=>resolveB00104BridgeLink({jobs:rows});

test('only the unlinked pending B001-04 on DEV is offered to its Owner',()=>{
 assert.equal(canLinkB00104Bridge(hostname,true,B00104_BATCH_ID,job),true);
 for(const host of ['ai-task.cstlogistic.co.id','localhost','dev-ai-task.cstlogistic.co.id.example.com'])
  assert.equal(canLinkB00104Bridge(host,true,B00104_BATCH_ID,job),false);
 assert.equal(canLinkB00104Bridge(hostname,false,B00104_BATCH_ID,job),false);
 assert.equal(canLinkB00104Bridge(hostname,true,id,job),false);
 for(const other of [undefined,null,{...job,job_key:'B001-03'},{...job,job_key:'B001-05'},
   {...job,bridge_job_id:id},{...job,bridge_callback_id:'already-linked'},
   {...job,bridge_job_id:undefined},{...job,bridge_callback_id:undefined}])
  assert.equal(canLinkB00104Bridge(hostname,true,B00104_BATCH_ID,other),false);
 for(const status of ['RUNNING','PARTIAL','FAILED','BLOCKED','PASS','pending'])
  assert.equal(canLinkB00104Bridge(hostname,true,B00104_BATCH_ID,{...job,status}),false);
});

test('a matching title or another source/batch/job cannot establish B001-04 identity',()=>{
 for(const row of [{...bridge,source:'AI_CORE'},
   {...bridge,external_id:`batch:${id}:job:B001-04`},
   {...bridge,external_id:`batch:${B00104_BATCH_ID}:job:B001-03`},
   {...bridge,external_id:'unrelated',title:'Auto Resume PARTIAL'}])
  assert.throws(()=>resolve([row]),/belum ditemukan/);
 assert.throws(()=>resolve([]),/belum ditemukan/);
});

test('multiple exact candidates are refused even if only one is queued',()=>{
 assert.throws(()=>resolve([bridge,{...bridge,id:'22222222-2222-4222-8222-222222222222'}]),/tidak unik/);
 assert.throws(()=>resolve([bridge,{...bridge,status:'COMPLETED'}]),/tidak unik/);
});

test('already claimed, waiting, and terminal bridges cannot be linked as queued work',()=>{
 for(const status of ['RUNNING','WAITING_FOR_WORKER','WAITING_FOR_ACK','COMPLETED','FAILED',null])
  assert.throws(()=>resolve([{...bridge,status}]),/bukan QUEUED/);
});

test('malformed registry data and UUIDs fail closed',()=>{
 for(const payload of [null,[],{}, {jobs:null},{jobs:{}}])
  assert.throws(()=>resolveB00104BridgeLink(payload),/tidak valid/);
 for(const invalid of ['',null,42,'not-a-uuid','11111111-1111-1111-1111-111111111111'])
  assert.throws(()=>resolve([{...bridge,id:invalid}]),/ID bridge.*tidak valid/);
});

test('one exact queued bridge produces the stable callback correlation for its real UUID',()=>{
 const expected={bridgeJobId:id,callbackId:`b00104-owner-${id}`};
 assert.deepEqual(resolve([bridge]),expected);
 assert.deepEqual(resolve([{...bridge,source:'AI_CORE'},bridge,{...bridge,external_id:'other'}]),expected);
 assert.deepEqual(resolve([bridge]),resolve([bridge]));
});

test('HTTP success alone cannot confirm a different or missing link receipt',()=>{
 const receipt={linked:true,job:{job_key:'B001-04',bridge_job_id:id}};
 assert.equal(isB00104BridgeLinkConfirmed(receipt,id),true);
 for(const payload of [null,'<html>app shell</html>',{}, {linked:true},
   {...receipt,linked:false},{...receipt,job:{job_key:'B001-03',bridge_job_id:id}},
   {...receipt,job:{job_key:'B001-04',bridge_job_id:'22222222-2222-4222-8222-222222222222'}}])
  assert.equal(isB00104BridgeLinkConfirmed(payload,id),false);
});
