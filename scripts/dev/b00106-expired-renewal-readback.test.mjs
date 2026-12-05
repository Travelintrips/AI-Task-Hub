import test from 'node:test';
import assert from 'node:assert/strict';
import {EXPIRED_B00106_EVENT_KINDS,inspectExpiredB00106Renewal as inspect}
 from './b00106-expired-renewal-readback.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=Date.parse('2026-12-05T08:09:00Z');
const at=ms=>new Date(now-ms).toISOString();
function fixture(){
 return {now,batchStatus:'PENDING',bridgeStatus:'RUNNING',
  leaseUntil:at(120000000),resultVerifiedAt:null,callbackReceivedAt:null,
  events:EXPIRED_B00106_EVENT_KINDS.map((kind,i)=>({
   id:id(i+1),kind,
   sender:i===10?'cst-dev-independent-source-verifier':i===11?'OWNER':
     kind==='JOB_CLAIMED'?'gpt02-dev':'historical-source',
   received_at:i===10?at(200000):i===11?at(140000):at(1000000)
  }))};
}
test('real-shaped 12-event history is NO_GO with zero grants',()=>{
 const r=inspect(fixture());
 assert.equal(r.kind,'B00106_POSTNATIVE_EXPIRED_RENEWAL_MANUAL_RECONCILIATION');
 assert.equal(r.eventCount,12);assert.equal(r.historicalClaims,3);
 assert.equal(r.ownerEventPresent,true);
 assert.equal(r.custodianEventPresent,true);
 assert.equal(r.ownerConsentAuthenticated,false);
 assert.equal(r.receiptHistoryAuthenticated,false);
 assert.equal(r.independentDbAuthenticated,false);
 assert.equal(r.releaseDecision,'NO_GO_MANUAL_RECONCILIATION_REQUIRED');
 for(const k of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
   assert.equal(r[k],false);
 assert.equal(r.writesPerformed,0);
});
test('missing or forged payloads cannot be advertised as verified consent',()=>{
 const f=fixture(); // deliberately no payload or event_id fields
 const r=inspect(f);
 assert.equal(r.ownerEventPresent,true);
 assert.equal(r.ownerConsentAuthenticated,false);
 assert.equal(r.receiptHistoryAuthenticated,false);
 assert.equal(r.independentDbAuthenticated,false);
 assert.equal(r.grantsClaim,false);
});
test('fresh pair is never mistaken for expired one',()=>{
 const f=fixture();f.events[10].received_at=at(10000);
 f.events[11].received_at=at(5000);
 assert.throws(()=>inspect(f),/FRESH_WINDOW_REQUIRES_EXISTING_GUARDS/);
});
test('a thirteenth event or fourth claim cannot be reconciled as twelve',()=>{
 const f=fixture();f.events.push({id:id(13),kind:'JOB_CLAIMED'});
 assert.throws(()=>inspect(f),/EXACT_TWELVE_EVENTS_REQUIRED/);
});
test('wrong order, duplicates, and sender are rejected',()=>{
 const f=fixture();
 f.events[11].sender='gpt02-dev';
 assert.throws(()=>inspect(f),/TWO_PARTY_SOURCE_CHANGED/);
 const g=fixture();g.events[11].id=g.events[10].id;
 assert.throws(()=>inspect(g),/DUPLICATE_EVENT_RECEIPT/);
 const h=fixture();h.events[11].kind='JOB_CLAIMED';
 assert.throws(()=>inspect(h),/EVENT_ORDER_OR_IDENTITY_CHANGED/);
});
test('callback, result or active lease always block this diagnostic',()=>{
 for(const patch of [{resultVerifiedAt:at(1)},{callbackReceivedAt:at(1)},{leaseUntil:at(-50000)},{batchStatus:'PASS'}]){
  assert.throws(()=>inspect({...fixture(),...patch}),/LIVE_RESULT_LEASE_STATE_CHANGED/);
 }
});
test('untrusted timestamps and Owner chronology are rejected',()=>{
 const f=fixture();f.events[11].received_at=at(210000);
 assert.throws(()=>inspect(f),/RENEWAL_TIMELINE_INVALID/);
 const g=fixture();g.events[10].received_at='n/a';
 assert.throws(()=>inspect(g),/RENEWAL_TIMELINE_INVALID/);
});
