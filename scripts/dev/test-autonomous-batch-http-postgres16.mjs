import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomInt} from 'node:crypto';
import jwt from '../../artifacts/api-server/node_modules/jsonwebtoken/index.js';
const docker='docker', name=`batch-http-pg-${process.pid}`, pgPort=randomInt(30000,40000), httpPort=randomInt(40001,50000);
const secret='synthetic-batch-http-postgres-only-secret-long-enough';
let app;
const run=(...args)=>execFileSync(docker,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
try {
 run('run','-d','--rm','--name',name,'-p',`127.0.0.1:${pgPort}:5432`,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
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
 app=spawn(process.execPath,['artifacts/api-server/dist/index.mjs'],{env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',APP_ENV:'test',SESSION_SECRET:secret,DB_SSL:'false',DISABLE_BACKGROUND_SCHEDULERS:'true',SUPABASE_DATABASE_URL_DEV:`postgres://postgres@127.0.0.1:${pgPort}/postgres`,HOST:'127.0.0.1',PORT:String(httpPort)},stdio:'ignore'});
 const url=`http://127.0.0.1:${httpPort}/api/autonomous-batches`;
 let online=false;for(let i=0;i<70;i++){try{const r=await fetch(url);if(r.status===401){online=true;break;}}catch{}await sleep(200);}assert.ok(online,'HTTP server not ready');
 const token=(role,companyId)=>jwt.sign({id:1,email:'test@example.invalid',role,companyId,name:'Test'},secret,{expiresIn:'2m'});
 const call=async(method,path,role,companyId,body)=>{const r=await fetch(url+path,{method,headers:{Authorization:`Bearer ${token(role,companyId)}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{throw Error(`NON_JSON_RESPONSE ${method} ${path} HTTP ${r.status} ${raw.slice(0,900)}`)}return {status:r.status,data};};
 const jobs=Array.from({length:12},(_,i)=>({jobKey:`J${String(i+1).padStart(2,'0')}`,title:`Synthetic ${i+1}`}));
 const created=await call('POST','','super_admin','company-a',{label:'Batch 001',jobs});assert.equal(created.status,201,JSON.stringify(created));assert.equal(created.data.jobs.length,12);const id=created.data.batchId;
 const duplicate=await call('POST','','super_admin','company-a',{label:'Batch 001',jobs});assert.equal(duplicate.status,409);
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
 assert.equal(queue.status,503); // no bridge service secret in synthetic test: fail closed
 const noAuthLink=await fetch(`${url}/${id}/jobs/J02/bridge-link`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 assert.equal(noAuthLink.status,401);
 console.log('BATCH_BRIDGE_HTTP_NEGATIVE_PASS: INVALID_LINK_400 ROLE_403 QUEUE_DISABLED_503 LINK_AUTH_401');
 console.log('BATCH_HTTP_POSTGRES16_INTEGRATION_PASS: CREATE_12 DUPLICATE_409 LIST_12 TENANT_404 EVIDENCE_400 UPDATE_200 READBACK_12 PASS_COUNT_1');
} finally {if(app){app.kill('SIGTERM');await sleep(250);if(app.exitCode===null)app.kill('SIGKILL');}try{run('rm','-f',name);}catch{}}
