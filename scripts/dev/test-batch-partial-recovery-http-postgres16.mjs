// Real HTTP + PostgreSQL recovery regression. ALL data and credentials are disposable.
// This test never reads hosted credentials or uses the live CST-DEV batch.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import {parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const name='batch-recovery-fixture-'+process.pid;
const httpPort=randomInt(40000,49999);
let pgPort;
const batchId=randomUUID(), otherBatchId=randomUUID();
const worker='synthetic-dell-recovery';
const producer='synthetic-only-producer-credential-20261203';
const receiver='synthetic-only-receiver-credential-20261203';
const recovery='synthetic-only-recovery-credential-20261203';
const root='http://127.0.0.1:'+httpPort+'/api';
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
const sql=query=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',query).trim();
const rows=query=>JSON.parse(sql("SELECT coalesce(json_agg(t),'[]'::json) FROM ("+query+") t"));
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const endpoint=(key,suffix)=>'/bridge/dev/batches/'+batchId+'/jobs/'+key+'/'+suffix;
let app, appLog='', checks=0;
async function call(method,path,body,headers={'x-ai-task-recovery-token':recovery}) {
 const response=await fetch(root+path,{method,headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const text=await response.text();let data;
 try{data=JSON.parse(text);}catch{throw Error('Non-JSON HTTP '+response.status+' '+text.slice(0,200));}
 return {status:response.status,data};
}
async function check(label,fn){await fn();checks++;console.log('PASS '+label);}
const bridges=new Map(), callbacks=new Map(), oldLeases=new Map();
try {
 // Reuse a locally available official image; never pull from the network during this fixture.
 run('image','inspect','postgres:16-alpine','--format','{{.Id}}');
 run('run','-d','--rm','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 pgPort=parseDockerLoopbackPublishedPort(run('port',name,'5432/tcp'));
 let ready=false;
 for(let i=0;i<80;i++){
  try{sql('CREATE TABLE IF NOT EXISTS ai_tasks(id INTEGER PRIMARY KEY)');ready=true;break;}
  catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await delay(150);}
 }
 assert.ok(ready,'Disposable PostgreSQL failed to start');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql','20261130_dev_batch_dispatch_outbox.sql']){
  run('cp','artifacts/api-server/migrations/'+file,name+':/tmp/'+file);
  let applied=false;
  for(let i=0;i<40;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/'+file);applied=true;break;}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await delay(150);}}
  assert.ok(applied,'Disposable migration startup race');
 }
 sql(`CREATE SCHEMA ai_task_bridge;
 CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY,source text NOT NULL,external_id text NOT NULL,idempotency_key text NOT NULL,title text NOT NULL,status text NOT NULL DEFAULT 'QUEUED',owner text,lease_token uuid,lease_until timestamptz,callback_id text,result_summary text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),callback_received_at timestamptz,result_verified_at timestamptz,source_session_id text,UNIQUE(source,idempotency_key));
 CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE NOT NULL,kind text NOT NULL,sender text NOT NULL,payload jsonb,received_at timestamptz DEFAULT now());`);
 sql(`INSERT INTO autonomous_batches(id,company_id,label) VALUES('${batchId}','default','Disposable recovery fixture'),('${otherBatchId}','other-tenant','Other disposable tenant')`);
 for(let i=1;i<=12;i++){
  const key='B001-'+String(i).padStart(2,'0'),id=randomUUID(),cb='synthetic-callback-'+key;
  bridges.set(key,id);callbacks.set(key,cb);
  const status=i===1?'PASS':i===2?'PENDING':i===3?'FAILED':i===7?'BLOCKED':'PARTIAL';
  const source=i===11?'AI_CORE':'OPENCLAW';
  const external='batch:'+batchId+':job:'+(i===6?'B999-99':key);
  sql(`INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence) VALUES('${batchId}','${key}','Synthetic ${key}','${status}','checkpoint-two','["historical fixture evidence"]');
   INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title) VALUES('${id}','${source}',${quote(external)},'${id}','Synthetic bridge');`);
  if(i!==5)sql(`UPDATE autonomous_batch_jobs SET bridge_job_id='${id}',bridge_callback_id=${quote(cb)} WHERE batch_id='${batchId}' AND job_key='${key}'`);
  if(i===8||i===12){
   const token=randomUUID();oldLeases.set(key,token);
   sql(`UPDATE ai_task_bridge.jobs SET status='RUNNING',owner='old-fixture-worker',lease_token='${token}',lease_until=now()+interval '${i===8?'10 minutes':'-1 minute'}' WHERE id='${id}'`);
  }
  if(i===9)sql(`UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id=${quote(cb)} WHERE id='${id}'`);
  if(i===10)sql(`UPDATE ai_task_bridge.jobs SET status='COMPLETED',callback_id=${quote(cb)},result_verified_at=now(),callback_received_at=now() WHERE id='${id}'`);
 }
 // A second exact external identity must never be claimed when it is not the linked bridge.
 const duplicateBridge=randomUUID();
 sql(`INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title) VALUES('${duplicateBridge}','OPENCLAW','batch:${batchId}:job:B001-04','${duplicateBridge}','Unlinked duplicate fixture')`);
 const baseline=rows(`SELECT job_key,status,checkpoint,evidence,bridge_job_id,bridge_callback_id FROM autonomous_batch_jobs WHERE batch_id='${batchId}' ORDER BY job_key`);
 app=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env:{
  PATH:process.env.PATH,NODE_ENV:'development',APP_ENV:'development',
  SESSION_SECRET:'synthetic-session-secret-only-no-hosted-authority',
  DB_SSL:'false',DB_POOL_MAX:'4',DISABLE_BACKGROUND_SCHEDULERS:'true',
  SUPABASE_DATABASE_URL_DEV:'postgres://postgres@127.0.0.1:'+pgPort+'/postgres',
  AI_TASK_BRIDGE_TOKEN:producer,AI_TASK_BRIDGE_ACK_TOKEN:receiver,
  AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_TOKEN:recovery,
  AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:batchId,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:worker,
  HOST:'127.0.0.1',PORT:String(httpPort)
 },stdio:['ignore','pipe','pipe']});
 app.stdout.on('data',b=>{appLog=(appLog+b).slice(-3000);});app.stderr.on('data',b=>{appLog=(appLog+b).slice(-3000);});
 const preflightPath='/bridge/dev/recovery/batches/'+batchId+'/preflight';
 let online=false;
 for(let i=0;i<100;i++){if(app.exitCode!==null)throw Error('Disposable API exited '+appLog);try{const r=await call('GET',preflightPath,undefined,{});if(r.status===401){online=true;break;}}catch{}await delay(150);}
 assert.ok(online,'Disposable API did not become ready '+appLog);
 await check('dedicated credential and exact batch scope',async()=>{
  assert.equal((await call('GET',preflightPath,undefined,{'x-ai-task-recovery-token':producer})).status,401);
  assert.equal((await call('GET','/bridge/dev/recovery/batches/'+otherBatchId+'/preflight')).status,404);
  assert.equal((await call('POST','/bridge/jobs',{source:'OPENCLAW',externalId:'fixture',idempotencyKey:'fixture',title:'denied'})).status,401);
 });
 await check('preflight excludes non-PARTIAL, unlinked, mismatched, active and final jobs',async()=>{
  const p=await call('GET',preflightPath);assert.equal(p.status,200);assert.equal(p.data.workerId,worker);
  assert.deepEqual(p.data.jobs.filter(j=>j.recoveryEligible).map(j=>j.jobKey),['B001-04','B001-12']);
  for(const key of ['B001-01','B001-02','B001-03','B001-05','B001-06','B001-07','B001-08','B001-09','B001-10','B001-11'])assert.equal((await call('POST',endpoint(key,'recovery-claim'),{leaseSeconds:600})).status,409,key);
 });
 let task;
 await check('concurrent claims have one winner and only the exact linked bridge changes',async()=>{
  const responses=await Promise.all([call('POST',endpoint('B001-04','recovery-claim'),{leaseSeconds:600}),call('POST',endpoint('B001-04','recovery-claim'),{leaseSeconds:600})]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  task=responses.find(r=>r.status===200).data.task;
  assert.equal(task.id,bridges.get('B001-04'));assert.equal(task.expected_callback_id,callbacks.get('B001-04'));
  assert.equal(task.checkpoint,'checkpoint-two');assert.deepEqual(task.evidence,['historical fixture evidence']);
  assert.equal(sql(`SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='${task.id}' AND kind='JOB_CLAIMED'`),'1');
  assert.equal(sql(`SELECT status FROM ai_task_bridge.jobs WHERE id='${duplicateBridge}'`),'QUEUED');
  assert.equal((await call('GET',preflightPath)).data.jobs.find(j=>j.jobKey==='B001-04').recoveryEligible,false);
 });
 const body={eventId:'synthetic-result:'+task.id,leaseToken:task.lease_token,callbackId:task.expected_callback_id,resultSummary:'Synthetic functional report; no live execution is claimed'};
 await check('wrong callback or foreign lease cannot create result events',async()=>{
  assert.equal((await call('POST',endpoint('B001-04','recovery-result'),{...body,callbackId:'wrong-callback'})).status,409);
  assert.equal((await call('POST',endpoint('B001-04','recovery-result'),{...body,leaseToken:randomUUID()})).status,409);
  assert.equal(sql(`SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='RESULT_RECORDED'`),'0');
 });
 let newer;
 await check('reclaimed expired lease fences the old worker token',async()=>{
  const claimed=await call('POST',endpoint('B001-12','recovery-claim'),{leaseSeconds:600});assert.equal(claimed.status,200);newer=claimed.data.task;
  const old={eventId:'old-fixture-result',leaseToken:oldLeases.get('B001-12'),callbackId:callbacks.get('B001-12'),resultSummary:'Synthetic stale result'};
  assert.equal((await call('POST',endpoint('B001-12','recovery-result'),old)).status,409);
  assert.equal(sql(`SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='${newer.id}' AND kind='RESULT_RECORDED'`),'0');
 });
 let receipt;
 await check('actual result is correlated and waits for an independent receiver',async()=>{
  const result=await call('POST',endpoint('B001-04','recovery-result'),body);assert.equal(result.status,202);receipt=result.data.receiptId;
  assert.equal(result.data.status,'WAITING_FOR_ACK');assert.equal(result.data.callbackId,task.expected_callback_id);
  const state=rows(`SELECT status,callback_id FROM ai_task_bridge.jobs WHERE id='${task.id}'`)[0];
  assert.equal(state.status,'WAITING_FOR_ACK');assert.equal(state.callback_id,task.expected_callback_id);
  const payload=rows(`SELECT payload FROM ai_task_bridge.job_events WHERE id='${receipt}'`)[0].payload;
  assert.match(payload.resultHash,/^[0-9a-f]{64}$/);assert.ok(!JSON.stringify(payload).includes(task.lease_token));
  assert.equal((await call('POST','/bridge/jobs/'+task.id+'/ack',{eventId:'denied-ack',callbackId:task.expected_callback_id,receiver:worker,accepted:true})).status,401);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'"),'0');
 });
 await check('exact retry after lost response is idempotent even after lease expiry',async()=>{
  sql(`UPDATE ai_task_bridge.jobs SET lease_until=now()-interval '1 minute' WHERE id='${task.id}'`);
  const replay=await call('POST',endpoint('B001-04','recovery-result'),body);assert.equal(replay.status,200);assert.equal(replay.data.duplicate,true);assert.equal(replay.data.receiptId,receipt);
  assert.equal(sql(`SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='${task.id}' AND kind='RESULT_RECORDED'`),'1');
 });
 await check('changed payload, token, owner, or cross-job event collision is rejected',async()=>{
  assert.equal((await call('POST',endpoint('B001-04','recovery-result'),{...body,resultSummary:'changed'})).status,409);
  assert.equal((await call('POST',endpoint('B001-04','recovery-result'),{...body,leaseToken:randomUUID()})).status,409);
  sql(`UPDATE ai_task_bridge.jobs SET owner='foreign-worker' WHERE id='${task.id}'`);
  assert.equal((await call('POST',endpoint('B001-04','recovery-result'),body)).status,409);
  sql(`UPDATE ai_task_bridge.jobs SET owner='${worker}' WHERE id='${task.id}'`);
  assert.equal((await call('POST',endpoint('B001-12','recovery-result'),{...body,leaseToken:newer.lease_token,callbackId:newer.expected_callback_id})).status,409);
 });
 await check('only separate receiver can ACK; producer cannot promote the batch',async()=>{
  const ackBody={eventId:'synthetic-ack:'+task.id,callbackId:task.expected_callback_id,receiver:'synthetic-independent-receiver',accepted:true};
  assert.equal((await call('POST','/bridge/jobs/'+task.id+'/ack',ackBody,{Authorization:'Bearer '+producer})).status,401);
  const ack=await call('POST','/bridge/jobs/'+task.id+'/ack',ackBody,{Authorization:'Bearer '+receiver});assert.equal(ack.status,200);assert.equal(ack.data.status,'COMPLETED');
  const replay=await call('POST',endpoint('B001-04','recovery-result'),body);assert.equal(replay.status,200);assert.equal(replay.data.receiptId,receipt);
  assert.equal(sql(`SELECT status FROM autonomous_batch_jobs WHERE batch_id='${batchId}' AND job_key='B001-04'`),'PARTIAL');
 });
 await check('all original checkpoints, evidence, links and batch statuses are unchanged',async()=>{
  assert.deepEqual(rows(`SELECT job_key,status,checkpoint,evidence,bridge_job_id,bridge_callback_id FROM autonomous_batch_jobs WHERE batch_id='${batchId}' ORDER BY job_key`),baseline);
 });
 console.log('BATCH_RECOVERY_HTTP_POSTGRES16_FIXTURE_PASS checks='+checks+' liveBatchTouched=false realOpenClawExecuted=false');
} finally {
 if(app){app.kill('SIGTERM');await delay(250);if(app.exitCode===null)app.kill('SIGKILL');}
 try{run('rm','-f',name);}catch{}
}
