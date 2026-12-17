import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {
 enabledB006Reclaim,baseB006Reclaim,verifyCustodianIntent,verifyOwnerIntent,verifyReclaimIntent,
 B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA,
 B006_RECLAIM_SOURCE
} from '../src/lib/b00106-noeffect-reclaim.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const at=Date.parse('2026-12-03T11:48:00Z');
const priorToken='00000000-0000-4000-8000-000000000101';
const priorReceipt='529acb15-d33b-418f-8606-baee7689504c';
const custodianReceipt='00000000-0000-4000-8000-000000000102';
const ownerReceipt='00000000-0000-4000-8000-000000000103';
function fixture(){
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,
  source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',
  batch_status:'PENDING',bridge_status:'RUNNING',owner:'gpt02-dev',
  expected_callback_id:B006_RECLAIM_CALLBACK,callback_id:null,callback_received_at:null,result_verified_at:null,
  evidence:[],lease_until:'2026-12-03T11:26:09Z',lease_token:priorToken};
 const events=[{id:'2af70978-9e2b-4524-9df6-e921a9f29070',kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:example'},
  {id:priorReceipt,kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+priorToken}];
 const body={originalClaimReceiptId:priorReceipt,originalFenceSha256:sha(priorToken),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,
  evidenceSha256:'d'.repeat(64),deviceObservedAt:'2026-12-03T11:47:30Z'};
 return {row,events,body};
}
test('reclaim admission is default disabled, DEV exact source only',()=>{
 const env={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED:'true',
  AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_SOURCE_COMMIT:B006_RECLAIM_SOURCE};
 assert.equal(enabledB006Reclaim(env),true);
 for(const k of ['NODE_ENV','APP_ENV','AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED','AI_TASK_DEV_B00106_SOURCE_COMMIT']){
  const e={...env,[k]:'production'};assert.equal(enabledB006Reclaim(e),false);
 }
 assert.equal(enabledB006Reclaim({}),false);
});
test('custodian needs original claim and exact bounded evidence',()=>{
 const f=fixture();
 const r=verifyCustodianIntent(f.row,f.events,f.body,at);
 assert.equal(r.claim.id,priorReceipt);
 assert.equal(r.oldFenceSha256,sha(priorToken));
});
for(const [name,mutate] of [
 ['wrong bridge',f=>f.row.id='00000000-0000-4000-8000-000000000111'],
 ['wrong external id',f=>f.row.external_id='other'],
 ['wrong Owner callback',f=>f.row.expected_callback_id='bad'],
 ['result already verified',f=>f.row.result_verified_at='2026-12-03T11:40:00Z'],
 ['lease not expired',f=>f.row.lease_until='2026-12-03T11:59:00Z'],
 ['original token changed',f=>f.row.lease_token='00000000-0000-4000-8000-000000000111'],
 ['prior claim sender changed',f=>f.events[1].sender='other'],
 ['prior claim receipt changed',f=>f.body.originalClaimReceiptId='00000000-0000-4000-8000-000000000111'],
 ['device capture too old',f=>f.body.deviceObservedAt='2026-12-03T11:30:00Z'],
 ['device hash wrong',f=>f.body.instructionSha256='a'.repeat(64)],
 ['unexpected event',f=>f.events.push({kind:'RESULT_RECORDED'})]
])test('fail closed: '+name,()=>{
 const f=fixture();mutate(f);assert.throws(()=>verifyCustodianIntent(f.row,f.events,f.body,at),/B00106_RECLAIM_/);
});
test('Owner approval must match independent custodian receipt',()=>{
 const f=fixture();
 f.events.push({id:custodianReceipt,kind:'B00106_NO_EFFECT_VERIFIED',sender:'cst-dev-independent-source-verifier',
  received_at:'2026-12-03T11:47:32Z',payload:{originalClaimReceiptId:priorReceipt,evidenceSha256:f.body.evidenceSha256}});
 const x=verifyOwnerIntent(f.row,f.events,{originalClaimReceiptId:priorReceipt,custodianReceiptId:custodianReceipt,evidenceSha256:f.body.evidenceSha256},at);
 assert.equal(x.custodian.id,custodianReceipt);
 assert.throws(()=>verifyOwnerIntent(f.row,f.events,{originalClaimReceiptId:priorReceipt,custodianReceiptId:'wrong',evidenceSha256:f.body.evidenceSha256},at),/B00106_RECLAIM_/);
});
test('reclaim requires both approvals and never accepts second claim',()=>{
 const f=fixture();
 f.events.push({id:custodianReceipt,kind:'B00106_NO_EFFECT_VERIFIED',sender:'cst-dev-independent-source-verifier',
  received_at:'2026-12-03T11:47:32Z',payload:{originalClaimReceiptId:priorReceipt,evidenceSha256:f.body.evidenceSha256}});
 f.events.push({id:ownerReceipt,kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',
  received_at:'2026-12-03T11:47:40Z',payload:{originalClaimReceiptId:priorReceipt,custodianReceiptId:custodianReceipt,evidenceSha256:f.body.evidenceSha256}});
 const input={originalClaimReceiptId:priorReceipt,custodianReceiptId:custodianReceipt,ownerReceiptId:ownerReceipt,evidenceSha256:f.body.evidenceSha256,leaseSeconds:600};
 const proof=verifyReclaimIntent(f.row,f.events,input,at);
 assert.equal(proof.oldLeaseToken,priorToken);
 for(const mutate of [
  x=>x.input.leaseSeconds=900,x=>x.input.ownerReceiptId='wrong',
  x=>x.events[3].sender='gpt02-dev',x=>x.events[3].payload.evidenceSha256='x',
  x=>x.events.push({kind:'JOB_CLAIMED'}),x=>x.row.lease_until='2026-12-03T12:00:00Z'
 ]){
  const x=structuredClone({row:f.row,events:f.events,input});mutate(x);
  assert.throws(()=>verifyReclaimIntent(x.row,x.events,x.input,at),/B00106_RECLAIM_/);
 }
});
test('route registration has independent custodian, Owner and producer middleware',()=>{
 const source=readFileSync(new URL('../src/routes/b00106-noeffect-reclaim.ts',import.meta.url),'utf8');
 const mounted=readFileSync(new URL('../src/routes/job-bridge.ts',import.meta.url),'utf8');
 assert.match(source,/ownerPrefix\+'\/no-effect-reclaim-readiness',requireAuth/);
 assert.match(source,/prefix\+'\/no-effect-verify',requireCustodian/);
 assert.match(source,/ownerPrefix\+'\/no-effect-reclaim-approve',requireAuth/);
 assert.match(source,/prefix\+'\/no-effect-reclaim',requireProducer/);
 assert.match(source,/FOR UPDATE OF j,b/);
 assert.match(source,/lease_token=\$2::uuid AND lease_until<clock_timestamp\(\)/);
 assert.match(source,/originalClaimReceiptId/);
 assert.match(mounted,/attachB006NoEffectReclaimRoutes\(router,\{requireProducer:requireBridge,requireCustodian:requireDevBatchRecovery\}\)/);
});
