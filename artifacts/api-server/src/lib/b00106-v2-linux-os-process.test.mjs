import test from 'node:test';
import assert from 'node:assert/strict';
import {runB00106LinuxOsProcess} from './b00106-v2-linux-os-process.mjs';

const OPTIN='DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY';
const keys=['APP_ENV','NODE_ENV','NODE_TEST_CONTEXT','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED',
 'B00106_LINUX_OS_ADMISSION_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'];
async function env(values,run){
 const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 for(const k of keys){if(values[k]===undefined)delete process.env[k];else process.env[k]=values[k]}
 try{return await run()}finally{
  for(const k of keys){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k]}
 }
}
const fixture={APP_ENV:'development',NODE_ENV:'test',NODE_TEST_CONTEXT:'child-v8',
 B00106_LINUX_FIXED_DB_FIXTURE_ENABLED:OPTIN};
function input(){
 const now=Date.now();
 return {snapshot:{row:{},previousEvents:Array.from({length:12},()=>({})),nowMs:now},
  context:{operationId:'00000000-0000-4000-8000-000000000001',
   notBefore:new Date(now).toISOString(),expiresAt:new Date(now+120000).toISOString(),
   credentialDeadline:new Date(now+180000).toISOString()}};
}
test('OS process is inert before inspecting input when live opt-in is absent',async()=>{
 await env({APP_ENV:'development'},()=>assert.rejects(runB00106LinuxOsProcess({}),/INERT_DEFAULT_OFF/));
});
test('fixture mode requires the exact opt-in and Node-test context',async()=>{
 for(const change of [
  {B00106_LINUX_FIXED_DB_FIXTURE_ENABLED:'true'},
  {NODE_ENV:'development'},{APP_ENV:'production'},{NODE_TEST_CONTEXT:'forged'}
 ])await env({...fixture,...change},()=>assert.rejects(runB00106LinuxOsProcess(input()),/EXACT_DISPOSABLE_TEST_CONTEXT_REQUIRED/));
});
test('live gate rejects a fixture environment before any process or private-key use',async()=>{
 await env({APP_ENV:'development',NODE_ENV:'development',NODE_TEST_CONTEXT:'child-v8',
  B00106_LINUX_OS_ADMISSION_ENABLED:'true'},()=>
  assert.rejects(runB00106LinuxOsProcess(input()),/LIVE_FIXTURE_CONTEXT_FORBIDDEN/));
});
test('caller paths, executor callbacks and witness booleans are not accepted',async()=>{
 await env(fixture,async()=>{
  for(const extra of [{coordinator:'/tmp/not-a-coordinator'},{spawn:()=>{}},
   {hostIdentityAuthenticated:true},{witness:{uid:974}},{fixtureOnly:false}])
   await assert.rejects(runB00106LinuxOsProcess({...input(),...extra}),/EXACT_OPTIONS_REQUIRED/);
  let invoked=false;const a=input();
  Object.defineProperty(a,'context',{enumerable:true,get(){invoked=true;throw Error('getter executed')}});
  await assert.rejects(runB00106LinuxOsProcess(a),/EXACT_OPTIONS_REQUIRED/);
  assert.equal(invoked,false);
 });
});
test('snapshot/context must be bounded finite plain JSON before process launch',async()=>{
 await env(fixture,async()=>{
  const cases=[
   a=>{a.snapshot.previousEvents.pop()},
   a=>{a.snapshot.nowMs=Infinity},
   a=>{a.context.expiresAt=new Date(Date.parse(a.context.notBefore)+120001).toISOString()},
   a=>{a.context.credentialDeadline=a.context.notBefore},
   a=>{a.snapshot.row.loop=a.snapshot.row},
   a=>{a.snapshot.row.data=Buffer.from('not-plain-json')}
  ];
  for(const change of cases){
   const a=input();change(a);
   await assert.rejects(runB00106LinuxOsProcess(a),/BOUNDED_|FINITE_JSON_REQUIRED|PLAIN_JSON_REQUIRED/);
  }
 });
});
test('nested accessors and prototypes cannot supply history or context values',async()=>{
 await env(fixture,async()=>{
  let invoked=false;const a=input();
  Object.defineProperty(a.snapshot.row,'hidden',{enumerable:true,get(){invoked=true;return 'bad'}});
  await assert.rejects(runB00106LinuxOsProcess(a),/PLAIN_JSON_REQUIRED/);
  assert.equal(invoked,false);
  const b=input();Object.setPrototypeOf(b.context,{expiresAt:'changed'});
  await assert.rejects(runB00106LinuxOsProcess(b),/EXACT_OPTIONS_REQUIRED/);
 });
});
