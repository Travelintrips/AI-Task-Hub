import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=x=>createHash('sha256').update(x).digest('hex');
import {readB00106PostnativeDbFacts as read} from './b00106-postnative-independent-db-reader.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_RUN,
 POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER,
 POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {B00106_POSTNATIVE_READER_ROLE,B00106_POSTNATIVE_READER_PRINCIPAL_SQL} from './b00106-postnative-reader-principal.mjs';
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now='2026-12-04T01:00:00.000Z';
const events=()=>Array.from({length:11},(_,i)=>({
 id:u(i+1),event_id:'event-'+i,kind:'OTHER',sender:'OTHER',
 payload:{},received_at:now
}));
function dedicatedPrincipal(){
 const positive=['rolcanlogin','tls_active','public_usage','bridge_usage',
  'batches_select','batch_jobs_select','bridge_jobs_select','events_select',
  'batches_rls','batch_jobs_rls','bridge_jobs_rls','events_rls',
  'batches_scoped_policy','batch_jobs_scoped_policy','bridge_jobs_scoped_policy','events_scoped_policy'];
 const negative=['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication',
  'public_create','bridge_create','has_role_membership',
  'batches_insert','batches_update','batches_delete','batches_truncate','batches_references','batches_trigger','batches_maintain','batches_column_insert','batches_column_update','batches_column_references',
  'batch_jobs_insert','batch_jobs_update','batch_jobs_delete','batch_jobs_truncate','batch_jobs_references','batch_jobs_trigger','batch_jobs_maintain','batch_jobs_column_insert','batch_jobs_column_update','batch_jobs_column_references',
  'bridge_jobs_insert','bridge_jobs_update','bridge_jobs_delete','bridge_jobs_truncate','bridge_jobs_references','bridge_jobs_trigger','bridge_jobs_maintain','bridge_jobs_column_insert','bridge_jobs_column_update','bridge_jobs_column_references',
  'events_insert','events_update','events_delete','events_truncate','events_references','events_trigger','events_maintain','events_column_insert','events_column_update','events_column_references'];
 return {current_role:B00106_POSTNATIVE_READER_ROLE,
  login_role:B00106_POSTNATIVE_READER_ROLE,transaction_read_only:'on',
  ...Object.fromEntries(positive.map(k=>[k,true])),
  ...Object.fromEntries(negative.map(k=>[k,false]))};
}
function fixture({renewed=false}={}){
 const e=events();
 const historic=[
  ['JOB_CREATED','OPENCLAW'],['JOB_CLAIMED','gpt02-dev'],
  ['B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier'],
  ['B00106_NO_EFFECT_OWNER_APPROVED','OWNER'],
  ['JOB_CLAIMED','gpt02-dev'],
  ['B00106_NO_EFFECT_RETRY1_VERIFIED','cst-dev-independent-source-verifier'],
  ['B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','OWNER'],
  ['JOB_CLAIMED','gpt02-dev']
 ];
 historic.forEach(([kind,sender],i)=>{e[i].kind=kind;e[i].sender=sender});
 e[0].event_id='created:'+B006_RECLAIM_BRIDGE;
 for(const i of [1,4,7])e[i].event_id='claimed:'+u(i+25);
 e[7].kind='JOB_CLAIMED';e[7].sender='gpt02-dev';
 e[8].kind=POSTNATIVE_CUSTODIAN;e[8].sender='cst-dev-independent-source-verifier';
 e[8].payload={thirdClaimReceiptId:e[7].id,thirdFenceSha256:sha(u(32)),evidenceSha256:'a'.repeat(64)};
 e[9].kind=POSTNATIVE_OWNER;e[9].sender='OWNER';
 e[9].payload={thirdClaimReceiptId:e[7].id,custodianReceiptId:e[8].id,evidenceSha256:'a'.repeat(64)};
 e[10].kind='JOB_CLAIMED';e[10].sender='gpt02-dev';e[10].event_id='claimed:'+u(20);
 e[10].payload={b006PostNativeBlockedRecovery:true,thirdClaimReceiptId:e[7].id,
  custodianReceiptId:e[8].id,ownerReceiptId:e[9].id,
  originalNativeRunId:POSTNATIVE_RUN,evidenceSha256:'a'.repeat(64)};
 if(renewed){
   // All first 10 event identities and timestamps remain intact.
   Object.assign(e[8].payload,{nativeRunId:POSTNATIVE_RUN,...POSTNATIVE_IMMUTABLE});
   e[10]={id:u(11),event_id:'b00106-postnative-custodian-refreshed-once:'+B006_RECLAIM_BRIDGE,
     kind:POSTNATIVE_REFRESH_CUSTODIAN,sender:'cst-dev-independent-source-verifier',
     received_at:now,payload:{...POSTNATIVE_IMMUTABLE,
       previousCustodianReceiptId:e[8].id,previousOwnerReceiptId:e[9].id,
       thirdClaimReceiptId:e[7].id,
       thirdFenceSha256:sha(u(32)),nativeRunId:POSTNATIVE_RUN,
       evidenceSha256:'a'.repeat(64),deviceObservedAt:now}};
   e.push({id:u(12),event_id:'b00106-postnative-owner-reapproved-once:'+B006_RECLAIM_BRIDGE,
     kind:POSTNATIVE_REFRESH_OWNER,sender:'OWNER',received_at:now,
     payload:{thirdClaimReceiptId:e[7].id,previousOwnerReceiptId:e[9].id,
       custodianReceiptId:e[10].id,evidenceSha256:'a'.repeat(64),ownerId:'actual-session'}});
   e.push({id:u(13),event_id:'claimed:'+u(20),kind:'JOB_CLAIMED',sender:'gpt02-dev',
     received_at:now,payload:{
       b006PostNativeBlockedRecovery:true,thirdClaimReceiptId:e[7].id,
       custodianReceiptId:e[10].id,ownerReceiptId:e[11].id,
       originalNativeRunId:POSTNATIVE_RUN,evidenceSha256:'a'.repeat(64),
       protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256}});
 }
 const job={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',
  batch_status:'PENDING',evidence:[],expected_callback_id:u(30),
  bridge_id:B006_RECLAIM_BRIDGE,source:'OPENCLAW',
  bridge_status:'RUNNING',owner:'gpt02-dev',lease_token:u(20),
  lease_until:'2026-12-04T01:10:00.000Z',
  callback_id:null,callback_received_at:null,result_verified_at:null};
 return {e,job,principal:dedicatedPrincipal(),readonly:'on',now:Date.parse(now)+1000};
}
function client(f){
 const calls=[];
 return {calls,async query(sql,params){
  calls.push({sql,params});
  if(sql==='SHOW transaction_read_only')return {rows:[{transaction_read_only:f.readonly}]};
  if(sql.startsWith('SELECT current_user AS current_role'))return {rowCount:1,rows:[f.principal]};
  if(sql.includes('FROM autonomous_batches a'))return {rowCount:1,rows:[f.job]};
  if(sql.includes('FROM ai_task_bridge.job_events'))return {rowCount:f.e.length,rows:f.e};
  if(sql.startsWith('SELECT clock_timestamp()'))return {rows:[{observed_at:now}]};
  throw Error('unexpected query');
 }};
}
test('pinned SQL inspects column-only DML and MAINTAIN for every table',()=>{
 const sql=B00106_POSTNATIVE_READER_PRINCIPAL_SQL;
 assert.match(sql,/^SELECT current_user AS current_role/);
 const tables=[
  ['public.autonomous_batches','batches'],
  ['public.autonomous_batch_jobs','batch_jobs'],
  ['ai_task_bridge.jobs','bridge_jobs'],
  ['ai_task_bridge.job_events','events']
 ];
 for(const [table,prefix] of tables){
  for(const privilege of ['INSERT','UPDATE','REFERENCES']){
   const alias=prefix+'_column_'+privilege.toLowerCase();
   assert.ok(sql.includes("has_any_column_privilege(current_user,'"+table+"','"+privilege+"') AS "+alias),alias);
  }
  assert.ok(sql.includes("has_table_privilege(current_user,'"+table+"','MAINTAIN') AS "+prefix+"_maintain"));
 }
 assert.ok(sql.includes("pg_catalog.pg_auth_members"));
});
test('independent DB readback is strictly read-only and internal, no result authority',async()=>{
 const f=fixture(),c=client(f);
 const facts=await read(c,{now:f.now});
 assert.equal(facts.historicalEventCount,11);
 assert.equal(facts.claimEventId,'claimed:'+u(20));
 assert.equal(facts.resultRecorded,false);
 assert.equal(facts.ackRecorded,false);
 assert.equal(facts.leaseFenceSha256.length,64);
 assert.equal(c.calls.length,5);
 for(const q of c.calls)assert.match(q.sql,/^(SHOW|SELECT) /);
});
test('renewed fourth claim can be independently read from exactly 13 real-shaped events',async()=>{
 const f=fixture({renewed:true}),c=client(f);
 const facts=await read(c,{now:f.now});
 assert.equal(facts.historicalEventCount,13);
 assert.equal(facts.claimReceiptId,u(13));
 assert.equal(facts.claimEventId,'claimed:'+u(20));
 assert.equal(facts.thirdClaimReceiptId,u(8));
 assert.equal(facts.custodianReceiptId,u(11));
 assert.equal(facts.ownerReceiptId,u(12));
 assert.equal(facts.callbackRecorded,false);
 assert.equal(facts.resultRecorded,false);
 assert.equal(facts.ackRecorded,false);
 assert.equal(c.calls.length,5);
 for(const call of c.calls)assert.match(call.sql,/^(SHOW|SELECT) /);
 assert.ok(c.calls.some(call=>call.sql.includes('LIMIT 14')));
});
const renewedInvalid=[
 ['partial 12-event history',f=>f.e.pop()],
 ['extra 14th event',f=>f.e.push({...f.e[12],id:u(44),event_id:'repeated:fake'})],
 ['forged refreshed custodian event',f=>f.e[10].kind='OTHER'],
 ['wrong refreshed custodian sender',f=>f.e[10].sender='OWNER'],
 ['wrong custodian event id',f=>f.e[10].event_id='b00106-unknown'],
 ['wrong referenced old custodian',f=>f.e[10].payload.previousCustodianReceiptId=u(99)],
 ['wrong referenced old owner',f=>f.e[10].payload.previousOwnerReceiptId=u(99)],
 ['wrong third claim on refresh',f=>f.e[10].payload.thirdClaimReceiptId=u(99)],
 ['wrong third fence on refresh',f=>f.e[10].payload.thirdFenceSha256='f'.repeat(64)],
 ['wrong old native run on refresh',f=>f.e[10].payload.nativeRunId=u(98)],
 ['changed frozen capture hash',f=>f.e[10].payload.captureSha256='f'.repeat(64)],
 ['changed evidence fingerprint',f=>f.e[10].payload.evidenceSha256='f'.repeat(64)],
 ['missing source device observation',f=>delete f.e[10].payload.deviceObservedAt],
 ['stale source observation',f=>f.e[10].payload.deviceObservedAt=new Date(Date.parse(now)-125000).toISOString()],
 ['wrong refreshed owner event',f=>f.e[11].kind='OTHER'],
 ['wrong refreshed owner sender',f=>f.e[11].sender='gpt02-dev'],
 ['wrong refreshed owner event id',f=>f.e[11].event_id='unexpected'],
 ['renewed Owner approves old custodian',f=>f.e[11].payload.custodianReceiptId=f.e[8].id],
 ['renewed Owner reused old Owner receipt',f=>f.e[11].payload.previousOwnerReceiptId=f.e[8].id],
 ['renewed Owner changes evidence hash',f=>f.e[11].payload.evidenceSha256='f'.repeat(64)],
 ['claimed under stale Owner id',f=>f.e[12].payload.ownerReceiptId=f.e[9].id],
 ['claimed under stale custodian id',f=>f.e[12].payload.custodianReceiptId=f.e[8].id],
 ['changed protected readback',f=>f.e[12].payload.protectedReadbackSha256='f'.repeat(64)],
 ['claim posted too late after custodian',f=>f.e[12].received_at=new Date(Date.parse(now)+301000).toISOString()],
 ['duplicate renewed receipt id',f=>f.e[11].id=f.e[10].id]
];
for(const [label,mutate] of renewedInvalid)test('renewed thirteen-event reader fail closed: '+label,async()=>{
 const f=fixture({renewed:true});mutate(f);
 await assert.rejects(()=>read(client(f),{now:f.now}),
 /(B00106_POSTNATIVE_DB_READER_|B00106_POSTNATIVE_READER_PRINCIPAL_)/);
});
const cases=[
 ['transaction not read-only',f=>f.readonly='off'],
 ['service role spoofed as reader',f=>f.principal.login_role='postgres'],
 ['wrong dedicated reader',f=>f.principal.current_role='ai_task_hostinger'],
 ['TLS off',f=>f.principal.tls_active=false],
 ['batches RLS off',f=>f.principal.batches_rls=false],
 ['batch jobs RLS off',f=>f.principal.batch_jobs_rls=false],
 ['bridge jobs RLS off',f=>f.principal.bridge_jobs_rls=false],
 ['bridge events RLS off',f=>f.principal.events_rls=false],
 ['batches scoped policy missing',f=>f.principal.batches_scoped_policy=false],
 ['batch jobs scoped policy missing',f=>f.principal.batch_jobs_scoped_policy=false],
 ['bridge jobs scoped policy missing',f=>f.principal.bridge_jobs_scoped_policy=false],
 ['bridge events scoped policy missing',f=>f.principal.events_scoped_policy=false],
 ['public schema create',f=>f.principal.public_create=true],
 ['bridge schema create',f=>f.principal.bridge_create=true],
 ['can truncate events',f=>f.principal.events_truncate=true],
 ['can reference bridge jobs',f=>f.principal.bridge_jobs_references=true],
 ['can create trigger on batches',f=>f.principal.batches_trigger=true],
 ['superuser',f=>f.principal.rolsuper=true],
 ['RLS bypass',f=>f.principal.rolbypassrls=true],
 ['cannot log in',f=>f.principal.rolcanlogin=false],
 ['cannot select bridge events',f=>f.principal.events_select=false],
 ['can write bridge events',f=>f.principal.events_insert=true],
 ['can update batch jobs',f=>f.principal.batch_jobs_update=true],
 ['can delete bridge jobs',f=>f.principal.bridge_jobs_delete=true],
 ['cannot inherit extra PG roles',f=>f.principal.has_role_membership=true],
 ['column-only INSERT on batches',f=>f.principal.batches_column_insert=true],
 ['column-only UPDATE on batches',f=>f.principal.batches_column_update=true],
 ['column-only REFERENCES on batches',f=>f.principal.batches_column_references=true],
 ['column-only INSERT on batch jobs',f=>f.principal.batch_jobs_column_insert=true],
 ['column-only UPDATE on batch jobs',f=>f.principal.batch_jobs_column_update=true],
 ['column-only REFERENCES on batch jobs',f=>f.principal.batch_jobs_column_references=true],
 ['column-only INSERT on bridge jobs',f=>f.principal.bridge_jobs_column_insert=true],
 ['column-only UPDATE on bridge jobs',f=>f.principal.bridge_jobs_column_update=true],
 ['column-only REFERENCES on bridge jobs',f=>f.principal.bridge_jobs_column_references=true],
 ['column-only INSERT on bridge events',f=>f.principal.events_column_insert=true],
 ['column-only UPDATE on bridge events',f=>f.principal.events_column_update=true],
 ['column-only REFERENCES on bridge events',f=>f.principal.events_column_references=true],
 ['MAINTAIN on batches',f=>f.principal.batches_maintain=true],
 ['MAINTAIN on bridge events',f=>f.principal.events_maintain=true],
 ['wrong batch',f=>f.job.batch_id=u(99)],
 ['wrong source',f=>f.job.source='MANUAL'],
 ['job already completed',f=>f.job.batch_status='PASS'],
 ['callback present',f=>f.job.callback_id=u(90)],
 ['evidence present',f=>f.job.evidence=['SPOOF']],
 ['only 10 events',f=>f.e.pop()],
 ['historical event changed',f=>f.e[3].kind='OTHER'],
 ['duplicate old event',f=>f.e[4].event_id=f.e[1].event_id],
 ['wrong third claim fence',f=>f.e[8].payload.thirdFenceSha256='f'.repeat(64)],
 ['custodian swapped',f=>f.e[8].sender='OWNER'],
 ['owner replaced',f=>f.e[9].sender='AGENT'],
 ['fourth claim event mismatch',f=>f.e[10].event_id='claimed:'+u(21)],
 ['custodian ID mismatch',f=>f.e[10].payload.custodianReceiptId=u(22)],
 ['wrong original run',f=>f.e[10].payload.originalNativeRunId=u(23)],
 ['fake ACK',f=>f.job.callback_received_at=now],
 ['stale database clock',f=>f.now+=60000]
];
for(const [name,mutate] of cases)test('fail closed: '+name,async()=>{
 const f=fixture();mutate(f);await assert.rejects(()=>read(client(f),{now:f.now}),
 /(B00106_POSTNATIVE_DB_READER_|B00106_POSTNATIVE_READER_PRINCIPAL_)/);
});
