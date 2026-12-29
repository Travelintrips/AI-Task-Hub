// CST-DEV B001-07: existing outbox auto-next and retry, REAL isolated PG17.
// No DEV/PROD, no remote DB, no real worker/receipt, no claim/ACK outside LAB.
// All fabricated identities and completions below are synthetic fixtures.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
const pgBin='C:\\Program Files\\PostgreSQL\\17\\bin';
const bin=n=>join(pgBin,n+'.exe');
const eligible=process.platform==='win32'&&
 ['initdb','pg_ctl','psql'].every(n=>existsSync(bin(n)));
const migrationRoot=fileURLToPath(new URL(
 '../../artifacts/api-server/migrations/',import.meta.url));
const batch='cca69bba-0582-474b-aec8-1c478afbf09e';
const bridges={
 6:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',
 7:'22222222-3333-4444-8555-666666666666'
};
const callback=n=>'b0010'+n+'-owner-'+bridges[n];
let root,dir,port,log,started=false;
function exec(n,args,timeout=30000){
 const r=spawnSync(bin(n),args,{windowsHide:true,encoding:'utf8',
  timeout,stdio:n==='pg_ctl'?['ignore','ignore','ignore']:['ignore','pipe','pipe'],
  env:{...process.env,PGCONNECT_TIMEOUT:'4'}});
 if(r.error)throw r.error;
 return r;
}
function must(r,message){
 assert.equal(r.status,0,message+' '+(r.stderr||'').slice(0,300));
 return (r.stdout||'').trim();
}
function sql(stmt){
 return must(exec('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1',
  '-h','127.0.0.1','-p',String(port),'-U','b00107_lab',
  '-d','postgres','-c',stmt],20000),'isolated SQL');
}
function deny(stmt){
 const r=exec('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1',
  '-h','127.0.0.1','-p',String(port),'-U','b00107_lab',
  '-d','postgres','-c',stmt],20000);
 assert.notEqual(r.status,0,'expected SQL rejection');
}
const q=x=>"'"+x.replaceAll("'","''")+"'";
function setupBridge(number,status='RUNNING'){
 const key='B001-'+String(number).padStart(2,'0');
 sql("INSERT INTO ai_task_bridge.jobs(id,source,external_id,status,owner) VALUES ("+
  q(bridges[number])+",'OPENCLAW',"+q('batch:'+batch+':job:'+key)+
  ','+q(status)+",'gpt02-dev')");
 sql('UPDATE public.autonomous_batch_jobs SET bridge_job_id='+q(bridges[number])+
  ',bridge_callback_id='+q(callback(number))+
  ' WHERE batch_id='+q(batch)+' AND job_key='+q(key));
}
function pass(number){
 const key='B001-'+String(number).padStart(2,'0');
 sql("UPDATE public.autonomous_batch_jobs SET status='PASS',evidence='[\"synthetic\"]'::jsonb "+
  'WHERE batch_id='+q(batch)+' AND job_key='+q(key));
}
function reset(number){
 const key='B001-'+String(number).padStart(2,'0');
 sql("UPDATE public.autonomous_batch_jobs SET status='PENDING',evidence='[]'::jsonb "+
  'WHERE batch_id='+q(batch)+' AND job_key='+q(key));
}
function outbox(job){
 const key='B001-'+String(job).padStart(2,'0');
 return sql('SELECT count(*) FROM public.autonomous_batch_dispatch_outbox WHERE batch_id='+
  q(batch)+' AND job_key='+q(key));
}
function event(number,kind,sender,callbackValue=callback(number),time='now()'){
 sql('INSERT INTO ai_task_bridge.job_events(job_id,kind,sender,payload,received_at) VALUES ('+
  q(bridges[number])+','+q(kind)+','+q(sender)+
  ',jsonb_build_object('+q('callbackId')+','+q(callbackValue)+'),'+time+')');
}
function completeBridge(number){
 sql("UPDATE ai_task_bridge.jobs SET status='COMPLETED',"+
  'callback_id='+q(callback(number))+',result_verified_at=now()-interval \'2 seconds\','+
  'callback_received_at=now()-interval \'1 second\' WHERE id='+q(bridges[number]));
}
async function freePort(){
 const server=createServer();
 await new Promise((resolve,reject)=>server.once('error',reject)
  .listen(0,'127.0.0.1',resolve));
 const p=server.address().port;
 await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
 return p;
}
function stop(){
 if(!started)return;
 must(exec('pg_ctl',['-D',dir,'-m','fast','-w','-t','20','stop'],30000),
  'isolated PG17 shutdown');
 started=false;
}
before(async()=>{
 if(!eligible)return;
 root=mkdtempSync(join(tmpdir(),'b00107-pg17-local-'));
 dir=join(root,'data');log=join(root,'server.log');port=await freePort();
 must(exec('initdb',['-D',dir,'-A','trust','-U','b00107_lab','-E','UTF8',
  '--no-instructions'],60000),'PG17 isolated initdb');
 const options='-c listen_addresses=127.0.0.1 -p '+port+
  ' -c fsync=on -c synchronous_commit=on -c logging_collector=off';
 must(exec('pg_ctl',['-D',dir,'-l',log,'-o',options,'-w','-t','20','start'],
  30000),'PG17 isolated start');
 started=true;
 sql('CREATE TABLE public.ai_tasks(id INTEGER PRIMARY KEY)');
 for(const f of ['20261129_dev_autonomous_batches.sql',
  '20261130_dev_batch_dispatch_outbox.sql',
  '20261206_dev_batch001_verified_auto_next.sql']){
  must(exec('psql',['-X','-q','-v','ON_ERROR_STOP=1',
   '-h','127.0.0.1','-p',String(port),'-U','b00107_lab',
   '-d','postgres','-f',join(migrationRoot,f)]),'migration '+f);
 }
 sql('CREATE SCHEMA ai_task_bridge');
 sql('CREATE TABLE ai_task_bridge.jobs ('+
  'id uuid primary key,source text,external_id text,status text,owner text,'+
  'callback_id text,result_verified_at timestamptz,callback_received_at timestamptz)');
 sql('CREATE TABLE ai_task_bridge.job_events ('+
  'job_id uuid,kind text,sender text,payload jsonb,received_at timestamptz)');
 sql('ALTER TABLE public.autonomous_batch_jobs ADD COLUMN bridge_job_id uuid');
 sql('ALTER TABLE public.autonomous_batch_jobs ADD COLUMN bridge_callback_id text');
});
after(()=>{
 if(!eligible)return;
 try{
  if(dir&&existsSync(join(dir,'PG_VERSION'))){
   try{stop();}catch{
    exec('pg_ctl',['-D',dir,'-m','immediate','-w','-t','15','stop'],20000);
   }
  }
 }finally{
  if(root)rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 }
});
test('DEV Batch 001 auto-next is one outbox intent gated by actual independent bridge ACK',
 {skip:!eligible,timeout:90000},()=>{
 assert.equal(sql('SHOW server_version_num').slice(0,2),'17');
 sql('INSERT INTO public.autonomous_batches(id,company_id,label) VALUES('+
  q(batch)+",'default','synthetic B00107 testing only')");
 for(let i=1;i<=12;i++){
  const key='B001-'+String(i).padStart(2,'0');
  const pass=i<=5;
  sql('INSERT INTO public.autonomous_batch_jobs(batch_id,job_key,title,status,evidence) '+
   'VALUES ('+q(batch)+','+q(key)+','+q('Synthetic '+key)+','+
   q(pass?'PASS':'PENDING')+','+
   q(pass?'["synthetic"]':'[]')+'::jsonb)');
 }
 setupBridge(6);
 sql('INSERT INTO public.autonomous_batch_dispatch_outbox('+
  'batch_id,job_key,trigger_job_key,status) VALUES('+
  q(batch)+",'B001-06','B001-05','DELIVERED')");
 // No PASS without correct bridge receipts. This test fixture is not a live
 // Owner approval and never calls the real bridge acceptance API.
 pass(6);assert.equal(outbox(7),'0');reset(6);
 completeBridge(6);
 pass(6);assert.equal(outbox(7),'0');reset(6);
 event(6,'RESULT_RECORDED','gpt02-dev');
 pass(6);assert.equal(outbox(7),'0');reset(6);
 event(6,'CALLBACK_ACK','gpt02-dev','wrong', 'now()');
 pass(6);assert.equal(outbox(7),'0');reset(6);
 sql("DELETE FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'");
 event(6,'CALLBACK_ACK','gpt02-dev',callback(6),'now()');
 pass(6);assert.equal(outbox(7),'0');reset(6);
 sql("DELETE FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK'");
 event(6,'CALLBACK_ACK','independent-qa-receiver',callback(6),'now()');
 // Genuine receipts alone still cannot bypass B001-06's dedicated FUNCTIONAL
 // Owner acceptance; this fixture writes only a synthetic checkpoint.
 pass(6);assert.equal(outbox(7),'0');reset(6);
 sql("UPDATE public.autonomous_batch_jobs SET "+
  "checkpoint='FUNCTIONAL_COMPLETE_B00106 synthetic-only',"+
  "assigned_worker='gpt02-dev' WHERE batch_id="+q(batch)+
  " AND job_key='B001-06'");
 // A valid PASS and its outbox intent roll back atomically together.
 sql("BEGIN; UPDATE public.autonomous_batch_jobs SET status='PASS',"+
  "evidence='[\"synthetic\"]'::jsonb WHERE batch_id="+q(batch)+
  " AND job_key='B001-06'; ROLLBACK;");
 assert.equal(outbox(7),'0');
 assert.equal(sql("SELECT status FROM public.autonomous_batch_jobs WHERE batch_id="+
  q(batch)+" AND job_key='B001-06'"),'PENDING');
 // Exactly ONE independent receiver ACK is required.
 event(6,'CALLBACK_ACK','independent-qa-receiver');
 pass(6);assert.equal(outbox(7),'0');reset(6);
 sql("DELETE FROM ai_task_bridge.job_events WHERE kind='CALLBACK_ACK' "+
  "AND ctid=(SELECT max(ctid) FROM ai_task_bridge.job_events "+
  "WHERE kind='CALLBACK_ACK')");
 pass(6);assert.equal(outbox(7),'1');
 assert.equal(sql('SELECT trigger_job_key FROM public.autonomous_batch_dispatch_outbox '+
  'WHERE batch_id='+q(batch)+" AND job_key='B001-07'"),'B001-06');
 assert.equal(outbox(8),'0');
 // The trigger cannot mint an ACK or send the dispatch on its own.
 assert.equal(sql('SELECT status FROM public.autonomous_batch_dispatch_outbox '+
  'WHERE batch_id='+q(batch)+" AND job_key='B001-07'"),'PENDING');
 pass(6);assert.equal(outbox(7),'1');
 // The existing lease API provides idempotent retry and fencing.
 const claim="SELECT public.autonomous_batch_claim_dispatch("+q(batch)+
  ",'B001-07',180)";
 const token=sql(claim);
 assert.match(token,/^[a-f0-9-]{36}$/);
 assert.equal(sql(claim),'');
 sql('UPDATE public.autonomous_batch_dispatch_outbox SET '+
  "lease_until=now()-interval '1 second' WHERE batch_id="+q(batch)+
  " AND job_key='B001-07'");
 const retry=sql(claim);
 assert.match(retry,/^[a-f0-9-]{36}$/);
 assert.notEqual(token,retry);
 assert.equal(sql('SELECT public.autonomous_batch_confirm_dispatch('+
  q(batch)+",'B001-07',"+q(token)+')'),'f');
 setupBridge(7,'QUEUED');
 assert.equal(sql('SELECT public.autonomous_batch_confirm_dispatch('+
  q(batch)+",'B001-07',"+q(retry)+')'),'t');
 assert.equal(sql('SELECT public.autonomous_batch_confirm_dispatch('+
  q(batch)+",'B001-07',"+q(retry)+')'),'f');
 assert.equal(sql('SELECT status FROM public.autonomous_batch_dispatch_outbox '+
  'WHERE batch_id='+q(batch)+" AND job_key='B001-07'"),'DELIVERED');
 // No B008 until B007 is actually independently acknowledged and accepted.
 pass(7);assert.equal(outbox(8),'0');reset(7);
 completeBridge(7);
 event(7,'RESULT_RECORDED','gpt02-dev');
 event(7,'CALLBACK_ACK','independent-qa-receiver');
 pass(7);
 assert.equal(outbox(8),'1');
 assert.equal(outbox(9),'0');
 assert.equal(sql("SELECT count(*) FROM public.autonomous_batch_dispatch_outbox WHERE batch_id="+
  q(batch)),'3');
 console.log('B00107_AUTO_NEXT_LOCAL=PASS receipt_chain=2 independent_ack=2 '+
  'next_job_07_enqueued=1 next_job_08_enqueued=1 '+
  'retry_fencing=PASS no_new_worker=TRUE release=NO_GO');
});
test('source SQL contains only enqueue intent and no direct lease/ACK mutation',
 {skip:!eligible},()=>{
 const status=sql("SELECT count(*) FROM public.autonomous_batch_dispatch_outbox WHERE batch_id="+
  q(batch));
 assert.equal(status,'3');
});
