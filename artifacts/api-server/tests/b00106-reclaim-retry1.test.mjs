import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {baseRetry1,retry1CustodianIntent,retry1OwnerIntent,retry1ClaimIntent,retry1Readiness,
  enabledRetry1,RETRY_VERIFY_KIND,RETRY_OWNER_KIND} from '../src/lib/b00106-reclaim-retry1.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_SOURCE,
  B006_RECLAIM_INSTRUCTION_SHA} from '../src/lib/b00106-noeffect-reclaim.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const t=Date.parse('2026-12-03T15:01:00Z');
const firstToken='00000000-0000-4000-8000-000000000101', secondToken='00000000-0000-4000-8000-000000000102',thirdToken='00000000-0000-4000-8000-000000000103';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(stage=5) {
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,source:'OPENCLAW',
  external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',expected_callback_id:B006_RECLAIM_CALLBACK,
  batch_status:'PENDING',bridge_status:'RUNNING',owner:'gpt02-dev',callback_id:null,
  callback_received_at:null,result_verified_at:null,evidence:[],lease_token:secondToken,
  lease_until:'2026-12-03T14:55:04Z'};
 const events=[
  {id:id(1),event_id:'created:'+B006_RECLAIM_BRIDGE,kind:'JOB_CREATED',sender:'OPENCLAW'},
  {id:id(2),event_id:'claimed:'+firstToken,kind:'JOB_CLAIMED',sender:'gpt02-dev'},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender:'cst-dev-independent-source-verifier',
   payload:{originalClaimReceiptId:id(2),originalFenceSha256:sha(firstToken),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',payload:{
   originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),event_id:'claimed:'+secondToken,kind:'JOB_CLAIMED',sender:'gpt02-dev',
   payload:{b006NoEffectReclaim:true,originalClaimReceiptId:id(2),
    custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}}
 ];
 const body={currentClaimReceiptId:id(5),originalClaimReceiptId:id(2),
  currentFenceSha256:sha(secondToken),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,
  evidenceSha256:'b'.repeat(64),successorJournalSha256:'c'.repeat(64),
  deviceObservedAt:new Date(t-10000).toISOString()};
 if(stage>=6) events.push({id:id(6),kind:RETRY_VERIFY_KIND,
  sender:'cst-dev-independent-source-verifier',received_at:new Date(t-20000).toISOString(),
  payload:{originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),
   evidenceSha256:body.evidenceSha256,successorJournalSha256:body.successorJournalSha256}});
 if(stage>=7) events.push({id:id(7),kind:RETRY_OWNER_KIND,
  sender:'OWNER',received_at:new Date(t-10000).toISOString(),
  payload:{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:body.evidenceSha256}});
 if(stage===8){
  events.push({id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+thirdToken,
   payload:{b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7)}});
  row.lease_token=thirdToken;row.lease_until=new Date(t+600000).toISOString();
 }
 return {row,events,body};
}
test('retry feature remains off with original flag alone',()=>{
 const e={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED:'true',
 AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_SOURCE_COMMIT:B006_RECLAIM_SOURCE};
 assert.equal(enabledRetry1(e),false);e.AI_TASK_DEV_B00106_RETRY1_ENABLED='true';assert.equal(enabledRetry1(e),true);
});
test('exact original five-event lineage is eligible only for a new custodian',()=>{
 const f=fixture();const b=baseRetry1(f.row,f.events,t);
 assert.equal(b.current.id,id(5));assert.equal(retry1CustodianIntent(f.row,f.events,f.body,t).evidenceSha256,f.body.evidenceSha256);
 assert.equal(retry1Readiness(f.row,f.events,t).readiness,'WAITING_RETRY_CUSTODIAN');
});
test('new verified custodian grants only Owner readiness',()=>{
 const f=fixture(6);const b=retry1OwnerIntent(f.row,f.events,{currentClaimReceiptId:id(5),
 custodianReceiptId:id(6),evidenceSha256:f.body.evidenceSha256},t);
 assert.equal(b.custodian.id,id(6));assert.equal(retry1Readiness(f.row,f.events,t).readiness,'READY_RETRY_OWNER_APPROVAL');
});
test('fresh separate Owner authorizes claim validation, without performing it',()=>{
 const f=fixture(7);const a=retry1ClaimIntent(f.row,f.events,{
 currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),
 evidenceSha256:f.body.evidenceSha256,leaseSeconds:600},t);
 assert.equal(a.oldLeaseToken,secondToken);assert.equal(retry1Readiness(f.row,f.events,t).readiness,'RETRY_OWNER_APPROVED');
});
test('third lease readback is terminal for retry1 and grants no fourth attempt',()=>{
 const f=fixture(8);assert.equal(retry1Readiness(f.row,f.events,t).readiness,'RETRY_LEASE_RECLAIMED');
 assert.throws(()=>retry1ClaimIntent(f.row,f.events,{},t),/B00106_RECLAIM_RETRY_/);
});
const negatives=[
 ['active second lease',f=>f.row.lease_until=new Date(t+10000).toISOString(),5],
 ['wrong source',f=>f.row.source='OTHER',5],
 ['wrong bridge',f=>f.row.id=id(400),5],
 ['wrong callback',f=>f.row.expected_callback_id='foreign',5],
 ['unexpected result',f=>f.row.result_verified_at=new Date(t).toISOString(),5],
 ['unexpected batch effect',f=>f.row.evidence.push('result'),5],
 ['changed first claim receipt',f=>f.events[1].id=id(999),5],
 ['changed first fence',f=>f.events[2].payload.originalFenceSha256='f'.repeat(64),5],
 ['missing first custodian',f=>f.events[2].kind='OTHER',5],
 ['changed first Owner',f=>f.events[3].payload.custodianReceiptId=id(99),5],
 ['unapproved prior reclaim',f=>f.events[4].payload.ownerReceiptId=id(999),5],
 ['wrong current token',f=>f.row.lease_token=firstToken,5],
 ['changed instruction hash',f=>f.body.instructionSha256='d'.repeat(64),5],
 ['stale DELL snapshot',f=>f.body.deviceObservedAt=new Date(t-121000).toISOString(),5],
 ['missing successor journal hash',f=>delete f.body.successorJournalSha256,5],
 ['changed current receipt',f=>f.body.currentClaimReceiptId=id(999),5],
 ['stale custodian receipt',f=>f.events[5].received_at=new Date(t-301000).toISOString(),6],
 ['wrong Owner evidence',f=>f.events[6].payload.evidenceSha256='f'.repeat(64),7],
 ['wrong lease seconds',f=>f.body.leaseSeconds=300,7]
];
for(const [name,mutate,stage] of negatives)test('fail closed: '+name,()=>{
 const f=fixture(stage);mutate(f);const action=stage===5?
  ()=>{if(['changed instruction hash','stale DELL snapshot','missing successor journal hash','changed current receipt'].includes(name))return retry1CustodianIntent(f.row,f.events,f.body,t);return baseRetry1(f.row,f.events,t);}:
  stage===6?()=>retry1OwnerIntent(f.row,f.events,{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:f.body.evidenceSha256},t):
  ()=>retry1ClaimIntent(f.row,f.events,{currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),evidenceSha256:f.body.evidenceSha256,leaseSeconds:f.body.leaseSeconds??600},t);
 assert.throws(action,/B00106_RECLAIM_RETRY_/);
});
