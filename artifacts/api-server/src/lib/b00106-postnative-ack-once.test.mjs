// Synthetic isolated transaction. No hosted DB, live signer or receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {makeSignedAckFixture as signedFixture}
 from './b00106-postnative-signed-ack-fixture.mjs';
import {B006_BATCH,B006_JOB,B006_PROJECT} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {b00106ForbiddenWriterGrantFields,b00106RequiredWriterColumnAuditFields}
 from './b00106-postnative-writer-grants.mjs';
import {CONFIG} from '../../../../scripts/dev/b00106-evidence-fixture.mjs';
import {recordB00106SignedAckOnce as record,
 requireB00106SignedAckWriterPrincipal,B00106_ACK_WRITER_PRINCIPAL_SQL,
 enabledB00106PostnativeSignedAck} from './b00106-postnative-ack-once.mjs';

process.env.NODE_ENV='test';process.env.APP_ENV='development';
const clone=structuredClone;
const principal=()=>({
 current_role:'ai_task_b00106_ack_writer_dev',
 login_role:'ai_task_b00106_ack_writer_dev',
 transaction_read_only:'off',tls_active:true,rolcanlogin:true,
 rolsuper:false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false,
 rolreplication:false,job_read:true,job_update:false,event_read:true,
 event_insert:true,batch_read:true,batch_job_read:true,
 event_update:false,event_delete:false,batch_job_update:false,
 job_delete:false,public_create:false,bridge_create:false,
 ...Object.fromEntries(b00106ForbiddenWriterGrantFields('ack').map(k=>[k,false])),
 ...Object.fromEntries(b00106RequiredWriterColumnAuditFields('ack').map(k=>[k,true]))
});
class FakeDb{
 constructor(args){
  this.args=args;this.events=clone(args.eventRows);
  this.status='WAITING_FOR_ACK';
  this.batchStatus='FAILED';this.ackReceipt=null;
  this.now=args.now+500;
  this.p=principal();
  this.calls=[];this.saved=null;this.running=false;this.fail='';
  this.callbackId=args.preflight.callbackId;
  this.resultSummary=args.preflight.proofs.execution.summary;
  this.evidence=Object.values(args.preflight.proofs).map(x=>JSON.stringify(x));
 }
 async query(sql,parameters=[]){
  this.calls.push({sql,parameters});
  if(sql==='BEGIN'){
   if(this.running)throw Error('duplicate BEGIN');
   this.saved=clone({events:this.events,status:this.status,ackReceipt:this.ackReceipt});
   this.running=true;return {};
  }
  if(sql==='ROLLBACK'){
   if(this.running){
    this.events=this.saved.events;this.status=this.saved.status;
    this.ackReceipt=this.saved.ackReceipt;
   }
   this.running=false;return {};
  }
  if(sql==='COMMIT'){if(this.fail==='commit')throw Error('INJECTED_COMMIT_UNCERTAIN');
   this.running=false;return {}}
  if(sql===B00106_ACK_WRITER_PRINCIPAL_SQL)
   return {rowCount:1,rows:[this.p]};
  if(sql.includes('FOR UPDATE OF b')){
   return {rowCount:1,rows:[{
    batch_status:this.batchStatus,evidence:this.evidence,
    expected_callback_id:this.callbackId,
    bridge_id:B006_RECLAIM_BRIDGE,
    source:'OPENCLAW',
    external_id:'batch:'+B006_BATCH+':job:'+B006_JOB,
    bridge_status:this.status,owner:'gpt02-dev',
    callback_id:this.callbackId,result_summary:this.resultSummary,
    callback_received_at:this.status==='COMPLETED'?new Date(this.now):null,
    result_verified_at:this.status==='COMPLETED'?new Date(this.now):null
   }]};
  }
  if(sql.includes('FROM ai_task_bridge.job_events WHERE job_id=$1')){
   return {rowCount:this.events.length,rows:clone(this.events)};
  }
  if(sql==='SELECT clock_timestamp() AS at')
   return {rows:[{at:new Date(this.now)}]};
  if(sql.startsWith('INSERT INTO ai_task_bridge.job_events')){
   if(this.fail==='insert')throw Error('INJECTED_INSERT_FAIL');
   if(this.events.some(x=>x.event_id===parameters[1]))
    throw Object.assign(Error('unique'),{code:'23505'});
   const receipt=randomUUID();
   this.events.push({id:receipt,event_id:parameters[1],kind:'CALLBACK_ACK',
    sender:parameters[2],payload:JSON.parse(parameters[3]),
    received_at:new Date(this.now).toISOString()});
   this.ackReceipt=receipt;
   return {rowCount:1,rows:[{id:receipt}]};
  }
  if(sql.startsWith('UPDATE ai_task_bridge.jobs')){
   if(this.fail==='cas'||this.status!=='WAITING_FOR_ACK')
    return {rowCount:0,rows:[]};
   this.status='COMPLETED';
   return {rowCount:1,rows:[{id:B006_RECLAIM_BRIDGE}]};
  }
  throw Error('UNEXPECTED_SQL:'+sql.slice(0,100));
 }
}
class FakeIndependentReader {
 constructor(writer){
  this.writer=writer;this.calls=[];this.readOnly=true;this.tx=false;
  this.principal='ai_task_b00106_observer_dev';
  this.forgeEvent=null;
  this.forgeResultSummary=null;
 }
 async query(sql,pars=[]){
  this.calls.push({sql,pars});
  if(sql==='BEGIN READ ONLY'){this.tx=true;return {}}
  if(sql==='ROLLBACK'){this.tx=false;return {}}
  if(sql==='SHOW transaction_read_only')
   return {rows:[{transaction_read_only:this.readOnly?'on':'off'}]};
  if(sql.includes('FROM public.autonomous_batches a')){
   const w=this.writer;
   return {rowCount:1,rows:[{
    batch_status:w.batchStatus,evidence:structuredClone(w.evidence),
    expected_callback_id:w.callbackId,bridge_id:B006_RECLAIM_BRIDGE,
    source:'OPENCLAW',external_id:'batch:'+B006_BATCH+':job:'+B006_JOB,
    bridge_status:w.status,owner:'gpt02-dev',callback_id:w.callbackId,
    result_summary:this.forgeResultSummary??w.resultSummary,
    callback_received_at:w.status==='COMPLETED'?new Date(w.now):null,
    result_verified_at:w.status==='COMPLETED'?new Date(w.now):null
   }]};
  }
  if(sql.includes('FROM ai_task_bridge.job_events WHERE job_id=$1')){
   const events=structuredClone(this.writer.events);
   if(this.forgeEvent) this.forgeEvent(events);
   return {rowCount:events.length,rows:events};
  }
  if(sql==='SELECT clock_timestamp() AS observed_at')
   return {rows:[{observed_at:new Date(this.writer.now)}]};
  throw Error('UNEXPECTED_INDEPENDENT_READ_SQL:'+sql.slice(0,90));
 }
}
const env={
 NODE_ENV:'development',APP_ENV:'development',
 AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED:'true',
 AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED:'true',
 AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED:'true',
 AI_TASK_DEV_B00106_ENABLED:'true',
 AI_TASK_DEV_B00106_PROJECT_REF:B006_PROJECT,
 AI_TASK_DEV_B00106_RELEASE_ID:CONFIG.releaseId,
 AI_TASK_DEV_B00106_SOURCE_COMMIT:POSTNATIVE_SOURCE,
 AI_TASK_DEV_B00106_OPENAI_MODEL:CONFIG.model,
 AI_TASK_DEV_B00106_NODE_BIN:CONFIG.node
};
function setup(options={}){
 const a=signedFixture(options);
 const db=new FakeDb(a),reader=new FakeIndependentReader(db);
 const input={
  client:db,readerClient:reader,observed:a.observed,receiver:a.receiver,
  observerAttestation:a.observerAttestation,
  receiverAttestation:a.receiverAttestation,
  env:{...env},now:a.now,
  syntheticTrustLoader:()=>({
   source:'root-owned-fixed-receiver-manifest',
   environment:'CST-DEV',releaseDecision:'NO_GO',
   trustedPins:a.trustedPins
  }),
  syntheticWriterPrincipal:requireB00106SignedAckWriterPrincipal,
  syntheticReaderPrincipalChecker:async c=>{
   assert.equal(c,reader);
   if(reader.principal!=='ai_task_b00106_observer_dev')
    throw Error('SYNTHETIC_DEDICATED_DB_ROLE_REQUIRED');
  },
  syntheticIndependentOriginVerifier:async({crossReview})=>({
   kind:'B00106_INDEPENDENT_ORIGIN_VERIFIED_TEST_ONLY',
   nativeObservationVerified:true,databaseCustodyVerified:true,
   receiverPrincipalVerified:true,resultReceiptId:crossReview.resultReceiptId
  })
 };
 return {a,db,reader,input};
}
test('signed receiver evidence commits exactly one ACK and leaves Owner PASS untouched',async()=>{
 const {db,input}=setup();
 const ack=await record(input);
 assert.equal(ack.kind,'B00106_POSTNATIVE_SIGNED_ACK_RECORDED');
 assert.equal(ack.bridgeStatus,'COMPLETED');
 assert.equal(ack.batchStatusUnchanged,'FAILED');
 assert.equal(ack.ownerAccepted,false);
 assert.equal(ack.releaseDecision,'NO_GO');
 assert.equal(ack.grantsExecution,false);
 assert.equal(db.status,'COMPLETED');
 assert.equal(db.batchStatus,'FAILED');
 assert.equal(db.events.length,16);
 assert.equal(db.events.filter(e=>e.kind==='CALLBACK_ACK').length,1);
 assert.equal(db.events.at(-1).payload.kind,'B00106_POSTNATIVE_SIGNED_RECEIVER_ACK');
 assert.equal(db.events.at(-1).payload.noOwnerAcceptance,true);
 assert.equal(db.calls.filter(c=>c.sql==='COMMIT').length,1);
 assert.equal(db.calls.filter(c=>c.sql==='ROLLBACK').length,0);
 assert.equal(ack.leaseToken,undefined);
 assert.equal(ack.privateKey,undefined);
});
test('writer and independent RLS reader use separate sessions; reader never writes and its transaction closes',async()=>{
 const {db,reader,input}=setup();
 await record(input);
 assert.equal(reader.tx,false);
 assert.deepEqual(reader.calls.map(x=>x.sql).filter(x=>/^(BEGIN|COMMIT|ROLLBACK)/.test(x)),
  ['BEGIN READ ONLY','ROLLBACK']);
 assert.ok(!reader.calls.some(x=>/^INSERT|^UPDATE|^DELETE|^COMMIT/i.test(x.sql)));
 assert.equal(db.calls.filter(x=>x.sql==='COMMIT').length,1);
});
test('renewed fourth claim (17 events) is supported by a separate read-only observer without ACK bypass',async()=>{
 const {db,reader,input}=setup({renewed:true});
 assert.equal(db.events.length,17);
 const receipt=await record(input);
 assert.equal(receipt.bridgeStatus,'COMPLETED');
 assert.equal(receipt.batchStatusUnchanged,'FAILED');
 assert.equal(db.events.filter(e=>e.kind==='CALLBACK_ACK').length,1);
 assert.equal(db.events.length,18);
 assert.deepEqual(reader.calls.map(x=>x.sql).filter(x=>/^(BEGIN|ROLLBACK)/.test(x)),
  ['BEGIN READ ONLY','ROLLBACK']);
});
test('same signed nonce/result cannot create a second ACK or second COMMIT',async()=>{
 const {db,input}=setup();
 await record(input);
 const original=clone(db.events);
 await assert.rejects(()=>record(input),
  /EXACT_WAITING_RESULT_NO_PREVIOUS_ACK_REQUIRED/);
 assert.deepEqual(db.events,original);
 assert.equal(db.calls.filter(x=>x.sql==='COMMIT').length,1);
 assert.equal(db.calls.filter(x=>x.sql==='ROLLBACK').length,1);
});
test('writer principal must be a dedicated TLS least privilege receiver',async()=>{
 const {db,input}=setup();
 db.p.rolbypassrls=true;
 await assert.rejects(()=>record(input),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
 assert.deepEqual(db.events,input.client.saved.events);
 assert.equal(db.calls.at(-1).sql,'ROLLBACK');
});
test('read-only observer or postgres cannot write ACK',async()=>{
 for(const role of ['postgres','ai_task_b00106_observer_dev']){
  const {db,input}=setup();
  db.p.current_role=role;db.p.login_role=role;
  await assert.rejects(()=>record(input),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
  assert.equal(db.events.filter(e=>e.kind==='CALLBACK_ACK').length,0);
 }
});
test('live API routing has no new signed-ACK writer endpoint',()=>{
 const source=readFileSync(new URL('../routes/job-bridge.ts',import.meta.url),'utf8');
 const owner=readFileSync(new URL('../routes/b00106-openai-solution.ts',import.meta.url),'utf8');
 assert.doesNotMatch(source,/recordB00106SignedAckOnce/);
 assert.doesNotMatch(owner,/recordB00106SignedAckOnce/);
 assert.match(owner,/B00106_POSTNATIVE_SIGNED_RECEIVER_RECEIPT_REQUIRED/);
});
test('receiving a signed ACK never mutates other batch jobs',async()=>{
 const {db,input}=setup();
 await record(input);
 assert.ok(!db.calls.some(x=>/UPDATE public\.autonomous_batch_jobs/i.test(x.sql)));
 assert.ok(!db.calls.some(x=>/OWNER_ACCEPTED|FUNCTIONAL_COMPLETE_B00106/i.test(x.sql)));
});
const attacks=[
 ['all feature flags absent',x=>{x.input.env.AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED='false'}],
 ['receiver flag absent',x=>{x.input.env.AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED='false'}],
 ['adapter flag absent',x=>{x.input.env.AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED='false'}],
 ['wrong source commit',x=>{x.input.env.AI_TASK_DEV_B00106_SOURCE_COMMIT='f'.repeat(40)}],
 ['bridge already COMPLETED',x=>{x.db.status='COMPLETED'}],
 ['batch already PASS',x=>{x.db.batchStatus='PASS'}],
 ['receipt callback differs',x=>{x.db.callbackId='foreign'}],
 ['result summary differs',x=>{x.db.resultSummary='fabricated'}],
 ['no independent reader connection',x=>{delete x.input.readerClient}],
 ['writer connection reused as observer',x=>{x.input.readerClient=x.input.client}],
 ['independent DB transaction not READ ONLY',x=>{x.reader.readOnly=false}],
 ['independent DB principal is postgres',x=>{x.reader.principal='postgres'}],
 ['independent DB history differs from locked writer',x=>{x.reader.forgeEvent=rows=>{rows[14].payload.callbackId='forged'};}],
 ['independent DB summary differs from writer',x=>{x.reader.forgeResultSummary='other'}],
 ['mixed legacy failure proof',x=>{x.db.evidence.push(JSON.stringify({kind:'B00106_FAILURE_PROOF'}))}],
 ['old ACK event present',x=>{x.db.events[14].kind='CALLBACK_ACK'}],
 ['duplicate result event',x=>{x.db.events.push({...x.db.events[14],id:randomUUID()})}],
 ['tampered observer signature',x=>{x.input.observerAttestation.signature='A'.repeat(86)}],
 ['wrong receiver signature',x=>{x.input.receiverAttestation.signature='A'.repeat(86)}],
 ['wrong result receipt',x=>{x.db.events[14].id=randomUUID()}],
 ['wrong native observed bytes',x=>{x.input.observed.execute.observation.artifactBytes+=' ' }],
 ['wrong trusted key',x=>{x.input.syntheticTrustLoader=()=>({
  source:'root-owned-fixed-receiver-manifest',environment:'CST-DEV',
  releaseDecision:'NO_GO',trustedPins:{...x.a.trustedPins,
    receiver:x.a.trustedPins.observer}})}],
 ['wrong receiver',x=>{x.input.receiver='gpt02-dev'}],
 ['out of date clock',x=>{x.db.now+=120000}],
 ['no independent source reader installed',x=>{delete x.input.syntheticIndependentOriginVerifier}],
 ['fabricated independent source attestation',x=>{x.input.syntheticIndependentOriginVerifier=async()=>({kind:'B00106_INDEPENDENT_ORIGIN_VERIFIED_TEST_ONLY',nativeObservationVerified:false,databaseCustodyVerified:true,receiverPrincipalVerified:true,resultReceiptId:x.a.preflight.proofs.execution.resultReceiptId})}],
 ['missing event insertion',x=>{x.db.fail='insert'}],
 ['lost CAS after inserting ACK',x=>{x.db.fail='cas'}]
];
for(const [label,mutate] of attacks)test('ACK transaction rolls back on '+label,async()=>{
 const x=setup();mutate(x);
 await assert.rejects(()=>record(x.input));
 assert.equal(x.db.events.filter(e=>e.kind==='CALLBACK_ACK').length,
  label==='old ACK event present'?1:0);
 assert.equal(x.db.calls.filter(c=>c.sql==='COMMIT').length,0);
 assert.equal(x.db.status,label==='bridge already COMPLETED'?'COMPLETED':'WAITING_FOR_ACK');
 assert.equal(x.db.ackReceipt,null);
});
test('production environment cannot use synthetic overrides or activate ACK',async()=>{
 const x=setup(),old=process.env.NODE_ENV,app=process.env.APP_ENV;
 try{
  process.env.NODE_ENV='production';process.env.APP_ENV='production';
  assert.equal(enabledB00106PostnativeSignedAck(x.input.env),false);
  await assert.rejects(()=>record(x.input),
   /DEFAULT_OFF_OR_RECEIVER_OBSERVATION_REQUIRED/);
  assert.equal(x.db.calls.length,0);
 }finally{
  process.env.NODE_ENV=old;process.env.APP_ENV=app;
 }
});

test('column-only batch-job UPDATE cannot become an ACK writer permission',async()=>{
 const {db,input}=setup();
 const before=clone(db.events);
 db.p.batch_jobs_column_update=true; // table UPDATE remains denied
 assert.equal(db.p.batch_job_update,false);
 await assert.rejects(()=>record(input),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
 assert.deepEqual(db.events,before);
 assert.equal(db.calls.at(-1).sql,'ROLLBACK');
});
test('ACK writer column-only event UPDATE, MAINTAIN or inherited membership denied',async()=>{
 for(const key of ['events_column_update','bridge_jobs_maintain','has_role_membership']){
  const {db,input}=setup();
  const before=clone(db.events);
  db.p[key]=true;
  await assert.rejects(()=>record(input),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
  assert.deepEqual(db.events,before);
 }
});

test('ACK writer locks bridge row only; batch-job remains SELECT-only',async()=>{
 const {db,input}=setup();
 await record(input);
 const rowLocks=db.calls.map(x=>x.sql).filter(x=>x.includes('FOR UPDATE OF'));
 assert.equal(rowLocks.length,1);
 assert.match(rowLocks[0],/FOR UPDATE OF b$/);
 assert.doesNotMatch(rowLocks[0],/FOR UPDATE OF j|FOR SHARE OF j|FOR KEY SHARE OF j/);
 assert.equal(db.calls.filter(x=>/^UPDATE public\.autonomous_batch_jobs\b/i.test(x.sql)).length,0);
});

test('table-wide bridge UPDATE is rejected despite valid signed ACK proof',async()=>{
 const {db,input}=setup();const before=clone(db.events);
 db.p.job_update=true;
 await assert.rejects(()=>record(input),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
 assert.deepEqual(db.events,before);
 assert.equal(db.calls.at(-1).sql,'ROLLBACK');
});
test('missing exact permitted ACK UPDATE columns denies receiver state transition',async()=>{
 for(const key of b00106RequiredWriterColumnAuditFields('ack')){
  const {db,input}=setup();const before=clone(db.events);
  db.p[key]=false;
  await assert.rejects(()=>record(input),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
  assert.deepEqual(db.events,before);
 }
});
