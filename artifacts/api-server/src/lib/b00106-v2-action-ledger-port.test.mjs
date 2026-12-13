import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveB00106V2ActionIssueOnce as issue,
 consumeB00106V2ActionOtpOnce as consume,
 B00106_V2_ACTION_ISSUE_INSERT,B00106_V2_ACTION_CONSUME_INSERT}
 from './b00106-v2-action-ledger-port.mjs';
const jobId='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const action='APPROVE_EXACT_CST_DEV_B00106_V2_CUSTODIAN_RECEIPT';
const H=x=>x.repeat(64);
const issueRecord=()=>({jobId,action,custodianReceiptSha256:H('a'),
 ownerSessionSha256:H('b'),ticketSha256:H('c'),issueNonceSha256:H('d'),
 issuedAt:'2026-12-09T08:00:00.000Z',expiresAt:'2026-12-09T08:01:30.000Z'});
const consumeRecord=()=>({jobId,action,issueNonceSha256:H('d'),
 consentSha256:H('e'),otpAttemptSha256:H('f'),custodianReceiptSha256:H('a')});
function mock({auth={},priv={},duplicate=false,commitFails=false,insertFails=false}={}){
 const queries=[];
 const a={current_role:'ai_task_b00106_v2_owner_issuer_dev',
 login_role:'ai_task_b00106_v2_owner_issuer_dev',db:'postgres',
 isolation:'serializable',readonly:'off',tls:true,rolcanlogin:true,
 rolconnlimit:1,rolsuper:false,rolbypassrls:false,rolinherit:false,...auth};
 const g={rls:true,force_rls:true,can_insert:true,can_select:false,
 can_update:false,can_delete:false,can_trigger:false,can_truncate:false,
 can_create:false,...priv};
 const client={queries,async query(sql,params){
  queries.push({sql,params});
  if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rowCount:0,rows:[]};
  if(sql.startsWith('SELECT current_user'))return {rowCount:1,rows:[a]};
  if(sql.startsWith('SELECT c.relrowsecurity'))return {rowCount:1,rows:[g]};
  if(sql.startsWith('INSERT INTO')){
   if(duplicate){const e=Error('duplicate');e.code='23505';throw e;}
   if(insertFails)throw Error('secret-pg-error');
   return {rowCount:1,rows:[]};
  }
  if(sql==='COMMIT'){
   if(commitFails)throw Error('unknown-commit');
   return {rowCount:0,rows:[]};
  }
  throw Error('unexpected query');
 }};
 return client;
}
test('issue binds exact columns and returns non-authorizing insert receipt',async()=>{
 const c=mock(),r=await issue({client:c,record:issueRecord()});
 assert.equal(r.accepted,true);assert.equal(r.grantsOwnerApproval,false);
 assert.equal(r.grantsClaim,false);assert.equal(r.grantsAck,false);
 assert.equal(c.queries.find(x=>x.sql===B00106_V2_ACTION_ISSUE_INSERT).params.length,8);
 assert.equal(c.queries.at(-1).sql,'COMMIT');
});
test('consumption binds action, nonce and custodian to same exact row',async()=>{
 const c=mock(),r=await consume({client:c,record:consumeRecord()});
 assert.equal(r.accepted,true);assert.equal(r.otpValidated,false);
 const q=c.queries.find(x=>x.sql===B00106_V2_ACTION_CONSUME_INSERT);
 assert.deepEqual(q.params,[jobId,action,H('d'),H('e'),H('f'),H('a')]);
});
test('wrong action, bridge, hashes and issue TTL fail BEFORE SQL',async()=>{
 for(const [fn,record] of [
  [issue,{...issueRecord(),jobId:'11111111-1111-4111-8111-111111111111'}],
  [issue,{...issueRecord(),action:'DESIGN_ONLY'}],
  [issue,{...issueRecord(),issuedAt:'2026-12-09T08:00:00.000Z',expiresAt:'2026-12-09T08:05:01.000Z'}],
  [issue,{...issueRecord(),custodianReceiptSha256:'abc'}],
  [consume,{...consumeRecord(),action:'DESIGN_ONLY'}],
  [consume,{...consumeRecord(),otpAttemptSha256:'bad'}],
 ]){
  const c=mock();await assert.rejects(fn({client:c,record}),/B00106_V2_ACTION_LEDGER_/);
  assert.equal(c.queries.length,0);
 }
});
test('wrong principal, no TLS, wrong isolation, excess read/write privilege reject without insert',async()=>{
 for(const opts of [{auth:{login_role:'postgres'}},{auth:{tls:false}},
  {auth:{isolation:'read committed'}},{auth:{rolsuper:true}},
  {auth:{rolinherit:true}},{priv:{can_select:true}},
  {priv:{force_rls:false}},{priv:{can_create:true}}]){
  const c=mock(opts);
  await assert.rejects(issue({client:c,record:issueRecord()}),/B00106_V2_ACTION_LEDGER_/);
  assert.equal(c.queries.some(x=>x.sql.startsWith('INSERT INTO')),false);
  assert.equal(c.queries.at(-1).sql,'ROLLBACK');
 }
});
test('duplicate is refused, never treated as Owner approval',async()=>{
 const c=mock({duplicate:true}),r=await consume({client:c,record:consumeRecord()});
 assert.deepEqual({accepted:r.accepted,grantsClaim:r.grantsClaim},{accepted:false,grantsClaim:false});
 assert.equal(c.queries.at(-1).sql,'ROLLBACK');
});
test('unexpected database error cannot leak details; COMMIT ambiguity prevents retry',async()=>{
 for(const opts of [{insertFails:true},{commitFails:true}]){
  const c=mock(opts);
  await assert.rejects(issue({client:c,record:issueRecord()}),e=>{
   assert.match(e.message,/^B00106_V2_ACTION_LEDGER_/);
   assert.doesNotMatch(e.message,/secret-pg-error|unknown-commit/);
   return true;
  });
  assert.equal(c.queries.at(-1).sql,'ROLLBACK');
 }
});

test('Issue #413: 299-second Owner OTP issue is accepted, 301-second issue is rejected before SQL',async()=>{
 const a={...issueRecord(),expiresAt:'2026-12-09T08:04:59.000Z'};
 const accepted=mock(),result=await issue({client:accepted,record:a});
 assert.equal(result.accepted,true);
 assert.equal(result.grantsOwnerApproval,false);
 assert.equal(accepted.queries.at(-1).sql,'COMMIT');
 const rejected=mock();
 await assert.rejects(issue({client:rejected,record:{...a,
  expiresAt:'2026-12-09T08:05:01.000Z'}}),/BOUNDED_TICKET_TIME_REQUIRED/);
 assert.equal(rejected.queries.length,0);
});

import {reserveB00106RecoveryIssueOnce as recoveryIssue,
 consumeB00106RecoveryAttemptOnce as recoveryAttempt,
 B00106_RECOVERY_ISSUE_INSERT,B00106_RECOVERY_ATTEMPT_INSERT}
 from './b00106-v2-action-ledger-port.mjs';
const recoveryAction='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
const recoveryCommon={jobId,action:recoveryAction,historicalReceiptSha256:H('a'),
 snapshotSha256:H('b'),candidateSha:'9'.repeat(40),reviewEvidenceSha256:H('c'),
 ticketSha256:H('d'),issueNonceSha256:H('e')};
const recoveryIssueRecord={...recoveryCommon,ownerSessionSha256:H('f'),
 issuedAt:'2026-12-13T10:00:00.000Z',expiresAt:'2026-12-13T10:05:00.000Z'};
const recoveryAttemptRecord={...recoveryCommon,consentSha256:H('1'),otpAttemptSha256:H('2')};
async function recoveryTest(fn){
 const node=process.env.NODE_ENV,app=process.env.APP_ENV;
 process.env.NODE_ENV='test';process.env.APP_ENV='development';
 try{return await fn()}finally{
  if(node===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=node;
  if(app===undefined)delete process.env.APP_ENV;else process.env.APP_ENV=app;
 }
}
test('recovery ledger uses fixed distinct tables and full binding, never grants approval',()=>recoveryTest(async()=>{
 const c=mock(),r=await recoveryIssue({client:c,record:recoveryIssueRecord});
 assert.equal(r.kind,'B00106_RECOVERY_ISSUE_RECORDED');
 assert.equal(r.grantsOwnerApproval,false);
 assert.deepEqual(c.queries.find(q=>q.sql===B00106_RECOVERY_ISSUE_INSERT).params,
 [jobId,recoveryAction,H('a'),H('b'),'9'.repeat(40),H('c'),H('f'),H('d'),H('e'),
  recoveryIssueRecord.issuedAt,recoveryIssueRecord.expiresAt]);
 const a=mock(),result=await recoveryAttempt({client:a,record:recoveryAttemptRecord});
 assert.equal(result.kind,'B00106_RECOVERY_ATTEMPT_CONSUMED');
 assert.equal(result.otpValidated,false);assert.equal(result.grantsClaim,false);
 assert.deepEqual(a.queries.find(q=>q.sql===B00106_RECOVERY_ATTEMPT_INSERT).params,
 [jobId,recoveryAction,H('a'),H('b'),'9'.repeat(40),H('c'),H('d'),H('e'),H('1'),H('2')]);
}));
test('recovery binding or legacy action mismatch is rejected before SQL',()=>recoveryTest(async()=>{
 for(const change of [{action},{candidateSha:H('a')},{snapshotSha256:'invalid'},{expiresAt:'2026-12-13T10:05:01.000Z'}]){
  const c=mock();await assert.rejects(recoveryIssue({client:c,record:{...recoveryIssueRecord,...change}}),/B00106_V2_ACTION_LEDGER_/);
  assert.equal(c.queries.length,0);
 }
 const c=mock();await assert.rejects(issue({client:c,record:recoveryIssueRecord}),/EXACT_ACTION/);
 assert.equal(c.queries.length,0);
}));
test('recovery refuses writable/readable issuer, duplicate attempt and uncertain commit',()=>recoveryTest(async()=>{
 for(const opts of [{priv:{can_select:true}},{priv:{can_update:true}},{auth:{tls:false}}]){
  const c=mock(opts);await assert.rejects(recoveryIssue({client:c,record:recoveryIssueRecord}),/B00106_/);
  assert.equal(c.queries.some(q=>q.sql.startsWith('INSERT')),false);
 }
 const r=await recoveryAttempt({client:mock({duplicate:true}),record:recoveryAttemptRecord});
 assert.equal(r.accepted,false);assert.equal(r.grantsOwnerApproval,false);
 await assert.rejects(recoveryAttempt({client:mock({commitFails:true}),record:recoveryAttemptRecord}),/COMMIT_OUTCOME_UNCERTAIN_NO_RETRY/);
}));
test('recovery ledger is default off outside isolated test mode',async()=>{
 const prior=process.env.NODE_ENV;
 process.env.NODE_ENV='development';
 try{
  const c=mock();await assert.rejects(recoveryIssue({client:c,record:recoveryIssueRecord}),/RECOVERY_RUNTIME_NOT_ENABLED/);
  assert.equal(c.queries.length,0);
 }finally{if(prior===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=prior;}
});
