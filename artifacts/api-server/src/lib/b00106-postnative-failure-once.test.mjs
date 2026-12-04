import test from 'node:test';
import assert from 'node:assert/strict';
import {make} from '../../../../scripts/dev/b00106-postnative-signed-fixture.mjs';
import {fixture,token} from '../../../../scripts/dev/b00106-postnative-generation-test-fixture.mjs';
import {POSTNATIVE_FROZEN_NODE} from '../../../../scripts/dev/b00106-postnative-generation-contract.mjs';
import {solverFixture,fixtureSolutionProof,executionFixture} from '../../../../scripts/dev/b00106-evidence-fixture.mjs';
import {sourceManifest,B006_SOURCE_FILES,workerInstruction} from '../../../../scripts/dev/b00106-openai-solution-orchestration.mjs';
import {POSTNATIVE_SOURCE,POSTNATIVE_RUN} from './b00106-postnative-recovery.mjs';
import {b00106ForbiddenWriterGrantFields,b00106RequiredWriterColumnAuditFields}
 from './b00106-postnative-writer-grants.mjs';
import {B006_PROJECT,scopeFor,B006_INPUT,evidenceHash,b006Admission,parseSolver,parseExecution} from './b00106-openai-solution.mjs';
import {enabledB00106PostnativeSolverBridge,
 readB00106PostnativeFailureContext,verifyB00106PostnativeFailureHistory} from
 './b00106-postnative-failure-adapter.mjs';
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
 bridge_read:true,bridge_update:false,event_read:true,event_insert:true,
 batch_read:true,job_read:true,job_update:false,
 ...Object.fromEntries(b00106ForbiddenWriterGrantFields('failure').map(k=>[k,false])),
 ...Object.fromEntries(b00106RequiredWriterColumnAuditFields('failure').map(k=>[k,true]))};
}
class FakeWriter {
 constructor(lease,claimId,now,overrides={},db=null){
  this.now=now;this.commands=[];this.principal=writerPrincipal();
  this.overrides=overrides;
  const history=Array.from({length:11},(_,i)=>({
   id:uid(i+100),event_id:'historic-'+i,kind:'OTHER',sender:'OTHER',
   payload:{},received_at:new Date(now-12000+i*1000).toISOString()
  }));
  for(const [i,lease] of [[1,uid(31)],[4,uid(34)],[7,uid(37)]]){
   history[i]={...history[i],kind:'JOB_CLAIMED',sender:'gpt02-dev',
    event_id:'claimed:'+lease};
  }
  history[8]={...history[8],id:db?.custodianReceiptId??uid(108),
    kind:'B00106_POSTNATIVE_BLOCKED_VERIFIED',sender:'cst-dev-independent-source-verifier'};
  history[9]={...history[9],id:db?.ownerReceiptId??uid(109),
    kind:'B00106_POSTNATIVE_OWNER_APPROVED',sender:'OWNER',
    payload:{custodianReceiptId:history[8].id}};
  history[10]={...history[10],id:claimId,event_id:'claimed:'+token,
    kind:'JOB_CLAIMED',sender:'gpt02-dev',payload:{
      b006PostNativeBlockedRecovery:true,originalNativeRunId:POSTNATIVE_RUN,
      custodianReceiptId:history[8].id,ownerReceiptId:history[9].id
    }};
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
    expected_callback_id:scopeFor(B006_RECLAIM_BRIDGE).callbackId,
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
   this.state.events.push({id,event_id,kind,
    payload:JSON.parse(params[2]),received_at:new Date(this.now).toISOString(),
    sender:kind==='WORKER_FAILED'?'gpt02-dev':'cst-dev-postnative-writer'});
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
  args.nativeAttestation.claims.claimReceiptId,now,options,currentDbReadback);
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
   AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED:'true',
   AI_TASK_DEV_B00106_ENABLED:'true',
   AI_TASK_DEV_B00106_PROJECT_REF:B006_PROJECT,
   AI_TASK_DEV_B00106_RELEASE_ID:'b00106-dev-20261203-pr286',
   AI_TASK_DEV_B00106_SOURCE_COMMIT:POSTNATIVE_SOURCE,
   AI_TASK_DEV_B00106_OPENAI_MODEL:'gpt-6-astra',
   AI_TASK_DEV_B00106_NODE_BIN:POSTNATIVE_FROZEN_NODE},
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
test('post-native failure is persisted as its OWN signed-run proof and recovered without a fake legacy workerRun',async()=>{
 const {input,writer}=await setup();
 const receipt=await record(input);
 const config=b006Admission(input.env);
 const proof=readB00106PostnativeFailureContext({
   evidence:writer.state.evidence,scope:scopeFor(B006_RECLAIM_BRIDGE),config
 });
 assert.equal(proof.kind,'B00106_POSTNATIVE_FAILURE_PROOF');
 assert.equal(proof.report.kind,'B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT');
 assert.equal(proof.report.inputSha256,evidenceHash(B006_INPUT));
 assert.equal(proof.native.kind,'B00106_SIGNED_NATIVE_RUN_REFERENCE');
 assert.equal(proof.native.result,undefined);
 assert.equal(proof.native.runId,input.nativeAttestation.claims.newNativeRunId);
 assert.equal(proof.originalNativeRunId,POSTNATIVE_RUN);
 assert.equal(proof.proofHash,receipt.failureProofHash);
 assert.equal(writer.state.evidence.length,1);
 const checked=verifyB00106PostnativeFailureHistory(writer.state.events,proof);
 assert.equal(checked.mode,'GENUINE_POSTNATIVE_FAILURE');
 assert.equal(checked.failureReceiptId,receipt.failureReceiptId);
 assert.equal(checked.grantsAck,false);
 assert.equal(checked.releaseDecision,'NO_GO');
});
test('post-native signed failure proof feeds the existing solver and executor parsers without replacing the original run',async()=>{
 const {input,writer}=await setup();await record(input);
 const config=b006Admission(input.env),scope=scopeFor(B006_RECLAIM_BRIDGE);
 const proof=readB00106PostnativeFailureContext({
   evidence:writer.state.evidence,config,scope
 });
 verifyB00106PostnativeFailureHistory(writer.state.events,proof);
 const files=Object.fromEntries(B006_SOURCE_FILES.map(path=>[path,'synthetic source bytes: '+path]));
 const manifest=sourceManifest(config.sourceCommit,files);
 const solve=solverFixture(proof,{config});
 const instruction=workerInstruction({config,manifest,scope,phase:'solve',
   task:solve.task,failureProof:proof,now:Date.now()});
 assert.equal(instruction.resultContract.solution.failureProofHash,proof.proofHash);
 assert.ok(instruction.openClaw.sessionKey.endsWith('-signed-postnative-'+proof.generationId));
 const parsedSolve=parseSolver({workerRun:solve.workerRun,observation:solve.observation},
   scope,config,proof);
 assert.equal(parsedSolve.solution.failureProofHash,proof.proofHash);
 const solvedProof=fixtureSolutionProof(solve,proof);
 const execution=executionFixture(proof,solvedProof,{config});
 const parsedExecution=parseExecution({workerRun:execution.workerRun,
   observation:execution.observation},scope,config,proof,solvedProof);
 assert.equal(parsedExecution.report.failureProofHash,proof.proofHash);
 assert.notEqual(parsedExecution.native.runId,proof.native.runId);
 assert.notEqual(parsedExecution.native.runId,parsedSolve.native.runId);
 assert.equal(writer.state.events.filter(e=>e.kind==='CALLBACK_ACK').length,0);
 assert.equal(writer.state.batchStatus,'FAILED');
});
test('post-native proof or nonce event tampering does not create legacy recovery authority',async()=>{
 const {input,writer}=await setup();await record(input);
 const config=b006Admission(input.env),scope=scopeFor(B006_RECLAIM_BRIDGE);
 const proof=readB00106PostnativeFailureContext({evidence:writer.state.evidence,config,scope});
 const broken=structuredClone(writer.state.events);
 const nonce=broken.find(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED');
 nonce.payload.anchorSha256='f'.repeat(64);
 assert.throws(()=>verifyB00106PostnativeFailureHistory(broken,proof),/FOURTH_CLAIM_NONCE_AND_FAILED_RECEIPTS_MISMATCH/);
 const changed=JSON.parse(writer.state.evidence[0]);
 changed.native.runId=uid(999);
 assert.throws(()=>readB00106PostnativeFailureContext({evidence:[JSON.stringify(changed)],config,scope}));
 assert.equal(writer.state.events.filter(e=>e.kind==='CALLBACK_ACK').length,0);
});
const postnativeReceiptAttacks=[
 ['wrong fourth-claim sender',events=>{events.find(e=>e.kind==='JOB_CLAIMED'&&e.payload?.b006PostNativeBlockedRecovery).sender='OWNER';}],
 ['wrong owner receipt sender',events=>{events.find(e=>e.kind==='B00106_POSTNATIVE_OWNER_APPROVED').sender='gpt02-dev';}],
 ['wrong custodian receipt sender',events=>{events.find(e=>e.kind==='B00106_POSTNATIVE_BLOCKED_VERIFIED').sender='gpt02-dev';}],
 ['wrong Owner approved custodian ID',events=>{events.find(e=>e.kind==='B00106_POSTNATIVE_OWNER_APPROVED').payload.custodianReceiptId=uid(996);}],
 ['swapped custodian approval kind',events=>{events.find(e=>e.kind==='B00106_POSTNATIVE_BLOCKED_VERIFIED').kind='B00106_POSTNATIVE_CUSTODIAN_REFRESHED';}],
 ['replayed nonce receipt',events=>{const e=events.find(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED');events.push({...e,id:uid(988),event_id:'another-unique-nonce'});}],
 ['replayed WORKER_FAILED receipt',events=>{const e=events.find(e=>e.kind==='WORKER_FAILED');events.push({...e,id:uid(989),event_id:'another-failure'});}],
 ['wrong signed claim fence',events=>{events.find(e=>e.kind==='JOB_CLAIMED'&&e.payload?.b006PostNativeBlockedRecovery).event_id='claimed:'+uid(990);}],
 ['wrong failure native run',events=>{events.find(e=>e.kind==='WORKER_FAILED').payload.nativeRunId=uid(991);}],
 ['missing independent nonce anchor',events=>{delete events.find(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED').payload.anchorSha256;}],
 ['swapped ACK timeline',events=>{events.find(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED').received_at='2027-01-01T00:00:00.000Z';}],
 ['wrong fourth claim Owner reference',events=>{events.find(e=>e.kind==='JOB_CLAIMED'&&e.payload?.b006PostNativeBlockedRecovery).payload.ownerReceiptId=uid(998);}],
];
for(const [label,change] of postnativeReceiptAttacks)
 test('post-native receiver history rejects '+label,async()=>{
  const {input,writer}=await setup();await record(input);
  const proof=readB00106PostnativeFailureContext({
   evidence:writer.state.evidence,scope:scopeFor(B006_RECLAIM_BRIDGE),
   config:b006Admission(input.env)
  });
  const tampered=structuredClone(writer.state.events);
  change(tampered);
  assert.throws(()=>verifyB00106PostnativeFailureHistory(tampered,proof),
    /B00106_POSTNATIVE_SOLVER_BRIDGE_/);
 });
test('post-native recovery adapter stays OFF unless DEV scope and explicit flag are present',()=>{
 const env={NODE_ENV:'development',APP_ENV:'development'};
 assert.equal(enabledB00106PostnativeSolverBridge(env),false);
 assert.equal(enabledB00106PostnativeSolverBridge({...env,AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED:'false'}),false);
 assert.equal(enabledB00106PostnativeSolverBridge({...env,AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED:'true'}),true);
 assert.equal(enabledB00106PostnativeSolverBridge({...env,APP_ENV:'production',AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED:'true'}),false);
 assert.equal(enabledB00106PostnativeSolverBridge({...env,NODE_ENV:'production',AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED:'true'}),false);
});
test('legacy failure proof cannot be mixed into a post-native signed failure history',async()=>{
 const {input,writer}=await setup();await record(input);
 const old=JSON.stringify({kind:'B00106_FAILURE_PROOF',proofHash:'f'.repeat(64)});
 assert.throws(()=>readB00106PostnativeFailureContext({
  evidence:[...writer.state.evidence,old],scope:scopeFor(B006_RECLAIM_BRIDGE),
  config:b006Admission(input.env)
 }),/LEGACY_AND_POSTNATIVE_HISTORY_CANNOT_MIX/);
});
test('test-only reader/principal override is refused outside test mode',async()=>{
 const x=await setup(),saved=process.env.NODE_ENV,app=process.env.APP_ENV;
 try{
  process.env.NODE_ENV='production';process.env.APP_ENV='production';
  await assert.rejects(()=>record(x.input),/DISABLED_OR_PRODUCER_NOT_VERIFIED/);
  assert.equal(x.writer.commands.length,0);
 }finally{process.env.NODE_ENV=saved;process.env.APP_ENV=app}
});

test('column-only event UPDATE cannot bypass writer guard; transaction rolls back',async()=>{
 const {input,writer}=await setup();
 const prior=clone(writer.state);
 writer.principal.events_column_update=true; // table UPDATE remains false
 assert.equal(writer.principal.event_update,false);
 await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
 assert.deepEqual(writer.state,prior);
 assert.equal(writer.commands.at(-1).sql,'ROLLBACK');
});
test('forbidden writer MAINTAIN and extra inherited role are separately refused',async()=>{
 for(const key of ['bridge_jobs_maintain','has_role_membership']){
  const {input,writer}=await setup();
  writer.principal[key]=true;
  const before=clone(writer.state);
  await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
  assert.deepEqual(writer.state,before);
 }
});

test('table-wide UPDATE on bridge or batch is rejected despite all other valid evidence',async()=>{
 for(const key of ['bridge_update','job_update']){
  const {input,writer}=await setup();
  const before=clone(writer.state);
  writer.principal[key]=true;
  await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
  assert.deepEqual(writer.state,before);
  assert.equal(writer.commands.at(-1).sql,'ROLLBACK');
 }
});
test('changed or missing required UPDATE column set prevents worker failure write',async()=>{
 for(const key of b00106RequiredWriterColumnAuditFields('failure')){
  const {input,writer}=await setup();
  const before=clone(writer.state);
  writer.principal[key]=false;
  await assert.rejects(()=>record(input),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
  assert.deepEqual(writer.state,before);
 }
});
