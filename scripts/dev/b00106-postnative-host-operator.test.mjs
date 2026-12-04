import test from 'node:test';
import assert from 'node:assert/strict';
import {preclaimB00106RootCheck,postclaimB00106RootHandoffOnce} from './b00106-postnative-host-operator.mjs';
import {fixture,gen} from './b00106-postnative-generation-test-fixture.mjs';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
const pin='20a968d32b56dc2ab9269ce81a09a94eb609acf7';
const preclaimProof={kind:'B00106_POSTNATIVE_EXACT_PRECLAIM_READBACK',
 eventCount:10,claimCount:3,oldLeaseExpired:true,oldApprovalExpired:true,
 readOnly:true,releaseDecision:'NO_GO',grantsClaim:false,
 grantsExecution:false,grantsAck:false};
const setup=()=>{
 let dirs=[],creds=[],source=0,reads=0;
 const hooks={
  rootDirectory:async(p,opts)=>{dirs.push([p,opts.empty])},
  loadPlan:async()=>{source++;return canonicalBytes(fixture().plan)},
  checkCredential:async(name)=>{creds.push(name)},
  reader:async()=>{reads++;return canonicalBytes(preclaimProof)}
 };
 return {hooks,counts:()=>({dirs,creds,source,reads})};
};
test('preclaim is read-only, checks all 3 root dirs and 2 systemd creds',async()=>{
 const x=setup(),s=await preclaimB00106RootCheck({testHooks:x.hooks});
 assert.equal(s.stage,'B00106_PRECLAIM_ROOT_READONLY_GATES_PASS');
 assert.equal(s.releaseDecision,'NO_GO_OWNER_CUSTODIAN_NOT_RENEWED');
 assert.equal(s.claimAttempted,false);assert.equal(s.workerInvocations,0);
 assert.equal(s.grantsExecution,false);
 const c=x.counts();
 assert.equal(c.dirs.length,3);assert.ok(c.dirs.every(x=>x[1]===true));
 assert.deepEqual(c.creds,['ai-task-b00106-producer-token','ai-task-b00106-observer-dev-dsn']);
 assert.equal(c.source,1);assert.equal(c.reads,1);
});
test('preclaim rejects prior root release without contacting reader',async()=>{
 const x=setup();x.hooks.rootDirectory=async()=>{throw Error('DIR_USED')};
 await assert.rejects(preclaimB00106RootCheck({testHooks:x.hooks}),/DIR_USED/);
 assert.equal(x.counts().reads,0);
});
test('preclaim rejects invalid historic source before DB login',async()=>{
 const x=setup();x.hooks.loadPlan=async()=>{throw Error('FROZEN_CHANGED')};
 await assert.rejects(preclaimB00106RootCheck({testHooks:x.hooks}),/FROZEN_CHANGED/);
 assert.equal(x.counts().reads,0);
});
test('preclaim rejects unavailable credential before reader',async()=>{
 const x=setup();x.hooks.checkCredential=async()=>{throw Error('NO_MOUNT')};
 await assert.rejects(preclaimB00106RootCheck({testHooks:x.hooks}),/NO_MOUNT/);
 assert.equal(x.counts().reads,0);
});
test('preclaim cannot be misread as PASS after fourth claim',async()=>{
 const x=setup();x.hooks.reader=async()=>canonicalBytes({historicalEventCount:13});
 await assert.rejects(preclaimB00106RootCheck({testHooks:x.hooks}),
  /EXACT_PRECLAIM_READER_PROOF_REQUIRED/);
});
test('preclaim propagates certificate or RLS failure, never hides it',async()=>{
 const x=setup();x.hooks.reader=async()=>{throw Error('B00106_POSTNATIVE_READER_PRINCIPAL_TLS_OFF')};
 await assert.rejects(preclaimB00106RootCheck({testHooks:x.hooks}),/TLS_OFF/);
});
test('postclaim is explicitly disabled without root operator flags',async()=>{
 await assert.rejects(postclaimB00106RootHandoffOnce(),
  /POSTCLAIM_ROOT_OPERATOR_DISABLED/);
});
test('postclaim accepts only a fully bounded, separately staged token-free handoff',async()=>{
 const x=setup();let stages=0,binds=0;
 const hooks={
  loadPlan:x.hooks.loadPlan,
  bind:async({planBytes,reviewedToolCommit})=>{
   binds++;assert.deepEqual(JSON.parse(planBytes),fixture().plan);
   assert.equal(reviewedToolCommit,pin);
   return {stage:'B00106_POSTNATIVE_BOUND_ROOT_FILES_READY',
    generationId:gen,releaseSha256:'a'.repeat(64),
    grantsClaim:false,grantsExecution:false,grantsAck:false}
  },
  stage:async({authorizedDir})=>{
   stages++;
   assert.equal(authorizedDir,'/etc/ai-task/b00106-postnative-authorized/'+gen);
   return {stage:'B00106_POSTNATIVE_ROOT_HANDOFF_STAGED',
    generationId:gen,instructionSha256:'b'.repeat(64),
    workerInvocations:0,claimsIssued:0,ackIssued:0}
  }
 };
 const o=await postclaimB00106RootHandoffOnce({testHooks:hooks});
 assert.equal(o.stage,'B00106_POSTCLAIM_TOKEN_FREE_DELL_HANDOFF_READY');
 assert.equal(o.producerClaimIssuedByThisModule,false);
 assert.equal(o.workerInvocations,0);assert.equal(o.ackIssued,0);
 assert.equal(o.grantsExecution,false);
 assert.equal(stages,1);assert.equal(binds,1);
});
test('malformed root binder stops before staging',async()=>{
 let stages=0;
 const h={loadPlan:setup().hooks.loadPlan,
  bind:async()=>({stage:'BAD',generationId:gen}),
  stage:async()=>{stages++}};
 await assert.rejects(postclaimB00106RootHandoffOnce({testHooks:h}),
  /ROOT_BOUND_RELEASE_UNVERIFIED/);
 assert.equal(stages,0);
});
test('stage cannot claim a result or ACK',async()=>{
 const h={loadPlan:setup().hooks.loadPlan,
  bind:async()=>({stage:'B00106_POSTNATIVE_BOUND_ROOT_FILES_READY',
   generationId:gen,grantsClaim:false,grantsExecution:false,grantsAck:false}),
  stage:async()=>({stage:'B00106_POSTNATIVE_ROOT_HANDOFF_STAGED',
   generationId:gen,claimsIssued:0,workerInvocations:0,ackIssued:1})};
 await assert.rejects(postclaimB00106RootHandoffOnce({testHooks:h}),
  /STAGED_HANDOFF_UNVERIFIED/);
});
test('all injected helpers limited to node test environment',()=>{
 assert.equal(process.env.NODE_TEST_CONTEXT,'child-v8');
});
