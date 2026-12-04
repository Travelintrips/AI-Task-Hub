import test from 'node:test';
import assert from 'node:assert/strict';
import {readB00106RenewedProducerApproval,verifyFreshB00106RenewedApproval}
 from './b00106-postnative-approval-reader.mjs';

test('real renewed approval lookup refuses missing database client',async()=>{
 await assert.rejects(readB00106RenewedProducerApproval(null),/APPROVAL_READER_CLIENT_REQUIRED/);
});
test('requires READ ONLY transaction before any schema data',async()=>{
 const calls=[];
 const db={async query(q){calls.push(q);return {rows:[{transaction_read_only:'off'}]}}};
 await assert.rejects(readB00106RenewedProducerApproval(db),/APPROVAL_READER_READ_ONLY_TRANSACTION_REQUIRED/);
 assert.deepEqual(calls,['SHOW transaction_read_only']);
});
test('privileged or spoofed DB principal is rejected before event query',async()=>{
 const calls=[];
 const db={async query(q){
  calls.push(q);
  if(q==='SHOW transaction_read_only')
   return {rows:[{transaction_read_only:'on'}]};
  if(q.startsWith('SELECT current_user AS current_role'))
   return {rowCount:1,rows:[{current_role:'postgres',login_role:'postgres'}]};
  throw Error('EVENTS_MUST_NOT_BE_FETCHED');
 }};
 await assert.rejects(readB00106RenewedProducerApproval(db),/B00106_POSTNATIVE_READER_PRINCIPAL_/);
 assert.equal(calls.length,2);
});
test('preclaim 10 events do not construct an authorization or claim',()=>{
 const fake=Array.from({length:10},(_,i)=>({kind:i<3?'JOB_CLAIMED':'OTHER'}));
 assert.throws(()=>verifyFreshB00106RenewedApproval({},fake,Date.now()),
  /APPROVAL_READER_EXACT_TWELVE_EVENTS_REQUIRED/);
});
test('a plausible forged 12-event shell without signed lineage cannot authorize',()=>{
 const fake=Array.from({length:12},(_,i)=>({
  kind:[0,1,2].includes(i)?'JOB_CLAIMED':
  i===10?'B00106_POSTNATIVE_CUSTODIAN_REFRESHED':
  i===11?'B00106_POSTNATIVE_OWNER_REAPPROVED':'OTHER',
  sender:i===10?'cst-dev-independent-source-verifier':
         i===11?'OWNER':'OTHER',
  id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
  received_at:new Date().toISOString(),
  payload:{ownerId:'fake',evidenceSha256:'a'.repeat(64)}
 }));
 assert.throws(()=>verifyFreshB00106RenewedApproval({},fake,Date.now()),
  /B00106_POSTNATIVE_/);
});
