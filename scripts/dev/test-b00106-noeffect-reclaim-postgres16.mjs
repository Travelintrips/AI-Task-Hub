// Disposable PostgreSQL16 + loopback HTTP only. No live DB, OpenClaw, or provider.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import jwt from '../../artifacts/api-server/node_modules/jsonwebtoken/index.js';
import {CONFIG} from './b00106-evidence-fixture.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA,B006_RECLAIM_SOURCE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {postgresTcpArgs,waitForPostgresTcp,parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';
const name='b00106-noeffect-reclaim-fixture-'+process.pid;
let pgPort; // Assigned atomically by Docker, never guess a host port.
let httpPort,base;
const producer='synthetic-b006-noeffect-producer-never-real';
const ack='synthetic-b006-noeffect-ack-never-real';
const recovery='synthetic-b006-noeffect-recovery-never-real';
const session='synthetic-b006-noeffect-jwt-never-real';
const findLoopbackPort=()=>new Promise((resolve,reject)=>{
 const sock=createServer();sock.once('error',reject);
 sock.listen(0,'127.0.0.1',()=>{const address=sock.address();
   sock.close(err=>err?reject(err):resolve(address.port));
 });
});
const key='/autonomous-batches/'+B006_RECLAIM_BATCH+'/jobs/B001-06';
const worker='/bridge/dev/batches/'+B006_RECLAIM_BATCH+'/jobs/B001-06';
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']});
const sql=q=>run(...postgresTcpArgs(name,'-At','-c',q)).trim();
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const rows=q=>JSON.parse(sql("SELECT coalesce(json_agg(t),'[]'::json) FROM ("+q+") t"));
const hash=s=>createHash('sha256').update(s).digest('hex');
const jwtOwner=role=>({Authorization:'Bearer '+jwt.sign({id:1,email:'owner-fixture@example.invalid',name:'Fixture Owner',role,companyId:'default'},session,{expiresIn:'10m'})});
const token={Authorization:'Bearer '+producer},custodian={'x-ai-task-recovery-token':recovery};
let server,logs='';
async function call(method,path,data,headers={}){
 const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},...(data===undefined?{}:{body:JSON.stringify(data)}),signal:AbortSignal.timeout(10000)});
 const raw=await response.text();let body={};try{body=JSON.parse(raw)}catch{body={raw:raw.slice(0,100)}}
 return {status:response.status,body};
}
async function start(on){
 // GitHub runners may have another fixture on an arbitrary high port.
 // Ask the OS for a currently free loopback port, then retry *only* on EADDRINUSE.
 for(let bindAttempt=0;bindAttempt<4;bindAttempt++){
  logs='';
  httpPort=await findLoopbackPort();
  base='http://127.0.0.1:'+httpPort+'/api';
 const env={PATH:process.env.PATH,NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:session,DB_SSL:'false',DB_POOL_MAX:'4',
 DISABLE_BACKGROUND_SCHEDULERS:'true',SUPABASE_DATABASE_URL_DEV:'postgres://postgres@127.0.0.1:'+pgPort+'/postgres',
 AI_TASK_BRIDGE_TOKEN:producer,AI_TASK_BRIDGE_ACK_TOKEN:ack,
 AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED:'true',AI_TASK_DEV_BATCH_RECOVERY_ENABLED:'true',
 AI_TASK_DEV_BATCH_RECOVERY_TOKEN:recovery,AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID:'gpt02-dev-recovery',
 AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID:B006_RECLAIM_BATCH,
 HOST:'127.0.0.1',PORT:String(httpPort),
 AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_PROJECT_REF:'xssrfshdrtdfupgqwfdw',
 AI_TASK_DEV_B00106_RELEASE_ID:CONFIG.releaseId,AI_TASK_DEV_B00106_SOURCE_COMMIT:B006_RECLAIM_SOURCE,
 AI_TASK_DEV_B00106_OPENAI_MODEL:CONFIG.model,AI_TASK_DEV_B00106_NODE_BIN:CONFIG.node,
 AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED:on?'true':'false',AI_TASK_DEV_B00106_RETRY1_ENABLED:on?'true':'false',AI_TASK_DEV_B00106_POSTNATIVE_ENABLED:on?'true':'false',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:on?'true':'false'};
 server=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env,stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',b=>logs=(logs+b.toString()).slice(-4000));
 server.stderr.on('data',b=>logs=(logs+b.toString()).slice(-4000));
  let online=false;
  for(let i=0;i<100;i++){
   if(server.exitCode!==null)break;
   try{if((await call('GET','/autonomous-batches')).status===401){online=true;break}}catch{}
   await delay(150);
  }
  if(online)return;
  const collided=server.exitCode!==null&&/EADDRINUSE/.test(logs);
  if(collided){server=null;continue;}
  throw Error('API failed readiness '+logs);
 }
 throw Error('Isolated fixture could not bind loopback after four bounded attempts');
}
async function stop(){if(server){server.kill('SIGTERM');await delay(250);if(server.exitCode===null){server.kill('SIGKILL');await delay(100)}server=null}}
let tests=0;
async function check(label,cb){await cb();console.log('PASS '+label);tests++}
try{
 run('image','inspect','postgres:16-alpine','--format','{{.Id}}');
 run('run','-d','--rm','--name',name,'-p','127.0.0.1::5432','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 pgPort=parseDockerLoopbackPublishedPort(run('port',name,'5432/tcp'));
 await waitForPostgresTcp(name);
 sql('CREATE TABLE IF NOT EXISTS ai_tasks(id INTEGER PRIMARY KEY)');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql','20261130_dev_batch_dispatch_outbox.sql']){
  run('cp','artifacts/api-server/migrations/'+file,name+':/tmp/'+file);
  run(...postgresTcpArgs(name,'-f','/tmp/'+file));
 }
 sql("CREATE SCHEMA ai_task_bridge; CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source text NOT NULL,external_id text NOT NULL,idempotency_key text NOT NULL,title text NOT NULL,status text NOT NULL DEFAULT 'QUEUED',owner text,lease_token uuid,lease_until timestamptz,callback_id text,result_summary text,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),callback_received_at timestamptz,result_verified_at timestamptz,source_session_id text,UNIQUE(source,idempotency_key)); CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id),event_id text UNIQUE NOT NULL,kind text NOT NULL,sender text NOT NULL,payload jsonb,received_at timestamptz DEFAULT now());");
 sql("INSERT INTO autonomous_batches(id,company_id,label) VALUES('"+B006_RECLAIM_BATCH+"','default','Disposable B006 reclaim fixture')");
 for(const [k,status] of [['B001-05','PASS'],['B001-06','PENDING']]){
  sql("INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,checkpoint,evidence) VALUES('"+B006_RECLAIM_BATCH+"','"+k+"','Fixture "+k+"','"+status+"','historical fixture checkpoint',"+quote(JSON.stringify(status==='PASS'?['historical fixture evidence']:[]))+"::jsonb)");
 }
 sql("UPDATE autonomous_batch_jobs SET checkpoint='FUNCTIONAL_COMPLETE_B00105 synthetic fixture', evidence="+quote(JSON.stringify([JSON.stringify({kind:'B00105_FUNCTIONAL_ACCEPTANCE',synthetic:true})]))+"::jsonb WHERE job_key='B001-05'");
 await start(false);
 await check('disabled by default all three routes return 404',async()=>{
  for(const [route,h] of [[worker+'/no-effect-verify',custodian],[key+'/no-effect-reclaim-approve',jwtOwner('super_admin')],[worker+'/no-effect-reclaim',token]]){
   assert.equal((await call('POST',route,{},h)).status,404);
  }
 });
 const disabledReadback=await call('GET',key+'/no-effect-reclaim-readiness',undefined,jwtOwner('super_admin'));
 assert.equal(disabledReadback.status,200);assert.equal(disabledReadback.body.readiness,'DISABLED');
 const postnativeDisabled=await call('GET',key+'/postnative-readiness',undefined,jwtOwner('super_admin'));
 assert.equal(postnativeDisabled.status,200);
 assert.equal(postnativeDisabled.body.readiness,'POSTNATIVE_DISABLED');
 assert.equal((await call('POST',worker+'/postnative-custodian-verify',{},custodian)).status,404);
 assert.equal((await call('POST',worker+'/postnative-claim',{},token)).status,404);
 const retryDisabled=await call('GET',key+'/no-effect-retry1-readiness',undefined,jwtOwner('super_admin'));
 assert.equal(retryDisabled.status,200);assert.equal(retryDisabled.body.readiness,'RETRY_DISABLED');
 for(const [route,h] of [[worker+'/no-effect-retry1-verify',custodian],
   [key+'/no-effect-retry1-owner-approve',jwtOwner('super_admin')],
   [worker+'/no-effect-retry1-claim',token]]) {
   assert.equal((await call('POST',route,{},h)).status,404);
 }
 await stop(); await start(true);
 const external='batch:'+B006_RECLAIM_BATCH+':job:B001-06';
 const id=B006_RECLAIM_BRIDGE,callback=B006_RECLAIM_CALLBACK;
 sql("INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status) VALUES('"+id+"','OPENCLAW',"+quote(external)+","+quote(external)+",'Synthetic fixed B006 reclaim fixture','QUEUED')");
 sql("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender) VALUES('"+id+"','created:"+id+"','JOB_CREATED','OPENCLAW')");
 assert.equal((await call('POST',key+'/bridge-link',{bridgeJobId:id,callbackId:callback},jwtOwner('super_admin'))).status,200);
 assert.equal(sql("SELECT autonomous_batch_enqueue_verified_successor('"+B006_RECLAIM_BATCH+"','B001-05','B001-06')"),'t');
 const d=await call('POST',worker+'/dispatch-claim',{leaseSeconds:180},token);
 assert.equal(d.status,200,JSON.stringify(d));
 assert.equal((await call('POST',worker+'/dispatch-confirm',{leaseToken:d.body.leaseToken},token)).status,200);
 const prior=await call('POST','/bridge/jobs/'+id+'/claim',{owner:'gpt02-dev',leaseSeconds:600},token);
 assert.equal(prior.status,200,JSON.stringify(prior));
 const old=prior.body.task.lease_token,claim=rows("SELECT id,event_id FROM ai_task_bridge.job_events WHERE job_id='"+id+"' AND kind='JOB_CLAIMED'")[0];
 sql("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '60 seconds' WHERE id='"+id+"'");
 const evidence={originalClaimReceiptId:claim.id,originalFenceSha256:hash(old),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,
  evidenceSha256:'d'.repeat(64),deviceObservedAt:new Date().toISOString()};
 await check('Owner-only readiness is read-only before custodian verification',async()=>{
  assert.equal((await call('GET',key+'/no-effect-reclaim-readiness')).status,401);
  assert.equal((await call('GET',key+'/no-effect-reclaim-readiness',undefined,jwtOwner('staff'))).status,403);
  const ready=await call('GET',key+'/no-effect-reclaim-readiness',undefined,jwtOwner('super_admin'));
  assert.equal(ready.status,200);assert.equal(ready.body.readiness,'WAITING_CUSTODIAN');
 });
 await check('reclaim before custodian and Owner approval is rejected',async()=>{
  const before=await call('POST',worker+'/no-effect-reclaim',{...evidence,leaseSeconds:600},token); assert.equal(before.status,409);
 });
 await check('independent custodian identity and evidence required',async()=>{
  assert.equal((await call('POST',worker+'/no-effect-verify',evidence,{})).status,401);
  assert.equal((await call('POST',worker+'/no-effect-verify',{...evidence,instructionSha256:'f'.repeat(64)},custodian)).status,409);
  const result=await call('POST',worker+'/no-effect-verify',evidence,custodian);
  assert.equal(result.status,200,JSON.stringify(result));
  evidence.custodianReceiptId=result.body.receiptId;
  const ready=await call('GET',key+'/no-effect-reclaim-readiness',undefined,jwtOwner('super_admin'));
  assert.equal(ready.status,200);assert.equal(ready.body.readiness,'READY_OWNER_APPROVAL');
  assert.equal(ready.body.custodianReceiptId,evidence.custodianReceiptId);
  assert.equal(ready.body.originalClaimReceiptId,claim.id);
  assert.equal(ready.body.evidenceSha256,evidence.evidenceSha256);
  assert.equal((await call('POST',worker+'/no-effect-verify',evidence,custodian)).status,409);
 });
 await check('Owner actual session requires super_admin and correct evidence hash',async()=>{
  const payload={originalClaimReceiptId:claim.id,custodianReceiptId:evidence.custodianReceiptId,evidenceSha256:evidence.evidenceSha256};
  assert.equal((await call('POST',key+'/no-effect-reclaim-approve',payload,{})).status,401);
  assert.equal((await call('POST',key+'/no-effect-reclaim-approve',payload,jwtOwner('staff'))).status,403);
  assert.equal((await call('POST',key+'/no-effect-reclaim-approve',{...payload,evidenceSha256:'f'.repeat(64)},jwtOwner('super_admin'))).status,409);
  const result=await call('POST',key+'/no-effect-reclaim-approve',payload,jwtOwner('super_admin'));
  assert.equal(result.status,200,JSON.stringify(result));
  evidence.ownerReceiptId=result.body.receiptId;
  const approved=await call('GET',key+'/no-effect-reclaim-readiness',undefined,jwtOwner('super_admin'));
  assert.equal(approved.status,200);assert.equal(approved.body.readiness,'OWNER_APPROVED');
 });
 await check('atomic one-time reclaim preserves original history and rotates the fence',async()=>{
  const request={originalClaimReceiptId:claim.id,custodianReceiptId:evidence.custodianReceiptId,ownerReceiptId:evidence.ownerReceiptId,evidenceSha256:evidence.evidenceSha256,leaseSeconds:600};
  const attempts=await Promise.all([call('POST',worker+'/no-effect-reclaim',request,token),call('POST',worker+'/no-effect-reclaim',request,token)]);
  assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409],JSON.stringify(attempts));
  const accepted=attempts.find(x=>x.status===200).body;
  assert.equal(accepted.task.id,id);assert.notEqual(accepted.task.lease_token,old);
  const all=rows("SELECT kind,sender,event_id,payload FROM ai_task_bridge.job_events WHERE job_id='"+id+"' ORDER BY received_at,id");
  assert.equal(all.length,5,JSON.stringify(all));
  assert.equal(all.filter(e=>e.kind==='JOB_CLAIMED').length,2);
  assert.ok(all.some(e=>e.event_id==='claimed:'+old));
  assert.ok(all.some(e=>e.event_id==='claimed:'+accepted.task.lease_token));
  assert.equal(sql("SELECT status FROM autonomous_batch_jobs WHERE job_key='B001-06'"),'PENDING');
  const next=await call('GET',key+'/no-effect-reclaim-readiness',undefined,jwtOwner('super_admin'));
  assert.equal(next.status,200);assert.equal(next.body.readiness,'LEASE_RECLAIMED');
 });
 // The first authorized reclaim exhausted its lease before the native DELL stage.
 // Only a fresh, independently verified second custodian and new Owner click can
 // authorize one further fenced claim. Disposable PostgreSQL16 fixture only.
 const currentClaim=rows("SELECT id,event_id FROM ai_task_bridge.job_events WHERE job_id='"+id+"' AND kind='JOB_CLAIMED' ORDER BY received_at,id").at(-1);
 const currentToken=currentClaim.event_id.slice(8);
 sql("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '60 seconds' WHERE id='"+id+"'");
 const retryPath=key+'/no-effect-retry1-readiness';
 const retryWorker=worker+'/no-effect-retry1-verify';
 const retryOwner=key+'/no-effect-retry1-owner-approve';
 const retryClaim=worker+'/no-effect-retry1-claim';
 const retryEvidence={originalClaimReceiptId:claim.id,currentClaimReceiptId:currentClaim.id,
   currentFenceSha256:hash(currentToken),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,
   successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'e'.repeat(64),
   deviceObservedAt:new Date().toISOString()};
 await check('retry1 starts waiting for a NEW independent custodian',async()=>{
   assert.equal((await call('GET',retryPath)).status,401);
   assert.equal((await call('GET',retryPath,undefined,jwtOwner('staff'))).status,403);
   const ready=await call('GET',retryPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.status,200);assert.equal(ready.body.readiness,'WAITING_RETRY_CUSTODIAN');
 });
 await check('retry1 refuses producer claim without fresh second approvals',async()=>{
   const missing=await call('POST',retryClaim,{leaseSeconds:600},token);
   assert.equal(missing.status,409);
 });
 await check('retry1 custodian attests only fresh current no-effect evidence',async()=>{
   assert.equal((await call('POST',retryWorker,retryEvidence)).status,401);
   assert.equal((await call('POST',retryWorker,{...retryEvidence,currentFenceSha256:'f'.repeat(64)},custodian)).status,409);
   const good=await call('POST',retryWorker,retryEvidence,custodian);
   assert.equal(good.status,200,JSON.stringify(good));assert.equal(good.body.recorded,true);
   retryEvidence.custodianReceiptId=good.body.receiptId;
   assert.equal((await call('POST',retryWorker,retryEvidence,custodian)).status,409);
   const ready=await call('GET',retryPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.body.readiness,'READY_RETRY_OWNER_APPROVAL');
   assert.equal(ready.body.currentClaimReceiptId,currentClaim.id);
 });
 await check('retry1 requires a new explicit Owner approval, not the old receipt',async()=>{
   const input={currentClaimReceiptId:currentClaim.id,
     custodianReceiptId:retryEvidence.custodianReceiptId,evidenceSha256:retryEvidence.evidenceSha256};
   assert.equal((await call('POST',retryOwner,input)).status,401);
   assert.equal((await call('POST',retryOwner,input,jwtOwner('staff'))).status,403);
   assert.equal((await call('POST',retryOwner,{...input,evidenceSha256:'d'.repeat(64)},jwtOwner('super_admin'))).status,409);
   const good=await call('POST',retryOwner,input,jwtOwner('super_admin'));
   assert.equal(good.status,200,JSON.stringify(good));retryEvidence.ownerReceiptId=good.body.receiptId;
   const ready=await call('GET',retryPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.body.readiness,'RETRY_OWNER_APPROVED');
 });
 await check('retry1 atomically permits one successor only and keeps every prior receipt',async()=>{
   const input={currentClaimReceiptId:currentClaim.id,
     custodianReceiptId:retryEvidence.custodianReceiptId,ownerReceiptId:retryEvidence.ownerReceiptId,
     evidenceSha256:retryEvidence.evidenceSha256,leaseSeconds:600};
   const attempts=await Promise.all([call('POST',retryClaim,input,token),call('POST',retryClaim,input,token)]);
   assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409],JSON.stringify(attempts));
   const granted=attempts.find(x=>x.status===200).body;
   assert.notEqual(granted.task.lease_token,currentToken);
   assert.equal(granted.evidenceSha256,retryEvidence.evidenceSha256);
   assert.equal(granted.attestedSuccessorJournalSha256,retryEvidence.successorJournalSha256);
   const all=rows("SELECT kind,event_id,payload FROM ai_task_bridge.job_events WHERE job_id='"+id+"' ORDER BY received_at,id");
   assert.equal(all.length,8);
   assert.equal(all.filter(x=>x.kind==='JOB_CLAIMED').length,3);
   assert.equal(all.filter(x=>x.event_id==='claimed:'+currentToken).length,1);
   assert.equal(all[5].kind,'B00106_NO_EFFECT_RETRY1_VERIFIED');
   assert.equal(all[6].kind,'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED');
   assert.equal(all[7].payload.b006NoEffectRetry1,true);
   assert.equal(sql("SELECT status FROM autonomous_batch_jobs WHERE job_key='B001-06'"),'PENDING');
   const ready=await call('GET',retryPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.body.readiness,'RETRY_LEASE_RECLAIMED');
 });

 // The third lease expired after a REAL initial native returned BLOCKED.
 // This disposable database contains synthetic attestation snapshots only:
 // it never invokes the real DELL native worker or producer credentials.
 const thirdClaim=rows("SELECT id,event_id FROM ai_task_bridge.job_events WHERE job_id='"+id+"' AND kind='JOB_CLAIMED' ORDER BY received_at,id").at(-1);
 const thirdToken=thirdClaim.event_id.slice(8);
 sql("UPDATE ai_task_bridge.jobs SET lease_until=clock_timestamp()-interval '60 seconds' WHERE id='"+id+"'");
 const pPath=key+'/postnative-readiness',pVerify=worker+'/postnative-custodian-verify',
   pOwner=key+'/postnative-owner-approve',pClaim=worker+'/postnative-claim';
 const native={...POSTNATIVE_IMMUTABLE,thirdClaimReceiptId:thirdClaim.id,
   thirdFenceSha256:hash(thirdToken),nativeRunId:POSTNATIVE_RUN,
   deviceObservedAt:new Date().toISOString(),evidenceSha256:'d'.repeat(64)};
 await check('postnative starts with exactly eight old events and does not reapply no-effect',async()=>{
   const r=await call('GET',pPath,undefined,jwtOwner('super_admin'));
   assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.readiness,'WAITING_POSTNATIVE_CUSTODIAN');
   assert.equal((await call('GET',pPath)).status,401);
   assert.equal((await call('GET',pPath,undefined,jwtOwner('staff'))).status,403);
   assert.equal((await call('POST',retryClaim,{leaseSeconds:600},token)).status,409);
   assert.equal((await call('POST',pClaim,{leaseSeconds:900},token)).status,409);
 });
 await check('postnative separate custodian verifies the exact BLOCKED native hashes',async()=>{
   assert.equal((await call('POST',pVerify,native)).status,401);
   assert.equal((await call('POST',pVerify,{...native,captureSha256:'f'.repeat(64)},custodian)).status,409);
   assert.equal((await call('POST',pVerify,{...native,nativeRunId:'00000000-0000-4000-8000-000000000222'},custodian)).status,409);
   const r=await call('POST',pVerify,native,custodian);
   assert.equal(r.status,200,JSON.stringify(r));
   assert.equal(r.body.recorded,true);assert.equal(r.body.grantsClaim,false);
   native.custodianReceiptId=r.body.receiptId;
   assert.equal((await call('POST',pVerify,native,custodian)).status,409);
   const ready=await call('GET',pPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.body.readiness,'READY_POSTNATIVE_OWNER');
   assert.equal(ready.body.thirdClaimReceiptId,thirdClaim.id);
 });
 await check('postnative Owner must explicitly approve with a NEW authenticated session',async()=>{
   const input={thirdClaimReceiptId:thirdClaim.id,custodianReceiptId:native.custodianReceiptId,
     evidenceSha256:native.evidenceSha256};
   assert.equal((await call('POST',pOwner,input)).status,401);
   assert.equal((await call('POST',pOwner,input,jwtOwner('staff'))).status,403);
   assert.equal((await call('POST',pOwner,{...input,evidenceSha256:'f'.repeat(64)},jwtOwner('super_admin'))).status,409);
   const r=await call('POST',pOwner,input,jwtOwner('super_admin'));
   assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.recorded,true);
   native.ownerReceiptId=r.body.receiptId;
   const ready=await call('GET',pPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.body.readiness,'POSTNATIVE_OWNER_APPROVED');
 });
 await check('one atomic postnative claim rotates a fourth fence but cannot create a result',async()=>{
   const input={thirdClaimReceiptId:thirdClaim.id,
     custodianReceiptId:native.custodianReceiptId,ownerReceiptId:native.ownerReceiptId,
     evidenceSha256:native.evidenceSha256,leaseSeconds:900};
   const attempts=await Promise.all([call('POST',pClaim,input,token),call('POST',pClaim,input,token)]);
   assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409],JSON.stringify(attempts));
   const accepted=attempts.find(x=>x.status===200).body;
   assert.equal(accepted.postNative,true);assert.notEqual(accepted.task.lease_token,thirdToken);
   assert.equal(accepted.priorNativeRunId,POSTNATIVE_RUN);
   const hist=rows("SELECT kind,event_id,payload FROM ai_task_bridge.job_events WHERE job_id='"+id+"' ORDER BY received_at,id");
   assert.equal(hist.length,11);
   assert.equal(hist.filter(e=>e.kind==='JOB_CLAIMED').length,4);
   assert.equal(hist[8].kind,'B00106_POSTNATIVE_BLOCKED_VERIFIED');
   assert.equal(hist[9].kind,'B00106_POSTNATIVE_OWNER_APPROVED');
   assert.equal(hist[10].payload.b006PostNativeBlockedRecovery,true);
   assert.equal(hist[10].payload.originalNativeRunId,POSTNATIVE_RUN);
   assert.equal(sql("SELECT status FROM autonomous_batch_jobs WHERE job_key='B001-06'"),'PENDING');
   const ready=await call('GET',pPath,undefined,jwtOwner('super_admin'));
   assert.equal(ready.body.readiness,'POSTNATIVE_LEASE_CLAIMED');
   assert.equal((await call('POST',pClaim,input,token)).status,409);
 });
 console.log('ALL_DISPOSABLE_RECLAIM_GROUPS_PASS='+tests);
} finally{
 await stop();
 try{run('rm','-f',name)}catch{}
}
