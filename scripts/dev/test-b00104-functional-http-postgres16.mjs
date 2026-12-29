// Actual HTTP + PostgreSQL regression; every credential, row and worker receipt here is synthetic.
// The canonical scope identifier exists ONLY in this disposable loopback database, never a hosted DB.
import assert from 'node:assert/strict';
import { spawn,execFileSync } from 'node:child_process';
import { randomInt,randomUUID } from 'node:crypto';
import {parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import jwt from '../../artifacts/api-server/node_modules/jsonwebtoken/index.js';
import { B00104_BATCH_ID,readCheckpointProof,parseFunctionalWorkerRun,buildFunctionalSummary } from '../../artifacts/api-server/src/lib/b00104-worker-evidence.mjs';
import { controlledFixture,functionalFixture,receiptFixture } from './b00104-evidence-fixture.mjs';
const name='b00104-functional-fixture-'+process.pid,httpPort=randomInt(40000,49999);
let pgPort;
const batchId=B00104_BATCH_ID,jobKey='B001-04',worker='gpt02-dev-recovery';
const secret='synthetic-functional-session-secret-never-hosted';
const producer='synthetic-functional-producer-credential-never-real';
const receiver='synthetic-functional-receiver-credential-never-real';
const recovery='synthetic-functional-recovery-credential-never-real';
const base='http://127.0.0.1:'+httpPort+'/api';
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
const sql=query=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',query).trim();
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const rows=query=>JSON.parse(sql("SELECT coalesce(json_agg(t),'[]'::json) FROM ("+query+") t"));
const owner=(role='super_admin')=>({Authorization:'Bearer '+jwt.sign({id:1,email:'fixture@example.invalid',name:'Synthetic Owner',role,companyId:'default'},secret,{expiresIn:'5m'})});
const producerHeader={Authorization:'Bearer '+producer},receiverHeader={Authorization:'Bearer '+receiver},recoveryHeader={'x-ai-task-recovery-token':recovery};
const jobPath='/autonomous-batches/'+batchId+'/jobs/'+jobKey;
const recover=suffix=>'/bridge/dev/batches/'+batchId+'/jobs/'+jobKey+'/'+suffix;
let app,appLog='',checks=0;
async function call(method,path,body,headers=owner()){
 const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{throw Error('Non-JSON fixture response '+response.status+' '+raw.slice(0,100));}
 return {status:response.status,data};
}
const check=async(label,fn)=>{await fn();checks++;console.log('PASS '+label);};
const batchRows=()=>rows("SELECT job_key,status,checkpoint,evidence,assigned_worker FROM autonomous_batch_jobs WHERE batch_id='"+batchId+"' ORDER BY job_key");
try{
 run('image','inspect','postgres:16-alpine','--format','{{.Id}}');
 run('run','-d','--rm','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 pgPort=parseDockerLoopbackPublishedPort(run('port',name,'5432/tcp'));
 let ready=false;
 for(let i=0;i<80;i++){try{sql('CREATE TABLE IF NOT EXISTS ai_tasks(id INTEGER PRIMARY KEY)');ready=true;break;}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await delay(150);}}
 assert.ok(ready);
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql','20261130_dev_batch_dispatch_outbox.sql']){
  run('cp','artifacts/api-server/migrations/'+file,name+':/tmp/'+file);let applied=false;
  for(let i=0;i<40;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/'+file);applied=true;break;}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await delay(150);}}
  assert.ok(applied);
 }
 sql("CREATE SCHEMA ai_task_bridge; CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text NOT NULL,external_id text NOT NULL,idempotency_key text NOT NULL,title text NOT NULL,status text NOT NULL DEFAULT 'QUEUED',owner text,lease_token uuid,lease_until timestamptz,callback_id text,result_summary text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),callback_received_at timestamptz,result_verified_at timestamptz,source_session_id text,UNIQUE(source,idempotency_key)); CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE NOT NULL,kind text NOT NULL,sender text NOT NULL,payload jsonb,received_at timestamptz DEFAULT now());");
 sql("INSERT INTO autonomous_batches(id,company_id,label) VALUES('"+batchId+"','default','Isolated canonical-scope fixture')");
 for(let i=1;i<=12;i++){const key='B001-'+String(i).padStart(2,'0');sql("INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence) VALUES('"+batchId+"','"+key+"','Synthetic fixture "+key+"','"+(i<=3?'PASS':'PENDING')+"','historical fixture checkpoint','[\"historical fixture evidence\"]')");}
 const preserved=batchRows().filter(j=>j.job_key!==jobKey);
 app=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env:{
  PATH:process.env.PATH,NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:secret,DB_SSL:'false',DB_POOL_MAX:'4',DISABLE_BACKGROUND_SCHEDULERS:'true',
  SUPABASE_DATABASE_URL_DEV:'postgres://postgres@127.0.0.1:'+pgPort+'/postgres',AI_TASK_BRIDGE_TOKEN:producer,AI_TASK_BRIDGE_ACK_TOKEN:receiver,
  AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_TOKEN:recovery,
  AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:batchId,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:worker,HOST:'127.0.0.1',PORT:String(httpPort)
 },stdio:['ignore','pipe','pipe']});
 app.stdout.on('data',b=>{appLog=(appLog+b).slice(-4000);});app.stderr.on('data',b=>{appLog=(appLog+b).slice(-4000);});
 let online=false;
 for(let i=0;i<100;i++){if(app.exitCode!==null)throw Error('Disposable API exited '+appLog);try{if((await call('GET','/autonomous-batches',undefined,{})).status===401){online=true;break;}}catch{}await delay(150);}
 assert.ok(online,'Disposable API failed startup '+appLog);
 const registration=await call('POST','/bridge/jobs',{source:'OPENCLAW',externalId:'batch:'+batchId+':job:'+jobKey,idempotencyKey:'fixture:'+randomUUID(),title:'Isolated controlled resume'},producerHeader);
 assert.equal(registration.status,201,JSON.stringify(registration));
 const bridgeId=registration.data.task.id,callback='synthetic-owner-callback-'+bridgeId;
 const linked=await call('POST',jobPath+'/bridge-link?companyId=default',{bridgeJobId:bridgeId,callbackId:callback});assert.equal(linked.status,200);
 const detail=await call('GET','/autonomous-batches/'+batchId+'?companyId=default');
 const initial=controlledFixture({batchId,jobKey,bridgeJobId:bridgeId,callbackId:callback});
 const body={bridgeJobId:bridgeId,callbackId:callback,expectedUpdatedAt:detail.data.jobs.find(j=>j.job_key===jobKey).updated_at,workerRun:initial.workerRun};
 const endpoint=jobPath+'/worker-checkpoint?companyId=default',accept=jobPath+'/accept-verified-bridge?companyId=default';
 await check('checkpoint requires existing Owner authority and exact DEV tenant/scope',async()=>{
  assert.equal((await call('POST',endpoint,body,{})).status,401);
  assert.equal((await call('POST',endpoint,body,owner('staff'))).status,403);
  assert.equal((await call('POST',jobPath+'/worker-checkpoint?companyId=other',body)).status,404);
  assert.equal((await call('POST',endpoint.replace(batchId,randomUUID()),body)).status,404);
 });
 await check('PENDING cannot become PARTIAL without normal dispatch and claim; generic PATCH cannot bypass',async()=>{
  const denied=await call('POST',endpoint,body);assert.equal(denied.status,409);assert.equal(denied.data.error,'B00104_NORMAL_WORKER_CLAIM_REQUIRED');
  for(const status of ['PENDING','PARTIAL','PASS'])assert.equal((await call('PATCH',jobPath,{status,evidence:['synthetic bypass attempt']})).status,409);
  assert.equal(sql("SELECT status FROM autonomous_batch_jobs WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'"),'PENDING');
 });
 assert.equal(sql("SELECT autonomous_batch_enqueue_verified_successor('"+batchId+"','B001-03','"+jobKey+"')"),'t');
 const dispatched=await call('POST',recover('dispatch-claim'),{leaseSeconds:180},producerHeader);assert.equal(dispatched.status,200);
 assert.equal((await call('POST',recover('dispatch-confirm'),{leaseToken:dispatched.data.leaseToken},producerHeader)).status,200);
 const normal=await call('POST','/bridge/jobs/'+bridgeId+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader);assert.equal(normal.status,200);
 await check('stale Owner review, callback mismatch and missing native tools leave checkpoint untouched',async()=>{
  assert.equal((await call('POST',endpoint,{...body,expectedUpdatedAt:'2020-01-01T00:00:00Z'})).status,409);
  const wrong=structuredClone(body);wrong.callbackId='wrong';const parsed=JSON.parse(wrong.workerRun.result.payloads[0].text);parsed.callbackId='wrong';wrong.workerRun.result.payloads[0].text=JSON.stringify(parsed);
  assert.equal((await call('POST',endpoint,wrong)).status,409);
  const noTools=structuredClone(body);noTools.workerRun.result.meta.agentMeta.terminalReceipt.successfulToolNames=[];
  assert.equal((await call('POST',endpoint,noTools)).status,400);
  assert.equal(batchRows().find(j=>j.job_key===jobKey).checkpoint,'historical fixture checkpoint');
 });
 let proof,checkpointEvidence;
 await check('concurrent exact checkpoint submissions append once with real normal claim receipt, no result or ACK',async()=>{
  const responses=await Promise.all([call('POST',endpoint,body),call('POST',endpoint,body)]);
  assert.deepEqual(responses.map(r=>r.status),[200,200]);assert.deepEqual(responses.map(r=>r.data.duplicate).sort(),[false,true]);
  const job=batchRows().find(j=>j.job_key===jobKey);checkpointEvidence=job.evidence;
  proof=readCheckpointProof(job.evidence,initial.scope);
  assert.equal(proof.workerRun.runId,body.workerRun.runId);assert.equal(proof.previousCheckpoint,'historical fixture checkpoint');
  assert.equal(job.evidence[0],'historical fixture evidence');assert.equal(job.status,'PARTIAL');
  assert.equal(sql("SELECT sender FROM ai_task_bridge.job_events WHERE id='"+proof.normalClaim.receiptId+"'"),'gpt02-dev');
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind IN ('RESULT_RECORDED','CALLBACK_ACK')"),'0');
  assert.equal(sql("SELECT lease_token FROM ai_task_bridge.jobs WHERE id='"+bridgeId+"'"),normal.data.task.lease_token);
  const changed=structuredClone(body);const payload=JSON.parse(changed.workerRun.result.payloads[0].text);payload.remainingStep='different fixture remainder';changed.workerRun.result.payloads[0].text=JSON.stringify(payload);
  assert.equal((await call('POST',endpoint,changed)).status,409);
 });
 let task;
 await check('active normal lease blocks recovery; expired lease admits one separately fenced recovery claim',async()=>{
  assert.equal((await call('POST',recover('recovery-claim'),{leaseSeconds:600},recoveryHeader)).status,409);
  // Clock manipulation is confined to this disposable database; live execution waits natural expiry.
  sql("UPDATE ai_task_bridge.jobs SET lease_until=now()-interval '1 second' WHERE id='"+bridgeId+"'");
  const responses=await Promise.all([call('POST',recover('recovery-claim'),{leaseSeconds:600},recoveryHeader),call('POST',recover('recovery-claim'),{leaseSeconds:600},recoveryHeader)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);task=responses.find(r=>r.status===200).data.task;
  assert.equal(task.owner,worker);assert.notEqual(task.lease_token,normal.data.task.lease_token);assert.equal(task.expected_callback_id,callback);
  assert.deepEqual(task.evidence,checkpointEvidence);
 });
 const native=functionalFixture(proof,initial.scope),parsed=parseFunctionalWorkerRun(native,proof,initial.scope);
 const summary=buildFunctionalSummary({...parsed,proof,nativeReceiptFile:receiptFixture(native)});
 const resultBody={eventId:'recovery-result:'+native.runId,leaseToken:task.lease_token,callbackId:callback,resultSummary:summary};
 await check('narrative PASS, altered lineage and old fencing token cannot record B004 result',async()=>{
  assert.equal((await call('POST',recover('recovery-result'),{...resultBody,resultSummary:'PASS, resumed successfully'},recoveryHeader)).status,409);
  const changed=JSON.parse(summary);changed.initialSourceCommit='f'.repeat(40);
  assert.equal((await call('POST',recover('recovery-result'),{...resultBody,resultSummary:JSON.stringify(changed)},recoveryHeader)).status,409);
  assert.equal((await call('POST',recover('recovery-result'),{...resultBody,leaseToken:normal.data.task.lease_token},recoveryHeader)).status,409);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='RESULT_RECORDED'"),'0');
 });
 let receiptId;
 await check('one structured correlated result is durable and remains PARTIAL until independent ACK and Owner acceptance',async()=>{
  const result=await call('POST',recover('recovery-result'),resultBody,recoveryHeader);assert.equal(result.status,202,JSON.stringify(result));receiptId=result.data.receiptId;
  assert.equal(result.data.status,'WAITING_FOR_ACK');
  const duplicate=await call('POST',recover('recovery-result'),resultBody,recoveryHeader);assert.equal(duplicate.status,200);assert.equal(duplicate.data.receiptId,receiptId);
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  const ack={eventId:'synthetic-ack:'+bridgeId,callbackId:callback,receiver:'synthetic-independent-receiver',accepted:true};
  assert.equal((await call('POST','/bridge/jobs/'+bridgeId+'/ack',ack,recoveryHeader)).status,401);
  assert.equal((await call('POST','/bridge/jobs/'+bridgeId+'/ack',ack,producerHeader)).status,401);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'"),'0');
  assert.equal((await call('POST','/bridge/jobs/'+bridgeId+'/ack',ack,receiverHeader)).status,200);
  assert.equal(batchRows().find(j=>j.job_key===jobKey).status,'PARTIAL');
 });
 await check('functional acceptance rejects implicit audit, tampered proof, broken claim chain and non-independent original worker ACK',async()=>{
  assert.equal((await call('POST',accept,{})).status,409);
  const changed=structuredClone(checkpointEvidence);const idx=changed.findIndex(x=>x.includes('"kind":"B00104_CHECKPOINT_PROOF"'));const damaged=JSON.parse(changed[idx]);damaged.previousCheckpoint='tampered';changed[idx]=JSON.stringify(damaged);
  sql("UPDATE autonomous_batch_jobs SET evidence="+quote(JSON.stringify(changed))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE autonomous_batch_jobs SET evidence="+quote(JSON.stringify(checkpointEvidence))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  sql("UPDATE ai_task_bridge.job_events SET sender='wrong-fixture-worker' WHERE id='"+proof.normalClaim.receiptId+"'");
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE ai_task_bridge.job_events SET sender='gpt02-dev' WHERE id='"+proof.normalClaim.receiptId+"'");
  sql("UPDATE ai_task_bridge.job_events SET sender='gpt02-dev' WHERE job_id='"+bridgeId+"' AND kind='CALLBACK_ACK'");
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE ai_task_bridge.job_events SET sender='synthetic-independent-receiver' WHERE job_id='"+bridgeId+"' AND kind='CALLBACK_ACK'");
  sql("UPDATE ai_task_bridge.job_events SET payload=jsonb_set(payload,'{recovery}','false') WHERE event_id="+quote('recovery-claimed:'+task.lease_token));
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE ai_task_bridge.job_events SET payload=jsonb_set(payload,'{recovery}','true') WHERE event_id="+quote('recovery-claimed:'+task.lease_token));
 });
 await check('extra result receipt rejects acceptance even if one valid result is present',async()=>{
  const extra=randomUUID();
  sql("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES('"+bridgeId+"','"+extra+"','RESULT_RECORDED','"+worker+"',"+quote(JSON.stringify({callbackId:callback,recovery:true}))+"::jsonb)");
  assert.equal((await call('POST',accept,{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("DELETE FROM ai_task_bridge.job_events WHERE event_id='"+extra+"'");
 });
 await check('exact functional chain finalizes once and preserves every other job and historical evidence',async()=>{
  const accepted=await call('POST',accept,{acceptanceKind:'FUNCTIONAL'});assert.equal(accepted.status,200,JSON.stringify(accepted));assert.equal(accepted.data.acceptanceKind,'FUNCTIONAL');
  const completed=batchRows().find(j=>j.job_key===jobKey);assert.equal(completed.status,'PASS');assert.match(completed.checkpoint,/^FUNCTIONAL_COMPLETE /);
  assert.deepEqual(completed.evidence.slice(0,checkpointEvidence.length),checkpointEvidence);assert.ok(!completed.checkpoint.includes('AUDIT_COMPLETE'));
  const repeated=await call('POST',accept,{acceptanceKind:'FUNCTIONAL'});assert.equal(repeated.status,200);assert.equal(repeated.data.alreadyAccepted,true);
  assert.deepEqual(batchRows().find(j=>j.job_key===jobKey),completed);
  assert.deepEqual(batchRows().filter(j=>j.job_key!==jobKey),preserved);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='RESULT_RECORDED'"),'1');
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'"),'1');
 });
 console.log('B00104_FUNCTIONAL_HTTP_POSTGRES16_FIXTURE_PASS checks='+checks+' liveBatchTouched=false realOpenClawExecuted=false');
}finally{
 if(app){app.kill('SIGTERM');await delay(250);if(app.exitCode===null)app.kill('SIGKILL');}
 try{run('rm','-f',name);}catch{}
}
