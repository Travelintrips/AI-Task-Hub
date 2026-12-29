import assert from 'node:assert/strict';
import {planNextVerifiedBatchJob} from '../../artifacts/api-server/src/lib/autonomous-batch-bridge-identity.ts';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const name=`batch-outbox-${process.pid}`;
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const sql=q=>run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At','-c',q).trim();
try{
 run('run','-d','--rm','--name',name,'--network','none','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:16-alpine');
 let ok=false;for(let i=0;i<80;i++){try{sql('CREATE TABLE ai_tasks(id INTEGER PRIMARY KEY)');ok=true;break}catch{await sleep(200)}}assert.ok(ok,'PostgreSQL startup timeout');
 for(const file of ['20261129_dev_autonomous_batches.sql','20261130_dev_batch_dispatch_outbox.sql']){run('cp',`artifacts/api-server/migrations/${file}`,`${name}:/tmp/${file}`);let applied=false;for(let i=0;i<80;i++){try{run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f',`/tmp/${file}`);applied=true;break}catch(e){if(!/connection to server|could not connect|starting up|server closed the connection/i.test(String(e.stderr)))throw e;await sleep(200)}}assert.ok(applied,'migration connection timeout');}
 sql(`CREATE SCHEMA ai_task_bridge; CREATE TABLE ai_task_bridge.jobs(id UUID PRIMARY KEY,source TEXT NOT NULL,status TEXT NOT NULL,external_id TEXT NOT NULL)`);
 sql(`ALTER TABLE autonomous_batch_jobs ADD COLUMN bridge_job_id UUID; ALTER TABLE autonomous_batch_jobs ADD COLUMN bridge_callback_id TEXT`);
 // Apply the stricter candidate only in this network-isolated synthetic database.
 run('cp','scripts/dev/b00107-sequential-outbox-review-candidate.sql',`${name}:/tmp/sequential-candidate.sql`);
 run('exec',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-f','/tmp/sequential-candidate.sql');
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
 assert.equal(sql(`SELECT autonomous_batch_confirm_dispatch('${b}','J02','${token}')`),'f');
 const bridge='22222222-2222-4222-8222-222222222222';
 sql(`INSERT INTO ai_task_bridge.jobs(id,source,status,external_id) VALUES('${bridge}','OPENCLAW','QUEUED','batch:${b}:job:J02')`);
 sql(`UPDATE autonomous_batch_jobs SET bridge_job_id='${bridge}',bridge_callback_id='synthetic-callback' WHERE batch_id='${b}' AND job_key='J02'`);
 assert.equal(sql(`SELECT autonomous_batch_confirm_dispatch('${b}','J02','${token}')`),'t');
 assert.equal(sql(`SELECT autonomous_batch_confirm_dispatch('${b}','J02','${token}')`),'f');
 assert.equal(sql(`SELECT autonomous_batch_claim_dispatch('${b}','J02',180) IS NULL`),'t');
 sql(`UPDATE autonomous_batch_jobs SET status='PARTIAL' WHERE batch_id='${b}' AND job_key='J01'`);
 assert.equal(sql(`SELECT autonomous_batch_enqueue_verified_successor('${b}','J01','J02')`),'f');
 sql(`UPDATE autonomous_batch_jobs SET status='PASS' WHERE batch_id='${b}' AND job_key='J01'`);
 sql(`UPDATE autonomous_batch_jobs SET status='RUNNING' WHERE batch_id='${b}' AND job_key='J02'`);
 assert.equal(sql(`SELECT autonomous_batch_enqueue_verified_successor('${b}','J01','J02')`),'f');
 const seq='33333333-3333-4333-8333-333333333333';
 sql(`INSERT INTO autonomous_batches(id,company_id,label) VALUES('${seq}','default','synthetic sequence')`);
 sql(`INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status,evidence) VALUES
 ('${seq}','J01','earlier','PENDING','[]'),
 ('${seq}','J02','trigger','PASS','["proof"]'),
 ('${seq}','J03','next','PENDING','[]'),
 ('${seq}','J04','later','PENDING','[]')`);
 const enqueue=(trigger,next)=>sql(`SELECT autonomous_batch_enqueue_verified_successor('${seq}','${trigger}','${next}')`);
 assert.equal(enqueue('J02','J03'),'f');
 sql(`UPDATE autonomous_batch_jobs SET status='PASS',evidence='["proof"]' WHERE batch_id='${seq}' AND job_key='J01'`);
 assert.equal(enqueue('J02','J04'),'f');
 sql(`UPDATE autonomous_batch_jobs SET status='PASS',evidence='["proof"]' WHERE batch_id='${seq}' AND job_key='J04'`);
 assert.equal(enqueue('J02','J03'),'f');
 sql(`UPDATE autonomous_batch_jobs SET status='PENDING',evidence='[]' WHERE batch_id='${seq}' AND job_key='J04'`);
 assert.equal(sql(`SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='${seq}'`),'0');
 // Compose the advisory plan and existing enqueue function using only
 // synthetic persisted rows in this disposable database. Not live authorization.
 const scope={batchId:seq,companyId:'default'};
 const priorBridge='44444444-4444-4444-8444-444444444444';
 const priorCallback='synthetic-sequence-callback';
 sql(`UPDATE autonomous_batch_jobs SET bridge_job_id='${priorBridge}',bridge_callback_id='${priorCallback}' WHERE batch_id='${seq}' AND job_key='J02'`);
 const identity={...scope,jobKey:'J02',bridgeJobId:priorBridge,callbackId:priorCallback};
 const ack={bridgeJobId:priorBridge,callbackId:priorCallback,status:'COMPLETED',verifiedAt:'2026-01-01T00:00:00Z'};
 const readSnapshot=()=>({...scope,jobs:JSON.parse(sql(`SELECT json_agg(row_to_json(j) ORDER BY j.job_key) FROM (SELECT job_key,status,evidence,bridge_job_id,bridge_callback_id FROM autonomous_batch_jobs WHERE batch_id='${seq}') j`))});
 const plan=(receipt=ack)=>planNextVerifiedBatchJob({scope,snapshot:readSnapshot(),identity,ack:receipt});
 assert.equal(plan({...ack,callbackId:'wrong'}),null);
 assert.equal(sql(`SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='${seq}'`),'0');
 const candidate=plan();
 assert.deepEqual(candidate,{...scope,predecessor:'J02',nextJobKey:'J03'});
 assert.equal(enqueue(candidate.predecessor,candidate.nextJobKey),'t');
 assert.equal(enqueue(candidate.predecessor,candidate.nextJobKey),'t');
 assert.equal(sql(`SELECT count(*) FROM autonomous_batch_dispatch_outbox WHERE batch_id='${seq}'`),'1');
 console.log('B00107_SEQUENTIAL_OUTBOX_PASS: EARLIER_PENDING_DENIED SKIP_DENIED STALE_PASS_DENIED EXACT_NEXT_ACCEPTED REPLAY_SINGLE_ROW ADVISORY_DATABASE_COMPOSITION');
 console.log('BATCH_DISPATCH_OUTBOX_PG16_PASS: DURABLE UNIQUE IDEMPOTENT FK SELF_TRIGGER_GUARD PASS_EVIDENCE_REQUIRED ACTIVE_JOB_BLOCKED LEASE_FENCING_PASS BRIDGE_REGISTRATION_REQUIRED');
}finally{try{run('rm','-f',name)}catch{}}
