// Disposable HTTP + PostgreSQL only. All rows, native runs and credentials are synthetic.
// This fixture does not execute OpenClaw, connect to hosted DB, or grant live FAILED admission.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {randomInt,randomUUID} from 'node:crypto';
import {parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import jwt from '../../artifacts/api-server/node_modules/jsonwebtoken/index.js';
import {B005_BATCH,B005_JOB,b005FailureReason,readB005Proof,parseB005Recovered,buildB005Summary} from '../../artifacts/api-server/src/lib/b00105-failed-recovery.mjs';
import {failedFixture,recoveredFixture,nativeFileFixture,ADMISSION} from './b00105-evidence-fixture.mjs';
const name='b00105-failed-fixture-'+process.pid,httpPort=randomInt(40000,49999);
let pgPort;
const batchId=B005_BATCH,jobKey=B005_JOB,worker='gpt02-dev-recovery';
const secret='synthetic-b005-session-secret-never-hosted',producer='synthetic-b005-producer-credential-never-real',receiver='synthetic-b005-receiver-credential-never-real',recovery='synthetic-b005-recovery-credential-never-real';
const base='http://127.0.0.1:'+httpPort+'/api';
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
const sql=q=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',q).trim();
const quote=v=>"'"+String(v).replaceAll("'","''")+"'";
const rows=q=>JSON.parse(sql("SELECT coalesce(json_agg(t),'[]'::json) FROM ("+q+") t"));
const owner=(role='super_admin')=>({Authorization:'Bearer '+jwt.sign({id:1,email:'fixture@example.invalid',name:'Synthetic Owner',role,companyId:'default'},secret,{expiresIn:'10m'})});
const producerHeader={Authorization:'Bearer '+producer},receiverHeader={Authorization:'Bearer '+receiver},recoveryHeader={'x-ai-task-recovery-token':recovery};
const jobPath='/autonomous-batches/'+batchId+'/jobs/'+jobKey,recover=suffix=>'/bridge/dev/batches/'+batchId+'/jobs/'+jobKey+'/'+suffix;
let app,appLog='',checks=0;
async function call(method,path,body,headers=owner()){
 const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const raw=await res.text();let data;try{data=JSON.parse(raw);}catch{if(res.status!==404)throw Error('Non-JSON fixture response '+res.status+' '+raw.slice(0,100));data={error:'NOT_FOUND'};}return {status:res.status,data};
}
const check=async(label,fn)=>{await fn();checks++;console.log('PASS '+label);};
const batchRows=()=>rows("SELECT job_key,status,checkpoint,evidence,assigned_worker FROM autonomous_batch_jobs WHERE batch_id='"+batchId+"' ORDER BY job_key");
async function stop(){if(app){app.kill('SIGTERM');await delay(300);if(app.exitCode===null){app.kill('SIGKILL');await delay(150);}app=null;}}
async function start(admitted){
 appLog='';
 app=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env:{
  PATH:process.env.PATH,NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:secret,DB_SSL:'false',DB_POOL_MAX:'4',DISABLE_BACKGROUND_SCHEDULERS:'true',
  SUPABASE_DATABASE_URL_DEV:'postgres://postgres@127.0.0.1:'+pgPort+'/postgres',AI_TASK_BRIDGE_TOKEN:producer,AI_TASK_BRIDGE_ACK_TOKEN:receiver,
  AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_TOKEN:recovery,
  AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:batchId,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:worker,HOST:'127.0.0.1',PORT:String(httpPort),
  ...(admitted?{AI_TASK_DEV_B00105_FAILED_RECOVERY_ENABLED:'true',AI_TASK_DEV_B00105_FAILED_RECOVERY_ADMISSION_ID:ADMISSION}:{})
 },stdio:['ignore','pipe','pipe']});
 app.stdout.on('data',b=>{appLog=(appLog+b).slice(-4000);});app.stderr.on('data',b=>{appLog=(appLog+b).slice(-4000);});
 let online=false;for(let i=0;i<100;i++){if(app.exitCode!==null)throw Error('Disposable API exited '+appLog);try{if((await call('GET','/autonomous-batches',undefined,{})).status===401){online=true;break;}}catch{}await delay(150);}
 assert.ok(online,'Disposable API failed startup '+appLog);
}
try{
 run('image','inspect','postgres:16-alpine','--format','{{.Id}}');
 run('run','-d','--rm','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 pgPort=parseDockerLoopbackPublishedPort(run('port',name,'5432/tcp'));
 let ready=false;for(let i=0;i<80;i++){try{sql('CREATE TABLE IF NOT EXISTS ai_tasks(id INTEGER PRIMARY KEY)');ready=true;break;}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await delay(150);}}assert.ok(ready);
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql','20261130_dev_batch_dispatch_outbox.sql']){
  run('cp','artifacts/api-server/migrations/'+file,name+':/tmp/'+file);let applied=false;
  for(let i=0;i<40;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/'+file);applied=true;break;}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await delay(150);}}assert.ok(applied);
 }
 sql("CREATE SCHEMA ai_task_bridge; CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text NOT NULL,external_id text NOT NULL,idempotency_key text NOT NULL,title text NOT NULL,status text NOT NULL DEFAULT 'QUEUED',owner text,lease_token uuid,lease_until timestamptz,callback_id text,result_summary text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),callback_received_at timestamptz,result_verified_at timestamptz,source_session_id text,UNIQUE(source,idempotency_key)); CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE NOT NULL,kind text NOT NULL,sender text NOT NULL,payload jsonb,received_at timestamptz DEFAULT now());");
 sql("INSERT INTO autonomous_batches(id,company_id,label) VALUES('"+batchId+"','default','Disposable B005 proposal fixture')");
 for(let i=1;i<=12;i++){const key='B001-'+String(i).padStart(2,'0');sql("INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence) VALUES('"+batchId+"','"+key+"','Synthetic fixture "+key+"','"+(i<=4?'PASS':'PENDING')+"','historical fixture checkpoint','[\"historical fixture evidence\"]')");}
 const preserved=batchRows().filter(j=>j.job_key!==jobKey);
 await start(false);
 await check('existing PARTIAL binding alone cannot admit FAILED routes or generic PASS',async()=>{
  const a=await call('GET',jobPath+'/failed-recovery-admission');assert.equal(a.status,200);assert.deepEqual(a.data,{enabled:false,proposal:true,admissionId:null});
  for(const [method,path] of [['GET',recover('failed-recovery-preflight')],['POST',recover('failed-recovery-claim')],['POST',recover('failed-recovery-result')]])assert.equal((await call(method,path,method==='POST'?{}:undefined,recoveryHeader)).status,404);
  assert.equal((await call('POST',jobPath+'/failure-checkpoint',{})).status,404);
  assert.equal((await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'})).status,404);
  assert.equal((await call('PATCH',jobPath,{status:'PASS',evidence:['attempted fixture bypass']})).status,409);
 });
 await stop();await start(true);
 await check('admission preserves Owner, tenant, credential and exact job boundaries',async()=>{
  assert.equal((await call('GET',jobPath+'/failed-recovery-admission')).data.admissionId,ADMISSION);
  assert.equal((await call('GET',jobPath+'/failed-recovery-admission',undefined,{})).status,401);
  assert.equal((await call('GET',jobPath+'/failed-recovery-admission',undefined,owner('staff'))).status,403);
  assert.equal((await call('GET',jobPath+'/failed-recovery-admission?companyId=other')).status,404);
  assert.equal((await call('POST',recover('failed-recovery-claim'),{},producerHeader)).status,401);
  assert.equal((await call('POST',recover('failed-recovery-claim').replace(jobKey,'B001-06'),{},recoveryHeader)).status,404);
 });
 const registration=await call('POST','/bridge/jobs',{source:'OPENCLAW',externalId:'batch:'+batchId+':job:'+jobKey,idempotencyKey:'fixture:'+randomUUID(),title:'Disposable proposed failed recovery'},producerHeader);assert.equal(registration.status,201,JSON.stringify(registration));
 const bridgeId=registration.data.task.id,callback='synthetic-b005-callback-'+bridgeId;
 assert.equal((await call('POST',jobPath+'/bridge-link?companyId=default',{bridgeJobId:bridgeId,callbackId:callback})).status,200);
 const initial=failedFixture({batchId,jobKey,bridgeJobId:bridgeId,callbackId:callback});
 const updated=(await call('GET','/autonomous-batches/'+batchId+'?companyId=default')).data.jobs.find(j=>j.job_key===jobKey).updated_at;
 const body={bridgeJobId:bridgeId,callbackId:callback,expectedUpdatedAt:updated,failureReceiptId:randomUUID(),workerRun:initial.workerRun};
 const endpoint=jobPath+'/failure-checkpoint?companyId=default',accept=jobPath+'/accept-verified-bridge?companyId=default';
 await check('pending or claimed work cannot be fabricated into FAILED without official failure',async()=>{
  assert.equal((await call('POST',endpoint,body)).status,409);
  assert.equal(sql("SELECT autonomous_batch_enqueue_verified_successor('"+batchId+"','B001-04','"+jobKey+"')"),'t');
 });
 const dispatched=await call('POST',recover('dispatch-claim'),{leaseSeconds:180},producerHeader);assert.equal(dispatched.status,200,JSON.stringify(dispatched));
 assert.equal((await call('POST',recover('dispatch-confirm'),{leaseToken:dispatched.data.leaseToken},producerHeader)).status,200);
 const normal=await call('POST','/bridge/jobs/'+bridgeId+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader);assert.equal(normal.status,200);
 assert.equal((await call('POST',endpoint,body)).status,409);
 const failed=await call('POST','/bridge/jobs/'+bridgeId+'/fail',{eventId:'b00105-worker-failed:'+initial.workerRun.runId,owner:'gpt02-dev',leaseToken:normal.data.task.lease_token,reason:b005FailureReason(initial.workerRun,initial.scope)},producerHeader);assert.equal(failed.status,200,JSON.stringify(failed));
 body.failureReceiptId=failed.data.receiptId;
 await check('official WORKER_FAILED alone leaves batch pending; false native report and stale review are rejected',async()=>{
  assert.equal(batchRows().find(j=>j.job_key===jobKey).status,'PENDING');
  assert.equal((await call('POST',endpoint,{...body,expectedUpdatedAt:'2020-01-01T00:00:00Z'})).status,409);
  assert.equal((await call('POST',endpoint,{...body,failureReceiptId:randomUUID()})).status,409);
  const changed=structuredClone(body),r=JSON.parse(changed.workerRun.result.payloads[0].text);r.failure.classification='PERMISSION';changed.workerRun.result.payloads[0].text=JSON.stringify(r);
  assert.equal((await call('POST',endpoint,changed)).status,409);
 });
 let proof,checkpointEvidence;
 await check('concurrent Owner checkpoint appends one immutable failure proof, no result or ACK',async()=>{
  const responses=await Promise.all([call('POST',endpoint,body),call('POST',endpoint,body)]);assert.deepEqual(responses.map(r=>r.status),[200,200],JSON.stringify(responses));assert.deepEqual(responses.map(r=>r.data.duplicate).sort(),[false,true]);
  const job=batchRows().find(j=>j.job_key===jobKey);checkpointEvidence=job.evidence;proof=readB005Proof(job.evidence,initial.scope,ADMISSION);
  assert.equal(job.status,'FAILED');assert.equal(proof.failureReceipt.id,failed.data.receiptId);assert.equal(proof.previousCheckpoint,'historical fixture checkpoint');assert.equal(job.evidence[0],'historical fixture evidence');
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind IN ('RESULT_RECORDED','CALLBACK_ACK')"),'0');
  assert.equal((await call('PATCH',jobPath,{status:'PASS',evidence:['attempted fixture bypass']})).status,409);
 });
 let task;
 await check('active old lease blocks recovery; after disposable expiry concurrent claim has one winner',async()=>{
  assert.equal((await call('GET',recover('failed-recovery-preflight'),undefined,recoveryHeader)).data.recoveryEligible,false);
  assert.equal((await call('POST',recover('failed-recovery-claim'),{leaseSeconds:600},recoveryHeader)).status,409);
  // Clock change is only inside this disposable DB. Live operation waits natural expiry.
  sql("UPDATE ai_task_bridge.jobs SET lease_until=now()-interval '1 second' WHERE id='"+bridgeId+"'");
  assert.equal((await call('GET',recover('failed-recovery-preflight'),undefined,recoveryHeader)).data.recoveryEligible,true);
  const response=await Promise.all([call('POST',recover('failed-recovery-claim'),{leaseSeconds:600},recoveryHeader),call('POST',recover('failed-recovery-claim'),{leaseSeconds:600},recoveryHeader)]);
  assert.deepEqual(response.map(r=>r.status).sort(),[200,409],JSON.stringify(response));task=response.find(r=>r.status===200).data.task;
  assert.equal(task.id,bridgeId);assert.equal(task.expected_callback_id,callback);assert.notEqual(task.lease_token,normal.data.task.lease_token);assert.deepEqual(task.evidence,checkpointEvidence);
 });
 const native=recoveredFixture(proof),parsed=parseB005Recovered(native,initial.scope,proof),summary=buildB005Summary({...parsed,proof,nativeReceiptFile:nativeFileFixture(native)});
 const resultBody={eventId:'b00105-recovery-result:'+native.runId,leaseToken:task.lease_token,callbackId:callback,resultSummary:summary};
 await check('old fence, wrong callback, narrative PASS and changed failure evidence cannot record result',async()=>{
  for(const change of [{leaseToken:normal.data.task.lease_token},{callbackId:'wrong'},{resultSummary:'PASS recovered'},{eventId:'wrong-run-event'}])assert.equal((await call('POST',recover('failed-recovery-result'),{...resultBody,...change},recoveryHeader)).status,409);
  const changed=JSON.parse(summary);changed.checks.firstFailureSha256='f'.repeat(64);
  assert.equal((await call('POST',recover('failed-recovery-result'),{...resultBody,resultSummary:JSON.stringify(changed)},recoveryHeader)).status,409);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='RESULT_RECORDED'"),'0');
 });
 let receiptId;
 await check('exact result is recorded once; replay is fenced and never verifies itself',async()=>{
  const result=await call('POST',recover('failed-recovery-result'),resultBody,recoveryHeader);assert.equal(result.status,200,JSON.stringify(result));receiptId=result.data.receiptId;assert.equal(result.data.status,'WAITING_FOR_ACK');
  sql("UPDATE ai_task_bridge.jobs SET lease_until=now()-interval '1 second' WHERE id='"+bridgeId+"'");
  const replay=await call('POST',recover('failed-recovery-result'),resultBody,recoveryHeader);assert.equal(replay.status,200);assert.equal(replay.data.duplicate,true);assert.equal(replay.data.receiptId,receiptId);
  assert.equal((await call('POST',recover('failed-recovery-result'),{...resultBody,leaseToken:randomUUID()},recoveryHeader)).status,409);
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);assert.equal(batchRows().find(j=>j.job_key===jobKey).status,'FAILED');
  const event=rows("SELECT payload FROM ai_task_bridge.job_events WHERE id='"+receiptId+"'")[0];assert.ok(!JSON.stringify(event).includes(task.lease_token));assert.ok(event.payload.resultHash);
 });
 await check('recovery/producer authority cannot ACK; independent ACK alone does not set batch PASS',async()=>{
  const ack={eventId:'fixture-independent-ack:'+bridgeId,callbackId:callback,receiver:'synthetic-independent-receiver',accepted:true};
  assert.equal((await call('POST','/bridge/jobs/'+bridgeId+'/ack',ack,recoveryHeader)).status,401);
  assert.equal((await call('POST','/bridge/jobs/'+bridgeId+'/ack',ack,producerHeader)).status,401);
  assert.equal((await call('POST','/bridge/jobs/'+bridgeId+'/ack',ack,receiverHeader)).status,200);
  assert.equal(batchRows().find(j=>j.job_key===jobKey).status,'FAILED');
 });
 await check('functional accept rejects implicit audit, tampered history, broken claim and original worker as receiver',async()=>{
  assert.equal((await call('POST',accept,{})).status,409);
  const p=structuredClone(checkpointEvidence),idx=p.findIndex(x=>x.includes('B00105_FAILURE_PROOF')),changed=JSON.parse(p[idx]);changed.previousCheckpoint='tampered';p[idx]=JSON.stringify(changed);
  sql("UPDATE autonomous_batch_jobs SET evidence="+quote(JSON.stringify(p))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE autonomous_batch_jobs SET evidence="+quote(JSON.stringify(checkpointEvidence))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  sql("UPDATE ai_task_bridge.job_events SET sender='gpt02-dev' WHERE kind='CALLBACK_ACK'");assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE ai_task_bridge.job_events SET sender='synthetic-independent-receiver' WHERE kind='CALLBACK_ACK'");
  sql("UPDATE ai_task_bridge.job_events SET payload=jsonb_set(payload,'{failedRecovery}','false') WHERE event_id="+quote('b00105-recovery-claimed:'+task.lease_token));
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE ai_task_bridge.job_events SET payload=jsonb_set(payload,'{failedRecovery}','true') WHERE event_id="+quote('b00105-recovery-claimed:'+task.lease_token));
 });
 await check('one exact independent receipt chain finalizes once and preserves all other jobs and failure evidence',async()=>{
  const result=await call('POST',accept,{acceptanceKind:'FUNCTIONAL'});assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.acceptanceKind,'FUNCTIONAL');
  const job=batchRows().find(j=>j.job_key===jobKey);assert.equal(job.status,'PASS');assert.match(job.checkpoint,/^FUNCTIONAL_COMPLETE_B00105 /);assert.deepEqual(job.evidence.slice(0,checkpointEvidence.length),checkpointEvidence);
  const replay=await call('POST',accept,{acceptanceKind:'FUNCTIONAL'});assert.equal(replay.status,200);assert.equal(replay.data.alreadyAccepted,true);assert.deepEqual(batchRows().find(j=>j.job_key===jobKey),job);
  assert.deepEqual(batchRows().filter(j=>j.job_key!==jobKey),preserved);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='WORKER_FAILED'"),'1');
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='RESULT_RECORDED'"),'1');assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'"),'1');
 });
 await check('a claim begun before the checkpoint commit uses post-lock DB time and can record its actual result',async()=>{
  // Reset only this disposable case after the full chain above was verified. No live rows are touched.
  sql("DELETE FROM ai_task_bridge.job_events WHERE job_id='"+bridgeId+"' AND (kind IN ('RESULT_RECORDED','CALLBACK_ACK') OR payload->>'failedRecovery'='true')");
  sql("UPDATE autonomous_batch_jobs SET status='PENDING',checkpoint='overlap fixture checkpoint',evidence='[\"overlap fixture history\"]',assigned_worker=NULL,updated_at=now() WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  sql("UPDATE ai_task_bridge.jobs SET status='FAILED',owner='gpt02-dev',lease_token="+quote(normal.data.task.lease_token)+",lease_until=now()-interval '1 second',callback_id=NULL,callback_received_at=NULL,result_verified_at=NULL,result_summary="+quote(b005FailureReason(initial.workerRun,initial.scope))+" WHERE id='"+bridgeId+"'");
  const changed=(await call('GET','/autonomous-batches/'+batchId+'?companyId=default')).data.jobs.find(j=>j.job_key===jobKey);
  const overlapBody={...body,expectedUpdatedAt:changed.updated_at};
  const holder=spawn('docker',['exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-Atq'],{stdio:['pipe','pipe','pipe']});
  let output='',holderError='';holder.stdout.on('data',b=>{output+=b;});holder.stderr.on('data',b=>{holderError+=b;});
  const exited=new Promise(resolve=>holder.on('exit',resolve));
  holder.stdin.write("BEGIN; SELECT 1 FROM autonomous_batch_jobs WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"' FOR UPDATE; SELECT 'B00105_LOCK_READY';\n");
  async function until(predicate){for(let i=0;i<100;i++){if(await predicate())return;await delay(20);}throw Error('Overlap fixture synchronization timed out');}
  let checkpointPromise,claimPromise;
  try{
   await until(()=>output.includes('B00105_LOCK_READY'));
   const waiting=()=>Number(sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT j.status AS batch_status%'"));
   checkpointPromise=call('POST',endpoint,overlapBody);
   await until(()=>waiting()===1);
   claimPromise=call('POST',recover('failed-recovery-claim'),{leaseSeconds:600},recoveryHeader);
   await until(()=>waiting()===2);
   // Both HTTP transactions have begun; the checkpoint is first in the row-lock wait queue.
   holder.stdin.end('COMMIT;\n');assert.equal(await exited,0,holderError);
   const [checkpointResponse,claimResponse]=await Promise.all([checkpointPromise,claimPromise]);
   assert.equal(checkpointResponse.status,200,JSON.stringify(checkpointResponse));assert.equal(claimResponse.status,200,JSON.stringify(claimResponse));
   const overlapProof=readB005Proof(batchRows().find(j=>j.job_key===jobKey).evidence,initial.scope,ADMISSION),overlapTask=claimResponse.data.task;
   const claimEvent=rows("SELECT received_at FROM ai_task_bridge.job_events WHERE event_id="+quote('b00105-recovery-claimed:'+overlapTask.lease_token))[0];
   assert.ok(Date.parse(claimEvent.received_at)>=Date.parse(overlapProof.recordedAt),'claim time cannot precede its persisted checkpoint');
   assert.equal(Date.parse(overlapTask.lease_until)-Date.parse(claimEvent.received_at),600000);
   const nextNative=recoveredFixture(overlapProof),nextParsed=parseB005Recovered(nextNative,initial.scope,overlapProof);
   const nextSummary=buildB005Summary({...nextParsed,proof:overlapProof,nativeReceiptFile:nativeFileFixture(nextNative)});
   const delivered=await call('POST',recover('failed-recovery-result'),{eventId:'b00105-recovery-result:'+nextNative.runId,leaseToken:overlapTask.lease_token,callbackId:callback,resultSummary:nextSummary},recoveryHeader);
   assert.equal(delivered.status,200,JSON.stringify(delivered));assert.equal(delivered.data.status,'WAITING_FOR_ACK');
  }finally{
   if(holder.exitCode===null){holder.stdin.end('ROLLBACK;\n');await exited;}
   await Promise.allSettled([checkpointPromise,claimPromise].filter(Boolean));
  }
 });
 console.log('B00105_FAILED_RECOVERY_HTTP_POSTGRES16_FIXTURE_PASS checks='+checks+' liveBatchTouched=false realOpenClawExecuted=false runtimeAdmissionGranted=false');
}finally{await stop();try{run('rm','-f',name);}catch{}}
