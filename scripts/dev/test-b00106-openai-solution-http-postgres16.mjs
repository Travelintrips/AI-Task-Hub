// Disposable HTTP + PostgreSQL only. Every row, credential and native receipt is synthetic.
// No hosted database, OpenClaw invocation, native provider request or live acceptance occurs.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {findFixtureLoopbackPort,isDisposableLoopbackPortCollision} from './disposable-http-loopback.mjs';
import jwt from '../../artifacts/api-server/node_modules/jsonwebtoken/index.js';
import {B006_BATCH,B006_JOB,B006_PROJECT,scopeFor,canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {CONFIG,initialFixture,solverFixture,executionFixture} from './b00106-evidence-fixture.mjs';
import {receiverAck} from './b00106-openai-solution-orchestration.mjs';
import {postgresTcpArgs,waitForPostgresTcp,parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';
const name='b00106-solution-fixture-'+process.pid;
const nextIntentEnabled=process.argv.includes('--b00107-next-intent-fixture');
let pgPort; // Docker chooses an available localhost port.
let httpPort,base;
const batchId=B006_BATCH,jobKey=B006_JOB,secret='synthetic-b006-session-secret-never-hosted';
const producer='synthetic-b006-producer-credential-never-real',receiver='synthetic-b006-receiver-credential-never-real';
const jobPath='/autonomous-batches/'+batchId+'/jobs/'+jobKey;
const workerPath=suffix=>'/bridge/dev/batches/'+batchId+'/jobs/'+jobKey+'/'+suffix;
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
const sql=q=>run(...postgresTcpArgs(name,'-At','-c',q)).trim();
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const rows=q=>JSON.parse(sql("SELECT coalesce(json_agg(t),'[]'::json) FROM ("+q+") t"));
const owner=(role='super_admin')=>({Authorization:'Bearer '+jwt.sign({id:1,email:'fixture@example.invalid',name:'Synthetic Owner',role,companyId:'default'},secret,{expiresIn:'10m'})});
const producerHeader={Authorization:'Bearer '+producer},receiverHeader={Authorization:'Bearer '+receiver};
let app,appLog='',checks=0;
async function call(method,path,body,headers=owner()){
 const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 const raw=await response.text();let data;try{data=JSON.parse(raw);}catch{if(response.status!==404)throw Error('Non-JSON fixture response '+response.status+' '+raw.slice(0,100));data={error:'NOT_FOUND'};}
 return {status:response.status,data};
}
const check=async(label,fn)=>{await fn();checks++;console.log('PASS '+label);};
const batchRows=()=>rows("SELECT job_key,status,checkpoint,evidence,assigned_worker,bridge_job_id,bridge_callback_id,updated_at FROM autonomous_batch_jobs WHERE batch_id='"+batchId+"' ORDER BY job_key");
const job=()=>batchRows().find(j=>j.job_key===jobKey);
async function stop(){if(app){app.kill('SIGTERM');await delay(250);if(app.exitCode===null){app.kill('SIGKILL');await delay(100);}app=null;}}
async function start(admitted){
 // A random high port can collide on shared CI runners. Ask the OS for a
 // currently available loopback port on every restart; retry only bind races.
 for(let attempt=0;attempt<4;attempt++){
 httpPort=await findFixtureLoopbackPort();base='http://127.0.0.1:'+httpPort+'/api';
 appLog='';app=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env:{PATH:process.env.PATH,NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:secret,
  DB_SSL:'false',DB_POOL_MAX:'4',DISABLE_BACKGROUND_SCHEDULERS:'true',SUPABASE_DATABASE_URL_DEV:'postgres://postgres@127.0.0.1:'+pgPort+'/postgres',
  AI_TASK_BRIDGE_TOKEN:producer,AI_TASK_BRIDGE_ACK_TOKEN:receiver,AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED:'true',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:nextIntentEnabled?'true':'false',HOST:'127.0.0.1',PORT:String(httpPort),
  ...(admitted?{AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_PROJECT_REF:B006_PROJECT,AI_TASK_DEV_B00106_RELEASE_ID:CONFIG.releaseId,
   AI_TASK_DEV_B00106_SOURCE_COMMIT:CONFIG.sourceCommit,AI_TASK_DEV_B00106_OPENAI_MODEL:CONFIG.model,AI_TASK_DEV_B00106_NODE_BIN:CONFIG.node}:{})
 },stdio:['ignore','pipe','pipe']});
 app.stdout.on('data',b=>{appLog=(appLog+b).slice(-4000);});app.stderr.on('data',b=>{appLog=(appLog+b).slice(-4000);});
 let online=false;for(let i=0;i<100;i++){
  if(app.exitCode!==null)break;
  try{if((await call('GET','/autonomous-batches',undefined,{})).status===401){online=true;break;}}catch{}
  await delay(150);
 }
 if(online)return;
 if(isDisposableLoopbackPortCollision({exitCode:app.exitCode,log:appLog})){
  await stop();continue;
 }
 throw Error('Disposable API failed startup '+appLog);
 }
 throw Error('Disposable API loopback bind failed after four attempts');
}
const payloadChange=(input,change)=>{const value=structuredClone(input),report=JSON.parse(value.workerRun.result.payloads[0].text);change(report,value);value.workerRun.result.payloads[0].text=JSON.stringify(report);return value;};
const rehashRelease=release=>{const {releaseHash,...unsigned}=release;release.releaseHash=evidenceHash(unsigned);};
const setB5=(complete)=>sql("UPDATE autonomous_batch_jobs SET status='PASS',checkpoint="+quote(complete?'FUNCTIONAL_COMPLETE_B00105 synthetic fixture':'AUDIT_COMPLETE_WITH_FINDINGS')+",evidence="+quote(JSON.stringify(complete?['Preserved B5 history',JSON.stringify({kind:'B00105_FUNCTIONAL_ACCEPTANCE',synthetic:true})]:['Preserved B5 history']))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='B001-05'");
try{
 run('image','inspect','postgres:16-alpine','--format','{{.Id}}');
 run('run','-d','--rm','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 pgPort=parseDockerLoopbackPublishedPort(run('port',name,'5432/tcp'));
 await waitForPostgresTcp(name);
 if(!nextIntentEnabled){
  // Same disposable Docker cluster; separate empty, explicitly marked database.
  sql('CREATE DATABASE b00106_successor_registry_qa');
  sql("ALTER DATABASE b00106_successor_registry_qa SET cst.b00106_successor_fixture='DISPOSABLE_REGISTRY_ONLY'");
  // A short-lived, synthetic CA enables real TLS for the three existing
  // OTP principals in this exact local registry. No hosted credentials.
  const tlsDir=mkdtempSync(join(tmpdir(),'b00106-successor-fixture-tls-'));
  try{
   const cert=join(tlsDir,'server.crt'),key=join(tlsDir,'server.key');
   execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore',timeout:20000});
   chmodSync(key,0o600);
   run('cp',key,name+':/var/lib/postgresql/server.key');
   run('cp',cert,name+':/var/lib/postgresql/server.crt');
   run('exec','-u','root',name,'sh','-c','chmod 600 /var/lib/postgresql/server.key && chown postgres:postgres /var/lib/postgresql/server.key /var/lib/postgresql/server.crt');
   sql("ALTER SYSTEM SET ssl='on'");
   sql("ALTER SYSTEM SET ssl_cert_file='/var/lib/postgresql/server.crt'");
   sql("ALTER SYSTEM SET ssl_key_file='/var/lib/postgresql/server.key'");
   assert.equal(sql('SELECT pg_reload_conf()'),'t');
   let sslReady=false;
   for(let n=0;n<40;n++){
    if(sql('SHOW ssl')==='on'){sslReady=true;break}
    await delay(100);
   }
   assert.equal(sslReady,true,'Disposable PostgreSQL TLS not ready');
   execFileSync(process.execPath,['--test','scripts/dev/b00106-successor-registry-pg.qa.mjs'],{
    stdio:'inherit',timeout:60000,env:{PATH:process.env.PATH,NODE_ENV:'test',APP_ENV:'development',
     B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true',B00106_SUCCESSOR_TEST_CA_PEM:readFileSync(cert,'utf8'),
     B00106_SUCCESSOR_TEST_DSN:'postgres://postgres@127.0.0.1:'+pgPort+'/b00106_successor_registry_qa'}});
  }finally{rmSync(tlsDir,{recursive:true,force:true})}
 }
 sql('CREATE TABLE IF NOT EXISTS ai_tasks(id INTEGER PRIMARY KEY)');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql','20261130_dev_batch_dispatch_outbox.sql']){
  run('cp','artifacts/api-server/migrations/'+file,name+':/tmp/'+file);run(...postgresTcpArgs(name,'-f','/tmp/'+file));
 }
 if(nextIntentEnabled){
  run('cp','scripts/dev/b00107-sequential-outbox-review-candidate.sql',name+':/tmp/b00107-review.sql');
  run(...postgresTcpArgs(name,'-f','/tmp/b00107-review.sql'));
 }
 sql("CREATE SCHEMA ai_task_bridge; CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text NOT NULL,external_id text NOT NULL,idempotency_key text NOT NULL,title text NOT NULL,status text NOT NULL DEFAULT 'QUEUED',owner text,lease_token uuid,lease_until timestamptz,callback_id text,result_summary text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),callback_received_at timestamptz,result_verified_at timestamptz,source_session_id text,UNIQUE(source,idempotency_key)); CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE NOT NULL,kind text NOT NULL,sender text NOT NULL,payload jsonb,received_at timestamptz DEFAULT now());");
 sql("INSERT INTO autonomous_batches(id,company_id,label) VALUES('"+batchId+"','default','Disposable B006 solution fixture')");
 for(let i=1;i<=12;i++){const key='B001-'+String(i).padStart(2,'0');sql("INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence) VALUES('"+batchId+"','"+key+"','Synthetic fixture "+key+"','"+(i<=5?'PASS':'PENDING')+"','historical fixture checkpoint','[\"historical fixture evidence\"]')");}
 await start(false);
 await check('generic registration rejects reserved successor identities even while B6 is disabled',async()=>{
  const otherBatch=randomUUID(),key='b00106-successor:'+randomUUID(),child=key+':'+randomUUID();
  const before=rows('SELECT * FROM ai_task_bridge.jobs ORDER BY id');
  for(const [source,externalId,idempotencyKey] of [
   ['OPENCLAW',child,'ordinary-key'],['OPENCLAW','ordinary-external',key],
   ['AI_CORE',child.toUpperCase(),'ordinary-key'],['OPENCLAW','batch:'+otherBatch+':job:B001-06','ordinary-key'],
   ['OPENCLAW',('batch:'+batchId+':job:'+jobKey).toLowerCase(),'ordinary-key']
  ]){
   const reply=await call('POST','/bridge/jobs',{source,externalId,idempotencyKey,title:'Synthetic reserved namespace'},producerHeader);
   assert.equal(reply.status,409);assert.equal(reply.data.error,'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED');
  }
  assert.deepEqual(rows('SELECT * FROM ai_task_bridge.jobs ORDER BY id'),before);
 });
 await check('generic endpoints cannot mutate a reserved bridge, including duplicate event replay',async()=>{
  // Seed only this disposable test database; a reserved row is not actually
  // registered by an application API and has no genuine Owner approval.
  const child=randomUUID(),lease=randomUUID(),key='b00106-successor:'+randomUUID();
  const callback='fixture-successor:'+child,path='/bridge/jobs/'+child,prior='fixture-reservation:'+child;
  sql("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until) VALUES("+
    [child,'OPENCLAW',key+':'+child,key,'Reserved fixture','RUNNING','gpt02-dev',lease].map(quote).join(',')+",clock_timestamp()+interval '5 minutes')");
  sql("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES("+
    [child,prior,'SUCCESSOR_RESERVED_FIXTURE','fixture','{}'].map(quote).join(',')+")");
  const state=()=>({jobs:rows("SELECT * FROM ai_task_bridge.jobs WHERE id="+quote(child)),
   events:rows("SELECT * FROM ai_task_bridge.job_events WHERE job_id="+quote(child)+" ORDER BY id")});
  const running=state();
  for(const id of ['new-result',prior]){
   assert.equal((await call('POST',path+'/result',{eventId:id,owner:'gpt02-dev',leaseToken:lease,callbackId:callback,resultSummary:'fixture'},producerHeader)).status,409);
   assert.equal((await call('POST',path+'/fail',{eventId:id,owner:'gpt02-dev',leaseToken:lease,reason:'fixture'},producerHeader)).status,409);
  }
  assert.equal((await call('POST',path+'/renew',{owner:'gpt02-dev',leaseToken:lease,leaseSeconds:900},producerHeader)).status,409);
  assert.deepEqual(state(),running);
  sql("UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id="+quote(callback)+" WHERE id="+quote(child));
  const waiting=state();
  for(const eventId of ['new-ack',prior]){
   assert.equal((await call('POST',path+'/ack',{eventId,callbackId:callback,receiver:'fixture-receiver',accepted:true},receiverHeader)).status,409);
  }
  assert.deepEqual(state(),waiting);
  sql("UPDATE ai_task_bridge.jobs SET status='QUEUED',lease_until=NULL,lease_token=NULL,callback_id=NULL WHERE id="+quote(child));
  const queued=state();
  assert.equal((await call('POST',path+'/claim',{owner:'gpt02-dev',leaseSeconds:900},producerHeader)).status,409);
  assert.deepEqual(state(),queued);
  sql("DELETE FROM ai_task_bridge.job_events WHERE job_id="+quote(child));
  sql("DELETE FROM ai_task_bridge.jobs WHERE id="+quote(child));
 });
 await check('default-off functional routes and UUID-case progress guards preserve every batch row',async()=>{
  const before=batchRows();assert.deepEqual((await call('GET',jobPath+'/openai-solution-admission')).data,{enabled:false,proposal:true,predecessorReady:false,config:null});
  for(const suffix of ['openai-solution-preflight','openai-solution-failure','openai-solution-claim','openai-solution-plan','openai-solution-result'])assert.equal((await call(suffix.endsWith('preflight')?'GET':'POST',workerPath(suffix),suffix.endsWith('preflight')?undefined:{},producerHeader)).status,404);
  for(const id of [batchId,batchId.toUpperCase(),'CcA69BbA-0582-474b-aec8-1c478afbf09e']){
   const path=jobPath.replace(batchId,id);assert.equal((await call('PATCH',path,{status:'PASS',evidence:['attempted fixture bypass'],checkpoint:'fabricated'})).status,409);
   assert.ok([404,409].includes((await call('POST',path+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'})).status));
  }
  assert.deepEqual(batchRows(),before);
 });
 await stop();await start(true);
 await check('B5 must be functionally complete; Owner and producer authentication remain separate',async()=>{
  const admission=await call('GET',jobPath+'/openai-solution-admission');assert.equal(admission.data.enabled,false);assert.equal(admission.data.predecessorReady,false);
  assert.equal((await call('GET',workerPath('openai-solution-preflight'),undefined,producerHeader)).data.error,'B00106_B00105_FUNCTIONAL_COMPLETE_REQUIRED');
  assert.equal((await call('GET',jobPath+'/openai-solution-admission',undefined,{})).status,401);assert.equal((await call('GET',jobPath+'/openai-solution-admission',undefined,owner('staff'))).status,403);
  assert.equal((await call('GET',jobPath+'/openai-solution-admission?companyId=other')).status,404);
  assert.equal((await call('POST',workerPath('openai-solution-claim'),{},receiverHeader)).status,401);
  assert.equal((await call('POST',workerPath('openai-solution-claim').replace(jobKey,'B001-07'),{},producerHeader)).status,404);
 });
 setB5(true);const preserved=batchRows().filter(j=>j.job_key!==jobKey);
 assert.equal((await call('GET',jobPath+'/openai-solution-admission')).data.enabled,true);
 const externalId='batch:'+batchId+':job:'+jobKey,registration=await call('POST','/bridge/jobs',{source:'OPENCLAW',externalId,idempotencyKey:externalId,title:'Disposable bounded OpenAI solution'},producerHeader);
 assert.equal(registration.status,201,JSON.stringify(registration));const bridgeId=registration.data.task.id,scope=scopeFor(bridgeId),callback=scope.callbackId,bridgePath='/bridge/jobs/'+bridgeId;
 await check('exact existing bridge link and delivered outbox are prerequisites to the one normal claim',async()=>{
  for(const body of [{bridgeJobId:bridgeId,callbackId:'wrong'}, {bridgeJobId:bridgeId,callbackId:callback}]){
   const path=body.callbackId==='wrong'?jobPath:jobPath.replace(batchId,batchId.toUpperCase());assert.equal((await call('POST',path+'/bridge-link',body)).status,400);
  }
  assert.equal((await call('POST',jobPath+'/bridge-link',{bridgeJobId:bridgeId,callbackId:callback})).status,200);
  assert.equal((await call('POST',bridgePath+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader)).status,409);
  assert.equal(sql("SELECT autonomous_batch_enqueue_verified_successor('"+batchId+"','B001-05','B001-06')"),'t');
  const dispatch=await call('POST',workerPath('dispatch-claim'),{leaseSeconds:180},producerHeader);assert.equal(dispatch.status,200,JSON.stringify(dispatch));
  assert.equal((await call('POST',workerPath('dispatch-confirm'),{leaseToken:dispatch.data.leaseToken},producerHeader)).status,200);
  assert.equal((await call('POST',bridgePath+'/claim',{owner:'other',leaseSeconds:600},producerHeader)).status,409);
 });
 await stop();await start(false);
 assert.equal((await call('POST',bridgePath+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader)).status,409,'disabled B6 cannot be claimed even after dispatch');
 await stop();await start(true);
 setB5(false);assert.equal((await call('POST',bridgePath+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader)).status,409);setB5(true);
 const normalClaims=await Promise.all([call('POST',bridgePath+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader),call('POST',bridgePath+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader)]);
 assert.deepEqual(normalClaims.map(r=>r.status).sort(),[200,409],JSON.stringify(normalClaims));const normal=normalClaims.find(r=>r.status===200).data.task;
 const initial=initialFixture({scope,task:normal}),failureBody={workerRun:initial.workerRun,observation:initial.observation,leaseToken:normal.lease_token};
 await check('generic failure, result, renewal and progress cannot bypass B6 proof admission',async()=>{
  const before=job(),events=rows('SELECT * FROM ai_task_bridge.job_events ORDER BY id'),lease=sql("SELECT lease_until FROM ai_task_bridge.jobs WHERE id='"+bridgeId+"'");
  assert.equal((await call('POST',bridgePath+'/fail',{eventId:'synthetic-bypass-fail',owner:'gpt02-dev',leaseToken:normal.lease_token,reason:'FAILED'},producerHeader)).status,409);
  assert.equal((await call('POST',bridgePath+'/result',{eventId:'synthetic-bypass-result',owner:'gpt02-dev',leaseToken:normal.lease_token,callbackId:callback,resultSummary:'PASS'},producerHeader)).status,409);
  assert.equal((await call('POST',bridgePath+'/renew',{owner:'gpt02-dev',leaseToken:normal.lease_token,leaseSeconds:900},producerHeader)).status,409);
  assert.equal((await call('PATCH',jobPath.replace(batchId,batchId.toUpperCase()),{status:'FAILED',evidence:[]})).status,409);
  assert.deepEqual(job(),before);assert.deepEqual(rows('SELECT * FROM ai_task_bridge.job_events ORDER BY id'),events);assert.equal(sql("SELECT lease_until FROM ai_task_bridge.jobs WHERE id='"+bridgeId+"'"),lease);
 });
 await check('tool-free narrative failure, stale artifact, future observation and changed lease expiry are rejected',async()=>{
  const noExec=structuredClone(failureBody);noExec.workerRun.result.meta.agentMeta.terminalReceipt.successfulToolNames=[];
  assert.equal((await call('POST',workerPath('openai-solution-failure'),noExec,producerHeader)).status,409);
  for(const at of [new Date(Date.parse(initial.report.release.issuedAt)-6000).toISOString(),new Date(Date.now()+60000).toISOString()]){
   const changed=payloadChange(failureBody,(report,value)=>{const artifact=JSON.parse(value.observation.artifactBytes);artifact.recordedAt=at;value.observation.artifactBytes=canonicalJson(artifact)+'\n';report.artifact.sha256=evidenceHash(value.observation.artifactBytes);});
   assert.equal((await call('POST',workerPath('openai-solution-failure'),changed,producerHeader)).status,409);
  }
  const changed=payloadChange(failureBody,report=>{report.release.leaseExpiresAt=new Date(Date.parse(report.release.leaseExpiresAt)-1000).toISOString();rehashRelease(report.release);});
  assert.equal((await call('POST',workerPath('openai-solution-failure'),changed,producerHeader)).status,409);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='WORKER_FAILED'"),'0');assert.equal(job().status,'PENDING');
 });
 let failure;
 await check('one actual failed attempt and its checkpoint commit atomically with exact replay',async()=>{
  const responses=await Promise.all([call('POST',workerPath('openai-solution-failure'),failureBody,producerHeader),call('POST',workerPath('openai-solution-failure'),failureBody,producerHeader)]);
  assert.deepEqual(responses.map(r=>r.status),[200,200],JSON.stringify(responses));assert.deepEqual(responses.map(r=>r.data.duplicate).sort(),[false,true]);failure=responses[0].data.proof;
  assert.equal(job().status,'FAILED');assert.equal(job().evidence[0],'historical fixture evidence');assert.equal(failure.native.runId,initial.workerRun.runId);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='WORKER_FAILED'"),'1');assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind IN ('RESULT_RECORDED','CALLBACK_ACK')"),'0');
  assert.equal((await call('POST',workerPath('openai-solution-failure'),{...failureBody,leaseToken:randomUUID()},producerHeader)).status,409);
 });
 let task;
 await check('natural old-lease expiry and one remedial claim are required on the same original job',async()=>{
  assert.equal((await call('GET',workerPath('openai-solution-preflight'),undefined,producerHeader)).data.recoveryEligible,false);
  assert.equal((await call('POST',workerPath('openai-solution-claim'),{leaseSeconds:900},producerHeader)).status,409);
  // Only this disposable Docker database changes its test clock. Live operation waits natural expiry.
  sql("UPDATE ai_task_bridge.jobs SET lease_until=now()-interval '1 second' WHERE id='"+bridgeId+"'");
  assert.equal((await call('POST',bridgePath+'/claim',{owner:'gpt02-dev',leaseSeconds:600},producerHeader)).status,409);
  assert.equal((await call('POST',workerPath('openai-solution-claim'),{leaseSeconds:600.5},producerHeader)).status,400);
  const responses=await Promise.all([call('POST',workerPath('openai-solution-claim'),{leaseSeconds:900},producerHeader),call('POST',workerPath('openai-solution-claim'),{leaseSeconds:900},producerHeader)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409],JSON.stringify(responses));task=responses.find(r=>r.status===200).data.task;
  assert.equal(task.id,bridgeId);assert.equal(task.owner,'gpt02-dev');assert.notEqual(task.lease_token,normal.lease_token);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.jobs WHERE external_id="+quote(externalId)),'1');
 });
 const solver=solverFixture(failure,{task}),solverBody={workerRun:solver.workerRun,observation:solver.observation,leaseToken:task.lease_token};let solution;
 await check('OpenAI solver plan is allowlisted, stored once, and cannot substitute commands or original failure',async()=>{
  for(const change of [report=>{report.solution.action='RUN_SHELL';},report=>{report.solution.command='arbitrary';},report=>{report.solution.failureProofHash='e'.repeat(64);}])assert.equal((await call('POST',workerPath('openai-solution-plan'),payloadChange(solverBody,change),producerHeader)).status,409);
  assert.equal((await call('POST',workerPath('openai-solution-plan'),{...solverBody,leaseToken:normal.lease_token},producerHeader)).status,409);
  const recorded=await call('POST',workerPath('openai-solution-plan'),solverBody,producerHeader);assert.equal(recorded.status,200,JSON.stringify(recorded));solution=recorded.data.proof;
  assert.equal(solution.solutionBytes,solver.observation.solutionBytes);assert.equal(solution.solutionHash,evidenceHash(solution.solutionBytes));
  const replay=await call('POST',workerPath('openai-solution-plan'),solverBody,producerHeader);assert.equal(replay.status,200);assert.equal(replay.data.duplicate,true);
  assert.equal((await call('POST',workerPath('openai-solution-plan'),payloadChange(solverBody,report=>{report.solution.rationale='Changed synthetic plan';}),producerHeader)).status,409);
 });
 const execution=executionFixture(failure,solution,{task}),resultBody={workerRun:execution.workerRun,observation:execution.observation,leaseToken:task.lease_token};let executionProof;
 await check('executor must use the exact saved solver file, actual exec provenance and current phase release',async()=>{
  const noExec=structuredClone(resultBody);noExec.workerRun.result.meta.agentMeta.terminalReceipt.successfulToolNames=['read'];
  const changedPlan={...resultBody,observation:{...resultBody.observation,solutionBytes:resultBody.observation.solutionBytes+' '}};
  for(const body of [noExec,changedPlan,{...resultBody,leaseToken:normal.lease_token},payloadChange(resultBody,report=>{report.solutionHash='e'.repeat(64);})])assert.equal((await call('POST',workerPath('openai-solution-result'),body,producerHeader)).status,409);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='RESULT_RECORDED'"),'0');
  const recorded=await call('POST',workerPath('openai-solution-result'),resultBody,producerHeader);assert.equal(recorded.status,200,JSON.stringify(recorded));assert.equal(recorded.data.status,'WAITING_FOR_ACK');executionProof=recorded.data.proof;
  const replay=await call('POST',workerPath('openai-solution-result'),resultBody,producerHeader);assert.equal(replay.status,200);assert.equal(replay.data.duplicate,true);assert.equal(replay.data.receiptId,recorded.data.receiptId);
  assert.equal(job().status,'FAILED');assert.equal((await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'})).status,409);
  assert.ok(!JSON.stringify(rows('SELECT payload FROM ai_task_bridge.job_events')).includes(task.lease_token));
 });
 const preflight=(await call('GET',workerPath('openai-solution-preflight'),undefined,producerHeader)).data;
 const ack=receiverAck({preflight,observed:{initial,solve:solver,execute:execution},receiver:'synthetic-independent-receiver'});
 await check('generic ACK cannot bypass post-native nonce custody even with receiver credential or replay ID',async()=>{
  // Disposable PostgreSQL fixture only. The signed post-native path is not
  // activated here; this marker is deliberately simulated to test denial.
  sql("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES('"+
   bridgeId+"','synthetic-b00106-postnative-nonce-guard','B00106_POSTNATIVE_NONCE_USED',"+
   "'synthetic-test-custody','{}'::jsonb)");
  const denial=await call('POST',bridgePath+'/ack',ack,receiverHeader);
  assert.equal(denial.status,409,JSON.stringify(denial));
  assert.equal(denial.data.error,'B00106_POSTNATIVE_INDEPENDENT_ACK_REQUIRED');
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'"),'0');
  assert.equal(sql("SELECT status FROM ai_task_bridge.jobs WHERE id='"+bridgeId+"'"),'WAITING_FOR_ACK');
  // Remove only the synthetic marker. The legacy path must remain unchanged.
  sql("DELETE FROM ai_task_bridge.job_events WHERE event_id='synthetic-b00106-postnative-nonce-guard'");
 });
 await check('separate receiver verifies all phases; producer ACK is denied and ACK alone cannot set batch PASS',async()=>{
  assert.equal((await call('POST',bridgePath+'/ack',ack,producerHeader)).status,401);assert.equal((await call('POST',bridgePath+'/ack',ack,receiverHeader)).status,200);assert.equal(job().status,'FAILED');
 });
 await check('generic receiver cannot replay an already accepted ACK after post-native nonce appears',async()=>{
  sql("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES('"+
   bridgeId+"','synthetic-b00106-postnative-late-marker','B00106_POSTNATIVE_NONCE_USED',"+
   "'synthetic-test-custody','{}'::jsonb)");
  const denied=await call('POST',bridgePath+'/ack',ack,receiverHeader);
  assert.equal(denied.status,409,JSON.stringify(denied));
  assert.equal(denied.data.error,'B00106_POSTNATIVE_INDEPENDENT_ACK_REQUIRED');
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'"),'1');
  assert.equal(job().status,'FAILED');
  sql("DELETE FROM ai_task_bridge.job_events WHERE event_id='synthetic-b00106-postnative-late-marker'");
 });
 await check('Owner rejects audit-only acceptance, tampered history and original worker as receiver',async()=>{
  assert.equal((await call('POST',jobPath+'/accept-verified-bridge',{})).status,409);const evidence=job().evidence;
  const changed=[...evidence],index=changed.findIndex(x=>x.includes('B00106_SOLUTION_PROOF')),proof=JSON.parse(changed[index]);proof.solutionHash='f'.repeat(64);changed[index]=JSON.stringify(proof);
  sql("UPDATE autonomous_batch_jobs SET evidence="+quote(JSON.stringify(changed))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  assert.equal((await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE autonomous_batch_jobs SET evidence="+quote(JSON.stringify(evidence))+"::jsonb WHERE batch_id='"+batchId+"' AND job_key='"+jobKey+"'");
  sql("UPDATE ai_task_bridge.job_events SET sender='gpt02-dev' WHERE kind='CALLBACK_ACK'");assert.equal((await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'})).status,409);
  sql("UPDATE ai_task_bridge.job_events SET sender='synthetic-independent-receiver' WHERE kind='CALLBACK_ACK'");
 });
 if(nextIntentEnabled)await check('synthetic outbox insertion failure rolls back Owner acceptance and leaves no successor intent',async()=>{
  const before=batchRows();
  sql("ALTER TABLE autonomous_batch_dispatch_outbox ADD CONSTRAINT synthetic_next_intent_failure CHECK(job_key<>'B001-07')");
  try{
   const denied=await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'});
   assert.equal(denied.status,503,JSON.stringify(denied));
   assert.deepEqual(batchRows(),before);
   assert.equal(sql("SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='"+batchId+"' AND job_key='B001-07'"),'0');
  }finally{sql("ALTER TABLE autonomous_batch_dispatch_outbox DROP CONSTRAINT synthetic_next_intent_failure");}
 });
 await check('exact functional receipt chain completes once, retains failure history, and preserves B5 and other jobs',async()=>{
  assert.equal(sql("SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='"+batchId+"' AND job_key='B001-07'"),'0');
  const history=job().evidence,result=await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'});assert.equal(result.status,200,JSON.stringify(result));assert.equal(result.data.acceptanceKind,'FUNCTIONAL');
  const completed=job();assert.equal(completed.status,'PASS');assert.match(completed.checkpoint,/^FUNCTIONAL_COMPLETE_B00106 /);assert.deepEqual(completed.evidence.slice(0,history.length),history);
  const replay=await call('POST',jobPath+'/accept-verified-bridge',{acceptanceKind:'FUNCTIONAL'});assert.equal(replay.status,200);assert.equal(replay.data.alreadyAccepted,true);assert.deepEqual(job(),completed);
  // B5 fixture gate was temporarily toggled without touching its updated_at or linkage.
  assert.deepEqual(batchRows().filter(j=>j.job_key!==jobKey),preserved);
  assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='JOB_CLAIMED'"),'2');
  for(const kind of ['WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK'])assert.equal(sql("SELECT count(*) FROM ai_task_bridge.job_events WHERE kind="+quote(kind)),'1');
  assert.equal(sql("SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='"+batchId+"' AND job_key='B001-07'"),nextIntentEnabled?'1':'0');
  assert.equal(result.data.nextJobIntentQueued,nextIntentEnabled?true:undefined);
  if(nextIntentEnabled){
   assert.equal(sql("SELECT status||':'||trigger_job_key FROM autonomous_batch_dispatch_outbox WHERE batch_id='"+batchId+"' AND job_key='B001-07'"),'PENDING:B001-06');
   assert.equal(sql("SELECT count(*) FROM ai_task_bridge.jobs WHERE external_id='batch:"+batchId+":job:B001-07'"),'0');
   console.log('B00107_ACCEPTED_EVENT_INTENT_FIXTURE_PASS: exact acceptance creates one pending intent; replay no duplicate; no B00107 worker or bridge');
  }
 });
 console.log('B00106_OPENAI_SOLUTION_HTTP_POSTGRES16_FIXTURE_PASS checks='+checks+' liveBatchTouched=false realOpenClawExecuted=false runtimeAdmissionGranted=false');
}finally{await stop();try{run('rm','-f',name);}catch{}}
