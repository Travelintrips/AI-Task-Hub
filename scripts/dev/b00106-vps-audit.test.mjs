import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareSnapshot} from './b00106-vps-audit.mjs';
const s=JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url)));
function sample(){
 return {off:true,tls:true,readonly:true,empty:true,count:2,status:'RUNNING',expired:true,id:s.successorId,
 job:s.expectedJobSha256,events:s.expectedEventsSha256,observed:new Date().toISOString()};
}
test('matching record remains on HOLD and gives no authority',()=>{
 const r=compareSnapshot(sample());
 assert.equal(r.decision,'HOLD');
 for(const key of ['originAuthenticated','independentObserver','grantsClaim','grantsExecution','grantsAck'])assert.equal(r[key],false);
});
for(const [key,value] of Object.entries({off:false,tls:false,readonly:false,empty:false,count:3,status:'FAILED',expired:false,id:'foreign',job:'drift',events:'drift',observed:'invalid'}))
 test('reject '+key,()=>assert.throws(()=>compareSnapshot({...sample(),[key]:value}),/RUNTIME_GUARD|DATABASE_DRIFT|STALE_SAMPLE/));
for(const offset of [-10000,10000])test('clock offset '+offset,()=>assert.throws(()=>compareSnapshot({...sample(),observed:new Date(Date.now()+offset).toISOString()}),/STALE_SAMPLE/));
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('reject ambiguous timestamps',()=>{
 const a=sample();
 assert.throws(()=>compareSnapshot({...a,observed:a.observed.replace('Z','+00:00')}),/STALE_SAMPLE/);
});
for(const args of [[],['apply'],['--target=production']]){
 test('CLI denies CI access before reading protected files '+JSON.stringify(args),()=>{
  const path=fileURLToPath(new URL('./b00106-vps-audit.mjs',import.meta.url));
  const child=spawnSync(process.execPath,[path,...args],{encoding:'utf8',env:{CI:'true'},timeout:10000});
  assert.equal(child.status,1);
  const out=JSON.parse(child.stdout);
  assert.equal(out.error,'LOCAL_ONLY');
  assert.equal(out.decision,'HOLD');
  assert.equal(out.grantsExecution,false);
  assert.equal(out.grantsAck,false);
 });
}
