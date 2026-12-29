// B001-06 DBA REVIEW staging only: exercise NOLOGIN writers on disposable PG17.
// The approved marker is only accepted on a disposable session. NEVER hosted.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const image='postgres:17-alpine';
const name='b00106-staged-writers-pg17-'+process.pid;
const folder='docs/ops/b00106/';
const script=folder+'stage-writer-roles-no-login-dev-review.sql';
const fixture=folder+'writer-roles-no-login-fixture-pg17.sql';
const run=(...args)=>execFileSync('docker',args,{
 encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
const args=['exec',name,'psql','-X','-w','-qAt','-h','127.0.0.1',
 '-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'];
const sql=q=>run(...args,'-c',q);
const executed=sql=>(spawnSync('docker',[...args,'-c',sql],{
 encoding:'utf8',timeout:15000}));
const applied=marker=>(spawnSync('docker',['exec','-i',name,'psql','-X','-w',
 '-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','postgres','-d','postgres'],{
 input:(marker?'SET cst.b00106_writer_stage_dba_reviewed=\'CST-DEV-B00106-REVIEWED\';\n':'')+
  '\\i /tmp/stage.sql\n',
 encoding:'utf8',timeout:30000
}));
const scoped=(role,q)=>sql('SET ROLE '+role+'; '+q);
const denied=(role,q)=>{
 const r=executed('SET ROLE '+role+'; '+q);
 assert.notEqual(r.status,0,'An unauthorized writer operation was accepted');
};
let started=false,checks=0;
async function check(label,fn){await fn();checks++;console.log('PASS '+label)}
try{
 run('image','inspect',image,'--format','{{.Id}}');
 run('run','-d','--rm','--name',name,'--network','none',
   '-e','POSTGRES_HOST_AUTH_METHOD=trust',image);
 started=true;
 let ready=false;
 for(let i=0;i<75;i++){
  try{if(sql('SELECT 1')==='1'){ready=true;break}}catch{}
  await delay(200);
 }
 assert.equal(ready,true,'PostgreSQL17 disposable failed to start');
 run('cp',fixture,name+':/tmp/setup.sql');
 run('cp',script,name+':/tmp/stage.sql');
 run(...args,'-f','/tmp/setup.sql');
 const count=()=>sql("SELECT count(*) FROM pg_catalog.pg_roles WHERE rolname IN ("+
 "'ai_task_b00106_failure_writer_dev','ai_task_b00106_ack_writer_dev')");
 await check('stage refuses missing DBA review marker without creating a role',()=>{
  const r=applied(false);
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/B00106_WRITER_STAGING_REVIEW_MISSING/);
  assert.equal(count(),'0');
 });
 await check('stage refuses incorrect pre-claim event count before any DDL',()=>{
  sql("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
   " VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c',"+
   "'synthetic-11','OTHER','OPENCLAW')");
  const r=applied(true);
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/B00106_WRITER_EVENT_HISTORY_MISMATCH/);
  assert.equal(count(),'0');
  sql("DELETE FROM ai_task_bridge.job_events WHERE event_id='synthetic-11'");
 });
 await check('B5 must remain PASS or staging aborts',()=>{
  sql("UPDATE public.autonomous_batch_jobs SET status='PENDING' WHERE job_key='B001-05'");
  const r=applied(true);
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/B00106_WRITER_LIVE_STATE_MISMATCH/);
  assert.equal(count(),'0');
  sql("UPDATE public.autonomous_batch_jobs SET status='PASS' WHERE job_key='B001-05'");
 });
 await check('approved fixture stages only two NOLOGIN zero-connection roles and thirteen scoped policies',()=>{
  const r=applied(true);
  if(r.status!==0)throw Error('STAGE_FAILED: '+r.stderr.slice(-1800));
  assert.equal(count(),'2');
  assert.equal(sql("SELECT count(*) FROM pg_catalog.pg_roles WHERE rolname IN ("+
   "'ai_task_b00106_failure_writer_dev','ai_task_b00106_ack_writer_dev')"+
   " AND NOT rolcanlogin AND rolconnlimit=0 AND NOT rolinherit AND NOT rolbypassrls"),'2');
  assert.equal(sql("SELECT count(*) FROM pg_catalog.pg_policies WHERE policyname LIKE 'b00106_%'"+
   " AND ('ai_task_b00106_failure_writer_dev'=ANY(roles) OR"+
   " 'ai_task_b00106_ack_writer_dev'=ANY(roles))"),'13');
 });
 const failure='ai_task_b00106_failure_writer_dev';
 const ack='ai_task_b00106_ack_writer_dev';
 await check('existing aicore runtime retains full authorized batch read/update scope',()=>{
  assert.equal(scoped('aicore_dev_runtime','SELECT count(*) FROM public.autonomous_batch_jobs'),'3');
  assert.equal(scoped('aicore_dev_runtime',"UPDATE public.autonomous_batch_jobs SET status='PASS' WHERE job_key='B001-05' RETURNING job_key"),'B001-05');
 });
 await check('both writers see only B001-06 and cannot read B5/B7',()=>{
  for(const role of [failure,ack]){
   assert.equal(scoped(role,'SELECT count(*) FROM public.autonomous_batch_jobs'),'1');
   assert.equal(scoped(role,'SELECT count(*) FROM ai_task_bridge.jobs'),'1');
   assert.equal(scoped(role,'SELECT count(*) FROM ai_task_bridge.job_events'),'10');
   assert.equal(scoped(role,"SELECT count(*) FROM public.autonomous_batch_jobs WHERE job_key='B001-05'"),'0');
   assert.equal(scoped(role,"SELECT count(*) FROM public.autonomous_batch_jobs WHERE job_key='B001-07'"),'0');
  }
 });
 await check('failure writer can lock exactly its batch and bridge with column-only UPDATE',()=>{
  const proof=scoped(failure,"BEGIN; SELECT j.job_key,b.id::text FROM public.autonomous_batch_jobs j"+
    " JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id"+
    " WHERE j.job_key='B001-06' FOR UPDATE OF j,b; ROLLBACK;");
  assert.ok(proof.includes('B001-06|978fd789-c82f-487a-8a6c-ba5039f0bf5c'));
 });
 await check('ACK writer has no batch UPDATE; failure writer only transitions B001-06 PENDING→FAILED',()=>{
  denied(ack,"UPDATE public.autonomous_batch_jobs SET status='FAILED' WHERE job_key='B001-06'");
  assert.equal(scoped(failure,"UPDATE public.autonomous_batch_jobs SET status='FAILED' WHERE job_key='B001-05' RETURNING job_key"),'');
  assert.equal(scoped(failure,"UPDATE public.autonomous_batch_jobs SET status='FAILED',"+
    "checkpoint='synthetic-failure',evidence='[]'::jsonb,updated_at=clock_timestamp()"+
    " WHERE job_key='B001-06' RETURNING job_key"),'B001-06');
  assert.equal(scoped(failure,"UPDATE ai_task_bridge.jobs SET status='FAILED',"+
    "result_summary='synthetic-failure',updated_at=clock_timestamp()"+
    " WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'"+
    " RETURNING id"),'978fd789-c82f-487a-8a6c-ba5039f0bf5c');
  assert.equal(sql("SELECT status FROM public.autonomous_batch_jobs WHERE job_key='B001-05'"),'PASS');
  assert.equal(sql("SELECT status FROM public.autonomous_batch_jobs WHERE job_key='B001-07'"),'PENDING');
 });
 await check('column-only UPDATE denies identity, lease, callback and foreign job mutations',()=>{
  assert.equal(scoped(failure,"SELECT has_table_privilege(current_user,'ai_task_bridge.jobs','UPDATE')"),'f');
  assert.equal(scoped(ack,"SELECT has_table_privilege(current_user,'ai_task_bridge.jobs','UPDATE')"),'f');
  assert.equal(scoped(failure,"SELECT has_column_privilege(current_user,'ai_task_bridge.jobs','status','UPDATE')"),'t');
  assert.equal(scoped(ack,"SELECT has_column_privilege(current_user,'ai_task_bridge.jobs','callback_received_at','UPDATE')"),'t');
  denied(failure,"UPDATE ai_task_bridge.jobs SET owner='impostor' WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'");
  denied(failure,"UPDATE ai_task_bridge.jobs SET lease_token='00000000-0000-4000-8000-000000000099' WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'");
  denied(failure,"UPDATE public.autonomous_batch_jobs SET job_key='B001-99' WHERE job_key='B001-06'");
  denied(ack,"UPDATE ai_task_bridge.jobs SET result_summary='forged' WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'");
  denied(ack,"UPDATE ai_task_bridge.jobs SET owner='impostor' WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'");
  denied(ack,"UPDATE ai_task_bridge.jobs SET callback_id='forged' WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'");
 });
 await check('nonce/WORKER_FAILED and CALLBACK_ACK INSERT kinds cannot cross role',()=>{
  assert.equal(scoped(failure,"INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
    " VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','synthetic-nonce',"+
    "'B00106_POSTNATIVE_NONCE_USED','cst-dev-postnative-writer') RETURNING event_id"),'synthetic-nonce');
  assert.equal(scoped(failure,"INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
    " VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','synthetic-failure',"+
    "'WORKER_FAILED','gpt02-dev') RETURNING event_id"),'synthetic-failure');
  denied(failure,"INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
   " VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','forged-ack','CALLBACK_ACK','worker')");
  denied(ack,"INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
   " VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','forged-fail','WORKER_FAILED','gpt02-dev')");
  assert.equal(scoped(ack,"INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
   " VALUES('978fd789-c82f-487a-8a6c-ba5039f0bf5c','synthetic-ack',"+
   "'CALLBACK_ACK','cst-dev-independent-receiver') RETURNING event_id"),'synthetic-ack');
  denied(ack,"INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
   " VALUES('00000000-0000-4000-8000-000000000007','foreign','CALLBACK_ACK','cst-dev-independent-receiver')");
 });
 await check('only bridge row lock is possible with scoped ACK writer',()=>{
  sql("UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',"+
    "callback_id='b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c'"+
    " WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'");
  denied(ack,"SELECT b.id FROM public.autonomous_batch_jobs j JOIN ai_task_bridge.jobs b"+
    " ON b.id=j.bridge_job_id FOR UPDATE OF j,b");
  assert.equal(scoped(ack,"BEGIN;SELECT b.id FROM public.autonomous_batch_jobs j"+
    " JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id FOR UPDATE OF b; ROLLBACK;").includes(
      '978fd789-c82f-487a-8a6c-ba5039f0bf5c'),true);
  assert.equal(scoped(ack,"UPDATE ai_task_bridge.jobs SET status='COMPLETED',"+
    "callback_received_at=clock_timestamp(),result_verified_at=clock_timestamp(),"+
    "updated_at=clock_timestamp() WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'"+
    " AND status='WAITING_FOR_ACK' RETURNING id"),
    '978fd789-c82f-487a-8a6c-ba5039f0bf5c');
  assert.equal(sql("SELECT status FROM public.autonomous_batch_jobs WHERE job_key='B001-05'"),'PASS');
 });
 await check('duplicate stage cannot alter or overwrite the staged role and policies',()=>{
  const before=sql("SELECT count(*) FROM pg_catalog.pg_policies WHERE policyname LIKE 'b00106_%'");
  const r=applied(true);
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/B00106_WRITER_STAGING_ROLE_ALREADY_EXISTS/);
  assert.equal(sql("SELECT count(*) FROM pg_catalog.pg_policies WHERE policyname LIKE 'b00106_%'"),before);
 });
 console.log(JSON.stringify({kind:'B00106_STAGED_NOLOGIN_WRITERS_PG17_PASS',
  checks,loginEnabled:false,hostedDbTouched:false,rolePasswordsCreated:false,
  realClaimIssued:false,workerInvoked:false,ackIssued:false,prodTouched:false}));
}finally{
 if(started){try{run('rm','-f',name)}catch{}}
}
