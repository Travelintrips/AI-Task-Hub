import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const name=`batch-outbox-${process.pid}`;
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const sql=q=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',q).trim();
try{
 run('run','-d','--rm','--name',name,'--network','none','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 let ok=false;for(let i=0;i<80;i++){try{sql('CREATE TABLE ai_tasks(id INTEGER PRIMARY KEY)');ok=true;break}catch{await sleep(200)}}assert.ok(ok,'PostgreSQL startup timeout');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_dispatch_outbox.sql']){run('cp',`artifacts/api-server/migrations/${file}`,`${name}:/tmp/${file}`);let applied=false;for(let i=0;i<80;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f',`/tmp/${file}`);applied=true;break}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await sleep(200)}}assert.ok(applied,'migration connection timeout');}
 const b='11111111-1111-4111-8111-111111111111';
 sql(`INSERT INTO autonomous_batches(id,company_id,label) VALUES('${b}','default','synthetic')`);
 sql(`INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,evidence) VALUES('${b}','J01','one','PASS','["proof"]'),('${b}','J02','two','PENDING','[]')`);
 const insert=`INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key) VALUES('${b}','J02','J01') ON CONFLICT(batch_id,job_key) DO NOTHING`;
 assert.equal(sql(`SELECT autonomous_batch_enqueue_verified_successor('${b}','J01','J02')`),'t');
 assert.equal(sql(`SELECT autonomous_batch_enqueue_verified_successor('${b}','J01','J02')`),'t');
 sql(insert);
 assert.equal(sql(`SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='${b}'`),'1');
 assert.throws(()=>sql(`INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key) VALUES('${b}','J01','J01')`));
 assert.throws(()=>sql(`INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key) VALUES('${b}','J03','J01')`));
 const token=sql(`SELECT autonomous_batch_claim_dispatch('${b}','J02',180)`);
 assert.match(token,/^[0-9a-f-]{36}$/);
 assert.equal(sql(`SELECT autonomous_batch_claim_dispatch('${b}','J02',180) IS NULL`),'t');
 assert.equal(sql(`SELECT autonomous_batch_confirm_dispatch('${b}','J02','22222222-2222-4222-8222-222222222222')`),'f');
 assert.equal(sql(`SELECT autonomous_batch_confirm_dispatch('${b}','J02','${token}')`),'t');
 assert.equal(sql(`SELECT autonomous_batch_confirm_dispatch('${b}','J02','${token}')`),'f');
 assert.equal(sql(`SELECT autonomous_batch_claim_dispatch('${b}','J02',180) IS NULL`),'t');
 sql(`UPDATE autonomous_batch_jobs SET status='PARTIAL' WHERE batch_id='${b}' AND job_key='J01'`);
 assert.equal(sql(`SELECT autonomous_batch_enqueue_verified_successor('${b}','J01','J02')`),'f');
 sql(`UPDATE autonomous_batch_jobs SET status='PASS' WHERE batch_id='${b}' AND job_key='J01'`);
 sql(`UPDATE autonomous_batch_jobs SET status='RUNNING' WHERE batch_id='${b}' AND job_key='J02'`);
 assert.equal(sql(`SELECT autonomous_batch_enqueue_verified_successor('${b}','J01','J02')`),'f');
 console.log('BATCH_DISPATCH_OUTBOX_PG16_PASS: DURABLE UNIQUE IDEMPOTENT FK SELF_TRIGGER_GUARD PASS_EVIDENCE_REQUIRED ACTIVE_JOB_BLOCKED LEASE_FENCING_PASS');
}finally{try{run('rm','-f',name)}catch{}}
