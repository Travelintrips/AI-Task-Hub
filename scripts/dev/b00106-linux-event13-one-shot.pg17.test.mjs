// Actual disposable OS + PG17 integration of the same one-shot lifecycle.
// Only the acknowledgment-loss case injects a fault, after the real adapter
// has successfully committed. This is an application boundary, not a network fault.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {TLSSocket} from 'node:tls';
import {runB00106LinuxEvent13OneShotFixture as run}
 from './b00106-linux-event13-one-shot.mjs';
import {readB00106V2LinuxFixedPreflight as preflight,
 runB00106V2LinuxFixedOsAdmission as admit,
 executeB00106V2LinuxFixedTransaction as execute,
 readB00106V2LinuxFixedPostCommit as readback,
 discardB00106V2LinuxFixedOsAdmission as discard,
 B00106_FIXED_DB_FIXTURE_DATABASE as DATABASE,
 B00106_FIXED_DB_FIXTURE_OPTIN as OPTIN}
 from '../../artifacts/api-server/src/lib/b00106-v2-linux-fixed-db-adapter.mjs';
import {B00106_EVENT13_WRITER_ROLE as WRITER}
 from '../../artifacts/api-server/src/lib/b00106-v2-event13-writer-principal.mjs';
import {B00106_POSTNATIVE_READER_ROLE as READER}
 from '../../artifacts/api-server/src/lib/b00106-postnative-reader-principal.mjs';

const mode=process.env.B00106_EVENT13_ONESHOT_PG17_CASE;
assert.ok(['confirmed','application-ack-loss'].includes(mode),'exact fixture case required');
assert.equal(process.platform,'linux');assert.equal(process.getuid?.(),0);
assert.match(process.versions.node,/^24\./);
assert.equal(process.env.NODE_ENV,'test');assert.equal(process.env.APP_ENV,'development');
assert.equal(process.env.NODE_TEST_CONTEXT,'child-v8');
assert.equal(process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED,OPTIN);
assert.equal(process.env.B00106_FIXED_DB_OS_COMPOSED_FIXTURE,'ACTUAL_LINUX_OS_AND_PG17_ONLY');

test('ACTUAL ONE-SHOT PG17 + LINUX OS: '+mode,async t=>{
 const config=JSON.parse(process.env.B00106_FIXED_DB_INTEGRATION_JSON);
 delete process.env.B00106_FIXED_DB_INTEGRATION_JSON;
 assert.deepEqual(Object.keys(config).sort(),['caPem','credentialDeadline','port','readerPassword','writerPassword'].sort());
 assert.ok(Number.isInteger(config.port)&&config.port>1024&&config.port<=65535);
 assert.match(config.caPem,/^-----BEGIN CERTIFICATE-----/);
 assert.equal(new Date(config.credentialDeadline).toISOString(),config.credentialDeadline);
 for(const key of ['readerPassword','writerPassword'])assert.ok(typeof config[key]==='string'&&config[key].length>=24);
 const require=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url));
 const {Client}=require('pg');
 const clients=[],closed=new Set(),trace=[];
 let executeCalls=0,admitCalls=0,readbackCalls=0,originalAttempt,discardCalls=0;
 async function connect(role,password){
  const client=new Client({host:'127.0.0.1',port:config.port,database:DATABASE,user:role,password,
   ssl:{ca:config.caPem,rejectUnauthorized:true,servername:'localhost',minVersion:'TLSv1.2'},
   connectionTimeoutMillis:5000,query_timeout:6000});
  // Keep connect-time driver errors handled; the orchestrator also observes its
  // standard error events after handoff. Never print the client or configuration.
  client.on('error',()=>{});
  clients.push(client);const index=clients.length;
  const end=client.end.bind(client);
  client.end=async()=>{await end();closed.add(client);trace.push('closed:'+index)};
  await client.connect();
  assert.ok(client.connection.stream instanceof TLSSocket);
  assert.equal(client.connection.stream.authorized,true);
  assert.equal(client.connection.stream.encrypted,true);
  trace.push('connected:'+index);
  return client;
 }
 let result;
 try{
  result=await run({credentialDeadline:config.credentialDeadline,ports:{
   connectObserver:()=>connect(READER,config.readerPassword),
   connectWriter:()=>connect(WRITER,config.writerPassword),
   preflight,
   admit:async input=>{
    admitCalls++;trace.push('admit');assert.equal(closed.has(clients[0]),true);
    return admit(input);
   },
   execute:async input=>{
    executeCalls++;trace.push('execute');
    const committed=await execute(input);
    assert.equal(committed.fixtureOnly,true);
    assert.equal(committed.syntheticNonceRowsInserted,1);assert.equal(committed.syntheticEventRowsInserted,1);
    assert.equal(committed.osProcessBindingVerified,true);
    originalAttempt=committed.attempt;
    if(mode==='application-ack-loss'){
     // SQL/COMMIT already succeeded. Suppress only the return at this application
     // boundary, retaining the exact opaque attempt for real independent readback.
     throw Object.assign(Error('B00106_QA_APPLICATION_ACK_SUPPRESSED_AFTER_COMMIT'),{
      commitOutcomeUnknown:true,reconciliation:originalAttempt,retryAllowed:false});
    }
    return committed;
   },
   readback:async input=>{
    readbackCalls++;trace.push('readback');assert.equal(input.attempt,originalAttempt);
    assert.equal(closed.has(clients[1]),true);assert.notEqual(input.client,clients[1]);
    const observed=await readback(input);
    assert.equal(observed.rowContentsMatch,true);assert.equal(observed.freshAtReadback,true);
    return observed;
   },
   discard:async input=>{discardCalls++;return discard(input)}
  }});
  assert.equal(clients.length,3);assert.equal(new Set(clients).size,3);assert.equal(closed.size,3);
  assert.equal(executeCalls,1);assert.equal(admitCalls,1);assert.equal(readbackCalls,1);assert.equal(discardCalls,1);
  assert.equal(result.transactionAttempts,1);assert.equal(result.closedClients,3);
  assert.equal(result.independentReadbackVerified,true);assert.equal(result.freshAtReadback,true);
  assert.equal(result.clientAndAdmissionCleanupComplete,true);assert.deepEqual(result.warnings,[]);
  assert.equal(result.fixtureOnly,true);assert.equal(result.syntheticEvent13Observed,true);
  assert.equal(result.retryAllowed,false);assert.equal(result.independentReconciliationRequired,false);
  for(const key of ['actualEvent13Recorded','liveEvent13Authorized','ownerApprovalRecorded','grantsClaim','grantsWorker','grantsAck'])
   assert.equal(result[key],false,key);
  assert.equal(Object.hasOwn(result,'attempt'),false);assert.equal(Object.hasOwn(result,'reconciliation'),false);
  for(const password of [config.readerPassword,config.writerPassword])assert.equal(JSON.stringify(result).includes(password),false);
  if(mode==='confirmed'){
   assert.equal(result.status,'FIXTURE_EVENT13_RECORDED_NO_LIVE_AUTHORITY');assert.equal(result.exitCode,0);
   assert.equal(result.commitAcknowledgment,'CONFIRMED');assert.equal(result.commitOutcomeInitiallyUnknown,false);
  }else{
   assert.equal(result.status,'COMMIT_ACK_UNKNOWN_RECONCILED');assert.equal(result.exitCode,2);
   assert.equal(result.commitAcknowledgment,'UNKNOWN');assert.equal(result.commitOutcomeInitiallyUnknown,true);
  }
  assert.ok(trace.indexOf('closed:1')<trace.indexOf('admit'));
  assert.ok(trace.indexOf('closed:2')<trace.indexOf('connected:3'));
  t.diagnostic(JSON.stringify({case:mode,status:result.status,receiptExitCode:result.exitCode,
   executeCalls,admitCalls,readbackCalls,clientsClosed:closed.size,actualAdapterAndOs:true,
   acknowledgmentFault:mode==='application-ack-loss'?'application-boundary-after-successful-real-COMMIT':'none',
   networkFailureSimulated:false,fixtureOnly:true,liveAuthorityGranted:false}));
 }finally{
  for(const client of clients)if(!closed.has(client))await client.end().catch(()=>{client.connection?.stream?.destroy()});
 }
});
