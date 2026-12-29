// Isolated PostgreSQL 17 writer-login + TLS + four-table RLS smoke.
// NEVER contacts Supabase, a live B001-06 database, OpenClaw or PROD.
// No credentials, tokens, Owner actions or real signed ACK are involved.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {B00106_RESULT_WRITER_PRINCIPAL_SQL,requireB00106PostnativeResultWriter}
 from '../../artifacts/api-server/src/lib/b00106-postnative-failure-once.mjs';
import {B00106_ACK_WRITER_PRINCIPAL_SQL,requireB00106SignedAckWriterPrincipal}
 from '../../artifacts/api-server/src/lib/b00106-postnative-ack-once.mjs';
const IMAGE='postgres:17-alpine';
const NAME='b00106-writers-pg17-fixture-'+process.pid;
const BATCH='cca69bba-0582-474b-aec8-1c478afbf09e';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const OTHER='00000000-0000-4000-8000-000000000007';
const FAILURE='ai_task_b00106_failure_writer_dev';
const ACK='ai_task_b00106_ack_writer_dev';
const DIR=mkdtempSync(join(tmpdir(),'b00106-pg17-writer-'));
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',
 timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const psql=(query,user='postgres',tls=false)=>{
 const env=tls?['-e','PGSSLMODE=verify-full',
   '-e','PGSSLROOTCERT=/var/lib/postgresql/server.crt']:[];
 return run('exec',...env,NAME,'psql','-X','-w','-q','-At','-v','ON_ERROR_STOP=1',
  '-h',tls?'localhost':'127.0.0.1','-p','5432','-d','postgres','-U',user,
  '-c',query);
};
const refused=(sql,user)=>{
 const r=spawnSync('docker',['exec','-e','PGSSLMODE=verify-full',
   '-e','PGSSLROOTCERT=/var/lib/postgresql/server.crt',NAME,
   'psql','-X','-w','-At','-v','ON_ERROR_STOP=1','-h','localhost',
   '-d','postgres','-U',user,'-c',sql],{encoding:'utf8',timeout:15000});
 assert.notEqual(r.status,0,'Expected privilege denial');
};
const principal=async(sql,user)=>{
 const json=psql('SELECT row_to_json(t)::text FROM ('+sql+') t',user,true);
 const result=JSON.parse(json);
 return {rowCount:1,rows:[result]};
};
let checks=0,started=false;
const check=async (label,fn)=>{await fn();checks++;console.log('PASS '+label)};
try{
 run('image','inspect',IMAGE,'--format','{{.Id}}');
 run('run','-d','--rm','--name',NAME,'--network','none',
  '-e','POSTGRES_HOST_AUTH_METHOD=trust',IMAGE);
 started=true;
 let online=false;
 for(let i=0;i<75;i++){
  try{if(psql('SELECT 1')==='1'){online=true;break}}catch{}
  await wait(200);
 }
 assert.ok(online,'Disposable PG17 not accepting TCP');
 assert.equal(Math.floor(Number(psql('SHOW server_version_num'))/10000),17);
 const content=`CREATE SCHEMA ai_task_bridge;
 CREATE TABLE public.autonomous_batches(id uuid PRIMARY KEY,company_id text NOT NULL);
 CREATE TABLE public.autonomous_batch_jobs(batch_id uuid NOT NULL,job_key text NOT NULL,status text NOT NULL,checkpoint text,
  evidence jsonb DEFAULT '[]'::jsonb,updated_at timestamptz DEFAULT clock_timestamp(),
  PRIMARY KEY(batch_id,job_key));
 CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY,source text NOT NULL,external_id text NOT NULL,
  owner text,status text NOT NULL,result_summary text,callback_id text,
  callback_received_at timestamptz,result_verified_at timestamptz,
  updated_at timestamptz DEFAULT clock_timestamp());
 CREATE TABLE ai_task_bridge.job_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,event_id text NOT NULL UNIQUE,kind text NOT NULL,
  sender text NOT NULL,payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz DEFAULT clock_timestamp());
 CREATE ROLE ${FAILURE} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 CREATE ROLE ${ACK} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 GRANT USAGE ON SCHEMA public,ai_task_bridge TO ${FAILURE},${ACK};
 GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,
  ai_task_bridge.jobs,ai_task_bridge.job_events TO ${FAILURE},${ACK};
 GRANT UPDATE(status,result_summary,updated_at) ON ai_task_bridge.jobs TO ${FAILURE};
 GRANT UPDATE(status,callback_received_at,result_verified_at,updated_at)
 ON ai_task_bridge.jobs TO ${ACK};
 GRANT UPDATE(status,checkpoint,evidence,updated_at) ON public.autonomous_batch_jobs TO ${FAILURE};
 GRANT INSERT ON ai_task_bridge.job_events TO ${FAILURE},${ACK};
 ALTER TABLE public.autonomous_batches ENABLE ROW LEVEL SECURITY;
 ALTER TABLE public.autonomous_batch_jobs ENABLE ROW LEVEL SECURITY;
 ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
 ALTER TABLE ai_task_bridge.job_events ENABLE ROW LEVEL SECURITY;
 CREATE POLICY b00106_writers_batch_read ON public.autonomous_batches
  FOR SELECT TO ${FAILURE},${ACK}
  USING (id='${BATCH}'::uuid AND company_id='default');
 CREATE POLICY b00106_writers_job_read ON public.autonomous_batch_jobs
  FOR SELECT TO ${FAILURE},${ACK}
  USING (batch_id='${BATCH}'::uuid AND job_key='B001-06');
 CREATE POLICY b00106_writers_bridge_read ON ai_task_bridge.jobs
  FOR SELECT TO ${FAILURE},${ACK}
  USING (id='${BRIDGE}'::uuid AND source='OPENCLAW' AND
         external_id='batch:${BATCH}:job:B001-06');
 CREATE POLICY b00106_writers_events_read ON ai_task_bridge.job_events
  FOR SELECT TO ${FAILURE},${ACK} USING (job_id='${BRIDGE}'::uuid);
 CREATE POLICY b00106_failure_job_update ON public.autonomous_batch_jobs
  FOR UPDATE TO ${FAILURE}
  USING (batch_id='${BATCH}'::uuid AND job_key='B001-06' AND status='PENDING')
  WITH CHECK (batch_id='${BATCH}'::uuid AND job_key='B001-06' AND status='FAILED');
 CREATE POLICY b00106_failure_bridge_update ON ai_task_bridge.jobs
  FOR UPDATE TO ${FAILURE}
  USING (id='${BRIDGE}'::uuid AND status='RUNNING' AND owner='gpt02-dev')
  WITH CHECK (id='${BRIDGE}'::uuid AND status='FAILED' AND owner='gpt02-dev');
 CREATE POLICY b00106_ack_bridge_update ON ai_task_bridge.jobs
  FOR UPDATE TO ${ACK}
  USING (id='${BRIDGE}'::uuid AND status='WAITING_FOR_ACK' AND owner='gpt02-dev')
  WITH CHECK (id='${BRIDGE}'::uuid AND status='COMPLETED' AND owner='gpt02-dev');
 CREATE POLICY b00106_failure_events_insert ON ai_task_bridge.job_events
  FOR INSERT TO ${FAILURE}
  WITH CHECK (job_id='${BRIDGE}'::uuid AND
    kind IN ('WORKER_FAILED','B00106_POSTNATIVE_NONCE_USED'));
 CREATE POLICY b00106_ack_events_insert ON ai_task_bridge.job_events
  FOR INSERT TO ${ACK}
  WITH CHECK (job_id='${BRIDGE}'::uuid AND kind='CALLBACK_ACK');
 INSERT INTO public.autonomous_batches VALUES('${BATCH}','default');
 INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,status)
 VALUES('${BATCH}','B001-05','PASS'),('${BATCH}','B001-06','PENDING'),
       ('${BATCH}','B001-07','PENDING');
 INSERT INTO ai_task_bridge.jobs(id,source,external_id,owner,status)
 VALUES('${BRIDGE}','OPENCLAW','batch:${BATCH}:job:B001-06','gpt02-dev','RUNNING'),
 ('${OTHER}','OPENCLAW','batch:${BATCH}:job:B001-07','gpt02-dev','RUNNING');
 INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)
 VALUES('${BRIDGE}','fixture-b00106-created','JOB_CREATED','OPENCLAW'),
       ('${OTHER}','fixture-b00107-created','JOB_CREATED','OPENCLAW');`;
 psql(content);
 // Self-signed fixture-only TLS on the disposable hostless container.
 const key=join(DIR,'server.key'),cert=join(DIR,'server.crt');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes',
  '-days','1','-subj','/CN=localhost',
  '-addext','subjectAltName=DNS:localhost,IP:127.0.0.1',
  '-keyout',key,'-out',cert],{stdio:'ignore',timeout:30000});
 chmodSync(key,0o600);
 run('cp',cert,NAME+':/var/lib/postgresql/server.crt');
 run('cp',key,NAME+':/var/lib/postgresql/server.key');
 run('exec','-u','root',NAME,'chown','postgres:postgres',
   '/var/lib/postgresql/server.crt','/var/lib/postgresql/server.key');
 run('exec','-u','root',NAME,'chmod','0600','/var/lib/postgresql/server.key');
 psql("ALTER SYSTEM SET ssl='on'");
 psql("ALTER SYSTEM SET ssl_cert_file='/var/lib/postgresql/server.crt'");
 psql("ALTER SYSTEM SET ssl_key_file='/var/lib/postgresql/server.key'");
 assert.equal(psql('SELECT pg_reload_conf()'),'t');
 await check('both writers use genuine PG17 direct TLS session_user and scoped read-only visibility',()=>{
  for(const role of [FAILURE,ACK]){
   const p=JSON.parse(psql("SELECT row_to_json(t)::text FROM (SELECT current_user,session_user,"+
     "COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls) t",role,true));
   assert.equal(p.current_user,role);
   assert.equal(p.session_user,role);
   assert.equal(p.tls,true);
   assert.equal(psql('SELECT count(*) FROM public.autonomous_batch_jobs',role,true),'1');
   assert.equal(psql('SELECT count(*) FROM ai_task_bridge.jobs',role,true),'1');
   assert.equal(psql('SELECT count(*) FROM ai_task_bridge.job_events',role,true),'1');
  }
 });
 await check('actual PG17 failure-writer privilege SQL satisfies exact auth gate',async()=>{
  assert.equal(await requireB00106PostnativeResultWriter({
    query:sql=>principal(sql,FAILURE)}),true);
 });
 await check('actual PG17 ACK-writer privilege SQL satisfies exact auth gate',async()=>{
  const p=await requireB00106SignedAckWriterPrincipal({
   query:sql=>principal(sql,ACK)});
  assert.equal(p.authenticated,true);
 });
 await check('ACK cannot UPDATE batch or access any unrelated job',()=>{
  refused("UPDATE public.autonomous_batch_jobs SET status='PASS' WHERE job_key='B001-06'",ACK);
  assert.equal(psql("SELECT count(*) FROM public.autonomous_batch_jobs WHERE job_key='B001-05'",ACK,true),'0');
  assert.equal(psql("SELECT count(*) FROM ai_task_bridge.jobs WHERE id='"+OTHER+"'",ACK,true),'0');
  assert.equal(psql("UPDATE ai_task_bridge.jobs SET status='COMPLETED' WHERE id='"+OTHER+"' RETURNING id",ACK,true),'');
 });
 await check('failure writer can only transition its one job and cannot modify B5',()=>{
  assert.equal(psql("UPDATE public.autonomous_batch_jobs SET status='FAILED'"+
    " WHERE job_key='B001-05' RETURNING job_key",FAILURE,true),'');
  assert.equal(psql("UPDATE public.autonomous_batch_jobs SET status='FAILED'"+
    " WHERE job_key='B001-06' RETURNING job_key",FAILURE,true),'B001-06');
  assert.equal(psql("SELECT status FROM public.autonomous_batch_jobs WHERE job_key='B001-05'"),'PASS');
 });
 await check('real TLS writer denies any UPDATE on unlisted columns',()=>{
  refused("UPDATE ai_task_bridge.jobs SET owner='impostor' WHERE id='"+BRIDGE+"'",FAILURE);
  refused("UPDATE ai_task_bridge.jobs SET callback_id='forged' WHERE id='"+BRIDGE+"'",FAILURE);
  refused("UPDATE ai_task_bridge.jobs SET result_summary='forged' WHERE id='"+BRIDGE+"'",ACK);
  refused("UPDATE ai_task_bridge.jobs SET owner='impostor' WHERE id='"+BRIDGE+"'",ACK);
  refused("UPDATE public.autonomous_batch_jobs SET job_key='B001-99' WHERE job_key='B001-06'",FAILURE);
 });
 await check('role-specific INSERT policies allow signed evidence kind only',()=>{
  const add=(id,kind,role,job=BRIDGE)=>psql(
    "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
    " VALUES('"+job+"','"+id+"','"+kind+"','fixture') RETURNING event_id",role,true);
  assert.equal(add('f-1','WORKER_FAILED',FAILURE),'f-1');
  assert.equal(add('a-1','CALLBACK_ACK',ACK),'a-1');
  refused("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
    " VALUES('"+OTHER+"','evil-other','CALLBACK_ACK','fixture')",ACK);
  refused("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender)"+
    " VALUES('"+BRIDGE+"','evil-kind','CALLBACK_ACK','fixture')",FAILURE);
 });
 await check('unauthorized column UPDATE and role membership fail in real pg17 principal check',async()=>{
  psql("GRANT UPDATE(payload) ON ai_task_bridge.job_events TO "+ACK);
  await assert.rejects(()=>requireB00106SignedAckWriterPrincipal({
    query:sql=>principal(sql,ACK)}),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
  psql("REVOKE UPDATE(payload) ON ai_task_bridge.job_events FROM "+ACK);
  psql("GRANT UPDATE ON ai_task_bridge.jobs TO "+ACK);
  await assert.rejects(()=>requireB00106SignedAckWriterPrincipal({
    query:sql=>principal(sql,ACK)}),/DEDICATED_RECEIVER_LEAST_PRIVILEGE_TLS_REQUIRED/);
  psql("REVOKE UPDATE ON ai_task_bridge.jobs FROM "+ACK);
  psql("CREATE ROLE fixture_extra NOLOGIN; GRANT fixture_extra TO "+FAILURE);
  await assert.rejects(()=>requireB00106PostnativeResultWriter({
    query:sql=>principal(sql,FAILURE)}),/DEDICATED_MINIMAL_TLS_WRITER_REQUIRED/);
 });
 console.log(JSON.stringify({
  kind:'B00106_PG17_WRITER_RLS_TLS_DISPOSABLE_PASS',
  checks,serverVersion:'17',
  independentLogins:2,
  hostedContacted:false,liveBatchTouched:false,realWorkerExecuted:false,
  credentialsCreatedOnHosted:false,prodTouched:false
 }));
}finally{
 if(started){try{run('rm','-f',NAME)}catch{}}
 rmSync(DIR,{recursive:true,force:true});
}
