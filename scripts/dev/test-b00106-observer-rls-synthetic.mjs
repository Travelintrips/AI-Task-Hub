// CST-DEV B001-06 observer RLS simulation, disposable PostgreSQL16/17 ONLY.
// This script NEVER connects to hosted CST-DEV or PROD, and publishes no ports.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {postgresTcpArgs,waitForPostgresTcp} from './postgres-tcp-fixture.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const pgMajor=process.env.B00106_RLS_PG_MAJOR??'16';
if(!['16','17'].includes(pgMajor))throw Error('B00106_RLS_DISPOSABLE_PG_VERSION_DENIED');
const image='postgres:'+pgMajor+'-alpine';
const db='b00106-observer-rls-synthetic-'+pgMajor+'-'+process.pid;
const fixture=join(repo,'docs/ops/b00106/observer-rls-synthetic-only.sql');
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const psql=(query,user='postgres')=>run('exec','-e','PGCONNECT_TIMEOUT=1',db,'psql','-X','-w','-h','127.0.0.1','-p','5432','-U',user,'-At','-v','ON_ERROR_STOP=1','-c',query);
const last=s=>s.trim().split(/\r?\n/).at(-1);
const fails=(query,user='postgres')=>{
 const args=['exec','-e','PGCONNECT_TIMEOUT=1',db,'psql','-X','-w','-h','127.0.0.1','-p','5432','-U',user,'-At','-v','ON_ERROR_STOP=1','-c',query];
 const r=spawnSync('docker',args,{encoding:'utf8',timeout:30000});
 assert.notEqual(r.status,0,'Expected denial but statement was accepted');
};
const A='cca69bba-0582-474b-aec8-1c478afbf09e', B='11111111-2222-4333-8444-555555555555',C='22222222-3333-4444-8555-666666666666';
const JOB='978fd789-c82f-487a-8a6c-ba5039f0bf5c', OTHER='bbbbbbbb-aaaa-4aaa-8aaa-bbbbbbbbbbbb';
let started=false,checks=0;
const check=(desc,fn)=>{fn();checks++;console.log('PASS '+desc)};
try{
 run('image','inspect',image,'--format','{{.Id}}');
 run('run','-d','--rm','--name',db,'--network','none','-e','POSTGRES_HOST_AUTH_METHOD=trust',image);started=true;
 await waitForPostgresTcp(db);
 const major=Number(last(psql("SELECT current_setting('server_version_num')::int/10000")));
 assert.equal(major,Number(pgMajor),'Disposable PG major version mismatch');
 psql(`CREATE SCHEMA ai_task_bridge;
 CREATE TABLE public.autonomous_batches(id uuid primary key,company_id text not null);
 CREATE TABLE public.autonomous_batch_jobs(batch_id uuid not null,job_key text not null,primary key(batch_id,job_key));
 CREATE TABLE ai_task_bridge.jobs(id uuid primary key,source text not null,external_id text not null);
 CREATE TABLE ai_task_bridge.job_events(id uuid primary key,job_id uuid not null references ai_task_bridge.jobs(id),kind text not null);
 CREATE ROLE aicore_dev_runtime NOLOGIN NOBYPASSRLS;
 CREATE ROLE ai_task_hostinger LOGIN BYPASSRLS;
 CREATE ROLE anon NOLOGIN;
 GRANT USAGE ON SCHEMA public,ai_task_bridge TO aicore_dev_runtime,ai_task_hostinger;
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.autonomous_batches,public.autonomous_batch_jobs TO aicore_dev_runtime,ai_task_hostinger;
 GRANT SELECT ON ai_task_bridge.jobs TO aicore_dev_runtime;
 CREATE POLICY aicore_dev_runtime_monitor_read ON ai_task_bridge.jobs FOR SELECT TO aicore_dev_runtime USING(true);
 ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
 ALTER TABLE ai_task_bridge.job_events ENABLE ROW LEVEL SECURITY;
 INSERT INTO public.autonomous_batches VALUES('${A}','default'),('${B}','external'),('${C}','default');
 INSERT INTO public.autonomous_batch_jobs VALUES('${A}','B001-06'),('${A}','B001-07'),('${B}','B001-06'),('${C}','B001-06');
 INSERT INTO ai_task_bridge.jobs VALUES('${JOB}','OPENCLAW','batch:${A}:job:B001-06'),('${OTHER}','OPENCLAW','batch:${B}:job:B001-06');
 INSERT INTO ai_task_bridge.job_events VALUES('00000000-0000-4000-8000-000000000001','${JOB}','JOB_CREATED'),('00000000-0000-4000-8000-000000000002','${JOB}','JOB_CLAIMED'),('00000000-0000-4000-8000-000000000003','${OTHER}','JOB_CREATED');`);
 run('cp',fixture,db+':/tmp/observer.sql');
 check('migration is inert without scoped fixture marker',()=>{
  const r=spawnSync('docker',['exec',db,'psql','-X','-w','-h','127.0.0.1','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/observer.sql'],{encoding:'utf8',timeout:30000});
  assert.notEqual(r.status,0);
  assert.equal(last(psql("select count(*) from pg_roles where rolname='ai_task_b00106_observer_dev'")),'0');
 });
 run('exec',db,'psql','-X','-w','-h','127.0.0.1','-p','5432','-U','postgres','-v','ON_ERROR_STOP=1','-c','SET cst.b00106_synthetic_fixture=on','-f','/tmp/observer.sql');
 check('two batch tables now have RLS and all four have reader policies',()=>{
   assert.equal(last(psql("SELECT count(*) FROM pg_class WHERE oid IN ('public.autonomous_batches'::regclass,'public.autonomous_batch_jobs'::regclass,'ai_task_bridge.jobs'::regclass,'ai_task_bridge.job_events'::regclass) AND relrowsecurity")),'4');
   assert.equal(last(psql("SELECT count(*) FROM pg_policies WHERE policyname like 'b00106_observer_%' AND roles::text like '%ai_task_b00106_observer_dev%' AND cmd='SELECT' AND lower(btrim(qual))<>'true'")),'4');
 });
 check('reader staged as NOLOGIN with no bypass, no write or schema create',()=>{
   const row=last(psql("SELECT rolcanlogin::text||','||rolbypassrls::text||','||has_table_privilege('ai_task_b00106_observer_dev','public.autonomous_batches','INSERT')::text||','||has_schema_privilege('ai_task_b00106_observer_dev','public','CREATE')::text FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'"));
   assert.equal(row,'false,false,false,false');
   assert.equal(last(psql("SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev')")),'0');
   fails('SELECT 1','ai_task_b00106_observer_dev');
 });
 check('reader sees one batch and exactly one batch job',()=>{
   assert.equal(last(psql('SET ROLE ai_task_b00106_observer_dev; SELECT count(*) FROM public.autonomous_batches;')),'1');
   assert.equal(last(psql('SET ROLE ai_task_b00106_observer_dev; SELECT count(*) FROM public.autonomous_batch_jobs;')),'1');
 });
 check('reader sees only the target OpenClaw bridge and its two events',()=>{
   assert.equal(last(psql('SET ROLE ai_task_b00106_observer_dev; SELECT count(*) FROM ai_task_bridge.jobs;')),'1');
   assert.equal(last(psql('SET ROLE ai_task_b00106_observer_dev; SELECT count(*) FROM ai_task_bridge.job_events;')),'2');
 });
 check('reader cannot modify rows',()=>fails("SET ROLE ai_task_b00106_observer_dev; UPDATE public.autonomous_batch_jobs SET job_key='B001-99' WHERE job_key='B001-06';"));
 check('existing aicore role preserves read and write scope',()=>{
   assert.equal(last(psql('SET ROLE aicore_dev_runtime; SELECT count(*) FROM public.autonomous_batches;')),'3');
   assert.equal(last(psql('SET ROLE aicore_dev_runtime; SELECT count(*) FROM public.autonomous_batch_jobs;')),'4');
   assert.ok(psql(`SET ROLE aicore_dev_runtime; UPDATE public.autonomous_batches SET company_id='default' WHERE id='${A}' RETURNING id;`).includes(A));
   assert.equal(last(psql('SET ROLE aicore_dev_runtime; SELECT count(*) FROM ai_task_bridge.jobs;')),'2');
 });
 check('Hostinger bypass role retains batch access and anon gets none',()=>{
   assert.equal(last(psql('SET ROLE ai_task_hostinger; SELECT count(*) FROM public.autonomous_batches;')),'3');
   assert.equal(last(psql("select has_table_privilege('anon','public.autonomous_batches','SELECT')::text")),'false');
 });
 console.log(JSON.stringify({kind:'B00106_SYNTHETIC_ONLY_RLS_REVIEW',pgMajor,checks,passed:true,liveDatabaseContacted:false,readOnlyRoleLoginEnabled:false,hostedSchemaModified:false}));
}finally{
 if(started){try{run('rm','-f',db)}catch{}}
}
