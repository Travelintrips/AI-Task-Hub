// Node 24: node --test scripts/dev/b00106-self-recovery-isolated.qa.mjs
// Disposable model only. No endpoint, DSN, live journal, worker dispatch or ACK.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {classifySpentRecovery} from '../../artifacts/api-server/src/lib/b00106-generation3-spent-recovery.mjs';

if(process.env.NODE_TEST_CONTEXT!=='child-v8') throw Error('isolated node test only');

// #598 archive pins. Only the identity is copied into the temporary ledger.
const pins=[
 'dd5bcc43-1613-4a6d-96af-26b0cd7c6f92',
 '1b0c7f86-eb73-483d-8542-992b9f0f8ea8',
 '83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879',
 'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
 '7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
 '996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0'
];

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'b00106-simulation-'));
 const path=join(dir,'simulation.db');
 const db=new DatabaseSync(path);
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
 db.exec(`CREATE TABLE checkpoint (
   singleton INTEGER PRIMARY KEY CHECK(singleton=1),
   successor TEXT,receipt TEXT,reservation TEXT UNIQUE,stateHash TEXT,intentHash TEXT,recoveryHash TEXT,
   phase TEXT DEFAULT 'UNCERTAIN',revision INTEGER DEFAULT 0);
   CREATE TABLE proof(reservation TEXT,revision INTEGER,writer TEXT,effects TEXT,delivery TEXT);
   CREATE TABLE transition(reservation TEXT PRIMARY KEY,revision INTEGER UNIQUE);`);
 db.prepare('INSERT INTO checkpoint VALUES(1,?,?,?,?,?,?,?,0)').run(...pins,'UNCERTAIN');
 return {db,path};
}

// These facts are counterfactual fixtures, never inferred from elapsed time or event count.
function safeExample(db){
 db.exec("INSERT INTO proof SELECT reservation,revision,'ROLLED_BACK','NONE','FENCED' FROM checkpoint");
}

// Both the decision and the single durable checkpoint change are under the same lock.
function reconcile(db,expected,fault=''){
 db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
 try {
  const decide=()=>{
   const row=db.prepare('SELECT * FROM checkpoint').get();
   if(!row || ['successor','receipt','reservation','stateHash','intentHash','recoveryHash']
    .some((k,i)=>row[k]!==expected[i]))return 'HOLD';
   const prior=db.prepare('SELECT * FROM transition').get();
   if(prior)return prior.reservation===row.reservation && prior.revision===row.revision &&
    row.phase==='SIMULATED_RESUMED'?'REUSE_CHECKPOINT':'HOLD';
   if(row.revision!==0)return 'HOLD';
   if(row.phase==='ACTIVE')return 'WAIT';
   if(row.phase==='UNCERTAIN')return 'HOLD';
   if(row.phase!=='STOPPED')return 'HOLD';
   const facts=db.prepare('SELECT * FROM proof').all();
   if(facts.length!==1)return 'HOLD';
   const p=facts[0];
   if(p.reservation!==row.reservation||p.revision!==row.revision||p.writer!=='ROLLED_BACK'||
      p.effects!=='NONE'||p.delivery!=='FENCED')return 'HOLD';
   const result=db.prepare(`UPDATE checkpoint SET phase='SIMULATED_RESUMED',revision=revision+1
    WHERE reservation=? AND revision=? AND phase='STOPPED'`).run(row.reservation,row.revision);
   if(result.changes!==1)throw Error('stale checkpoint');
   if(fault==='before')throw Error('interrupted before commit');
   db.prepare('INSERT INTO transition VALUES(?,?)').run(row.reservation,row.revision+1);
   return 'SIMULATED_RESUMED';
  };
  const outcome=decide();
  db.exec('COMMIT');
  if(fault==='after')throw Error('lost response after commit');
  return outcome;
 }catch(e){
  if(db.isTransaction)db.exec('ROLLBACK');
  throw e;
 }
}

test('archived #587 stays HOLD without any change',t=>{
 const {db}=fixture(t);
 const row=db.prepare('SELECT * FROM checkpoint').get();
 assert.equal(classifySpentRecovery(row).reason,'UNRESOLVED_PRIOR_INTENT');
 const before=db.prepare('SELECT total_changes() AS n').get().n;
 for(let i=0;i<3;i++)assert.equal(reconcile(db,pins),'HOLD');
 assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
});

test('automatic recheck waits, holds on incomplete evidence, then advances once',t=>{
 const {db}=fixture(t);
 db.exec("UPDATE checkpoint SET phase='ACTIVE'");
 assert.equal(reconcile(db,pins),'WAIT');
 db.exec("UPDATE checkpoint SET phase='STOPPED'");
 assert.equal(reconcile(db,pins),'HOLD');
 safeExample(db);
 for(const change of ["writer='UNKNOWN'","writer='COMMITTED'","effects='UNKNOWN'","delivery='PENDING'",
  "reservation='other'","revision=1","effects=NULL"]){
  db.exec('UPDATE proof SET '+change);
  assert.equal(reconcile(db,pins),'HOLD');
  db.exec('DELETE FROM proof');safeExample(db);
 }
 safeExample(db);
 assert.equal(reconcile(db,pins),'HOLD');
 db.exec('DELETE FROM proof');safeExample(db);
 for(const i of pins.keys())assert.equal(reconcile(db,pins.with(i,'different')),'HOLD');
 assert.equal(reconcile(db,pins),'SIMULATED_RESUMED');
 assert.equal(reconcile(db,pins),'REUSE_CHECKPOINT');
});

test('rollback and lost reply survive reopening the disposable file',t=>{
 const {db,path}=fixture(t);
 db.exec("UPDATE checkpoint SET phase='STOPPED'");safeExample(db);
 assert.throws(()=>reconcile(db,pins,'before'),/interrupted/);
 assert.equal(db.prepare('SELECT revision FROM checkpoint').get().revision,0);
 assert.throws(()=>reconcile(db,pins,'after'),/lost response/);
 const reopened=new DatabaseSync(path);
 try{
  assert.equal(reconcile(reopened,pins),'REUSE_CHECKPOINT');
  assert.equal(reopened.prepare('SELECT count(*) AS n FROM transition').get().n,1);
 }finally{reopened.close()}
});

test('two simultaneous connections produce one transition and no competing writes',async t=>{
 const {db,path}=fixture(t);
 db.exec("UPDATE checkpoint SET phase='STOPPED'");safeExample(db);
 const gate=new SharedArrayBuffer(4);
 const workers=[1,2].map(()=>new Worker(`
  const {workerData:{path,pins,gate},parentPort}=require('node:worker_threads');
  const db=new (require('node:sqlite').DatabaseSync)(path);
  parentPort.postMessage('ready');
  Atomics.wait(new Int32Array(gate),0,0,5000);
  const result=(${reconcile.toString()})(db,pins);
  const writes=db.prepare('SELECT total_changes() AS n').get().n;
  db.close();parentPort.postMessage([result,writes]);
 `,{eval:true,workerData:{path,pins,gate}}));
 t.after(()=>Promise.all(workers.map(w=>w.terminate())));
 await Promise.all(workers.map(w=>once(w,'message')));
 const replies=workers.map(w=>once(w,'message'));
 Atomics.store(new Int32Array(gate),0,1);Atomics.notify(new Int32Array(gate),0);
 assert.deepEqual((await Promise.all(replies)).flat().sort(),[['REUSE_CHECKPOINT',0],['SIMULATED_RESUMED',2]]);
 assert.equal(db.prepare('SELECT count(*) AS n FROM checkpoint').get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM transition').get().n,1);
});

// Only ACTIVE can be polled. Each poll releases the transaction before waiting.
// No retry of the transport, including on timeout or an uncertain commit.
async function observe(db,wait){
 for(let i=0;i<3;i++){
  const decision=reconcile(db,pins);
  if(decision!=='WAIT')return decision;
  if(i<2)await wait();
 }
 return 'HOLD';
}

test('bounded polling stops at uncertainty or timeout and rechecks under lock',async t=>{
 const {db}=fixture(t);
 let waits=0;
 const tick=async()=>{assert.equal(db.isTransaction,false);waits++};
 assert.equal(await observe(db,tick),'HOLD');
 assert.equal(waits,0);
 db.exec("UPDATE checkpoint SET phase='ACTIVE'");
 assert.equal(await observe(db,tick),'HOLD');
 assert.equal(waits,2);
 assert.equal(await observe(db,async()=>{
  await tick();
  db.exec("UPDATE checkpoint SET phase='STOPPED'");
  safeExample(db);
 }),'SIMULATED_RESUMED');
 assert.equal(await observe(db,tick),'REUSE_CHECKPOINT');
 assert.equal(waits,3);
});
