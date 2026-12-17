import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveB00106V2OwnerNonceOnce,reserveB00106V2OwnerOtpIssueOnce} from './b00106-v2-owner-nonce-ledger.mjs';

const jobId='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const record=()=>({jobId,nonceSha256:'a'.repeat(64),
 otpSubjectSha256:'b'.repeat(64),explicitConsentSha256:'c'.repeat(64),
 ticketJtiSha256:'d'.repeat(64)});
function clientMock({session={},privilege={},dup=false,failInsert=false,
 failCommit=false,shared=new Set()}={}){
 const log=[];
 const auth={current_role:'ai_task_b00106_v2_owner_issuer_dev',
  login_role:'ai_task_b00106_v2_owner_issuer_dev',database_name:'postgres',
  isolation_mode:'serializable',read_only:'off',tls_enabled:true,...session};
 const policy={rolcanlogin:true,rolconnlimit:1,rolsuper:false,rolbypassrls:false,
  relrowsecurity:true,relforcerowsecurity:true,can_nonce_insert:true,can_ticket_insert:true,
  can_select:false,can_update:false,can_delete:false,...privilege};
 return {log,async query(sql,params){
  log.push({sql,params});
  if(sql.startsWith('BEGIN'))return {rowCount:0,rows:[]};
  if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[auth]};
  if(sql.startsWith('SELECT r.rolcanlogin'))return {rowCount:1,rows:[policy]};
  if(sql.startsWith('INSERT INTO')) {
   if(failInsert)throw Error('simulated secret query error');
   if(dup||shared.has(jobId)){const e=Error('unique_violation');e.code='23505';throw e;}
   shared.add(jobId);
   return {rowCount:1};
  }
  if(sql==='COMMIT'){if(failCommit)throw Error('uncertain commit');return {rowCount:0};}
  if(sql==='ROLLBACK')return {rowCount:0};
  throw Error('unexpected test SQL');
 }};
}
test('exact single-job insertion reports nonauthorizing one-shot reservation',async()=>{
 const c=clientMock(),got=await reserveB00106V2OwnerNonceOnce({client:c,record:record()});
 assert.equal(got.accepted,true);assert.equal(got.rowCount,1);
 for(const k of ['grantsApproval','grantsClaim','grantsResult','grantsAck'])
  assert.equal(got[k],false);
 assert.equal(c.log.filter(x=>x.sql.startsWith('INSERT INTO')).length,1);
 assert.deepEqual(c.log.filter(x=>x.sql.startsWith('INSERT INTO'))[0].params,
  Object.values(record()));
 assert.equal(c.log.at(-1).sql,'COMMIT');
});
test('two clients racing for one job cannot both consume nonce',async()=>{
 const shared=new Set(), a=clientMock({shared}),b=clientMock({shared});
 const got=await Promise.all([
  reserveB00106V2OwnerNonceOnce({client:a,record:record()}),
  reserveB00106V2OwnerNonceOnce({client:b,record:record()})
 ]);
 assert.equal(got.filter(x=>x.accepted).length,1);
 assert.equal(got.filter(x=>!x.accepted).length,1);
 assert.equal(shared.size,1);
});
test('duplicate job nonce fails closed, ROLLBACK, no replay approval',async()=>{
 const c=clientMock({dup:true}),got=await reserveB00106V2OwnerNonceOnce({client:c,record:record()});
 assert.equal(got.accepted,false);assert.equal(got.reason,'ONE_SHOT_ALREADY_CONSUMED');
 assert.equal(c.log.at(-1).sql,'ROLLBACK');
});
for(const [label,mutation] of [
 ['wrong DB principal',{session:{current_role:'postgres'}}],
 ['SET ROLE surrogate',{session:{login_role:'postgres'}}],
 ['database mismatch',{session:{database_name:'template1'}}],
 ['not direct TLS',{session:{tls_enabled:false}}],
 ['readonly transaction',{session:{read_only:'on'}}],
 ['nonserializable isolation',{session:{isolation_mode:'read committed'}}],
 ['LOGIN disabled',{privilege:{rolcanlogin:false}}],
 ['connection limit drift',{privilege:{rolconnlimit:-1}}],
 ['superuser issuer',{privilege:{rolsuper:true}}],
 ['bypass RLS',{privilege:{rolbypassrls:true}}],
 ['RLS disabled',{privilege:{relrowsecurity:false}}],
 ['FORCE RLS disabled',{privilege:{relforcerowsecurity:false}}],
 ['missing INSERT grant',{privilege:{can_nonce_insert:false}}],
 ['unauthorized SELECT',{privilege:{can_select:true}}],
 ['unauthorized UPDATE',{privilege:{can_update:true}}],
 ['unauthorized DELETE',{privilege:{can_delete:true}}]
]){
 test('reject '+label+' before INSERT',async()=>{
  const c=clientMock(mutation);
  await assert.rejects(reserveB00106V2OwnerNonceOnce({client:c,record:record()}),
   /B00106_V2_NONCE_LEDGER_/);
  assert.equal(c.log.some(x=>x.sql.startsWith('INSERT INTO')),false);
  assert.equal(c.log.at(-1).sql,'ROLLBACK');
 });
}
test('reject wrong bridge, malformed hash and unrecognized columns before BEGIN',async()=>{
 for(const bad of [{...record(),jobId:'00000000-0000-4000-8000-000000000001'},
                   {...record(),nonceSha256:'ABC'},
                   {...record(),arbitrary:'other'}]){
  const c=clientMock();
  await assert.rejects(reserveB00106V2OwnerNonceOnce({client:c,record:bad}),
   /EXACT_DIGEST_RECORD_REQUIRED/);
  assert.equal(c.log.length,0);
 }
});
test('no database client, no operation',async()=>{
 await assert.rejects(reserveB00106V2OwnerNonceOnce({record:record()}),
  /DEDICATED_CLIENT_REQUIRED/);
});
test('database failure fails closed without leaking SQL error',async()=>{
 const c=clientMock({failInsert:true});
 await assert.rejects(reserveB00106V2OwnerNonceOnce({client:c,record:record()}),
  /DATABASE_OPERATION_UNAVAILABLE/);
 assert.equal(c.log.at(-1).sql,'ROLLBACK');
});
test('lost COMMIT acknowledgement never implies consent or permits retry',async()=>{
 const c=clientMock({failCommit:true});
 await assert.rejects(reserveB00106V2OwnerNonceOnce({client:c,record:record()}),
  /COMMIT_OUTCOME_UNCERTAIN_NO_RETRY/);
 assert.equal(c.log.at(-1).sql,'ROLLBACK');
});

const issueRecord=()=>({jobId,
 ownerIdSha256:'e'.repeat(64),ownerSessionSha256:'f'.repeat(64),
 reviewSha256:'1'.repeat(64),ticketIdSha256:'2'.repeat(64),
 nonceSha256:'3'.repeat(64),expiresAt:'2026-12-07T10:59:00.000Z'});
test('issue reservation commits once with matching DB column order',async()=>{
 const c=clientMock();
 const out=await reserveB00106V2OwnerOtpIssueOnce({client:c,record:issueRecord()});
 assert.equal(out.accepted,true);
 assert.equal(out.ownerConsentRecorded,false);
 assert.equal(out.grantsClaim,false);
 const inserts=c.log.filter(x=>x.sql.startsWith('INSERT INTO'));
 assert.equal(inserts.length,1);
 assert.match(inserts[0].sql,/b00106_owner_otp_issue_reservations/);
 assert.deepEqual(inserts[0].params,Object.values(issueRecord()));
 assert.equal(c.log.at(-1).sql,'COMMIT');
});
test('shared issuer reservation cannot send OTP twice for one job',async()=>{
 const shared=new Set();
 const results=await Promise.all([
 reserveB00106V2OwnerOtpIssueOnce({client:clientMock({shared}),record:issueRecord()}),
 reserveB00106V2OwnerOtpIssueOnce({client:clientMock({shared}),record:issueRecord()})
 ]);
 assert.equal(results.filter(x=>x.accepted).length,1);
 assert.equal(results.filter(x=>!x.accepted).length,1);
 assert.equal(shared.size,1);
});
for(const [label,config] of [
 ['wrong login identity',{session:{login_role:'postgres'}}],
 ['wrong current principal',{session:{current_role:'postgres'}}],
 ['wrong database',{session:{database_name:'template1'}}],
 ['no TLS',{session:{tls_enabled:false}}],
 ['wrong transaction mode',{session:{isolation_mode:'repeatable read'}}],
 ['write disabled',{session:{read_only:'on'}}],
 ['LOGIN disallowed',{privilege:{rolcanlogin:false}}],
 ['connection limit drift',{privilege:{rolconnlimit:0}}],
 ['superuser issuer',{privilege:{rolsuper:true}}],
 ['bypass RLS',{privilege:{rolbypassrls:true}}],
 ['RLS disabled',{privilege:{relrowsecurity:false}}],
 ['force RLS disabled',{privilege:{relforcerowsecurity:false}}],
 ['wrong table column privilege',{privilege:{can_ticket_insert:false}}],
 ['SELECT privilege broadened',{privilege:{can_select:true}}],
 ['UPDATE privilege broadened',{privilege:{can_update:true}}],
 ['DELETE privilege broadened',{privilege:{can_delete:true}}]
]){
 test('issue permit rejects '+label+' without INSERT',async()=>{
  const c=clientMock(config);
  await assert.rejects(reserveB00106V2OwnerOtpIssueOnce({client:c,record:issueRecord()}),
   /B00106_V2_NONCE_LEDGER_/);
  assert.equal(c.log.some(x=>x.sql.startsWith('INSERT INTO')),false);
  assert.equal(c.log.at(-1).sql,'ROLLBACK');
 });
}
test('issue ticket scope shape, hashes and timestamp are strict',async()=>{
 for(const wrong of [
  {...issueRecord(),jobId:'00000000-0000-4000-8000-000000000001'},
  {...issueRecord(),ticketIdSha256:'?'}, {...issueRecord(),expiresAt:'2030-01-01'},
  {...issueRecord(),extraField:'NO'}, {...issueRecord(),ownerIdSha256:''}
 ]){
  const c=clientMock();
  await assert.rejects(reserveB00106V2OwnerOtpIssueOnce({client:c,record:wrong}),
    /EXACT_ISSUE_RESERVATION_REQUIRED/);
  assert.equal(c.log.length,0);
 }
});
test('issue permit rejects duplicate PK and rolled back outcome',async()=>{
 const c=clientMock({dup:true});
 const got=await reserveB00106V2OwnerOtpIssueOnce({client:c,record:issueRecord()});
 assert.equal(got.accepted,false);
 assert.equal(got.reason,'OTP_ALREADY_ISSUED');
 assert.equal(c.log.at(-1).sql,'ROLLBACK');
});
test('issue permit does not expose database error message',async()=>{
 const c=clientMock({failInsert:true});
 await assert.rejects(reserveB00106V2OwnerOtpIssueOnce({client:c,record:issueRecord()}),
  /ISSUE_DB_OPERATION_UNAVAILABLE/);
 assert.equal(c.log.at(-1).sql,'ROLLBACK');
});
test('ambiguous issue COMMIT blocks retry and sends no email by itself',async()=>{
 const c=clientMock({failCommit:true});
 await assert.rejects(reserveB00106V2OwnerOtpIssueOnce({client:c,record:issueRecord()}),
  /COMMIT_OUTCOME_UNCERTAIN_NO_REISSUE/);
 assert.equal(c.log.at(-1).sql,'ROLLBACK');
});
