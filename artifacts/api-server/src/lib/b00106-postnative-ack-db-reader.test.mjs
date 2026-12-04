import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {makeSignedAckFixture as fixture}
 from './b00106-postnative-signed-ack-fixture.mjs';
import {B006_BATCH,B006_JOB} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {readB00106IndependentAckDbSnapshot as inspect}
 from './b00106-postnative-ack-db-reader.mjs';

process.env.NODE_ENV='test';process.env.APP_ENV='development';
class FakeReader {
 constructor(base){
  this.base=base;
  this.clock=base.now;
  this.row={
   batch_status:'FAILED',
   evidence:Object.values(base.preflight.proofs).map(p=>JSON.stringify(p)),
   expected_callback_id:base.preflight.callbackId,
   bridge_id:B006_RECLAIM_BRIDGE,
   source:'OPENCLAW',
   external_id:'batch:'+B006_BATCH+':job:'+B006_JOB,
   bridge_status:'WAITING_FOR_ACK',
   owner:'gpt02-dev',
   callback_id:base.preflight.callbackId,
   result_summary:base.preflight.proofs.execution.summary,
   callback_received_at:null,result_verified_at:null
  };
  this.events=structuredClone(base.eventRows);
  this.calls=[];
  this.mode='on';this.tx=false;this.fakeRole='observer';
 }
 async query(sql,pars=[]){
  this.calls.push({sql,pars});
  if(sql==='BEGIN READ ONLY'){this.tx=true;return {}}
  if(sql==='ROLLBACK'){this.tx=false;return {}}
  if(sql==='SHOW transaction_read_only')
   return {rows:[{transaction_read_only:this.mode}]};
  if(sql.includes('SELECT current_user AS current_role'))
   return {rows:[{current_role:'postgres',login_role:'postgres'}],rowCount:1};
  if(sql.includes('FROM public.autonomous_batches a'))
   return {rows:[this.row],rowCount:1};
  if(sql.includes('FROM ai_task_bridge.job_events WHERE job_id=$1'))
   return {rows:this.events,rowCount:this.events.length};
  if(sql==='SELECT clock_timestamp() AS observed_at')
   return {rows:[{observed_at:new Date(this.clock)}]};
  throw Error('UNEXPECTED_DB_SQL:'+sql.slice(0,110));
 }
}
const ready=(options={})=>{
 const base=fixture(options),client=new FakeReader(base);
 return {base,client,input:{
  client,config:base.preflight.config,now:base.now,
  syntheticPrincipalChecker:async c=>{
   assert.equal(c,client);
   if(client.fakeRole!=='observer')throw Error('TEST_WRONG_PG_PRINCIPAL');
  }
 }};
};
test('independent existing observer reads exactly 15 ACK-stage DB events in read-only snapshot, never grants ACK',async()=>{
 const {base,client,input}=ready();
 const snap=await inspect(input);
 assert.equal(snap.kind,'B00106_POSTNATIVE_DEDICATED_ACK_DB_READBACK');
 assert.equal(snap.readerRole,'ai_task_b00106_observer_dev');
 assert.equal(snap.roleVerifiedByPostgreSQL,false);
 assert.equal(snap.liveDatabaseNotContactedByTests,true);
 assert.equal(snap.claimEventIdsContainSecret,true);
 assert.equal(snap.nativeDellObservationVerified,false);
 assert.equal(snap.receiverAckIssued,false);
 assert.equal(snap.ownerAccepted,false);
 assert.equal(snap.grantsAck,false);
 assert.equal(snap.releaseDecision,'NO_GO');
 assert.equal(snap.eventRows.length,15);
 assert.equal(snap.resultSummary,base.preflight.proofs.execution.summary);
 assert.equal(snap.preflight.proofs.failure.proofHash,
  base.preflight.proofs.failure.proofHash);
 assert.deepEqual(client.calls.map(x=>x.sql).filter(x=>/^(BEGIN|ROLLBACK|COMMIT)/.test(x)),
  ['BEGIN READ ONLY','ROLLBACK']);
 assert.ok(!client.calls.some(x=>/^INSERT|^UPDATE|^DELETE|^COMMIT/i.test(x.sql)));
 assert.equal(client.tx,false);
});
test('renewed fourth claim with fresh custodian+Owner receipts is read as exactly 17 events',async()=>{
 const {input,client,base}=ready({renewed:true});
 assert.equal(base.eventRows.length,17);
 const result=await inspect(input);
 assert.equal(result.eventRows.length,17);
 assert.equal(result.eventRows[10].kind,'B00106_POSTNATIVE_CUSTODIAN_REFRESHED');
 assert.equal(result.eventRows[11].kind,'B00106_POSTNATIVE_OWNER_REAPPROVED');
 assert.equal(result.eventRows[16].kind,'RESULT_RECORDED');
 assert.equal(result.releaseDecision,'NO_GO');
 assert.equal(client.tx,false);
});
test('only four scoped tables and one canonical batch/job are queried',async()=>{
 const {client,input}=ready();await inspect(input);
 const batch=client.calls.find(x=>x.sql.includes('FROM public.autonomous_batches a'));
 const events=client.calls.find(x=>x.sql.includes('FROM ai_task_bridge.job_events WHERE job_id=$1'));
 assert.deepEqual(batch.pars,[B006_BATCH]);
 assert.deepEqual(events.pars,[B006_RECLAIM_BRIDGE]);
 assert.equal(client.calls.filter(x=>x.sql.includes('FROM public.autonomous_batches a')).length,1);
 assert.equal(client.calls.filter(x=>x.sql.includes('FROM ai_task_bridge.job_events WHERE job_id=$1')).length,1);
});
test('PostgreSQL TIMESTAMPTZ Date values are canonicalized to the same event SHA',async()=>{
 const {client,input}=ready(),iso=await inspect(input);
 client.events=client.events.map(e=>({...e,received_at:new Date(e.received_at)}));
 const dates=await inspect(input);
 assert.equal(iso.dbHistorySha256,dates.dbHistorySha256);
 assert.equal(iso.preflightSha256,dates.preflightSha256);
});
test('the real principal checker is mandatory if test overrides are absent',async()=>{
 const {client,input}=ready();
 delete input.syntheticPrincipalChecker;
 await assert.rejects(()=>inspect(input));
 assert.deepEqual(client.calls.map(x=>x.sql).filter(x=>/^(BEGIN|ROLLBACK)/.test(x)),
  ['BEGIN READ ONLY','ROLLBACK']);
});
const attacks=[
 ['reader transaction write-capable',x=>{x.client.mode='off'}],
 ['wrong PG login',x=>{x.client.fakeRole='postgres'}],
 ['wrong bridge ID',x=>{x.client.row.bridge_id=randomUUID()}],
 ['foreign batch callback',x=>{x.client.row.callback_id='foreign'}],
 ['wrong callback identity',x=>{x.client.row.expected_callback_id='foreign'}],
 ['job still PENDING',x=>{x.client.row.batch_status='PENDING'}],
 ['job COMPLETED early',x=>{x.client.row.bridge_status='COMPLETED'}],
 ['wrong source',x=>{x.client.row.source='OTHER'}],
 ['wrong owner',x=>{x.client.row.owner='OWNER'}],
 ['already ACKed',x=>{x.client.row.callback_received_at=new Date()}],
 ['changed result summary',x=>{x.client.row.result_summary='fabricated'}],
 ['missing signed failure proof',x=>{x.client.row.evidence.shift()}],
 ['mixed legacy proof',x=>{x.client.row.evidence[0]=JSON.stringify({kind:'B00106_FAILURE_PROOF'})}],
 ['result proof tampered',x=>{let p=JSON.parse(x.client.row.evidence[2]);p.proofHash='f'.repeat(64);x.client.row.evidence[2]=JSON.stringify(p)}],
 ['one event missing',x=>{x.client.events.pop()}],
 ['extra event present',x=>{x.client.events.push({...x.client.events[14],id:randomUUID()})}],
 ['wrong result receipt ID',x=>{x.client.events[14].id=randomUUID()}],
 ['wrong result payload',x=>{x.client.events[14].payload.summaryHash='f'.repeat(64)}],
 ['worker not original',x=>{x.client.events[14].sender='OWNER'}],
 ['callback ACK already in events',x=>{x.client.events[14].kind='CALLBACK_ACK'}],
 ['new result receipt ID',x=>{x.client.events[14].event_id='b00106-result:'+randomUUID()}],
 ['wrong historic custody sender',x=>{x.client.events[2].sender='OWNER'}],
 ['wrong historic event kind',x=>{x.client.events[5].kind='OTHER'}],
 ['wrong event ordering',x=>{x.client.events[10].received_at='2000-01-01T00:00:00.000Z'}],
 ['stale database clock',x=>{x.client.clock=x.base.now-120000}],
 ['future database clock',x=>{x.client.clock=x.base.now+10000}]
];
for(const [label,alter] of attacks)test('read-only ACK snapshot denies '+label,async()=>{
 const x=ready();alter(x);
 await assert.rejects(()=>inspect(x.input));
 assert.equal(x.client.tx,false);
 assert.ok(!x.client.calls.some(q=>/^COMMIT|^INSERT|^UPDATE|^DELETE/i.test(q.sql)));
});
test('synthetic principal override is not legal outside NODE_ENV=test',async()=>{
 const x=ready(),old=process.env.NODE_ENV,app=process.env.APP_ENV;
 try{
  process.env.NODE_ENV='production';process.env.APP_ENV='production';
  await assert.rejects(()=>inspect(x.input),/TEST_ONLY_PRINCIPAL_OVERRIDE_FORBIDDEN/);
  assert.equal(x.client.calls.length,0);
 }finally{process.env.NODE_ENV=old;process.env.APP_ENV=app}
});
