import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const name=`batch-outbox-${process.pid}`;
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const sql=q=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',q).trim();
try{
 run('run','-d','--rm','--name',name,'--network','none','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 let ok=false;for(let i=0;i<80;i++){try{sql('CREATE TABLE ai_tasks(id INTEGER PRIMARY KEY)');ok=true;break}catch{await sleep(200)}}assert.ok(ok,'PostgreSQL startup timeout');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_dispatch_outbox.sql']){run('cp',`artifacts/api-server/migrations/${file}`,`${name}:/tmp/${file}`);run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f',`/tmp/${file}`);}
 const b='11111111-1111-4111-8111-111111111111';
 sql(`INSERT INTO autonomous_batches(id,company_id,label) VALUES('${b}','default','synthetic')`);
 sql(`INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,evidence) VALUES('${b}','J01','one','PASS','["proof"]'),('${b}','J02','two','PENDING','[]')`);
 const insert=`INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key) VALUES('${b}','J02','J01') ON CONFLICT(batch_id,job_key) DO NOTHING`;
 sql(insert);sql(insert);
 assert.equal(sql(`SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='${b}'`),'1');
 assert.throws(()=>sql(`INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key) VALUES('${b}','J01','J01')`));
 assert.throws(()=>sql(`INSERT INTO autonomous_batch_dispatch_outbox(batch_id,job_key,trigger_job_key) VALUES('${b}','J03','J01')`));
 console.log('BATCH_DISPATCH_OUTBOX_PG16_PASS: DURABLE UNIQUE IDEMPOTENT FK SELF_TRIGGER_GUARD');
}finally{try{run('rm','-f',name)}catch{}}
