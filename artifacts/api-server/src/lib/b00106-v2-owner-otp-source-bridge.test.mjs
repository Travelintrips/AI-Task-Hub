import test from 'node:test';
import assert from 'node:assert/strict';
import {issueB00106V2OwnerOtpFromDedicatedReaders as issue} from './b00106-v2-owner-otp-source-bridge.mjs';
import {B00106_POSTNATIVE_READER_PRINCIPAL_SQL} from './b00106-postnative-reader-principal.mjs';
import {B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK} from './b00106-noeffect-reclaim.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';

function fixture({role='ai_task_b00106_observer_dev',eventCount=12,readonly='on',isolation='repeatable read'}={}){
 const log=[],issuerLog=[],emails=[];
 const positives=['rolcanlogin','tls_active','public_usage','bridge_usage',
 'batches_select','batch_jobs_select','bridge_jobs_select','events_select',
 'batches_rls','batch_jobs_rls','bridge_jobs_rls','events_rls',
 'batches_scoped_policy','batch_jobs_scoped_policy','bridge_jobs_scoped_policy','events_scoped_policy'];
 const negatives=['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication',
 'public_create','bridge_create','has_role_membership'];
 for(const prefix of ['batches','batch_jobs','bridge_jobs','events']){
  for(const suffix of ['insert','update','delete','truncate','references','trigger','maintain','column_insert','column_update','column_references'])
   negatives.push(prefix+'_'+suffix);
 }
 const principal={current_role:role,login_role:role,transaction_read_only:readonly,
 ...Object.fromEntries(positives.map(x=>[x,true])),
 ...Object.fromEntries(negatives.map(x=>[x,false]))};
 const row={id:B006_RECLAIM_BRIDGE,expected_callback_id:B006_RECLAIM_CALLBACK,
 lease_until:'2026-12-03T15:54:57.237Z'};
 const reader={async query(sql){
  log.push(sql);
  if(sql.startsWith('BEGIN'))return {rowCount:0,rows:[]};
  if(sql==='SHOW transaction_isolation')return {rowCount:1,rows:[{transaction_isolation:isolation}]};
  if(sql==='SHOW transaction_read_only')return {rowCount:1,rows:[{transaction_read_only:readonly}]};
  if(sql===B00106_POSTNATIVE_READER_PRINCIPAL_SQL)return {rowCount:1,rows:[principal]};
  if(sql.includes('FROM public.autonomous_batches'))return {rowCount:1,rows:[row]};
  if(sql.includes('FROM ai_task_bridge.job_events'))return {rowCount:eventCount,rows:Array.from({length:eventCount},(_,i)=>({id:String(i)}))};
  if(sql.includes('clock_timestamp()'))return {rowCount:1,rows:[{observed_at:new Date()}]};
  if(sql==='ROLLBACK'||sql==='COMMIT')return {rowCount:0,rows:[]};
  throw Error('UNEXPECTED_TEST_QUERY');
 }};
 const issuer={async query(sql){issuerLog.push(sql);throw Error('ISSUER_MUST_NOT_BE_CALLED')}};
 return {reader,issuer,log,issuerLog,emails,deliverOtp:async (...args)=>{emails.push(args)}};
}
const baseline=x=>({readerClient:x.reader,issuerClient:x.issuer,
 user:{id:'owner'},sessionToken:'s'.repeat(60),secretBase64url:'a'.repeat(43),
 deliverOtp:x.deliverOtp});
test('missing and shared DB principals fail before any reads or email',async()=>{
 const f=fixture();
 await assert.rejects(issue({...baseline(f),readerClient:null}),/SEPARATE_DIRECT_DB_CLIENTS_REQUIRED/);
 await assert.rejects(issue({...baseline(f),issuerClient:f.reader}),/SEPARATE_DIRECT_DB_CLIENTS_REQUIRED/);
 assert.deepEqual(f.log,[]);assert.deepEqual(f.emails,[]);
});
test('read-only and repeatable-read are mandatory; no issuer called',async()=>{
 for(const params of [{readonly:'off'},{isolation:'read committed'}]){
  const f=fixture(params);
  await assert.rejects(issue(baseline(f)),/REPEATABLE_READ_REQUIRED|READ_ONLY_REQUIRED/);
  assert.equal(f.log.at(-1),'ROLLBACK');
  assert.deepEqual(f.issuerLog,[]);assert.deepEqual(f.emails,[]);
 }
});
test('wrong PostgreSQL login is denied before job SELECT and sends no OTP',async()=>{
 const f=fixture({role:'postgres'});
 await assert.rejects(issue(baseline(f)),/DEDICATED_LOGIN_REQUIRED/);
 assert.equal(f.log.at(-1),'ROLLBACK');
 assert.equal(f.log.some(q=>q.includes('FROM public.autonomous_batches')),false);
 assert.deepEqual(f.issuerLog,[]);assert.deepEqual(f.emails,[]);
});
test('old 12-event history never causes Owner OTP or issue reservation',async()=>{
 const f=fixture({eventCount:12});
 await assert.rejects(issue(baseline(f)),/EXACT_SIGNED_THIRTEENTH_EVENT_REQUIRED/);
 assert.equal(f.log.at(-1),'ROLLBACK');
 assert.deepEqual(f.issuerLog,[]);assert.deepEqual(f.emails,[]);
});
test('more than 13 events is rejected before Owner OTP or issuer write',async()=>{
 const f=fixture({eventCount:14});
 await assert.rejects(issue(baseline(f)),/EXACT_SIGNED_THIRTEENTH_EVENT_REQUIRED/);
 assert.equal(f.log.at(-1),'ROLLBACK');
 assert.deepEqual(f.issuerLog,[]);assert.deepEqual(f.emails,[]);
});
test('13 untrusted events without signed evidence cannot reach issuer or email',async()=>{
 const f=fixture({eventCount:13});
 await assert.rejects(issue(baseline(f)),/B00106_/);
 assert.equal(f.log.at(-1),'ROLLBACK');
 assert.deepEqual(f.issuerLog,[]);assert.deepEqual(f.emails,[]);
});

test('Issue #413: recorded V2 bridge remains OFF in real DEV runtime',async()=>{
 const f=fixture({eventCount:13});
 const old=process.env.NODE_ENV,oldApp=process.env.APP_ENV;
 process.env.NODE_ENV='development';process.env.APP_ENV='development';
 try{
  await assert.rejects(issue({...baseline(f),recordedV2Otp:true}),
   /RECORDED_V2_RUNTIME_BINDING_NOT_REVIEWED/);
  assert.deepEqual(f.log,[]);assert.deepEqual(f.issuerLog,[]);
  assert.deepEqual(f.emails,[]);
 }finally{
  if(old===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=old;
  if(oldApp===undefined)delete process.env.APP_ENV;else process.env.APP_ENV=oldApp;
 }

});

import {readFileSync} from 'node:fs';
test('source bridge reserves only the new exact-action V2 issue ledger',()=>{
 const bridge=readFileSync(new URL('./b00106-v2-owner-otp-source-bridge.mjs',import.meta.url),'utf8');
 const command=readFileSync(new URL('./b00106-v2-owner-command-otp.mjs',import.meta.url),'utf8');
 assert.match(bridge,/reserveB00106V2ActionIssueOnce/);
 assert.doesNotMatch(bridge,/reserveB00106V2OwnerOtpIssueOnce|reserveB00106V2OwnerNonceOnce/);
 for(const field of ['jobId','action','custodianReceiptSha256','ownerSessionSha256',
  'ticketSha256','issueNonceSha256','issuedAt','expiresAt'])
  assert.ok(bridge.includes(field+':'),field);
 assert.ok(command.includes('custodianReceiptSha256:custody.custodianReceiptSha256'));
 assert.ok(command.includes('issuedAt:new Date(at).toISOString()'));
});
