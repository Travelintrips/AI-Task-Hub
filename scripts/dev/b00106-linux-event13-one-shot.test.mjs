import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {runB00106LinuxEvent13OneShotFixture as run} from './b00106-linux-event13-one-shot.mjs';

const OPTIN='DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY';
const UNUSED='B00106_LINUX_FIXED_DB_UNUSED_OS_ADMISSION_REQUIRED';
const SECRET='synthetic-password-must-never-appear-in-a-public-receipt';
const ENV=['NODE_ENV','APP_ENV','NODE_TEST_CONTEXT','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED'];
const deadline=()=>new Date(Date.now()+600000).toISOString();
async function fixture(body){
 assert.equal(process.env.NODE_TEST_CONTEXT,'child-v8','use the actual Node test worker');
 const before=Object.fromEntries(ENV.map(k=>[k,process.env[k]]));
 process.env.NODE_ENV='test';process.env.APP_ENV='development';
 process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED=OPTIN;
 try{return await body()}finally{
  for(const k of ENV){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k]}
 }
}
function scenario(change={}){
 const calls=[],clients=[],contexts=[],snapshot={fixtureOnly:true},token={fixtureOnly:true},attempt={};
 let readers=0,consumed=false,discarded=false;
 function client(name){
  const c=new EventEmitter();c.name=name;c.destroyed=false;
  c.connection={stream:{destroy(){c.destroyed=true}}};
  c.end=async()=>{calls.push('close:'+name);if(change.failClose===name)throw Error(SECRET)};
  clients.push(c);return c;
 }
 const ports={
  async connectObserver(){
   const name='reader'+(++readers);calls.push('connect:'+name);
   if(change.readerFactoryCleanup===name)throw Object.assign(Error(SECRET),{[change.cleanupFlag]:true});
   return client(name);
  },
  async connectWriter(){calls.push('connect:writer');if(change.failWriterConnect)throw Error(SECRET);return client('writer')},
  async preflight(input){
   calls.push('preflight');contexts.push(input.context);assert.equal(input.client.name,'reader1');
   if(change.readerError)input.client.emit('error',Error(SECRET));
   if(change.preflightCleanup)throw Object.assign(Error(SECRET),{osFixtureCleanupFailed:true});
   if(change.failPreflight)throw Error(SECRET);return snapshot;
  },
  async admit(input){
   calls.push('admit');contexts.push(input.context);assert.equal(input.snapshot,snapshot);
   assert.ok(calls.indexOf('close:reader1')<calls.indexOf('admit'));
   if(change.admitCleanup)throw Object.assign(Error(SECRET),{osFixtureCleanupFailed:true});
   if(change.failAdmit)throw Error(SECRET);return token;
  },
  async execute(input){
   calls.push('execute');contexts.push(input.context);assert.equal(input.client.name,'writer');
   assert.equal(input.snapshot,snapshot);assert.equal(input.hostAdmission,token);consumed=true;
   if(change.writerError)input.client.emit('error',Error(SECRET));
   if(change.failBegin)throw Object.assign(Error(SECRET),{transactionOutcomeUnknown:true,connectionMustClose:true,retryAllowed:false});
   if(change.unknownCommit)throw Object.assign(Error(SECRET),{commitOutcomeUnknown:true,reconciliation:attempt,retryAllowed:false});
   if(change.failTransaction)throw Error(SECRET);
   if(change.cleanupAfterCommit)throw Object.assign(Error(SECRET),{transactionCommitted:true,
    osFixtureCleanupFailed:true,reconciliation:attempt,retryAllowed:false});
   if(change.badResult==='wrong_mode')return {fixtureOnly:false,attempt};
   if(change.badResult==='missing_attempt')return {fixtureOnly:true};
   return {fixtureOnly:true,attempt};
  },
  async readback(input){
   calls.push('readback');contexts.push(input.context);assert.equal(input.attempt,attempt);
   assert.equal(input.client.name,'reader2');assert.ok(calls.indexOf('close:writer')<calls.indexOf('readback'));
   if(change.failReadback)throw Error(SECRET);
   return {fixtureOnly:!change.wrongReadbackMode,databaseReaderAuthenticated:true,
    osProcessBindingVerified:true,rowContentsMatch:true,freshAtReadback:!change.expired,
    liveEvent13Authorized:false,ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false};
  },
  async discard(input){
   calls.push('discard');assert.equal(input.hostAdmission,token);
   if(change.failDiscard)throw Error(SECRET);
   if(consumed)throw Error(UNUSED);
   discarded=true;return {writesPerformed:0};
  }
 };
 return {ports,calls,clients,contexts,snapshot,token,attempt,get discarded(){return discarded}};
}
function noAuthority(result){
 assert.equal(result.fixtureOnly,true);assert.equal(result.retryAllowed,false);
 for(const name of ['actualEvent13Recorded','liveEvent13Authorized','ownerApprovalRecorded','grantsClaim','grantsWorker','grantsAck'])
  assert.equal(result[name],false,name);
 assert.equal(JSON.stringify(result).includes(SECRET),false);
 assert.equal(Object.hasOwn(result,'attempt'),false);assert.equal(Object.hasOwn(result,'reconciliation'),false);
}
test('fixture lifecycle requires natural test context and exact ports before inspecting callbacks',async()=>fixture(async()=>{
 const s=scenario();let getter=false;
 process.env.NODE_TEST_CONTEXT='forged';
 const input={};Object.defineProperty(input,'ports',{enumerable:true,get(){getter=true;throw Error(SECRET)}});
 await assert.rejects(run(input),/EXACT_DISPOSABLE_TEST_CONTEXT_REQUIRED/);assert.equal(getter,false);
 process.env.NODE_TEST_CONTEXT='child-v8';
 await assert.rejects(run({credentialDeadline:deadline(),ports:{...s.ports,query(){}}}),/EXACT_OPTIONS_REQUIRED/);
 await assert.rejects(run({credentialDeadline:deadline(),ports:{...s.ports,execute:true}}),/EXACT_FIXTURE_PORTS_REQUIRED/);
 assert.deepEqual(s.calls,[]);
}));
test('invalid or too-short credential deadlines reject before any client or OS call',async()=>fixture(async()=>{
 for(const value of ['infinity','2026-12-10',new Date(Date.now()+30000).toISOString()]){
  const s=scenario();await assert.rejects(run({credentialDeadline:value,ports:s.ports}),/FINITE_CREDENTIAL_DEADLINE_REQUIRED/);
  assert.deepEqual(s.calls,[]);
 }
}));
test('one lifecycle closes snapshot before OS, writer before independent readback, and uses one immutable context',async()=>fixture(async()=>{
 const s=scenario(),result=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.deepEqual(s.calls,['connect:reader1','preflight','close:reader1','admit','connect:writer',
  'execute','close:writer','connect:reader2','readback','close:reader2','discard']);
 assert.equal(new Set(s.clients).size,3);assert.equal(result.closedClients,3);
 assert.equal(result.transactionAttempts,1);assert.equal(result.independentReadbackVerified,true);
 assert.equal(result.status,'FIXTURE_EVENT13_RECORDED_NO_LIVE_AUTHORITY');assert.equal(result.exitCode,0);
 assert.equal(result.clientAndAdmissionCleanupComplete,true);
 assert.ok(s.contexts.every(c=>c===s.contexts[0]&&Object.isFrozen(c)));
 assert.equal(Date.parse(result.context.expiresAt)-Date.parse(result.context.notBefore),120000);
 assert.ok(Date.parse(result.context.expiresAt)<=Date.parse(result.context.credentialDeadline));
 assert.match(result.context.operationId,/^[a-f0-9-]{36}$/);noAuthority(result);
}));
test('snapshot rejection closes its reader and cannot reach signing or writer',async()=>fixture(async()=>{
 const s=scenario({failPreflight:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.deepEqual(s.calls,['connect:reader1','preflight','close:reader1']);
 assert.equal(out.status,'REJECTED_BEFORE_TRANSACTION');assert.equal(out.failedStage,'PREFLIGHT');
 assert.equal(out.transactionAttempts,0);noAuthority(out);
}));
test('writer connection failure burns unused admission and redacts raw error details',async()=>fixture(async()=>{
 const s=scenario({failWriterConnect:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(s.discarded,true);assert.equal(s.calls.filter(x=>x==='admit').length,1);
 assert.equal(s.calls.includes('execute'),false);assert.equal(s.calls.includes('readback'),false);
 assert.equal(out.transactionAttempts,0);assert.equal(out.closedClients,1);assert.equal(out.exitCode,1);noAuthority(out);
}));
test('observer factory cleanup failure before handoff is reported before and after a committed attempt',async()=>fixture(async()=>{
 for(const cleanupFlag of ['observerCloseFailed','observerCloseTimedOut','observerConnectionDestroyFailed']){
  for(const readerFactoryCleanup of ['reader1','reader2']){
   const s=scenario({readerFactoryCleanup,cleanupFlag}),out=await run({credentialDeadline:deadline(),ports:s.ports});
   const committed=readerFactoryCleanup==='reader2';
   assert.equal(out.clientAndAdmissionCleanupComplete,false);assert.equal(out.exitCode,2);
   assert.deepEqual(out.warnings,['OBSERVER_FACTORY_CLEANUP_FAILED']);
   assert.equal(out.commitAcknowledgment,committed?'CONFIRMED':'NOT_ATTEMPTED');
   assert.equal(out.transactionAttempts,committed?1:0);assert.equal(out.closedClients,committed?2:0);
   assert.equal(out.independentReadbackVerified,false);assert.equal(out.independentReconciliationRequired,committed);
   assert.equal(out.status,committed?'COMMITTED_READBACK_OR_CLEANUP_INCOMPLETE':'REJECTED_BEFORE_TRANSACTION');
   assert.equal(s.calls.filter(x=>x==='execute').length,committed?1:0);noAuthority(out);
  }
 }
}));
test('cleanup failure propagated from preflight or OS admission remains visible before any writer',async()=>fixture(async()=>{
 for(const change of [{preflightCleanup:true},{admitCleanup:true}]){
  const s=scenario(change),out=await run({credentialDeadline:deadline(),ports:s.ports});
  assert.equal(out.clientAndAdmissionCleanupComplete,false);assert.equal(out.exitCode,2);
  assert.deepEqual(out.warnings,['ADMISSION_CLEANUP_FAILED']);assert.equal(out.transactionAttempts,0);
  assert.equal(s.calls.includes('connect:writer'),false);noAuthority(out);
 }
}));
test('a malformed executor return after the attempt cannot be presented as a known rejection',async()=>fixture(async()=>{
 for(const badResult of ['wrong_mode','missing_attempt']){
  const s=scenario({badResult}),out=await run({credentialDeadline:deadline(),ports:s.ports});
  assert.equal(out.status,'TRANSACTION_OUTCOME_UNKNOWN_NO_RETRY');assert.equal(out.exitCode,2);
  assert.equal(out.transactionOutcomeUnknown,true);assert.equal(out.commitAcknowledgment,'UNKNOWN');
  assert.equal(out.independentReconciliationRequired,true);assert.equal(out.transactionAttempts,1);
  assert.equal(s.calls.filter(x=>x==='execute').length,1);assert.equal(s.calls.includes('readback'),false);
  assert.equal(out.closedClients,2);assert.deepEqual(out.warnings,['TRANSACTION_RESULT_UNTRUSTED']);noAuthority(out);
 }
}));
test('unknown COMMIT keeps the original attempt for independent readback and never retries',async()=>fixture(async()=>{
 const s=scenario({unknownCommit:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.status,'COMMIT_ACK_UNKNOWN_RECONCILED');assert.equal(out.exitCode,2);
 assert.equal(out.commitAcknowledgment,'UNKNOWN');assert.equal(out.commitOutcomeInitiallyUnknown,true);
 assert.equal(out.independentReadbackVerified,true);assert.equal(out.independentReconciliationRequired,false);
 assert.equal(s.calls.filter(x=>x==='execute').length,1);assert.equal(s.calls.filter(x=>x==='admit').length,1);
 assert.equal(out.closedClients,3);noAuthority(out);
}));
test('unknown COMMIT plus unavailable reader stays unknown and no retry is permitted',async()=>fixture(async()=>{
 const s=scenario({unknownCommit:true,failReadback:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.status,'COMMIT_OUTCOME_UNKNOWN_NO_RETRY');assert.equal(out.independentReconciliationRequired,true);
 assert.equal(out.independentReadbackVerified,false);assert.equal(out.closedClients,3);
 assert.equal(out.transactionAttempts,1);noAuthority(out);
}));
test('unconfirmed BEGIN cannot invent an attempt or run postcommit readback',async()=>fixture(async()=>{
 const s=scenario({failBegin:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.status,'TRANSACTION_OUTCOME_UNKNOWN_NO_RETRY');assert.equal(out.transactionOutcomeUnknown,true);
 assert.equal(out.independentReconciliationRequired,true);assert.equal(s.calls.includes('readback'),false);
 assert.equal(out.closedClients,2);assert.equal(out.transactionAttempts,1);noAuthority(out);
}));
test('confirmed commit with failed readback preserves the commit and requires reconciliation',async()=>fixture(async()=>{
 const s=scenario({failReadback:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.commitAcknowledgment,'CONFIRMED');assert.equal(out.status,'COMMITTED_READBACK_OR_CLEANUP_INCOMPLETE');
 assert.equal(out.independentReconciliationRequired,true);assert.equal(out.closedClients,3);noAuthority(out);
}));
test('matching but expired readback is recorded as expired evidence, with no authority',async()=>fixture(async()=>{
 const s=scenario({expired:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.status,'EVENT13_RECORDED_PROOF_EXPIRED');assert.equal(out.freshAtReadback,false);
 assert.equal(out.independentReadbackVerified,true);assert.equal(out.syntheticEvent13Observed,true);noAuthority(out);
}));
test('failed snapshot close destroys its transport and stops before OS signing',async()=>fixture(async()=>{
 const s=scenario({failClose:'reader1'}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(s.clients[0].destroyed,true);assert.equal(s.calls.includes('admit'),false);
 assert.equal(out.transactionAttempts,0);assert.equal(out.clientAndAdmissionCleanupComplete,false);
 assert.equal(out.exitCode,2);assert.deepEqual(out.warnings,['CLIENT_CLOSE_FAILED']);noAuthority(out);
}));
test('an asynchronous reader error is retained without secret output and stops before OS',async()=>fixture(async()=>{
 const s=scenario({readerError:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.clientErrorObserved,true);assert.equal(s.calls.includes('admit'),false);
 assert.equal(out.transactionAttempts,0);assert.equal(out.closedClients,1);noAuthority(out);
}));
test('an asynchronous writer error preserves commit and readback while reporting the abnormal session',async()=>fixture(async()=>{
 const s=scenario({writerError:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.clientErrorObserved,true);assert.equal(out.commitAcknowledgment,'CONFIRMED');
 assert.equal(out.independentReadbackVerified,true);assert.equal(out.status,'EVENT13_RECORDED_CLIENT_ERROR');
 assert.equal(out.exitCode,2);assert.equal(out.closedClients,3);noAuthority(out);
}));
test('writer close failure does not hide a confirmed commit or prevent independent readback',async()=>fixture(async()=>{
 const s=scenario({failClose:'writer'}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(s.clients.find(c=>c.name==='writer').destroyed,true);
 assert.equal(out.commitAcknowledgment,'CONFIRMED');assert.equal(out.independentReadbackVerified,true);
 assert.equal(out.clientAndAdmissionCleanupComplete,false);assert.equal(out.exitCode,2);noAuthority(out);
}));
test('admission cleanup failure preserves the prior committed outcome and original attempt',async()=>fixture(async()=>{
 const s=scenario({cleanupAfterCommit:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.commitAcknowledgment,'CONFIRMED');assert.equal(out.independentReadbackVerified,true);
 assert.equal(out.clientAndAdmissionCleanupComplete,false);assert.equal(out.exitCode,2);
 assert.deepEqual(out.warnings,['ADMISSION_CLEANUP_FAILED']);noAuthority(out);
}));
test('cleanup failure before transaction remains explicit and cannot claim execution',async()=>fixture(async()=>{
 const s=scenario({failWriterConnect:true,failDiscard:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.transactionAttempts,0);assert.equal(out.independentReadbackVerified,false);
 assert.equal(out.clientAndAdmissionCleanupComplete,false);assert.equal(out.failedStage,'TRANSACTION');
 assert.equal(out.exitCode,2);noAuthority(out);
}));
test('a readback in the other mode cannot be reported as independent success',async()=>fixture(async()=>{
 const s=scenario({wrongReadbackMode:true}),out=await run({credentialDeadline:deadline(),ports:s.ports});
 assert.equal(out.commitAcknowledgment,'CONFIRMED');assert.equal(out.independentReadbackVerified,false);
 assert.equal(out.independentReconciliationRequired,true);assert.equal(out.closedClients,3);noAuthority(out);
}));
