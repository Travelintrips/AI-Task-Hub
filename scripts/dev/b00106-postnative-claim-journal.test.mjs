import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,chmodSync,statSync,readdirSync,
  readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureB00106ProducerClaimOnce} from './b00106-postnative-claim-journal.mjs';
import {fixture} from './b00106-postnative-generation-test-fixture.mjs';
import {canonicalBytes} from './b00106-postnative-generation-contract.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';

function make(){
 const base=mkdtempSync(join(tmpdir(),'b00106-claim-journal-test-'));
 const parent=join(base,'root'),f=fixture();
 mkdirSync(parent,{mode:0o700});chmodSync(parent,0o700);
 const approval={
  thirdClaimReceiptId:f.claim.thirdClaimReceiptId,
  custodianReceiptId:f.claim.custodianReceiptId,
  ownerReceiptId:f.claim.ownerReceiptId,
  evidenceSha256:'a'.repeat(64),leaseSeconds:900
 };
 let sends=0;
 const hooks={secret:async()=> 'z'.repeat(64),
  send:async()=>{sends++;return canonicalBytes(f.claim)}};
 return {base,parent,approval,hooks,counts:()=>sends,
  go:()=>captureB00106ProducerClaimOnce({
    approval,journalParent:parent,testHooks:hooks
  })};
}
test('durably persists one intent before server dispatch and protected receipt afterward',async()=>{
 const c=make();try{
  const o=await c.go();
  assert.equal(o.stage,'B00106_POSTNATIVE_CLAIM_CAPTURED');
  assert.equal(o.producerDispatchAttempts,1);assert.equal(c.counts(),1);
  assert.equal(o.serverAcceptedClaimResponse,true);
  assert.equal(o.databaseClaimIndependentlyVerified,false);
  const dir=join(c.parent,B006_RECLAIM_BRIDGE);
  assert.equal(statSync(dir).mode&0o777,0o700);
  assert.deepEqual(readdirSync(dir).sort(),
   ['custody-intent.json','producer-claim.json']);
  for(const name of readdirSync(dir))
    assert.equal(statSync(join(dir,name)).mode&0o777,0o600);
  const before=readFileSync(join(dir,'custody-intent.json'));
  assert.ok(!before.includes(Buffer.from('z'.repeat(64)))); // never persist producer secret
  assert.equal(o.grantsExecution,false);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('duplicate invocation never contacts server',async()=>{
 const c=make();try{
  await c.go();
  await assert.rejects(c.go(),/ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE/);
  assert.equal(c.counts(),1);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('timeout after durable intent remains locked and never retries',async()=>{
 const c=make();try{
  c.hooks.send=async()=>{throw Error('timeout-after-commit')};
  await assert.rejects(c.go(),/DELIVERY_UNCERTAIN_DO_NOT_RETRY/);
  const names=readdirSync(join(c.parent,B006_RECLAIM_BRIDGE));
  assert.deepEqual(names,['custody-intent.json']);
  c.hooks.send=async()=>{throw Error('SHOULD_NOT_RUN')};
  await assert.rejects(c.go(),/ONCE_ALREADY_ATTEMPTED_MANUAL_RECONCILE/);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('unsupported or forged claim response is never staged',async()=>{
 const c=make();try{
  c.hooks.send=async()=>canonicalBytes({accepted:true,postNative:true});
  await assert.rejects(c.go(),/RECEIPT_IDENTITY_CHANGED/);
  assert.deepEqual(readdirSync(join(c.parent,B006_RECLAIM_BRIDGE)),
    ['custody-intent.json']);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('invalid Owner receipt is refused before allocating operation folder',async()=>{
 const c=make();try{
  c.approval.ownerReceiptId='FORGED';
  await assert.rejects(c.go(),/APPROVAL_NOT_CANONICAL/);
  assert.deepEqual(readdirSync(c.parent),[]);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('untrusted parent permissions refuse all writes and dispatch',async()=>{
 const c=make();try{
  chmodSync(c.parent,0o755);
  await assert.rejects(c.go(),/UNSAFE_DIRECTORY/);
  assert.deepEqual(readdirSync(c.parent),[]);
  assert.equal(c.counts(),0);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('no producer secret denies intent and does not contact API',async()=>{
 const c=make();try{
  c.hooks.secret=async()=> 'short';
  await assert.rejects(c.go(),/PRODUCER_CREDENTIAL_INVALID/);
  assert.deepEqual(readdirSync(c.parent),[]);
  assert.equal(c.counts(),0);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('no mock outside actual test runner (no live execution side effect)',async()=>{
 const c=make();try{
  assert.equal(process.env.NODE_TEST_CONTEXT,'child-v8');
  await assert.rejects(captureB00106ProducerClaimOnce({
   approval:c.approval,journalParent:c.parent,testHooks:{...c.hooks,secret:async()=> 'x'.repeat(30)}
  }),/PRODUCER_CREDENTIAL_INVALID/);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});

test('privileged internal journal reader returns canonical response only after success',async()=>{
 const c=make();try{
  await c.go();
  const {readCapturedB00106Claim}=await import('./b00106-postnative-claim-journal.mjs');
  const read=await readCapturedB00106Claim({journalParent:c.parent,testOnly:true});
  assert.equal(read.kind,'B00106_POSTNATIVE_PROTECTED_PRODUCER_CLAIM');
  assert.equal(JSON.parse(read.claimBytes).task.id,B006_RECLAIM_BRIDGE);
  assert.equal(read.grantsExecution,false);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('missing response after uncertainty cannot be used as an authenticated claim',async()=>{
 const c=make();try{
  c.hooks.send=async()=>{throw Error('lost response')};
  await assert.rejects(c.go(),/DELIVERY_UNCERTAIN_DO_NOT_RETRY/);
  const {readCapturedB00106Claim}=await import('./b00106-postnative-claim-journal.mjs');
  await assert.rejects(
   readCapturedB00106Claim({journalParent:c.parent,testOnly:true}),
   /UNCERTAIN_OR_EXTRA_RECEIPT_FILES/);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('tampered intent hash is rejected without invoking producer',async()=>{
 const c=make();try{
  await c.go();
  const p=join(c.parent,B006_RECLAIM_BRIDGE,'custody-intent.json');
  const fs=await import('node:fs');
  const j=JSON.parse(readFileSync(p));j.consentSha256='f'.repeat(64);
  fs.writeFileSync(p,canonicalBytes(j),{mode:0o600});
  const {readCapturedB00106Claim}=await import('./b00106-postnative-claim-journal.mjs');
  await assert.rejects(
   readCapturedB00106Claim({journalParent:c.parent,testOnly:true}),
   /INTENT_CONSENT_HASH_MISMATCH/);
  assert.equal(c.counts(),1);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
test('untrusted extra files disable claim readback',async()=>{
 const c=make();try{
  await c.go();
  const fs=await import('node:fs');
  fs.writeFileSync(join(c.parent,B006_RECLAIM_BRIDGE,'extra.json'),'{}');
  const {readCapturedB00106Claim}=await import('./b00106-postnative-claim-journal.mjs');
  await assert.rejects(
   readCapturedB00106Claim({journalParent:c.parent,testOnly:true}),
   /UNCERTAIN_OR_EXTRA_RECEIPT_FILES/);
 }finally{rmSync(c.base,{recursive:true,force:true})}
});
