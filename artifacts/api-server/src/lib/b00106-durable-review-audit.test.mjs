import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106DurableReviewAudit as inspect,
 reconcileB00106DurableReviewAuditOnce as reconcile} from './b00106-durable-review-audit.mjs';
const id='131d35cb-b8ac-4a05-9a3e-9dbd475e8a81';
const nonce='a'.repeat(64),source='b'.repeat(64);
const receipt=()=>({
 kind:'B00106_SSH_REVIEW_NONCE_CONSUMED_SOURCE_ONLY',
 reviewRunId:id, nonceSha256:nonce,sourceCommitSha:'c'.repeat(40),
 reviewReceipt:{kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',
  reviewRunId:id,sourceCommit:source,reviewSha256:'d'.repeat(64),
  issuedAtMs:Date.parse('2026-12-08T11:45:30Z'),
  expiresAtMs:Date.parse('2026-12-08T11:47:00Z')},
 releaseDecision:'NO_GO',grantsWorker:false,ownerApprovalRecorded:false
});
const db=()=>({review_run_id:id,nonce_sha256:nonce,source_sha256:source,
 issued_at:'2026-12-08T11:45:30Z',expires_at:'2026-12-08T11:47:00Z',
 consumed_at:'2026-12-08T11:45:57.460Z'});
test('matching historical evidence is always non-authorizing',()=>{
 const p=inspect({receipt:receipt(),consumption:db()});
 assert.equal(p.historicalRowMatchesReceipt,true);
 for(const k of ['currentReviewAuthorization','ownerApprovalRecorded','grantsClaim',
  'grantsWorker','grantsAck','cryptographicReceiptMacVerifiedByThisModule',
  'databaseSessionAuthenticatedByThisModule'])assert.equal(p[k],false);
 assert.equal(p.releaseDecision,'NO_GO');
 assert.equal(Object.isFrozen(p),true);
});
test('missing evidence rejected',()=>{
 for(const input of [{},{receipt:receipt()},{consumption:db()},
  {receipt:[],consumption:db()}])
  assert.throws(()=>inspect(input));
});
test('mismatched nonce, source and review are rejected',()=>{
 for(const [k,v] of [['nonce_sha256','f'.repeat(64)],
 ['source_sha256','e'.repeat(64)],['review_run_id','00000000-0000-4000-8000-000000000001']]){
  const row=db();row[k]=v;
  assert.throws(()=>inspect({receipt:receipt(),consumption:row}));
 }
});
test('receipt may not claim worker, Owner or release permission',()=>{
 for(const [k,v] of [['grantsWorker',true],['ownerApprovalRecorded',true],
 ['releaseDecision','GO']]){
  const r=receipt();r[k]=v;
  assert.throws(()=>inspect({receipt:r,consumption:db()}));
 }
});
test('bad receipt type, SHA and inner binding rejected',()=>{
 for(const modify of [
 r=>{r.kind='APPROVED'},r=>{r.sourceCommitSha='xyz'},
 r=>{r.reviewReceipt.reviewRunId='other'},
 r=>{r.reviewReceipt.sourceCommit='e'.repeat(64)},
 r=>{r.reviewReceipt.kind='FAKE'},r=>{r.nonceSha256='not-a-hash'}
 ]){
  const r=receipt();modify(r);
  assert.throws(()=>inspect({receipt:r,consumption:db()}));
 }
});
test('invalid database timestamp rejected',()=>{
 const row=db();row.consumed_at='not-a-time';
 assert.throws(()=>inspect({receipt:receipt(),consumption:row}));
});
test('realistic six-second receipt/database issue clock skew is historical only',()=>{
 const r=receipt();r.reviewReceipt.issuedAtMs+=6_000;
 r.reviewReceipt.expiresAtMs+=6_000;
 const result=inspect({receipt:r,consumption:db()});
 assert.equal(result.historicalRowMatchesReceipt,true);
 assert.equal(result.currentReviewAuthorization,false);
});
test('gateway-to-server admission delay up to 60 seconds remains historical',()=>{
 for(const delay of [20_000,45_000,60_000]){
  const r=receipt();r.reviewReceipt.issuedAtMs+=delay;
  r.reviewReceipt.expiresAtMs+=delay;
  const result=inspect({receipt:r,consumption:db()});
  assert.equal(result.historicalRowMatchesReceipt,true);
  assert.equal(result.currentReviewAuthorization,false);
 }
});
test('beyond admission time window and late database consumption denied',()=>{
 for(const shift of [-5_001,60_001]){
  const r=receipt();r.reviewReceipt.issuedAtMs+=shift;
  r.reviewReceipt.expiresAtMs+=shift;
  assert.throws(()=>inspect({receipt:r,consumption:db()}));
 }
 const late=db();late.consumed_at='2026-12-08T11:46:40Z';
 assert.throws(()=>inspect({receipt:receipt(),consumption:late}));
 const wide=db();wide.expires_at='2026-12-08T11:47:30Z';
 assert.throws(()=>inspect({receipt:receipt(),consumption:wide}));
});

test('two read-only ports reconcile exactly one historical nonce',async()=>{
 let count=0;
 const result=await reconcile({
  readTrustedReceipt:async()=>{count++;return receipt()},
  readConsumedNonce:async keys=>{
   count++;
   assert.deepEqual(keys,{reviewRunId:id,nonceSha256:nonce});
   return db();
  }
 });
 assert.equal(count,2);
 assert.equal(result.historicalRowMatchesReceipt,true);
 assert.equal(result.currentReviewAuthorization,false);
 assert.equal(result.ownerApprovalRecorded,false);
 assert.equal(result.releaseDecision,'NO_GO');
});
test('missing ports never read data and fail closed',async()=>{
 await assert.rejects(reconcile({readTrustedReceipt:async()=>receipt()}));
 await assert.rejects(reconcile({readConsumedNonce:async()=>db()}));
});
test('missing or substituted rows remain denied',async()=>{
 for(const row of [null,undefined,{...db(),nonce_sha256:'e'.repeat(64)}]){
  await assert.rejects(reconcile({
   readTrustedReceipt:async()=>receipt(),readConsumedNonce:async()=>row
  }));
 }
});
test('reader failure never becomes approval',async()=>{
 await assert.rejects(reconcile({
  readTrustedReceipt:async()=>receipt(),
  readConsumedNonce:async()=>{throw Error('TLS_OR_RLS_DENIED')}
 }));
});
