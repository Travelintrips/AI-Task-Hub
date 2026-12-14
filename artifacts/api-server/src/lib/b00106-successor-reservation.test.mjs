import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PARENT_GUARD_SQL,PARENT_GUARD_SOURCE_SHA} from './b00106-parent-database-fence.mjs';
import {B006_BATCH,B006_JOB} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as parent,B006_RECLAIM_CALLBACK} from './b00106-noeffect-reclaim.mjs';
import {B00106_PREDECESSOR_BRIDGE as predecessor,B00106_PREDECESSOR_SQL,
 inspectB00106SuccessorPredecessor} from './b00106-successor-predecessor.mjs';
import {predecessorFixture} from './b00106-successor-predecessor.fixture.mjs';
import {SUCCESSOR_ACTION,SUCCESSOR_KEY,SUCCESSOR_EVENT_ID,SUCCESSOR_EVENT_KIND,
 SUCCESSOR_PARENT_LOCK_SQL,SUCCESSOR_PARENT_FACTS_SQL,SUCCESSOR_INSERT_SQL,SUCCESSOR_READBACK_SQL,
 successorIdentity,successorAuthorizationManifest,inspectSuccessorReservationIntent as inspect,inspectSuccessorParentFacts,
 inspectSuccessorReservationReadback as reconcile,inspectSuccessorInitialClaimBinding,reserveSuccessorDisposableRegistry as reserve,
 readSuccessorReservation as read} from './b00106-successor-reservation.mjs';
const h=x=>x.repeat(64);
const now=Date.UTC(2026,11,13,18),at=(delta=0)=>new Date(now+delta).toISOString();
const receipt='10000000-0000-4000-8000-000000000013';
function fixture(){
 const original=predecessorFixture();original.dbObservedAt=at();
 const proof=inspectB00106SuccessorPredecessor(original);
 const successorId='10000000-0000-4000-8000-000000000011';
 const intent={successorId,action:SUCCESSOR_ACTION,candidateSha:'a'.repeat(40),reviewEvidenceSha256:h('a'),
 parentRowSha256:h('b'),historySha256:h('c'),oldFenceSha256:h('d'),predecessorAcceptanceSha256:proof.acceptanceSha256,
 exclusionSha256:h('e'),consentSha256:h('f'),issueNonceSha256:h('1'),issuedAt:at(-10000),confirmedAt:at(-1000),expiresAt:at(100000)};
 const plan=inspect(intent,at());
 const facts={id:parent,batchStatus:'PENDING',bridgeStatus:'BLOCKED',source:'OPENCLAW',
 externalId:'batch:'+B006_BATCH+':job:'+B006_JOB,owner:'gpt02-dev',expectedCallbackId:B006_RECLAIM_CALLBACK,
 hasCallback:false,hasResult:false,leaseExpired:true,eventCount:13,claimCount:3,terminalCount:0,activeSessions:0,
 outboxStatus:'DELIVERED',dbObservedAt:at(),parentRowSha256:intent.parentRowSha256,
 historySha256:intent.historySha256,oldFenceSha256:intent.oldFenceSha256};
 const snapshot={id:successorId,source:'OPENCLAW',externalId:plan.identity.externalId,idempotencyKey:SUCCESSOR_KEY,
 status:'BLOCKED',hasOwner:false,hasLease:false,hasCallback:false,hasResult:false,
 dbObservedAt:at(2000),events:[{id:receipt,eventId:SUCCESSOR_EVENT_ID,kind:SUCCESSOR_EVENT_KIND,
 sender:'cst-dev-successor-producer',payload:structuredClone(plan.payload),receivedAt:at(1000)}]};
 return {original,intent,plan,facts,snapshot};
}
test('successor scope stays in original logical batch with a distinct operation and callback',()=>{
 const f=fixture(),s=f.plan.identity;
 assert.equal(s.parentBridgeId,parent);assert.equal(s.predecessorBridgeId,predecessor);
 assert.equal(s.batchId,B006_BATCH);assert.equal(s.jobKey,B006_JOB);
 assert.equal(s.bridgeJobId,s.operationId);assert.notEqual(s.bridgeJobId,parent);
 assert.notEqual(s.callbackId,B006_RECLAIM_CALLBACK);assert.equal(s.idempotencyKey,SUCCESSOR_KEY);
 assert.equal(f.plan.authorityAuthenticated,false);assert.equal(f.plan.grantsExecution,false);
});
test('one new authorization manifest binds exact successor and exclusion before any OTP',()=>{
 const f=fixture(),{consentSha256,issueNonceSha256,issuedAt,confirmedAt,expiresAt,...input}=f.intent;
 const a=successorAuthorizationManifest(input);
 assert.equal(a.manifestSha256,f.plan.payload.authorizationManifestSha256);
 assert.notEqual(a.manifestSha256,successorAuthorizationManifest({...input,successorId:randomUUID()}).manifestSha256);
 assert.notEqual(a.manifestSha256,successorAuthorizationManifest({...input,exclusionSha256:h('8')}).manifestSha256);
 assert.equal(a.grantsExecution,false);
 assert.throws(()=>successorAuthorizationManifest({...input,action:'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'}));
});
for(const id of [parent,predecessor,B006_BATCH,'bad','10000000-0000-4000-8000-0000000000AA'])
 test('reject invalid or historical successor identity '+id,()=>assert.throws(()=>successorIdentity(id),/DISTINCT_IDENTITY_REQUIRED/));
for(const [name,change] of [
 ['historical action',i=>i.action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'],
 ['wrong review SHA',i=>i.candidateSha='bad'],['absent exclusion',i=>delete i.exclusionSha256],
 ['confirmation after OTP expiry',i=>i.expiresAt=at(-1001)],['confirmation before issue',i=>i.issuedAt=at(-500)],
 ['future confirmation',i=>i.confirmedAt=at(1)],['extra field',i=>i.otp='not-used'],
 ['old bridge ID',i=>i.successorId=parent]
])test('reservation intent rejects '+name,()=>{const f=fixture();change(f.intent);assert.throws(()=>inspect(f.intent,at()),/B00106_SUCCESSOR_RESERVATION_/);});
for(const [name,change] of [
 ['expired lease only',f=>f.bridgeStatus='RUNNING'],['active old lease',f=>f.leaseExpired=false],
 ['active session',f=>f.activeSessions=1],['historical event count',f=>f.eventCount=14],
 ['old claim count',f=>f.claimCount=4],['old result',f=>f.hasResult=true],
 ['old callback',f=>f.hasCallback=true],['altered row',f=>f.parentRowSha256=h('8')],
 ['altered history',f=>f.historySha256=h('8')],['altered lease fence',f=>f.oldFenceSha256=h('8')],
 ['missing outbox',f=>f.outboxStatus=null]
])test('parent inspection rejects '+name,()=>{const f=fixture();change(f.facts);assert.throws(()=>inspectSuccessorParentFacts(f.facts,f.plan),/PARENT_NOT_EXCLUDED_OR_CHANGED/);});
test('exact blocked child and immutable parent produce non-authorizing reservation readback',()=>{
 const f=fixture(),r=reconcile({snapshot:f.snapshot,parentFacts:f.facts,plan:f.plan,receiptId:receipt});
 assert.equal(r.parentUnchanged,true);assert.equal(r.independentDbAuthenticated,false);
 assert.equal(r.grantsClaim,false);assert.equal(r.grantsExecution,false);assert.equal(r.grantsAck,false);
});
for(const [name,change] of [
 ['lease granted',f=>f.snapshot.hasLease=true],['queued child',f=>f.snapshot.status='QUEUED'],
 ['extra event',f=>f.snapshot.events.push({...f.snapshot.events[0],id:randomUUID()})],
 ['wrong receipt',f=>f.snapshot.events[0].id=randomUUID()],
 ['wrong parent binding',f=>f.snapshot.events[0].payload.parentBridgeId=randomUUID()],
 ['mutated consent',f=>f.snapshot.events[0].payload.consentSha256=h('8')],
 ['wrong sender',f=>f.snapshot.events[0].sender='OWNER'],
 ['receipt before confirmation',f=>f.snapshot.events[0].receivedAt=at(-1001)],
 ['forged plan digest',f=>f.plan={...f.plan,reservationSha256:h('8')}]
])test('reservation readback rejects '+name,()=>{const f=fixture();change(f);assert.throws(()=>reconcile({snapshot:f.snapshot,parentFacts:f.facts,plan:f.plan,receiptId:receipt}),/B00106_SUCCESSOR_RESERVATION_/);});
function flag(t){
 const prior=process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY,env=process.env.NODE_ENV;
 process.env.NODE_ENV='test';process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY='true';
 t.after(()=>{if(prior===undefined)delete process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY;else process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY=prior;
 if(env===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=env});
}
function mock(f,{wrongDb=false,wrongMarker=false,wrongAdmin=false,missingFence=false,duplicate=false,insertFailure=false,missingPredecessor=false,wrongMode=false,missingChild=false}={}){
 const trace=[];
 const reply=(key,value)=>({rowCount:1,rows:[{[key]:value}]});
 return {trace,async query(sql,params=[]){trace.push({sql,params});
 if(sql.includes('current_database()'))return {rowCount:1,rows:[{name:wrongDb?'postgres':'b00106_successor_registry_qa',fixture:wrongMarker?null:'DISPOSABLE_REGISTRY_ONLY',local_socket:true,fixture_admin:!wrongAdmin}]};
 if(sql.startsWith('BEGIN')||sql.startsWith('SET LOCAL')||['COMMIT','ROLLBACK'].includes(sql))return {rowCount:0,rows:[]};
 if(sql.includes("current_setting('transaction_read_only')"))return {rowCount:1,rows:[{ro:wrongMode?'off':'on',isolation:'repeatable read'}]};
 if(sql.includes('FOR SHARE OF j,b'))return reply('id',predecessor);
 if(sql===SUCCESSOR_PARENT_LOCK_SQL)return reply('id',parent);
 if(sql===SUCCESSOR_PARENT_FACTS_SQL)return reply('facts',f.facts);
 if(sql===PARENT_GUARD_SQL)return {rowCount:1,rows:[{source_sha:PARENT_GUARD_SOURCE_SHA,exact_function:true,exact_triggers:missingFence?9:10,all_triggers:10}]};
 if(sql===B00106_PREDECESSOR_SQL)return missingPredecessor?{rowCount:0,rows:[]}:reply('snapshot',f.original);
 if(sql===SUCCESSOR_INSERT_SQL){
  assert.deepEqual(params.slice(0,4),[f.intent.successorId,f.plan.identity.externalId,SUCCESSOR_KEY,SUCCESSOR_EVENT_ID]);
  assert.deepEqual(JSON.parse(params[4]),f.plan.payload);
  if(insertFailure)throw Error('fixture insert failure');
  return duplicate?{rowCount:0,rows:[]}:{rowCount:1,rows:[{receiptId:receipt,successorId:f.intent.successorId,receivedAt:at(1000)}]};
 }
 if(sql===SUCCESSOR_READBACK_SQL)return missingChild?{rowCount:0,rows:[]}:reply('snapshot',f.snapshot);
 throw Error('unexpected query '+sql.slice(0,50));}};
}
test('executor rejects absent disposable gate before touching any client',async()=>{
 const f=fixture(),c=mock(f);
 await assert.rejects(reserve({client:c,intent:f.intent}),/UNMOUNTED_TEST_ONLY/);
 assert.equal(c.trace.length,0);
});
test('executor locks predecessor and parent before rereading evidence and inserts exactly one child',async t=>{
 flag(t);const f=fixture(),c=mock(f),r=await reserve({client:c,intent:f.intent});
 assert.equal(r.fixtureOnly,true);assert.equal(r.receiptId,receipt);assert.equal(r.grantsExecution,false);
 const q=c.trace.map(x=>x.sql);
 assert.ok(q.indexOf(SUCCESSOR_PARENT_LOCK_SQL)<q.indexOf(SUCCESSOR_PARENT_FACTS_SQL));
 assert.ok(q.indexOf(B00106_PREDECESSOR_SQL)<q.indexOf(SUCCESSOR_INSERT_SQL));
 assert.equal(q.at(-1),'COMMIT');
});
for(const opt of [{wrongDb:true},{wrongMarker:true},{wrongAdmin:true},{missingFence:true},{duplicate:true},{insertFailure:true},{missingPredecessor:true}]){
 test('transaction denies '+Object.keys(opt)[0],async t=>{
  flag(t);const f=fixture(),c=mock(f,opt);await assert.rejects(reserve({client:c,intent:f.intent}));
  assert.equal(c.trace.some(q=>q.sql==='COMMIT'),false);
  if(!opt.wrongDb&&!opt.wrongMarker&&!opt.wrongAdmin)assert.equal(c.trace.at(-1).sql,'ROLLBACK');
  else assert.equal(c.trace.length,1);
 });
}
test('independent client composition uses only a read-only transaction, exact reservation and predecessor',async()=>{
 const f=fixture(),c=mock(f);const r=await read({client:c,plan:f.plan,receiptId:receipt});
 assert.equal(r.parentUnchanged,true);assert.equal(r.independentDbAuthenticated,false);
 assert.equal(c.trace.at(-1).sql,'ROLLBACK');assert.equal(c.trace.some(x=>x.sql===SUCCESSOR_INSERT_SQL),false);
});
for(const opt of [{wrongMode:true},{missingChild:true},{missingPredecessor:true}])
 test('reader denies '+Object.keys(opt)[0],async()=>{const f=fixture(),c=mock(f,opt);
  await assert.rejects(read({client:c,plan:f.plan,receiptId:receipt}));assert.equal(c.trace.at(-1).sql,'ROLLBACK');});

test('V4 durable consent permits exact reservation and separately enabled claim after code expiry',()=>{
 const f=fixture(),late=at(86400000),later=at(86401000);
 const plan=inspect(f.intent,late);
 assert.equal(plan.reservationSha256,f.plan.reservationSha256);
 const event={...f.snapshot.events[0],receivedAt:late};
 const snapshot={...f.snapshot,events:[event],dbObservedAt:later};
 assert.equal(reconcile({snapshot,parentFacts:f.facts,plan,receiptId:receipt}).grantsExecution,false);
 const res={id:receipt,event_id:SUCCESSOR_EVENT_ID,kind:SUCCESSOR_EVENT_KIND,sender:'cst-dev-successor-producer',payload:plan.payload,received_at:late};
 const claim={kind:'JOB_CLAIMED',sender:'gpt02-dev',received_at:later,payload:{initial:true,reservationReceiptId:receipt,reservationSha256:plan.reservationSha256,confirmationRecordSha256:h('2')}};
 assert.equal(inspectSuccessorInitialClaimBinding(plan,res,claim),true);
 for(const bad of [{...claim,received_at:at(1000)},{...claim,payload:{...claim.payload,reservationReceiptId:randomUUID()}}])assert.throws(()=>inspectSuccessorInitialClaimBinding(plan,res,bad));
 for(const action of ['APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2','APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V3'])assert.throws(()=>inspect({...f.intent,action},late));
 assert.throws(()=>inspect({...f.intent,confirmedAt:at(100001)},late));
});
