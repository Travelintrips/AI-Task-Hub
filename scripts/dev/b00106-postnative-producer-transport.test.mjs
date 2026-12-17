import test from 'node:test';
import assert from 'node:assert/strict';
import {requestFourthClaimOnce} from './b00106-postnative-producer-transport.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const approval=()=>({thirdClaimReceiptId:uuid(1),custodianReceiptId:uuid(2),
 ownerReceiptId:uuid(3),evidenceSha256:'a'.repeat(64),leaseSeconds:900});
const okResponse=(input=approval())=>({status:200,ok:true,
 headers:{get:()=> 'application/json; charset=utf-8'},
 text:async()=>JSON.stringify({accepted:true,postNative:true,
  scope:'CST-DEV-B00106-POSTNATIVE-BLOCKED',
  task:{id:B006_RECLAIM_BRIDGE,owner:'gpt02-dev',status:'RUNNING',
   lease_token:uuid(9),lease_until:'2026-12-04T18:30:00Z'},
  thirdClaimReceiptId:input.thirdClaimReceiptId,
  custodianReceiptId:input.custodianReceiptId,
  ownerReceiptId:input.ownerReceiptId})});
test('pinned DEV loopback request uses producer credential exactly once',async()=>{
 let calls=0;
 const bytes=await requestFourthClaimOnce({producerToken:'x'.repeat(64),
  approval:approval(),fetchImpl:async(url,opts)=>{
   calls++;assert.match(url,/^http:\/\/127\.0\.0\.1:18181\/api\/bridge\/dev\//);
   assert.equal(opts.redirect,'error');
   assert.equal(opts.method,'POST');
   assert.equal(opts.headers.Authorization,'Bearer '+'x'.repeat(64));
   assert.deepEqual(JSON.parse(opts.body),approval());
   return okResponse();
  }});
 assert.equal(calls,1);
 assert.equal(JSON.parse(bytes).task.lease_token,uuid(9));
});
test('missing secret forbids API call',async()=>{
 let calls=0;
 await assert.rejects(requestFourthClaimOnce({producerToken:'',approval:approval(),
  fetchImpl:async()=>{calls++;return okResponse()}}),/SEALED_PRODUCER_SECRET_REQUIRED/);
 assert.equal(calls,0);
});
test('forged receipt IDs forbids API call',async()=>{
 let calls=0;
 await assert.rejects(requestFourthClaimOnce({producerToken:'x'.repeat(40),
  approval:{...approval(),ownerReceiptId:'nope'},
  fetchImpl:async()=>{calls++;return okResponse()}}),/EXACT_CURRENT_TWO_PARTY_RECEIPTS_REQUIRED/);
 assert.equal(calls,0);
});
test('extra consent fields forbidden',async()=>{
 await assert.rejects(requestFourthClaimOnce({producerToken:'x'.repeat(40),
  approval:{...approval(),force:true},fetchImpl:async()=>okResponse()}),
  /EXACT_CURRENT_TWO_PARTY_RECEIPTS_REQUIRED/);
});
test('network uncertainty ends without retry',async()=>{
 let calls=0;
 await assert.rejects(requestFourthClaimOnce({producerToken:'x'.repeat(40),
  approval:approval(),fetchImpl:async()=>{calls++;throw Error('timeout')}}),
  /CLAIM_DELIVERY_UNCERTAIN_STOP_NO_RETRY/);
 assert.equal(calls,1);
});
test('unauthorized server response is not retried',async()=>{
 let calls=0;
 await assert.rejects(requestFourthClaimOnce({producerToken:'x'.repeat(40),
  approval:approval(),fetchImpl:async()=>{calls++;return {status:401,ok:false}}}),
  /CLAIM_REFUSED_STOP_NO_RETRY/);
 assert.equal(calls,1);
});
test('claimed IDs must equal requested freshly bound receipts',async()=>{
 await assert.rejects(requestFourthClaimOnce({producerToken:'x'.repeat(40),
  approval:approval(),fetchImpl:async()=>okResponse({...approval(),
   ownerReceiptId:uuid(88)})}),/CLAIM_RECEIPT_MISMATCH/);
});
test('HTML or missing content-type is never accepted',async()=>{
 const response={...okResponse(),headers:{get:()=> 'text/html'}};
 await assert.rejects(requestFourthClaimOnce({producerToken:'x'.repeat(40),
  approval:approval(),fetchImpl:async()=>response}),/UNVERIFIED_RESPONSE_TYPE/);
});
