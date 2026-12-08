import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106SingleReviewNoncePort as port,
 B00106_SINGLE_REVIEW_NONCE_INSERT_SQL as insertSql,
 B00106_SINGLE_REVIEW_NONCE_ROLE_SQL as roleSql,
 B00106_SINGLE_REVIEW_NONCE_BEGIN_SQL as beginSql,
 B00106_SINGLE_REVIEW_NONCE_SET_ROLE_SQL as setRoleSql,
 B00106_SINGLE_REVIEW_NONCE_COMMIT_SQL as commitSql,
 B00106_SINGLE_REVIEW_NONCE_ROLLBACK_SQL as rollbackSql}
 from './b00106-single-openclaw-review-nonce.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';

process.env.NODE_ENV='test';
const role='ai_task_b00106_openclaw_review_writer_dev';
const login='ai_task_b00106_openclaw_review_login_dev';
const env={NODE_ENV:'development',APP_ENV:'development',
 B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'true'};
const input={jobId:B006_RECLAIM_BRIDGE,nonceSha256:'a'.repeat(64),
 sourceSha256:'b'.repeat(64),reviewRunId:'4b311293-aef8-432e-827a-a74813b2f18b',
 issuedAtMs:1_800_000_000_000,expiresAtMs:1_800_000_090_000};
const goodRole={actor:role,login,can_login:false,login_can_login:true,
 login_superuser:false,login_bypassrls:false,superuser:false,
 bypassrls:false,tls_active:true,tls_version:'TLSv1.3',
 rls:true,force_rls:true,can_insert:true,broad_insert:false,
 insert_job_id:true,insert_nonce_sha256:true,
 insert_source_sha256:true,insert_review_run_id:true,
 insert_issued_at:true,insert_expires_at:true,insert_consumed_at:false,
 can_select:false,can_update:false,can_delete:false,
 can_truncate:false,can_create:false,insert_policy_count:1,
 other_policy_count:0};
const client=(opts={})=>{
 let closed=false,calls=0;
 const c={
  __b00106SingleReviewSyntheticTls:true,
  connectionParameters:{
   host:'db.xssrfshdrtdfupgqwfdw.supabase.co',port:5432,
   user:login,database:'postgres'},
  async query(sql,values){
   calls++;
   if([beginSql,setRoleSql,commitSql,rollbackSql].includes(sql))return {command:sql};
   if(sql===roleSql)return {rowCount:1,rows:[{...goodRole,...opts.role}]};
   assert.equal(sql,insertSql);
   assert.deepEqual(values,[
    input.jobId,input.nonceSha256,input.sourceSha256,input.reviewRunId,
    input.issuedAtMs,input.expiresAtMs
   ]);
   return {command:'INSERT',rowCount:opts.inserted===false?0:1};
  },
  async end(){closed=true},
  get closed(){return closed},
  get calls(){return calls}
 };
 if(opts.user)c.connectionParameters.user=opts.user;
 if(opts.host)c.connectionParameters.host=opts.host;
 if(opts.synthetic===false)delete c.__b00106SingleReviewSyntheticTls;
 return c;
};
test('single DEV writer uses fixed table, returns true once and closes connection',async()=>{
 const c=client();
 assert.equal(await port({withWriter:async()=>c,env})(input),true);
 assert.equal(c.calls,5);
 assert.equal(c.closed,true);
 assert.match(insertSql,/b00106_openclaw_review_consumptions/);
 assert.doesNotMatch(insertSql,/v2_owner_nonce_intents|job_events|owner_approval_evidence/);
 assert.doesNotMatch(insertSql,/RETURNING|SET ROLE|UPDATE |DELETE /);
 assert.match(setRoleSql,/^SET LOCAL ROLE /);
});
test('durable conflict returns false, never treated as consumed',async()=>{
 const c=client({inserted:false});
 assert.equal(await port({withWriter:async()=>c,env})(input),false);
 assert.equal(c.closed,true);
});
test('no enabled stage or PROD, do not even open writer',async()=>{
 for(const bad of [{...env,B00106_SINGLE_OPENCLAW_REVIEW_ENABLED:'false'},
  {...env,NODE_ENV:'production'},{...env,APP_ENV:'production'}]){
  let opened=0;
  await assert.rejects(port({env:bad,withWriter:async()=>{
   opened++;return client();
  }})(input),/DEV_NONCE_WRITER_DISABLED/);
  assert.equal(opened,0);
 }
});
test('client must pin exact CST-DEV host, role and TLS instead of forged readback',async()=>{
 for(const changes of [{host:'db.other.supabase.co'},
  {user:'postgres'},{synthetic:false},
  {role:{login:'postgres'}},{role:{login_can_login:false}},
  {role:{login_superuser:true}},{role:{login_bypassrls:true}},
  {role:{superuser:true}},
  {role:{bypassrls:true}},{role:{can_login:true}},
  {role:{rls:false}},{role:{force_rls:false}},
  {role:{can_insert:false}},{role:{broad_insert:true}},
  {role:{insert_nonce_sha256:false}},
  {role:{insert_consumed_at:true}},
  {role:{can_select:true}},{role:{can_update:true}},
  {role:{other_policy_count:1}}]){
  const c=client(changes);
  await assert.rejects(port({withWriter:async()=>c,env})(input),
   /B00106_SINGLE_REVIEW_NONCE_/);
  assert.equal(c.closed,true);
 }
});
test('source, job, nonce, run, timestamp and extra fields must be exact',async()=>{
 for(const modified of [
  {jobId:'11111111-1111-4111-8111-111111111111'},
  {nonceSha256:'z'.repeat(64)},{sourceSha256:'invalid'},
  {reviewRunId:'not-uuid'},{issuedAtMs:0},{expiresAtMs:1},
  {expiresAtMs:input.expiresAtMs+30000},{extra:'unsafe'}
 ]){
  let opened=0;
  await assert.rejects(port({env,withWriter:async()=>{
   opened++;return client();
  }})({...input,...modified}),/EXACT_REVIEW_NONCE_REQUIRED/);
  assert.equal(opened,0);
 }
});
test('fake result and thrown DB error fail closed, with client cleanup',async()=>{
 for(const out of [undefined,{command:'UPDATE',rowCount:1},
  {command:'INSERT',rowCount:2},{command:'INSERT',rowCount:'1'}]){
  const c=client();
  c.query=async sql=>sql===roleSql?
   {rowCount:1,rows:[goodRole]}:out;
  await assert.rejects(port({withWriter:async()=>c,env})(input),
   /UNTRUSTED_ATOMIC_RESULT/);
  assert.equal(c.closed,true);
 }
 const c=client();
 c.query=async()=>{throw Error('DISCONNECTED')};
 await assert.rejects(port({withWriter:async()=>c,env})(input),
  /ATOMIC_SUPABASE_WRITE_UNAVAILABLE/);
 assert.equal(c.closed,true);
});
