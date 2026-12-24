// Node 24, pg 8, PostgreSQL 17 binaries on PATH. Run with node --test.
// Private disposable cluster only. No caller DSN or existing database.
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {createRequire} from 'node:module';
const {Client}=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url))('pg');
if(process.env.NODE_TEST_CONTEXT!=='child-v8')throw Error('test only');
for(const key of Object.keys(process.env))if(key.startsWith('PG'))delete process.env[key];

const pins=[
 'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 '1b0c7f86-eb73-483d-8542-992b9f0f8ea8',
 '83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879',
 'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
 '7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
 '996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0'
];

// Proof rows are synthetic and tied to the exact checkpoint. Changing evidence
// updates this same row and therefore conflicts with the reconciliation lock.
async function reconcile(c,barrier=async()=>{}){
 await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
 try{
  const {rows:[r]}=await c.query(`SELECT * FROM checkpoint WHERE successor=$1 AND receipt=$2
   AND reservation=$3 AND state_hash=$4 AND intent_hash=$5 AND recovery_hash=$6 FOR UPDATE`,pins);
  let decision='HOLD';
  if(r){
   const {rows:[prior]}=await c.query('SELECT * FROM transition WHERE reservation=$1',[r.reservation]);
   if(prior){
    if(r.phase==='SIMULATED_RESUMED' && r.rev===1 && prior.rev===r.rev)decision='REUSE_CHECKPOINT';
   }else if(r.rev===0 && r.phase==='ACTIVE')decision='WAIT';
   else if(r.rev===0 && r.phase==='STOPPED' && r.proof_rev===r.rev &&
           r.writer==='ROLLED_BACK' && r.effects==='NONE' && r.delivery==='FENCED'){
    const changed=await c.query(`UPDATE checkpoint SET phase='SIMULATED_RESUMED',rev=rev+1
      WHERE reservation=$1 AND rev=0 AND phase='STOPPED' RETURNING rev`,[r.reservation]);
    assert.equal(changed.rowCount,1);
    await c.query('INSERT INTO transition VALUES($1,$2)',[r.reservation,changed.rows[0].rev]);
    await barrier();
    decision='SIMULATED_RESUMED';
   }
  }
  await c.query('COMMIT');
  return decision;
 }catch(err){await c.query('ROLLBACK').catch(()=>{});throw err}
}

async function observe(c,tick){
 for(let i=0;i<3;i++){
  const decision=await reconcile(c);
  if(decision!=='WAIT')return decision;
  if(i<2)await tick();
 }
 return 'HOLD';
}

test('isolated B001-06 PostgreSQL 17',async t=>{
 const dir=mkdtempSync('/tmp/b00106-pg-'),data=dir+'/data',clients=[];
 const run=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:30000});
 let started=false;
 t.after(async()=>{
  await Promise.allSettled(clients.map(c=>c.end()));
  if(started)run('pg_ctl','-D',data,'-m','immediate','-w','stop');
  rmSync(dir,{recursive:true,force:true});
 });
 const probe=createServer();
 await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
 const {port}=probe.address();
 await new Promise(resolve=>probe.close(resolve));
 const password=randomBytes(32).toString('hex');
 writeFileSync(dir+'/pw',password+'\n',{mode:0o600});
 run('initdb','-D',data,'-U','fixture','--auth-local=reject','--auth-host=scram-sha-256','--pwfile='+dir+'/pw','--locale=C','-E','UTF8');
 try{run('pg_ctl','-D',data,'-l',dir+'/log','-o',"-h 127.0.0.1 -c unix_socket_directories='' -p "+port,'-w','start')}catch(e){console.error(readFileSync(dir+'/log','utf8'));throw e}
 started=true;
 async function connect(){
  const c=new Client({host:'127.0.0.1',port,password,database:'postgres',user:'fixture',ssl:false,connectionTimeoutMillis:3000});
  await c.connect();clients.push(c);
  await c.query("SET statement_timeout='8s'; SET idle_in_transaction_session_timeout='15s'");
  return c;
 }
 const admin=await connect(),a=await connect(),b=await connect();
 const one=async(sql,args)=>(await admin.query(sql,args)).rows[0];
 assert.equal((await one('SHOW data_directory')).data_directory,data);
 assert.equal((await one('SHOW listen_addresses')).listen_addresses,'127.0.0.1');
 const version=(await one('SHOW server_version')).server_version;
 assert.match(version,/^17\./);t.diagnostic('PostgreSQL '+version+' temporary loopback only');
 await admin.query(`CREATE TABLE checkpoint(
 singleton boolean PRIMARY KEY CHECK(singleton),successor uuid,receipt uuid,reservation text UNIQUE,
 state_hash text,intent_hash text,recovery_hash text,phase text,rev integer,
 writer text,effects text,delivery text,proof_rev integer);
 CREATE TABLE transition(reservation text PRIMARY KEY REFERENCES checkpoint(reservation),rev integer);
 CREATE TABLE audit(actor integer);
 CREATE FUNCTION track_write() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN INSERT INTO audit VALUES(pg_backend_pid()); RETURN NEW; END $$;
 CREATE TRIGGER track_change AFTER UPDATE ON checkpoint FOR EACH ROW EXECUTE FUNCTION track_write();
 CREATE TRIGGER track_insert AFTER INSERT ON transition FOR EACH ROW EXECUTE FUNCTION track_write();`);
 await admin.query("INSERT INTO checkpoint VALUES(true,$1,$2,$3,$4,$5,$6,'UNCERTAIN',0,NULL,NULL,NULL,NULL)",pins);
 const count=async()=>one('SELECT (SELECT count(*)::int FROM checkpoint) AS reservations,(SELECT count(*)::int FROM transition) AS transitions,rev FROM checkpoint');
 const unchanged={reservations:1,transitions:0,rev:0};
 const safe="UPDATE checkpoint SET phase='STOPPED',writer='ROLLED_BACK',effects='NONE',delivery='FENCED',proof_rev=0";
 await t.test('archived uncertainty cannot advance',async()=>{
  assert.equal(await observe(a,()=>assert.fail()),'HOLD');
  assert.deepEqual(await count(),unchanged);
  assert.equal((await one('SELECT count(*)::int AS n FROM audit')).n,0);
 });
 await t.test('polls release lock and stop at uncertainty or timeout',async()=>{
  await admin.query("UPDATE checkpoint SET phase='ACTIVE'");
  let n=0;
  assert.equal(await observe(a,async()=>{n++}),'HOLD');assert.equal(n,2);
  assert.equal(await observe(a,()=>admin.query("UPDATE checkpoint SET phase='UNCERTAIN'")),'HOLD');
 });
 await t.test('incomplete, stale, mismatched or conflicting evidence prevents writes',async()=>{
  for(const change of ["writer='COMMITTED'","writer=NULL","effects='UNKNOWN'","delivery='PENDING'","proof_rev=1","state_hash='other'"]){
   await admin.query(safe+'; UPDATE checkpoint SET '+change);
   assert.equal(await reconcile(a),'HOLD');
   await admin.query('UPDATE checkpoint SET state_hash=$1',[pins[3]]);
  }
  assert.deepEqual(await count(),unchanged);
 });
 async function blocked(waiter,holder){
  for(let i=0;i<100;i++){
   if((await one('SELECT $1::int=ANY(pg_blocking_pids($2::int)) AS blocked',[holder.processID,waiter.processID])).blocked)return;
   await delay(20);
  }
  assert.fail('no lock observed');
 }
 await t.test('waiting reader rechecks delivery after competing proof update',async()=>{
  await admin.query(safe);
  await a.query("BEGIN; UPDATE checkpoint SET delivery='PENDING'");
  const waiting=reconcile(b);
  try{await blocked(b,a)}finally{await a.query('COMMIT')}
  assert.equal(await waiting,'HOLD');assert.deepEqual(await count(),unchanged);
 });
 await t.test('failure after both writes rolls back both',async()=>{
  await admin.query(safe+'; TRUNCATE audit');
  await assert.rejects(reconcile(a,async()=>{throw Error('interrupted')}),/interrupted/);
  assert.deepEqual(await count(),unchanged);
  assert.equal((await one('SELECT count(*)::int AS n FROM audit')).n,0);
 });
 await t.test('one commit, blocked contender, lost response and fresh connection',async()=>{
  let waiting;
  await reconcile(a,async()=>{
   assert.deepEqual(await count(),unchanged);
   waiting=reconcile(b);
   await blocked(b,a);
  }); // discard the reply as if the caller never received it
  assert.equal(await waiting,'REUSE_CHECKPOINT');
  assert.equal(await reconcile(await connect()),'REUSE_CHECKPOINT');
  assert.deepEqual(await count(),{reservations:1,transitions:1,rev:1});
  assert.deepEqual((await admin.query('SELECT actor FROM audit')).rows,[{actor:a.processID},{actor:a.processID}]);
 });
});
