import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106PreclaimState,verifyExactB00106Preclaim} from './b00106-postnative-preclaim-reader.mjs';

test('rejects untrusted client before SQL',async()=>{
 await assert.rejects(inspectB00106PreclaimState(null),/CLIENT_REQUIRED/);
});
test('requires server-enforced read-only transaction before touching jobs',async()=>{
 const queries=[],client={async query(sql){
  queries.push(sql);return {rows:[{transaction_read_only:'off'}]};
 }};
 await assert.rejects(inspectB00106PreclaimState(client),/READ_ONLY_TRANSACTION_REQUIRED/);
 assert.deepEqual(queries,['SHOW transaction_read_only']);
});
test('dedicated PostgreSQL principal guard must pass before any job read',async()=>{
 const queries=[],client={async query(sql){
  queries.push(sql);
  if(sql==='SHOW transaction_read_only')
   return {rowCount:1,rows:[{transaction_read_only:'on'}]};
  if(sql.startsWith('SELECT current_user AS current_role'))
   return {rowCount:1,rows:[{current_role:'postgres',login_role:'postgres'}]};
  throw Error('MUST_NOT_QUERY_BATCH');
 }};
 await assert.rejects(inspectB00106PreclaimState(client),/B00106_POSTNATIVE_READER_PRINCIPAL_/);
 assert.equal(queries.length,2);
});
test('exact 10 events required before any claim',()=>{
 assert.throws(()=>verifyExactB00106Preclaim({},[],Date.now()),
  /EXACT_TEN_PRECLAIM_EVENTS_REQUIRED/);
 assert.throws(()=>verifyExactB00106Preclaim({},Array(11).fill({kind:'OTHER'}),Date.now()),
  /EXACT_TEN_PRECLAIM_EVENTS_REQUIRED/);
});
test('exact three historical claims required',()=>{
 const events=Array.from({length:10},(_,i)=>({kind:i<2?'JOB_CLAIMED':'OTHER'}));
 assert.throws(()=>verifyExactB00106Preclaim({},events,Date.now()),
  /EXACT_THREE_HISTORIC_CLAIMS_REQUIRED/);
});
test('three apparently valid claim counts do not bypass historic lineage',()=>{
 const events=Array.from({length:10},(_,i)=>({kind:i<3?'JOB_CLAIMED':'OTHER'}));
 assert.throws(()=>verifyExactB00106Preclaim({},events,Date.now()),
  /B00106_POSTNATIVE_/);
});
