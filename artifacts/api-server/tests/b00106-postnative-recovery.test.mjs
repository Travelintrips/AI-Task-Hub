import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {enabledPostnative,basePostnative,postnativeCustodianIntent,
  postnativeOwnerIntent,postnativeClaimIntent,postnativeReadiness,
  POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_RUN,
  POSTNATIVE_IMMUTABLE,POSTNATIVE_SOURCE} from '../src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,
  B006_RECLAIM_INSTRUCTION_SHA} from '../src/lib/b00106-noeffect-reclaim.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const at=Date.parse('2026-12-03T16:50:00Z');
const orig='00000000-0000-4000-8000-000000000101',second='00000000-0000-4000-8000-000000000102',third='00000000-0000-4000-8000-000000000103',next='00000000-0000-4000-8000-000000000104';
const stamped=x=>new Date(x).toISOString();
function fixture(stage=8){
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,
   source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',
   expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',
   owner:'gpt02-dev',callback_id:null,callback_received_at:null,result_verified_at:null,
   evidence:[],lease_token:third,lease_until:stamped(at-1800000)};
 const events=[
  {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+B006_RECLAIM_BRIDGE,payload:{}},
  {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender:'cst-dev-independent-source-verifier',event_id:'verify-original',payload:{
    originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',payload:{
    originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,payload:{
    b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
  {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender:'cst-dev-independent-source-verifier',event_id:'verify-retry1',payload:{
    originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),
    successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
  {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',payload:{
    currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
  {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,payload:{
    b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),
    evidenceSha256:'b'.repeat(64),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,
   ...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),deviceObservedAt:stamped(at-30000)};
 if(stage>=9)events.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender:'cst-dev-independent-source-verifier',
   event_id:'b00106-postnative-verified:'+B006_RECLAIM_BRIDGE,
   received_at:stamped(at-25000),payload:{...body}});
 if(stage>=10)events.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',
   event_id:'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,
   received_at:stamped(at-10000),payload:{
     thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:body.evidenceSha256,ownerId:'google_owner'}});
 if(stage>=11){
   events.push({id:id(11),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+next,
     payload:{b006PostNativeBlockedRecovery:true,thirdClaimReceiptId:id(8),
       custodianReceiptId:id(9),ownerReceiptId:id(10),evidenceSha256:body.evidenceSha256}});
   row.lease_token=next;row.lease_until=stamped(at+900000);
 }
 return {row,events,body};
}
test('postnative gate is distinct, DEV-only and off by default',()=>{
 const e={NODE_ENV:'development',APP_ENV:'development',AI_TASK_DEV_B00106_ENABLED:'true',
  AI_TASK_DEV_B00106_SOURCE_COMMIT:POSTNATIVE_SOURCE,AI_TASK_DEV_B00106_PROJECT_REF:'xssrfshdrtdfupgqwfdw',
  AI_TASK_DEV_B00106_RELEASE_ID:'b00106-dev-20261203-pr286',AI_TASK_DEV_B00106_OPENAI_MODEL:'gpt-6-astra',
  AI_TASK_DEV_B00106_NODE_BIN:'C:\\Users\\user\\AppData\\Local\\OpenClaw\\deps\\node24-compatible\\node-v24.22.1-win-x64\\node.exe'};
 assert.equal(enabledPostnative(e),false);
 e.AI_TASK_DEV_B00106_POSTNATIVE_ENABLED='true';assert.equal(enabledPostnative(e),true);
 e.NODE_ENV='production';assert.equal(enabledPostnative(e),false);
 e.NODE_ENV='development';e.AI_TASK_DEV_B00106_SOURCE_COMMIT='f'.repeat(40);assert.equal(enabledPostnative(e),false);
});
test('unchanged eight events and expired third lease only allow a fresh custodian proposal',()=>{
 const f=fixture();
 const b=basePostnative(f.row,f.events,at);
 assert.equal(b.third.id,id(8));
 assert.equal(postnativeReadiness(f.row,f.events,at).readiness,'WAITING_POSTNATIVE_CUSTODIAN');
 assert.equal(postnativeCustodianIntent(f.row,f.events,f.body,at).attestation.nativeRunId,POSTNATIVE_RUN);
});
test('the actual blocked capture gives Owner readiness only after a NEW custodian event',()=>{
 const f=fixture(9);
 const p=postnativeOwnerIntent(f.row,f.events,{
   thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:f.body.evidenceSha256},at);
 assert.equal(p.custodian.id,id(9));
 const r=postnativeReadiness(f.row,f.events,at);
 assert.equal(r.readiness,'READY_POSTNATIVE_OWNER');
 assert.equal(r.thirdClaimReceiptId,id(8));
});
test('only two fresh distinct approvals can validate a new postnative lease',()=>{
 const f=fixture(10);
 const p=postnativeClaimIntent(f.row,f.events,{leaseSeconds:900,thirdClaimReceiptId:id(8),
   custodianReceiptId:id(9),ownerReceiptId:id(10),evidenceSha256:f.body.evidenceSha256},at);
 assert.equal(p.oldLeaseToken,third);assert.equal(p.owner.id,id(10));
 assert.equal(postnativeReadiness(f.row,f.events,at).readiness,'POSTNATIVE_OWNER_APPROVED');
});
test('fourth claim history is final and gives no fifth attempt',()=>{
 const f=fixture(11);
 assert.equal(postnativeReadiness(f.row,f.events,at).readiness,'POSTNATIVE_LEASE_CLAIMED');
 assert.throws(()=>postnativeClaimIntent(f.row,f.events,{leaseSeconds:900},at),/B00106_POSTNATIVE_/);
});
const negatives=[
 ['active third lease',f=>f.row.lease_until=stamped(at+20000),8,'base'],
 ['changed original source',f=>f.row.source='AI_CORE',8,'base'],
 ['changed batch',f=>f.row.batch_id=id(999),8,'base'],
 ['wrong owner',f=>f.row.owner='another-worker',8,'base'],
 ['missing old callback',f=>f.row.callback_id='missing',8,'base'],
 ['already has batch evidence',f=>f.row.evidence.push('fake'),8,'base'],
 ['missing root 1st custodian',f=>f.events[2].kind='OTHER',8,'base'],
 ['changed first claim',f=>f.events[1].id=id(90),8,'base'],
 ['changed first owner',f=>f.events[3].payload.custodianReceiptId=id(90),8,'base'],
 ['changed retry1 custodian journal',f=>f.events[5].payload.successorJournalSha256='d'.repeat(64),8,'base'],
 ['changed third claim fence',f=>f.row.lease_token=second,8,'base'],
 ['extra already failed event',f=>f.events.push({id:id(99),kind:'WORKER_FAILED'}),8,'owner'],
 ['same old no-effect approval used again',f=>f.body.thirdClaimReceiptId=id(2),8,'custodian'],
 ['forged blocked native run',f=>f.body.nativeRunId=id(100),8,'custodian'],
 ['forged native stdout',f=>f.body.stdoutSha256='d'.repeat(64),8,'custodian'],
 ['changed protected root hash',f=>f.body.protectedReadbackSha256='d'.repeat(64),8,'custodian'],
 ['missing QA artifact hash',f=>delete f.body.qaArtifactSha256,8,'custodian'],
 ['stale DELL snapshot',f=>f.body.deviceObservedAt=stamped(at-121000),8,'custodian'],
 ['changed custodian receipt id',f=>f.events[8].id=id(99),9,'owner'],
 ['changed evidence hash at Owner',f=>f.events[8].payload.evidenceSha256='d'.repeat(64),9,'owner'],
 ['expired new custodian evidence',f=>f.events[8].received_at=stamped(at-301000),9,'owner'],
 ['no genuine Owner receipt',f=>f.events[9].kind='OTHER',10,'claim'],
 ['old Owner approval reused',f=>f.events[9].id=id(4),10,'claim'],
 ['changed Owner-to-custodian link',f=>f.events[9].payload.custodianReceiptId=id(2),10,'claim'],
 ['changed third fence after Owner approval',f=>f.row.lease_token=second,10,'claim'],
 ['wrong claim lease duration',f=>f.body.leaseSeconds=600,10,'claim']
];
for(const [label,mutate,stage,mode] of negatives)test('fail closed: '+label,()=>{
 const f=fixture(stage);mutate(f);
 const go=()=>{
  if(mode==='base')return basePostnative(f.row,f.events,at);
  if(mode==='custodian')return postnativeCustodianIntent(f.row,f.events,f.body,at);
  if(mode==='owner')return postnativeOwnerIntent(f.row,f.events,{
    thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:f.body.evidenceSha256},at);
  return postnativeClaimIntent(f.row,f.events,{thirdClaimReceiptId:id(8),
   custodianReceiptId:id(9),ownerReceiptId:id(10),
   evidenceSha256:f.body.evidenceSha256,leaseSeconds:f.body.leaseSeconds??900},at);
 };
 assert.throws(go,/B00106_POSTNATIVE_/);
});
