import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,readdirSync,readFileSync,statSync,chmodSync}
 from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeSignedAckFixture} from '../../artifacts/api-server/src/lib/b00106-postnative-signed-ack-fixture.mjs';
import {POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {parsePinnedB00106AckWriterDsn,checkB00106AckHostBundle,
 executeB00106SignedAckHostOnce} from './b00106-postnative-ack-host-once.mjs';

const RID='00000000-0000-4000-8000-000000000881';
const AID='00000000-0000-4000-8000-000000000882';
const CA='/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
const goodDsn='postgresql://ai_task_b00106_ack_writer_dev:fixture-secret@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres?sslmode=verify-full&sslrootcert='+CA;
function make(t){
 const base=mkdtempSync(join(tmpdir(),'b00106-ack-host-once-test-'));
 t.after(()=>rmSync(base,{recursive:true,force:true}));
 const root=join(base,'journal');mkdirSync(root,{mode:0o700});chmodSync(root,0o700);
 const f=makeSignedAckFixture(),now=f.now;
 const bundle={
  kind:'B00106_SIGNED_ACK_HOST_TRANSFER',version:1,
  environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,
  sourceCommit:POSTNATIVE_SOURCE,receiver:f.receiver,
  receivedAt:new Date(now-2000).toISOString(),
  observed:f.observed,
  observerAttestation:f.observerAttestation,
  receiverAttestation:f.receiverAttestation
 };
 let writes=0,connections=0,closed=0;
 const makeClient=()=>({query:async()=>({}),end:async()=>{closed++}});
 const hooks={
  now,loadBundle:async()=>bundle,journalRoot:root,
  preflightTrust:async()=>({source:'synthetic-test-only'}),
  openClients:async()=>{connections++;return {
   writerClient:makeClient(),readerClient:makeClient()
  }},
  record:async input=>{
   writes++;
   assert.equal(input.receiver,f.receiver);
   assert.notEqual(input.client,input.readerClient);
   assert.deepEqual(input.observed,f.observed);
   assert.deepEqual(input.observerAttestation,f.observerAttestation);
   assert.deepEqual(input.receiverAttestation,f.receiverAttestation);
   return {
    kind:'B00106_POSTNATIVE_SIGNED_ACK_RECORDED',
    ackReceiptId:AID,resultReceiptId:RID,
    bridgeStatus:'COMPLETED',batchStatusUnchanged:'FAILED',
    ownerAccepted:false,releaseDecision:'NO_GO',
    grantsExecution:false
   };
  }
 };
 return {base,root,bundle,f,now,hooks,
  counts:()=>({writes,connections,closed})};
}
test('pin exact DEV-only PostgreSQL17 ACK writer DSN with verified root CA',()=>{
 const x=parsePinnedB00106AckWriterDsn(goodDsn);
 assert.equal(x.user,'ai_task_b00106_ack_writer_dev');
 assert.equal(x.host,'db.xssrfshdrtdfupgqwfdw.supabase.co');
 assert.equal(x.password,'fixture-secret');
 const invalid=[
  goodDsn.replace('sslmode=verify-full','sslmode=disable'),
  goodDsn.replace('sslrootcert=/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt','sslrootcert=/tmp/untrusted.pem'),
  goodDsn.replace('ai_task_b00106_ack_writer_dev','ai_task_b00106_observer_dev'),
  goodDsn.replace('db.xssrfshdrtdfupgqwfdw.supabase.co','db.prod.example.com'),
  goodDsn.replace('5432','6543'),
  goodDsn+'&application_name=evil',
  'postgresql://bad',
 ];
 for(const value of invalid)assert.throws(()=>parsePinnedB00106AckWriterDsn(value),
  /B00106_POSTNATIVE_ACK_HOST_/);
});
test('host input cannot be redirected to foreign job or forged receiver, replayed time or extra fields',t=>{
 const v=make(t);
 assert.equal(checkB00106AckHostBundle(v.bundle,v.now).receiver,v.f.receiver);
 for(const patch of [
  x=>{x.bridgeJobId=RID},
  x=>{x.sourceCommit='a'.repeat(40)},
  x=>{x.receiver='gpt02-dev'},
  x=>{x.receivedAt=new Date(v.now-40000).toISOString()},
  x=>{x.receivedAt='not-a-date'},
  x=>{x.ownerAccepted=true},
  x=>{x.observerAttestation.claims.receiver='evil'}
 ]){
  const changed=structuredClone(v.bundle);patch(changed);
  assert.throws(()=>checkB00106AckHostBundle(changed,v.now),
   /B00106_POSTNATIVE_ACK_HOST_/);
 }
});
test('default OFF cannot create an ACK intent or contact database',async()=>{
 await assert.rejects(executeB00106SignedAckHostOnce(),
  /B00106_POSTNATIVE_ACK_HOST_HOST_ACK_DEFAULT_OFF/);
});
test('exact one synthetic internally-scoped ACK commits through separate clients and durable intent',async t=>{
 const v=make(t);
 const out=await executeB00106SignedAckHostOnce({testHooks:v.hooks});
 assert.equal(out.kind,'B00106_SIGNED_ACK_HOST_RECEIPT');
 assert.equal(out.ackReceiptId,AID);
 assert.equal(out.resultReceiptId,RID);
 assert.equal(out.bridgeStatus,'COMPLETED');
 assert.equal(out.batchStatusUnchanged,'FAILED');
 assert.equal(out.ownerAccepted,false);
 assert.equal(out.releaseDecision,'NO_GO');
 assert.equal(out.grantsClaim,false);
 assert.equal(out.grantsExecution,false);
 assert.equal(out.ackAttempts,1);
 assert.equal(out.replayAllowed,false);
 assert.deepEqual(v.counts(),{writes:1,connections:1,closed:2});
 const root=join(v.root,B006_RECLAIM_BRIDGE);
 assert.deepEqual(readdirSync(root),['intent.json']);
 assert.equal(statSync(root).mode&0o777,0o700);
 assert.equal(statSync(join(root,'intent.json')).mode&0o777,0o600);
 const intent=JSON.parse(readFileSync(join(root,'intent.json')));
 assert.equal(intent.kind,'B00106_SIGNED_ACK_ONE_SHOT_INTENT');
 assert.equal(intent.grantsAck,false);
 assert.ok(!JSON.stringify(intent).includes('fixture-secret'));
 assert.ok(!JSON.stringify(intent).includes('lease_token'));
});
test('second attempt always refuses before touching ACK writer transaction',async t=>{
 const v=make(t);
 await executeB00106SignedAckHostOnce({testHooks:v.hooks});
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE/);
 assert.equal(v.counts().writes,1);
 assert.equal(v.counts().connections,2);
 assert.equal(v.counts().closed,4);
});
test('failed or uncertain COMMIT leaves irreversible intent and never retries automatically',async t=>{
 const v=make(t);
 v.hooks.record=async()=>{throw Error('UNKNOWN_COMMIT_AFTER_NETWORK_LOST')};
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /UNKNOWN_COMMIT_AFTER_NETWORK_LOST/);
 assert.deepEqual(readdirSync(join(v.root,B006_RECLAIM_BRIDGE)),['intent.json']);
 v.hooks.record=async()=>{throw Error('SHOULD_NEVER_RETRY')};
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE/);
});
test('two different client sessions are required before allocating intent',async t=>{
 const v=make(t),same={query:async()=>({}),end:async()=>{}};
 v.hooks.openClients=async()=>({writerClient:same,readerClient:same});
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /TWO_SEPARATE_WRITER_READER_CLIENTS_REQUIRED/);
 assert.deepEqual(readdirSync(v.root),[]);
});
test('unexpected write receipt cannot be accepted as Owner PASS or a synthetic success',async t=>{
 const v=make(t);
 v.hooks.record=async()=>({
  kind:'B00106_POSTNATIVE_SIGNED_ACK_RECORDED',ackReceiptId:AID,
  resultReceiptId:RID,bridgeStatus:'COMPLETED',
  batchStatusUnchanged:'FAILED',ownerAccepted:true,
  releaseDecision:'NO_GO',grantsExecution:false
 });
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /UNVERIFIED_RESULT_RECONCILE_REQUIRED/);
});
test('invalid initial bundle causes zero connection attempts and zero journals',async t=>{
 const v=make(t);v.bundle.sourceCommit='wrong';
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /BUNDLE_SCOPE_OR_FRESHNESS_INVALID/);
 assert.deepEqual(v.counts(),{writes:0,connections:0,closed:0});
 assert.deepEqual(readdirSync(v.root),[]);
});

test('missing independent receiver trust is rejected before two DB sessions or journal intent',async t=>{
 const v=make(t);
 v.hooks.preflightTrust=async()=>{throw Error('NO_AUTHENTICATED_INDEPENDENT_Dell_ORIGIN')};
 await assert.rejects(executeB00106SignedAckHostOnce({testHooks:v.hooks}),
  /NO_AUTHENTICATED_INDEPENDENT_Dell_ORIGIN/);
 assert.deepEqual(v.counts(),{writes:0,connections:0,closed:0});
 assert.deepEqual(readdirSync(v.root),[]);
});
