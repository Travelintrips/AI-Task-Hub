import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const name=`batch-map-pg-${process.pid}`;
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const sql=(statement)=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',statement).trim();
try{
 run('run','-d','--rm','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 // The image starts a temporary bootstrap server and restarts it.
 // Execute the required DDL with connection-only retries, not a separate readiness probe.
 let ready=false;
 for(let i=0;i<80;i++){
  try{sql('CREATE TABLE ai_tasks(id INTEGER PRIMARY KEY)');ready=true;break}
  catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await sleep(200)}
 }
 assert.ok(ready,'postgres startup timeout');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_bridge_identity.sql']){
  run('cp',`artifacts/api-server/migrations/${file}`,`${name}:/tmp/${file}`);
  let done=false;for(let i=0;i<40;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f',`/tmp/${file}`);done=true;break}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await sleep(200)}}assert.ok(done,'migration not applied');
 }
 const b='11111111-1111-4111-8111-111111111111',bridge='22222222-2222-4222-8222-222222222222';
 sql(`INSERT INTO autonomous_batches(id,company_id,label) VALUES('${b}','tenant-a','synthetic')`);
 sql(`INSERT INTO autonomous_batch_jobs(batch_id,job_key,title) VALUES('${b}','J01','first'),('${b}','J02','second')`);
 assert.equal(sql(`SELECT count(*) FROM autonomous_batch_jobs WHERE bridge_job_id IS NULL`),'2');
 sql(`UPDATE autonomous_batch_jobs SET bridge_job_id='${bridge}',bridge_callback_id='callback-a' WHERE batch_id='${b}' AND job_key='J01'`);
 assert.equal(sql(`SELECT bridge_callback_id FROM autonomous_batch_jobs WHERE bridge_job_id='${bridge}'`),'callback-a');
 assert.throws(()=>sql(`UPDATE autonomous_batch_jobs SET bridge_job_id='${bridge}',bridge_callback_id='callback-b' WHERE batch_id='${b}' AND job_key='J02'`));
 assert.throws(()=>sql(`UPDATE autonomous_batch_jobs SET bridge_job_id=NULL WHERE batch_id='${b}' AND job_key='J01'`));
 console.log('BATCH_BRIDGE_IDENTITY_PG16_PASS: NULL_DEFAULT EXPLICIT_LINK UNIQUE_BRIDGE_ID ATOMIC_PAIR');
}finally{try{run('rm','-f',name)}catch{}}
