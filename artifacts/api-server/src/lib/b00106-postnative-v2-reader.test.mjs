import test from 'node:test';
import assert from 'node:assert/strict';
import {readB00106V2Status as read}
 from './b00106-postnative-v2-reader.mjs';

test('never accepts missing database client',async()=>{
 await assert.rejects(read(null),/CLIENT_REQUIRED/);
});
test('read-write client is refused before any job query',async()=>{
 const queries=[];
 const client={async query(sql){
  queries.push(sql);
  return {rowCount:1,rows:[{transaction_read_only:'off'}]};
 }};
 await assert.rejects(read(client),/READ_ONLY_TRANSACTION_REQUIRED/);
 assert.deepEqual(queries,['SHOW transaction_read_only']);
});
test('wrong session principal fails before accessing B001-06 rows',async()=>{
 const queries=[];
 const client={async query(sql){
   queries.push(sql);
   if(sql==='SHOW transaction_read_only')
    return {rowCount:null,rows:[{transaction_read_only:'on'}]};
   if(sql.startsWith('SELECT current_user AS current_role'))
    return {rowCount:1,rows:[{current_role:'postgres',login_role:'postgres'}]};
   throw Error('DID_NOT_GUARD_DATABASE_ACCESS');
 }};
 await assert.rejects(read(client),/B00106_POSTNATIVE_READER_PRINCIPAL_/);
 assert.equal(queries.length,2);
});
