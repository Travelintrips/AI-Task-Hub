// CST-DEV B001-06 observer RLS simulation, disposable PostgreSQL16/17 ONLY.
// This script NEVER connects to hosted CST-DEV or PROD, and publishes no ports.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {postgresTcpArgs,waitForPostgresTcp} from './postgres-tcp-fixture.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
const pgMajor=process.env.B00106_RLS_PG_MAJOR??'16';
const tlsTest=process.env.B00106_SYNTHETIC_PG17_TLS_TEST==='true';
if(tlsTest&&pgMajor!=='17')throw Error('B00106_PG17_TLS_REQUIRES_DISPOSABLE_POSTGRES17');
if(!['16','17'].includes(pgMajor))throw Error('B00106_RLS_DISPOSABLE_PG_VERSION_DENIED');
const image='postgres:'+pgMajor+'-alpine';
const db='b00106-observer-rls-synthetic-'+pgMajor+'-'+process.pid;
const fixture=join(repo,'docs/ops/b00106/observer-rls-synthetic-only.sql');
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const psql=(query,user='postgres')=>run('exec','-e','PGCONNECT_TIMEOUT=1',db,'psql','-X','-w','-h','127.0.0.1','-p','5432','-U',user,'-At','-v','ON_ERROR_STOP=1','-c',query);
// Localhost-only disposable TLS identity test; never uses a hosted credential.
const psqlVerifiedTls=(query,user)=>run('exec','-e','PGCONNECT_TIMEOUT=1','-e','PGSSLMODE=verify-full',
 '-e','PGSSLROOTCERT=/var/lib/postgresql/server.crt',db,'psql','-X','-w','-h','localhost','-p','5432','-d','postgres','-U',user,'-At','-v','ON_ERROR_STOP=1','-c',query);
const last=s=>s.trim().split(/\r?\n/).at(-1);
const fails=(query,user='postgres')=>{
 const args=['exec','-e','PGCONNECT_TIMEOUT=1',db,'psql','-X','-w','-h','127.0.0.1','-p','5432','-U',user,'-At','-v','ON_ERROR_STOP=1','-c',query];
 const r=spawnSync('docker',args,{encoding:'utf8',timeout:30000});
 assert.notEqual(r.status,0,'Expected denial but statement was accepted');
};
const A='cca69bba-0582-474b-aec8-1c478afbf09e', B='11111111-2222-4333-8444-555555555555',C='22222222-3333-4444-8555-666666666666';
const JOB='978fd789-c82f-487a-8a6c-ba5039f0bf5c', OTHER='bbbbbbbb-aaaa-4aaa-8aaa-bbbbbbbbbbbb';
let started=false,checks=0,tempCertDir=null;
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
 check('existing aicore role retains INSERT and DELETE on both batch relations',()=>{
   const extra='33333333-4444-4555-8666-777777777777';
   assert.ok(psql(`SET ROLE aicore_dev_runtime; INSERT INTO public.autonomous_batches(id,company_id) VALUES('${extra}','default') RETURNING id;`).includes(extra));
   assert.ok(psql(`SET ROLE aicore_dev_runtime; INSERT INTO public.autonomous_batch_jobs(batch_id,job_key) VALUES('${extra}','B001-08') RETURNING job_key;`).includes('B001-08'));
   assert.ok(psql(`SET ROLE aicore_dev_runtime; DELETE FROM public.autonomous_batch_jobs WHERE batch_id='${extra}' AND job_key='B001-08' RETURNING job_key;`).includes('B001-08'));
   assert.ok(psql(`SET ROLE aicore_dev_runtime; DELETE FROM public.autonomous_batches WHERE id='${extra}' RETURNING id;`).includes(extra));
 });
 check('Hostinger bypass role retains batch access and anon gets none',()=>{
   assert.equal(last(psql('SET ROLE ai_task_hostinger; SELECT count(*) FROM public.autonomous_batches;')),'3');
   assert.equal(last(psql("select has_table_privilege('anon','public.autonomous_batches','SELECT')::text")),'false');
 });
 if(tlsTest){
   assert.match(last(psql('SHOW server_version_num')),/^17\d{4}$/,'TLS probe must use PostgreSQL 17');
   // Generate short-lived *synthetic-only* TLS files outside any repo and
   // delete them immediately. No credentials are accepted from the user.
   tempCertDir=await mkdtemp(join(tmpdir(),'b00106-pg17-tls-'));
   const cert=join(tempCertDir,'server.crt'),key=join(tempCertDir,'server.key');
   execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1',
      '-keyout',key,'-out',cert],{stdio:'ignore',timeout:20000});
   await chmod(key,0o600);
   run('cp',key,db+':/var/lib/postgresql/server.key');
   run('cp',cert,db+':/var/lib/postgresql/server.crt');
   run('exec','-u','root',db,'sh','-c',
     'chmod 600 /var/lib/postgresql/server.key && chown postgres:postgres /var/lib/postgresql/server.key /var/lib/postgresql/server.crt');
   psql("ALTER SYSTEM SET ssl='on'");
   psql("ALTER SYSTEM SET ssl_cert_file='/var/lib/postgresql/server.crt'");
   psql("ALTER SYSTEM SET ssl_key_file='/var/lib/postgresql/server.key'");
   assert.equal(last(psql('select pg_reload_conf()')),'t');
   // The staged NOLOGIN identity is proven inert first; only a later
   // *disposable* LOGIN activation tests future principal/TLS behavior.
   psql('ALTER ROLE ai_task_b00106_observer_dev LOGIN');
   check('PG17 synthetic direct session uses the exact principal, TLS verify-full and read-only default',()=>{
     const data=last(psqlVerifiedTls("SELECT current_user||','||session_user||','||(select ssl from pg_stat_ssl where pid=pg_backend_pid())::text||','||current_setting('transaction_read_only')",'ai_task_b00106_observer_dev'));
     assert.equal(data,'ai_task_b00106_observer_dev,ai_task_b00106_observer_dev,true,on');
   });
   check('PG17 synthetic direct reader is isolated from foreign job and bridge rows',()=>{
     assert.equal(last(psqlVerifiedTls('SELECT count(*) FROM public.autonomous_batches','ai_task_b00106_observer_dev')),'1');
     assert.equal(last(psqlVerifiedTls('SELECT count(*) FROM public.autonomous_batch_jobs','ai_task_b00106_observer_dev')),'1');
     assert.equal(last(psqlVerifiedTls('SELECT count(*) FROM ai_task_bridge.jobs','ai_task_b00106_observer_dev')),'1');
     assert.equal(last(psqlVerifiedTls('SELECT count(*) FROM ai_task_bridge.job_events','ai_task_b00106_observer_dev')),'2');
     const result=spawnSync('docker',['exec','-e','PGSSLMODE=verify-full',
       '-e','PGSSLROOTCERT=/var/lib/postgresql/server.crt',db,
       'psql','-X','-w','-h','localhost','-p','5432','-d','postgres','-U','ai_task_b00106_observer_dev',
       '-At','-v','ON_ERROR_STOP=1','-c',"UPDATE public.autonomous_batch_jobs SET job_key='DENIED' WHERE job_key='B001-06'"],
       {encoding:'utf8',timeout:15000});
     assert.notEqual(result.status,0,'synthetic independent reader must never write');
   });
 }
 console.log(JSON.stringify({kind:'B00106_SYNTHETIC_ONLY_RLS_REVIEW',pgMajor,checks,passed:true,liveDatabaseContacted:false,readOnlyRoleLoginEnabled:tlsTest,hostedSchemaModified:false}));
}finally{
 if(started){try{run('rm','-f',db)}catch{}}
 if(tempCertDir)await rm(tempCertDir,{recursive:true,force:true});
}
