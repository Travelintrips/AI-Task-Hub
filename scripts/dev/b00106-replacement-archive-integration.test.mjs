// Local module-mock integration only; never connects to a database or emits
// an authenticated observation. Production reader is unchanged.
import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {EventEmitter} from 'node:events';
import {PARENT_GUARD_SOURCE_SHA,PARENT_GUARD_SQL} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {SUCCESSOR_OBSERVER_POLICY_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {SUCCESSOR_KEY,SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {B00106_PREDECESSOR_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {predecessorFixture} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.fixture.mjs';
import {REPLACEMENT_ARCHIVED_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';

const cases={
 principal:'EXACT_READ_ONLY_PRINCIPAL_REQUIRED',
 write:'RELATION_PRIVILEGE_DRIFT',
 policy:'EXACT_POLICY_FINGERPRINT_REQUIRED',
 fence:'PARENT_DATABASE_FENCE_NOT_VERIFIED',
 missing:'EXACT_ROW',
 fourth:'EXACT_THREE_EVENTS',
 forged:'ARCHIVED_STATE_CHANGED',
 query:'SYNTHETIC_QUERY_FAILED',
};
if(process.argv[2]==='--local-mock'){
 assert.ok(process.execArgv.includes('--experimental-test-module-mocks'));
 const scenario=process.argv[3];assert.ok(Object.hasOwn(cases,scenario));
 const rows=(...rows)=>({rowCount:rows.length,rows});
 const role='ai_task_b00106_observer_dev';
 const tables=['public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs',
 'ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox'];
 const trace=[];let disconnects=0,connections=0;
 const client=new EventEmitter();
 client.end=async()=>{disconnects++};
 let archiveSql,eventSql;
 client.query=async(sql,args)=>{
  assert.equal(typeof sql,'string');
  assert.doesNotMatch(sql,/^\s*(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|COMMIT)\b/i);
  if(sql.startsWith('BEGIN')){trace.push('begin');assert.equal(sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');return rows()}
  if(sql==="SET LOCAL TIME ZONE 'UTC'"){trace.push('utc');return rows()}
  if(sql==='ROLLBACK'){trace.push('rollback');return rows()}
  if(sql.includes("current_setting('transaction_read_only')")){trace.push('principal');return rows({actor:role,login:role,ro:scenario==='principal'?'off':'on',isolation:'repeatable read',version:170000,scoped:true})}
  if(sql.includes('AS write_access')){trace.push('privilege');return rows(...tables.map((relation,i)=>({relation,rls:true,write_access:scenario==='write'&&i===0,table_read:i<4,columns:i===4?['job_id','last_seen_at']:i===5?['batch_id','job_key','status']:['id']})))}
  if(sql.includes("'MAINTAIN'")){trace.push('maintain');return rows({count:0})}
  if(sql===SUCCESSOR_OBSERVER_POLICY_SQL){trace.push('policy');return rows({count:15,sha256:scenario==='policy'?'0'.repeat(64):'ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4'})}
  if(sql===PARENT_GUARD_SQL){trace.push('fence');return rows({source_sha:PARENT_GUARD_SOURCE_SHA,exact_function:true,exact_triggers:scenario==='fence'?9:10,all_triggers:10})}
  if(sql===archiveSql){trace.push('job');assert.deepEqual(args,[REPLACEMENT_ARCHIVED_ID,SUCCESSOR_KEY]);if(scenario==='query')throw Error('SYNTHETIC_QUERY_FAILED');return scenario==='missing'?rows():rows({id:REPLACEMENT_ARCHIVED_ID,lease_until:'2026-12-14T08:58:29.751Z'})}
  if(sql===eventSql){trace.push('events');assert.deepEqual(args,[REPLACEMENT_ARCHIVED_ID]);return rows({events:Array.from({length:scenario==='fourth'?4:3},()=>({payload:{},received_at:'2026-12-17T13:06:40.000Z'}))})}
  if(sql===SUCCESSOR_PARENT_FACTS_SQL){trace.push('parent');return rows({facts:{}})}
  if(sql===B00106_PREDECESSOR_SQL){trace.push('predecessor');return rows({snapshot:predecessorFixture()})}
  if(sql==='SELECT clock_timestamp() AS at'){trace.push('clock');return rows({at:'2026-12-17T13:07:00.000Z'})}
  throw Error('UNEXPECTED_QUERY');
 };
 mock.module(new URL('./b00106-postnative-direct-reader.mjs',import.meta.url),{namedExports:{
  connectAuthenticatedB00106ObserverClient:async()=>{connections++;return client}
 }});
 const m=await import('./b00106-replacement-archive-reader.mjs');
 archiveSql=m.ARCHIVED_JOB_SQL;eventSql=m.ARCHIVED_EVENTS_SQL;
 await assert.rejects(m.readReplacementArchive(),new RegExp(cases[scenario]));
 assert.equal(connections,1);assert.equal(disconnects,1);
 assert.equal(trace.at(-1),'rollback');assert.equal(trace.filter(x=>x==='rollback').length,1);
 assert.deepEqual(trace.slice(0,3),['begin','utc','principal']);
 if(['principal','write','policy','fence'].includes(scenario))assert.equal(trace.includes('job'),false);
 if(['missing','query'].includes(scenario))assert.equal(trace.includes('events'),false);
 if(['fourth','forged'].includes(scenario))assert.deepEqual(trace.slice(-5),['events','parent','predecessor','clock','rollback']);
 console.log('MOCK_DENIAL_ROLLBACK_CLOSE_PASS');
}else{
 for(const scenario of Object.keys(cases))test('isolated reader rejects '+scenario+' and rolls back/closes',()=>{
  const r=spawnSync(process.execPath,['--experimental-test-module-mocks',fileURLToPath(import.meta.url),'--local-mock',scenario],{
   env:{PATH:process.env.PATH,HOME:'/tmp',APP_ENV:'development',NODE_ENV:'development',
    B00106_REPLACEMENT_ARCHIVE_READ_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true'},
   encoding:'utf8',timeout:10000
  });
  assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'MOCK_DENIAL_ROLLBACK_CLOSE_PASS');
 });
}
