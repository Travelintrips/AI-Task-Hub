import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';
import {findFixtureLoopbackPort,isDisposableLoopbackPortCollision} from './disposable-http-loopback.mjs';
import jwt from '../../artifacts/api-server/node_modules/jsonwebtoken/index.js';
const docker='docker', name=`batch-http-pg-${process.pid}`;
let httpPort;
let pgPort;
const secret='synthetic-batch-http-postgres-only-secret-long-enough';
let app;
const run=(...args)=>execFileSync(docker,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
try {
 run('run','-d','--rm','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 pgPort=parseDockerLoopbackPublishedPort(run('port',name,'5432/tcp'));
 let ready=false;for(let i=0;i<50;i++){try{run('exec',name,'pg_isready','-U','postgres');ready=true;break;}catch{await sleep(200);}}assert.ok(ready,'postgres not ready');
 let dbCreated=false;for(let i=0;i<50;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-c','CREATE TABLE ai_tasks(id INTEGER PRIMARY KEY)');dbCreated=true;break;}catch{await sleep(200);}}assert.ok(dbCreated,'postgres init did not complete');
 run('cp','artifacts/api-server/migrations/20261129_dev_autonomous_batches.sql',`${name}:/tmp/migration.sql`);
 // The official Postgres image briefly starts a bootstrap server, then restarts.
 // Retry ONLY connection/startup races; fail immediately on SQL/schema errors.
 let migrated=false;
 for(let i=0;i<50;i++){
  try {run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/migration.sql');migrated=true;break;}
  catch(error){
   const output=String(error?.stderr??'');
   if(!/connection to server|could not connect|the database system is starting up|server closed the connection/i.test(output))throw error;
   await sleep(200);
  }
 }
 assert.ok(migrated,'postgres migration connection did not become ready');
 // Disposable bridge ledger with the same identity and ACK columns used by the live API.
 run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-c',`CREATE SCHEMA ai_task_bridge;
 CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text NOT NULL,external_id text NOT NULL,idempotency_key text NOT NULL,title text NOT NULL,status text NOT NULL DEFAULT 'QUEUED',owner text,lease_token uuid,lease_until timestamptz,callback_id text,result_summary text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),callback_received_at timestamptz,result_verified_at timestamptz,source_session_id text,UNIQUE(source,idempotency_key));
 CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE NOT NULL,kind text NOT NULL,sender text NOT NULL,payload jsonb);`);
 run('cp','artifacts/api-server/migrations/20261130_dev_batch_bridge_identity.sql',`${name}:/tmp/bridge-map.sql`);
 run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/bridge-map.sql');
 run('cp','artifacts/api-server/migrations/20261130_dev_batch_dispatch_outbox.sql',`${name}:/tmp/dispatch-outbox.sql`);
 run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/dispatch-outbox.sql');
 const serverEnv={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',APP_ENV:'test',SESSION_SECRET:secret,DB_SSL:'false',DISABLE_BACKGROUND_SCHEDULERS:'true',RUN_STARTUP_MIGRATIONS:'false',SUPABASE_DATABASE_URL_DEV:`postgres://postgres@127.0.0.1:${pgPort}/postgres`,AI_TASK_BRIDGE_TOKEN:'synthetic-bridge-producer-token-never-real-20261130',AI_TASK_BRIDGE_ACK_TOKEN:'synthetic-bridge-receiver-token-never-real-20261130',AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED:'true',HOST:'127.0.0.1'};
 let online=false,serverLog='';
 for(let attempt=0;attempt<5&&!online;attempt++){
  httpPort=await findFixtureLoopbackPort();
  serverLog='';
  app=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env:{...serverEnv,PORT:String(httpPort)},stdio:['ignore','pipe','pipe']});
  app.stdout.setEncoding('utf8');app.stderr.setEncoding('utf8');
  app.stdout.on('data',chunk=>{serverLog=(serverLog+chunk).slice(-12000);});
  app.stderr.on('data',chunk=>{serverLog=(serverLog+chunk).slice(-12000);});
  const url=`http://127.0.0.1:${httpPort}/api/autonomous-batches`;
  for(let i=0;i<70;i++){
   if(app.exitCode!==null)break;
   try{const response=await fetch(url);if(response.status===401){online=true;break;}}
   catch{}
   await sleep(200);
  }
  if(online)break;
  if(app.exitCode!==null&&isDisposableLoopbackPortCollision({exitCode:app.exitCode,log:serverLog})){
   app=null;continue;
  }
  const exit=app.exitCode;
  if(exit===null){app.kill('SIGTERM');await sleep(100);if(app.exitCode===null)app.kill('SIGKILL');}
  assert.fail(`HTTP server not ready (exit=${exit}, port=${httpPort}): ${serverLog||'no startup output'}`);
 }
 assert.ok(online,'HTTP server not ready after bounded loopback bind retries');
 const url=`http://127.0.0.1:${httpPort}/api/autonomous-batches`;
 const token=(role,companyId)=>jwt.sign({id:1,email:'test@example.invalid',role,companyId,name:'Test'},secret,{expiresIn:'2m'});
 const call=async(method,path,role,companyId,body)=>{const r=await fetch(url+path,{method,headers:{Authorization:`Bearer ${token(role,companyId)}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{throw Error(`NON_JSON_RESPONSE ${method} ${path} HTTP ${r.status} ${raw.slice(0,900)}`)}return {status:r.status,data};};
 const jobs=Array.from({length:12},(_,i)=>({jobKey:`J${String(i+1).padStart(2,'0')}`,title:`Synthetic ${i+1}`}));
 const created=await call('POST','','super_admin','company-a',{label:'Batch 001',jobs});assert.equal(created.status,201,JSON.stringify(created));assert.equal(created.data.jobs.length,12);const id=created.data.batchId;
 const duplicate=await call('POST','','super_admin','company-a',{label:'Batch 001',jobs});assert.equal(duplicate.status,409);
 // Reserved B001-06 cannot be created through the ordinary registry, including aliases.
 for(const reserved of ['B001-06','b001-06',' B001-06 ']){
  const denied=await call('POST','','super_admin','company-a',{label:'Reserved synthetic test',jobs:[{jobKey:'J01',title:'Ordinary'},{jobKey:reserved,title:'Reserved'}]});
  assert.equal(denied.status,409,JSON.stringify(denied));assert.equal(denied.data.error,'B00106_DEDICATED_REGISTRATION_REQUIRED');
 }
 const reservedList=await call('GET','','super_admin','company-a');
 assert.ok(!reservedList.data.some(b=>b.label==='Reserved synthetic test'));
 const reservedPatch=await call('PATCH',`/${id}/jobs/B001-06`,'super_admin','company-a',{status:'PASS',evidence:['synthetic only']});
 assert.equal(reservedPatch.status,409);assert.equal(reservedPatch.data.error,'B00106_GUARDED_PROGRESS_REQUIRED');
 const reservedAccept=await call('POST',`/${id}/jobs/B001-06/accept-verified-bridge`,'super_admin','company-a',{});
 assert.equal(reservedAccept.status,409);assert.equal(reservedAccept.data.error,'B00106_DEDICATED_ACCEPTANCE_REQUIRED');
 console.log('B00106_RESERVED_HTTP_PASS: THREE_REGISTRATION_ALIASES_DENIED NO_PARTIAL_BATCH PATCH_DENIED ACCEPT_DENIED');

 const list=await call('GET','','super_admin','company-a');assert.equal(list.status,200);assert.equal(list.data[0].job_count,12);
 const hidden=await call('GET',`/${id}`,'super_admin','company-b');assert.equal(hidden.status,404);
 const bad=await call('PATCH',`/${id}/jobs/J01`,'super_admin','company-a',{status:'PASS',evidence:[]});assert.equal(bad.status,400);
 const updated=await call('PATCH',`/${id}/jobs/J01`,'super_admin','company-a',{status:'PASS',evidence:['synthetic test proof'],checkpoint:'verified',assignedWorker:'DELL'});assert.equal(updated.status,200);
 const detail=await call('GET',`/${id}`,'super_admin','company-a');assert.equal(detail.status,200);assert.equal(detail.data.jobs.length,12);assert.equal(detail.data.jobs.find(x=>x.job_key==='J01').status,'PASS');
 const list2=await call('GET','','super_admin','company-a');assert.equal(list2.data[0].pass_count,1);
 // Real HTTP safety gates for the new bridge-link and queue routes.
 const malformedLink=await call('POST',`/${id}/jobs/J02/bridge-link`,'super_admin','company-a',{bridgeJobId:'not-a-uuid',callbackId:'cb'});
 assert.equal(malformedLink.status,400,JSON.stringify(malformedLink));
 const wrongRoleLink=await call('POST',`/${id}/jobs/J02/bridge-link`,'staff','company-a',{bridgeJobId:'not-a-uuid',callbackId:'cb'});
 assert.equal(wrongRoleLink.status,403,JSON.stringify(wrongRoleLink));
 const queue=await fetch(`http://127.0.0.1:${httpPort}/api/bridge/dev/openclaw-batch-queue?batchId=${id}`,{headers:{Authorization:'Bearer synthetic-invalid-service-token'}});
 assert.equal(queue.status,401);
 const noAuthLink=await fetch(`${url}/${id}/jobs/J02/bridge-link`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 assert.equal(noAuthLink.status,401);
 console.log('BATCH_BRIDGE_HTTP_NEGATIVE_PASS: INVALID_LINK_400 ROLE_403 QUEUE_AUTH_401 LINK_AUTH_401');

 const workerUrl=`http://127.0.0.1:${httpPort}/api/autonomous-batches/dev/worker-readback/${id}`;
 const workerDisabled=await fetch(workerUrl,{headers:{Authorization:'Bearer synthetic-bridge-producer-token-never-real-20261130'}});
 assert.equal(workerDisabled.status,404);
 const workerAnonymous=await fetch(workerUrl);
 assert.equal(workerAnonymous.status,404);
 console.log('BATCH_WORKER_READBACK_HTTP_FAIL_CLOSED_PASS: FLAG_OFF_404 ANONYMOUS_404');
 const bridgeBase=`http://127.0.0.1:${httpPort}/api/bridge`;
 const bridgeCall=async(path,method,body,receiver=false)=>{const response=await fetch(bridgeBase+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+(receiver?'synthetic-bridge-receiver-token-never-real-20261130':'synthetic-bridge-producer-token-never-real-20261130')},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:await response.json()};};
 const externalId=`batch:${id}:job:J02`;
 const registered=await bridgeCall('/jobs','POST',{source:'OPENCLAW',externalId,idempotencyKey:`batch:${id}:J02`,title:'Synthetic 2'});
 assert.equal(registered.status,201,JSON.stringify(registered));
 const bridgeId=registered.data.task.id;
 const linked=await call('POST',`/${id}/jobs/J02/bridge-link`,'super_admin','company-a',{bridgeJobId:bridgeId,callbackId:'synthetic-callback-J02'});
 assert.equal(linked.status,200,JSON.stringify(linked));
 const repeat=await call('POST',`/${id}/jobs/J02/bridge-link`,'super_admin','company-a',{bridgeJobId:bridgeId,callbackId:'synthetic-callback-J02'});
 assert.equal(repeat.status,200,JSON.stringify(repeat));
 const queued=await bridgeCall(`/dev/openclaw-batch-queue?batchId=${id}`,'GET');
 // Queue discovery is tenant scoped to default; company-a must not leak.
 assert.equal(queued.status,200,JSON.stringify(queued));assert.equal(queued.data.jobs.length,0);

 // Outbox dispatch is authorized only after verified predecessor PASS.
 // Create the synthetic intent using the same database function as production code.
 const dispatchSql=(statement)=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',statement).trim();
 assert.equal(dispatchSql(`SELECT autonomous_batch_enqueue_verified_successor('${id}','J01','J02')`),'t');
 const leaseClaim=await bridgeCall(`/dev/batches/${id}/jobs/B001-02/dispatch-claim`,'POST',{leaseSeconds:180});
 assert.equal(leaseClaim.status,409,JSON.stringify(leaseClaim)); // wrong canonical key must fail closed

 // Canonical BNNN-NN key: a separate disposable batch with a verified predecessor.
 const canonical=await call('POST','','super_admin','company-a',{label:'Canonical Dispatch',jobs:[{jobKey:'B001-01',title:'Verified predecessor'},{jobKey:'B001-02',title:'Dispatch target'}]});
 assert.equal(canonical.status,201);
 const canonicalId=canonical.data.batchId;
 const marked=await call('PATCH',`/${canonicalId}/jobs/B001-01`,'super_admin','company-a',{status:'PASS',evidence:['synthetic-predecessor-proof']});
 assert.equal(marked.status,200);
 assert.equal(dispatchSql(`SELECT autonomous_batch_enqueue_verified_successor('${canonicalId}','B001-01','B001-02')`),'t');
 const canonicalExternal=`batch:${canonicalId}:job:B001-02`;
 const canonicalRegistered=await bridgeCall('/jobs','POST',{source:'OPENCLAW',externalId:canonicalExternal,idempotencyKey:`canonical:${canonicalId}:B001-02`,title:'Dispatch target'});
 assert.equal(canonicalRegistered.status,201,JSON.stringify(canonicalRegistered));
 const canonicalLinked=await call('POST',`/${canonicalId}/jobs/B001-02/bridge-link`,'super_admin','company-a',{bridgeJobId:canonicalRegistered.data.task.id,callbackId:'synthetic-canonical-callback'});
 assert.equal(canonicalLinked.status,200);
 const canonicalClaim=await bridgeCall(`/dev/batches/${canonicalId}/jobs/B001-02/dispatch-claim`,'POST',{leaseSeconds:180});
 assert.equal(canonicalClaim.status,200,JSON.stringify(canonicalClaim));
 const wrongConfirm=await bridgeCall(`/dev/batches/${canonicalId}/jobs/B001-02/dispatch-confirm`,'POST',{leaseToken:'33333333-3333-4333-8333-333333333333'});
 assert.equal(wrongConfirm.status,409);
 const goodConfirm=await bridgeCall(`/dev/batches/${canonicalId}/jobs/B001-02/dispatch-confirm`,'POST',{leaseToken:canonicalClaim.data.leaseToken});
 assert.equal(goodConfirm.status,200,JSON.stringify(goodConfirm));
 const replayConfirm=await bridgeCall(`/dev/batches/${canonicalId}/jobs/B001-02/dispatch-confirm`,'POST',{leaseToken:canonicalClaim.data.leaseToken});
 assert.equal(replayConfirm.status,409);
 console.log('BATCH_DISPATCH_HTTP_PASS: VERIFIED_SUCCESSOR CLAIM_200 WRONG_TOKEN_409 CONFIRM_200 REPLAY_409');
 const queueKey=await bridgeCall(`/dev/batches/${id}/jobs/J02/dispatch-claim`,'POST',{leaseSeconds:180});
 assert.equal(queueKey.status,400,JSON.stringify(queueKey)); // only BNNN-NN keys admitted
 const claimed=await bridgeCall(`/jobs/${bridgeId}/claim`,'POST',{owner:'synthetic-openclaw-worker',leaseSeconds:180});
 assert.equal(claimed.status,200,JSON.stringify(claimed));
 const lease=claimed.data.task.lease_token;
 const result=await bridgeCall(`/jobs/${bridgeId}/result`,'POST',{eventId:`synthetic-result:${bridgeId}`,owner:'synthetic-openclaw-worker',leaseToken:lease,callbackId:'synthetic-callback-J02',resultSummary:'Synthetic worker completed'});
 assert.equal(result.status,202,JSON.stringify(result));assert.equal(result.data.status,'WAITING_FOR_ACK');
 const ack=await bridgeCall(`/jobs/${bridgeId}/ack`,'POST',{eventId:`synthetic-ack:${bridgeId}`,callbackId:'synthetic-callback-J02',receiver:'synthetic-independent-receiver',accepted:true},true);
 assert.equal(ack.status,200,JSON.stringify(ack));assert.equal(ack.data.status,'COMPLETED');
 console.log('BATCH_BRIDGE_HTTP_LIFECYCLE_PASS: REGISTER_201 LINK_200 REPLAY_200 TENANT_QUEUE_EMPTY CLAIM_200 RESULT_202 ACK_200');

 console.log('BATCH_HTTP_POSTGRES16_INTEGRATION_PASS: CREATE_12 DUPLICATE_409 LIST_12 TENANT_404 EVIDENCE_400 UPDATE_200 READBACK_12 PASS_COUNT_1');
} finally {if(app){app.kill('SIGTERM');await sleep(250);if(app.exitCode===null)app.kill('SIGKILL');}try{run('rm','-f',name);}catch{}}
