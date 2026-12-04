import test from 'node:test';
import assert from 'node:assert/strict';
import {make} from '../../../../scripts/dev/b00106-postnative-signed-fixture.mjs';
import {fixture,token} from '../../../../scripts/dev/b00106-postnative-generation-test-fixture.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {recordB00106PostnativeFailureOnce as record,
 B00106_RESULT_WRITER_PRINCIPAL_SQL,requireB00106PostnativeResultWriter} from
 './b00106-postnative-failure-once.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const clone=x=>structuredClone(x);
function writerPrincipal(){
 return {current_role:'ai_task_b00106_failure_writer_dev',
 login_role:'ai_task_b00106_failure_writer_dev',
 transaction_read_only:'off',
 rolcanlogin:true,tls_active:true,rolsuper:false,rolbypassrls:false,
 rolcreaterole:false,rolcreatedb:false,rolreplication:false,
 bridge_schema_create:false,public_schema_create:false,bridge_delete:false,
 event_update:false,event_delete:false,batch_update:false,job_delete:false,
 bridge_read:true,bridge_update:true,event_read:true,event_insert:true,
 batch_read:true,job_read:true,job_update:true};
}
class FakeWriter {
 constructor(lease,claimId,now,overrides={}){
  this.now=now;this.commands=[];this.principal=writerPrincipal();
  this.overrides=overrides;
  const history=Array.from({length:11},(_,i)=>({
   id:uid(i+100),event_id:'historic-'+i,kind:'OTHER',sender:'OTHER'
  }));
  history[10]={id:claimId,event_id:'claimed:'+token,kind:'JOB_CLAIMED',sender:'gpt02-dev'};
  this.state={bridgeStatus:'RUNNING',batchStatus:'PENDING',
   leaseToken:token,leaseUntil:lease,evidence:[],events:history};
  this.saved=null;this.idCounter=401;this.inTransaction=false;
 }
 async query(sql,params=[]){
  const name=sql.trim().replace(/\s+/g,' ').slice(0,105);
  this.commands.push({sql:name,params});
  if(sql==='BEGIN'){
   if(this.inTransaction)throw Error('transaction active');
   this.saved=clone(this.state);this.inTransaction=true;return {};
  }
  if(sql==='ROLLBACK'){
   if(this.inTransaction)this.state=clone(this.saved);
   this.inTransaction=false;return {};
  }
  if(sql==='COMMIT'){this.inTransaction=false;return {}}
  if(sql===B00106_RESULT_WRITER_PRINCIPAL_SQL)
   return {rowCount:1,rows:[this.principal]};
  if(sql.includes('FOR UPDATE OF j,b')){
   const s=this.state;
   return {rowCount:1,rows:[{
    batch_status:s.batchStatus,evidence:s.evidence,
    bridge_id:B006_RECLAIM_BRIDGE,source:'OPENCLAW',
    bridge_status:s.bridgeStatus,owner:'gpt02-dev',
    lease_token:s.leaseToken,lease_until:s.leaseUntil,
    callback_id:null,callback_received_at:null,result_verified_at:null
   }]};
  }
  if(sql==='SELECT clock_timestamp() AS at')
   return {rows:[{at:new Date(this.now)}]};
  if(sql.includes('FROM ai_task_bridge.job_events')&&sql.includes('LIMIT 15'))
   return {rowCount:this.state.events.length,rows:clone(this.state.events)};
  if(sql.startsWith('INSERT INTO ai_task_bridge.job_events')){
   if(this.overrides.rejectInsert)throw Error('INJECTED_DB_INSERT_FAILURE');
   const event_id=params[1];
   if(this.state.events.some(e=>e.event_id===event_id))
    throw Object.assign(Error('duplicate'),{code:'23505'});
   const kind=sql.includes("'B00106_POSTNATIVE_NONCE_USED'")?
      'B00106_POSTNATIVE_NONCE_USED':'WORKER_FAILED';
   const id=uid(this.idCounter++);
   this.state.events.push({id,event_id,kind,sender:kind==='WORKER_FAILED'?'gpt02-dev':'cst-dev-postnative-writer'});
   return {rowCount:1,rows:[{id}]};
  }
  if(sql.startsWith('UPDATE ai_task_bridge.jobs')){
   if(this.overrides.blockBridgeCAS||this.state.bridgeStatus!=='RUNNING')
    return {rowCount:0,rows:[]};
   this.state.bridgeStatus='FAILED';
   return {rowCount:1,rows:[{id:B006_RECLAIM_BRIDGE}]};
  }
  if(sql.startsWith('UPDATE public.autonomous_batch_jobs')){
   if(this.overrides.blockBatchCAS||this.state.batchStatus!=='PENDING')
    return {rowCount:0,rows:[]};
   this.state.batchStatus='FAILED';
   this.state.evidence=JSON.parse(params[3]);
   return {rowCount:1,rows:[{job_key:'B001-06'}]};
  }
  throw Error('UNEXPECTED_SQL:'+name);
 }
}
async function setup(options={}){
 const {args}=await make();
 const {currentDbReadback,...evidence}=args.bundle;
 const now=args.now+1000;
 const writer=new FakeWriter(currentDbReadback.leaseUntil,
  args.nativeAttestation.claims.claimReceiptId,now,options);
 const reader={commands:[],async query(sql){
  this.commands.push(sql);
  if(['BEGIN READ ONLY','ROLLBACK'].includes(sql))return {};
  throw Error('UNEXPECTED_READER_QUERY');
 }};
 const input={
  readerClient:reader,writerClient:writer,evidence,
  nativeAttestation:args.nativeAttestation,
  custodianAttestation:args.custodianAttestation,
  producerAuthenticated:true,now,
  env:{NODE_ENV:'development',APP_ENV:'development',
   AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED:'true'},
  syntheticTrustLoader:()=>({
   environment:'CST-DEV',source:'root-owned-fixed-manifest',
   trustedPins:args.trustedPins,releaseDecision:'NO_GO'
  }),
  syntheticReadFacts:async()=>({...currentDbReadback,observedAt:new Date(now).toISOString()}),
  syntheticWriterPrincipal:requireB00106PostnativeResultWriter
 };
 return {input,writer,reader,args};
}
test('one real-shaped signed failure atomically consumes nonce, writes FAIL (not PASS), and never ACKs',async()=>{
 const {input,writer,reader}=await setup();
 const r=await record(input);
 assert.equal(r.status,'FAILED');
 assert.equal(r.kind,'B00106_POSTNATIVE_FAILURE_RECORDED');
 assert.equal(r.nonceConsumed,true);
 assert.equal(r.receiverAckIssued,false);
 assert.equal(r.ownerAccepted,false);
 assert.equal(r.grantsClaim,false);
 assert.equal(r.grantsExecution,false);
 assert.equal(r.grantsAck,false);
 assert.equal(writer.state.batchStatus,'FAILED');
 assert.equal(writer.state.bridgeStatus,'FAILED');
 assert.equal(writer.state.events.length,13);
 assert.equal(writer.state.events.filter(x=>x.kind==='WORKER_FAILED').length,1);
 assert.equal(writer.state.events.filter(x=>x.kind==='B00106_POSTNATIVE_NONCE_USED').length,1);
 assert.equal(writer.commands.filter(x=>x.sql==='COMMIT').length,1);
 assert.equal(writer.commands.filter(x=>x.sql==='ROLLBACK').length,0);
 assert.deepEqual(reader.commands,['BEGIN READ ONLY','ROLLBACK']);
 assert.equal(r.leaseToken,undefined);
 assert.equal(r.nonce,undefined);
 assert.ok(!JSON.stringify(writer.state.events.slice(11)).includes(token));
 // The historical claimed:<uuid> event remains immutable and contains the old token.
});
test('same signed nonce cannot be consumed twice: original receipt remains unchanged',async()=>{
 const {input,writer}=await setup();
 await record(input);
 const previous=clone(writer.state);
 await assert.rejects(()=>record(input),/B00106_POSTNATIVE_FAILURE_ONCE_ACTIVE_FOURTH_LEASE_CHANGED/);
 assert.deepEqual(writer.state,previous);
 assert.equal(writer.commands.filter(x=>x.sql==='COMMIT').length,1);
 assert.equal(writer.commands.filter(x=>x.sql==='ROLLBACK').length,1);
});
test('writer principal must have separate direct TLS login and least privilege',async()=>{
 const {input,writer}=await setup();
 writer.principal.current_role='postgres';
 await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
 assert.equal(writer.state.events.length,11);
 assert.equal(writer.commands.at(-1).sql,'ROLLBACK');
});
test('the existing read-only principal cannot secretly be reused for writing',async()=>{
 const {input,writer}=await setup();
 writer.principal.current_role='ai_task_b00106_observer_dev';
 writer.principal.login_role='ai_task_b00106_observer_dev';
 writer.principal.transaction_read_only='on';
 await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
 assert.equal(writer.state.events.length,11);
});
test('role BYPASSRLS forbidden even if table grants appear correct',async()=>{
 const {input,writer}=await setup();
 writer.principal.rolbypassrls=true;
 await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
 assert.equal(writer.state.events.length,11);
});
const blocked=[
 ['claim flag disabled',x=>delete x.input.env.AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED],
 ['producer not authenticated',x=>x.input.producerAuthenticated=false],
 ['read/write DB session shared',x=>x.input.readerClient=x.input.writerClient],
 ['expired lease',x=>x.writer.state.leaseUntil=new Date(x.input.now-1000).toISOString()],
 ['fourth claim expiry artificially extended',x=>x.writer.state.leaseUntil=new Date(Date.parse(x.writer.state.leaseUntil)+1000).toISOString()],
 ['different lease token',x=>x.writer.state.leaseToken=uid(999)],
 ['wrong bridge status',x=>x.writer.state.bridgeStatus='WAITING_FOR_ACK'],
 ['wrong batch status',x=>x.writer.state.batchStatus='PASS'],
 ['pre-existing failed receipt',x=>x.writer.state.events[0].kind='WORKER_FAILED'],
 ['extra historic event',x=>x.writer.state.events.push({id:uid(999),kind:'OTHER',event_id:'extra',sender:'OTHER'})],
 ['forged first signatory',x=>x.input.nativeAttestation.signature='A'.repeat(86)],
 ['foreign run evidence',x=>x.input.evidence.observation={...x.input.evidence.observation,newNativeRunId:uid(999)}],
 ['bridge update CAS failed',x=>x.writer.overrides.blockBridgeCAS=true],
 ['batch update CAS failed',x=>x.writer.overrides.blockBatchCAS=true],
 ['nonce event insert fails',x=>x.writer.overrides.rejectInsert=true]
];
for(const [name,alter] of blocked)test('default-deny and atomic rollback: '+name,async()=>{
 const x=await setup();alter(x);
 await assert.rejects(()=>record(x.input));
 assert.equal(x.writer.state.events.filter(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED').length,0);
 assert.equal(x.writer.state.events.filter(e=>e.kind==='WORKER_FAILED').length,
  name==='pre-existing failed receipt'?1:0);
 assert.ok(!x.writer.commands.some(e=>e.sql==='COMMIT'));
 assert.equal(x.writer.state.bridgeStatus=== 'FAILED'&&x.writer.state.batchStatus==='FAILED',false);
});
test('test-only reader/principal override is refused outside test mode',async()=>{
 const x=await setup(),saved=process.env.NODE_ENV,app=process.env.APP_ENV;
 try{
  process.env.NODE_ENV='production';process.env.APP_ENV='production';
  await assert.rejects(()=>record(x.input),/DISABLED_OR_PRODUCER_NOT_VERIFIED/);
  assert.equal(x.writer.commands.length,0);
 }finally{process.env.NODE_ENV=saved;process.env.APP_ENV=app}
});
