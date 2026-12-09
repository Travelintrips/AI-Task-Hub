import test from 'node:test';
import assert from 'node:assert/strict';
import {issueB00106V2OwnerOtpFromDedicatedReaders as issue} from
 './b00106-v2-owner-otp-source-bridge.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';
const fakeUser=Object.freeze({id:'owner',companyId:'default'});
const fixtures=()=>({
 readerClient:{calls:[],async query(sql){
   this.calls.push(sql);
   if(sql.startsWith('BEGIN'))return {rows:[],rowCount:0};
   if(sql==='SHOW transaction_isolation')
     return {rows:[{transaction_isolation:'repeatable read'}],rowCount:1};
   if(sql==='SHOW transaction_read_only')
     return {rows:[{transaction_read_only:'on'}],rowCount:1};
   if(sql==='ROLLBACK')return {rows:[],rowCount:0};
   if(sql==='COMMIT')return {rows:[],rowCount:0};
   // Exact principal preflight is allowed to deny before DB facts.
   throw Error('NO_LIVE_DB_TEST_SOURCE');
 }},
 issuerClient:{calls:[],async query(sql){this.calls.push(sql);throw Error('ISSUER_SHOULD_NOT_BE_CALLED')}},
 deliverOtp:async()=>{throw Error('SMTP_SHOULD_NOT_BE_CALLED')}
});
const env={NODE_ENV:'development',APP_ENV:'development'};

test('source bridge never allows missing or same DB clients',async()=>{
 const f=fixtures();
 await assert.rejects(issue({user:fakeUser,deliverOtp:f.deliverOtp,env}),
  /SEPARATE_DIRECT_DB_CLIENTS_REQUIRED/);
 await assert.rejects(issue({readerClient:f.readerClient,
  issuerClient:f.readerClient,deliverOtp:f.deliverOtp,env}),
  /SEPARATE_DIRECT_DB_CLIENTS_REQUIRED/);
 assert.equal(f.readerClient.calls.length,0);
});

test('source bridge rejects missing existing SMTP port before DB access',async()=>{
 const f=fixtures();
 await assert.rejects(issue({...f,deliverOtp:undefined,user:fakeUser,env}),
  /EXISTING_EMAIL_PORT_REQUIRED/);
 assert.equal(f.readerClient.calls.length,0);
 assert.equal(f.issuerClient.calls.length,0);
});

test('source bridge aborts on unauthenticated reader without issuing OTP',async()=>{
 const f=fixtures();
 await assert.rejects(issue({...f,user:fakeUser,env}),
  /READ_ONLY_PRECHECK_UNAVAILABLE/);
 assert.ok(f.readerClient.calls.some(s=>s.startsWith('BEGIN')));
 assert.ok(f.readerClient.calls.includes('ROLLBACK'));
 assert.equal(f.issuerClient.calls.length,0);
});

test('source bridge refuses writable reader transaction before issuer or OTP',async()=>{
 const f=fixtures();
 const original=f.readerClient.query.bind(f.readerClient);
 f.readerClient.query=async function(sql){
   if(sql==='SHOW transaction_read_only'){
     this.calls.push(sql);
     return {rows:[{transaction_read_only:'off'}],rowCount:1};
   }
   return original(sql);
 };
 await assert.rejects(issue({...f,user:fakeUser,env}),/READ_ONLY_REQUIRED/);
 assert.ok(f.readerClient.calls.includes('ROLLBACK'));
 assert.equal(f.issuerClient.calls.length,0);
});
