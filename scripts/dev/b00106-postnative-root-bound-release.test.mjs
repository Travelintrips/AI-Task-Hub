import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,gen} from './b00106-postnative-generation-test-fixture.mjs';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {bindPostclaimAndStageRootOnce} from './b00106-postnative-root-bound-release.mjs';
const setup=()=>{
 const f=fixture(), now=Date.now();
 f.claim.task.lease_until=new Date(now+900000).toISOString();
 f.readback.leaseUntil=f.claim.task.lease_until;
 f.readback.observedAt=new Date(now-1000).toISOString();
 f.readback.historicalEventCount=13;
 let writes=0,observations=0,sourceChecks=0;
 const hooks={verifySource:async()=>{sourceChecks++},
  observe:async()=>{observations++;return canonicalBytes(f.readback)},
  write:async({candidate})=>{
   writes++;
   assert.deepEqual(Object.keys(candidate.files).sort(),
    ['claim.json','db-readback.json','plan.json','root-release.json']);
   return {stage:'B00106_POSTNATIVE_ROOT_CANDIDATE_MATERIALIZED',
    generationId:gen,rootReleaseSha256:'a'.repeat(64),
    grantsClaim:false,grantsExecution:false,grantsAck:false}
  }};
 return {f,hooks,metrics:()=>({writes,observations,sourceChecks}),
 args:{claimBytes:canonicalBytes(f.claim),planBytes:canonicalBytes(f.plan),
  reviewedToolCommit:'a'.repeat(40),generationId:gen,testHooks:hooks}};
};
test('new 13-event readback binds to canonical authenticated claim before writing',async()=>{
 const x=setup(),res=await bindPostclaimAndStageRootOnce(x.args);
 assert.equal(res.stage,'B00106_POSTNATIVE_BOUND_ROOT_FILES_READY');
 assert.equal(res.grantsExecution,false);assert.equal(res.claimsIssuedByThisModule,0);
 assert.deepEqual(x.metrics(),{writes:1,observations:1,sourceChecks:1});
});
test('publisher disabled without explicit root gate or test-only controls',async()=>{
 const x=setup();
 await assert.rejects(bindPostclaimAndStageRootOnce({...x.args,testHooks:undefined}),
  /ROOT_PUBLISHER_DISABLED/);
 assert.deepEqual(x.metrics(),{writes:0,observations:0,sourceChecks:0});
});
test('producer/observer fence mismatch prevents file writes',async()=>{
 const x=setup();x.f.readback.leaseFenceSha256='f'.repeat(64);
 await assert.rejects(bindPostclaimAndStageRootOnce(x.args),/ROOT_CANDIDATE_FACTS/);
 assert.deepEqual(x.metrics(),{writes:0,observations:1,sourceChecks:1});
});
test('untrusted source checkout prevents observing or writing',async()=>{
 const x=setup();x.hooks.verifySource=async()=>{throw Error('FROZEN_FAILED')};
 await assert.rejects(bindPostclaimAndStageRootOnce(x.args),/FROZEN_FAILED/);
 assert.equal(x.metrics().observations,0);assert.equal(x.metrics().writes,0);
});
test('no trusted reader result cannot become a release',async()=>{
 const x=setup();x.hooks.observe=async()=>Buffer.from('{}\n');
 await assert.rejects(bindPostclaimAndStageRootOnce(x.args),/ROOT_CANDIDATE_/);
 assert.equal(x.metrics().writes,0);
});
test('writer cannot claim it authorized execution',async()=>{
 const x=setup();x.hooks.write=async()=>({stage:'B00106_POSTNATIVE_ROOT_CANDIDATE_MATERIALIZED',
  generationId:gen,grantsClaim:false,grantsExecution:true,grantsAck:false});
 await assert.rejects(bindPostclaimAndStageRootOnce(x.args),/MATERIALIZATION_UNVERIFIED/);
});
test('one invalid root handoff never reaches writer',async()=>{
 const x=setup();x.args.reviewedToolCommit='bad';
 await assert.rejects(bindPostclaimAndStageRootOnce(x.args),/INPUTS_REQUIRED/);
 assert.equal(x.metrics().writes,0);
});

test('one durable producer journal is the only source for bound root handoff',async()=>{
 const {mkdtempSync,mkdirSync,rmSync,chmodSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {captureB00106ProducerClaimOnce}=await import('./b00106-postnative-claim-journal.mjs');
 const dir=mkdtempSync(join(tmpdir(),'b00106-root-bound-from-journal-'));
 const parent=join(dir,'journal');mkdirSync(parent,{mode:0o700});chmodSync(parent,0o700);
 const x=setup();
 const approval={thirdClaimReceiptId:x.f.claim.thirdClaimReceiptId,
 custodianReceiptId:x.f.claim.custodianReceiptId,
 ownerReceiptId:x.f.claim.ownerReceiptId,
 evidenceSha256:'a'.repeat(64),leaseSeconds:900};
 let sends=0;
 try{
  await captureB00106ProducerClaimOnce({approval,journalParent:parent,
   testHooks:{secret:async()=> 'z'.repeat(64),
    send:async()=>{sends++;return canonicalBytes(x.f.claim)}}});
  x.hooks.journalParent=parent;
  delete x.args.claimBytes;
  const bound=await bindPostclaimAndStageRootOnce(x.args);
  assert.equal(bound.stage,'B00106_POSTNATIVE_BOUND_ROOT_FILES_READY');
  assert.equal(sends,1);
  assert.deepEqual(x.metrics(),{writes:1,observations:1,sourceChecks:1});
  await assert.rejects(captureB00106ProducerClaimOnce({approval,
    journalParent:parent,testHooks:{secret:async()=> 'z'.repeat(64),
    send:async()=>{sends++;return canonicalBytes(x.f.claim)}}}),
    /ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE/);
  assert.equal(sends,1);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('journal test path refuses competing raw claim input',async()=>{
 const x=setup();x.hooks.journalParent='/tmp/not-authorized';
 await assert.rejects(bindPostclaimAndStageRootOnce(x.args),
 /TEST_JOURNAL_OR_RAW_CLAIM_ONLY/);
 assert.equal(x.metrics().writes,0);
});
