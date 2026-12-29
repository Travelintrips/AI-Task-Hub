import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyDevClaimRuntime} from './b00106-postnative-dev-runtime-gate.mjs';
import {POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
const entries=()=>[
 'NODE_ENV=development','APP_ENV=development',
 'AI_TASK_DEV_B00106_POSTNATIVE_ENABLED=true',
 'AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED=true',
 'AI_TASK_DEV_B00106_SOURCE_COMMIT='+POSTNATIVE_SOURCE,
 'AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED=false'
];
test('only exact healthy live DEV env qualifies as producer preflight',()=>{
 const x=verifyDevClaimRuntime({envEntries:entries(),health:'healthy'});
 assert.equal(x.kind,'B00106_DEV_RUNTIME_CLAIM_ENDPOINT_READY');
 assert.equal(x.grantsClaim,false);assert.equal(x.grantsExecution,false);
});
test('claim flag absent fails before contacting producer',()=>{
 const env=entries().filter(x=>!x.startsWith('AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED='));
 assert.throws(()=>verifyDevClaimRuntime({envEntries:env,health:'healthy'}),
  /LIVE_DEV_CLAIM_FLAG_NOT_READY/);
});
test('wrong source or PROD environment fails closed',()=>{
 for(const key of ['AI_TASK_DEV_B00106_SOURCE_COMMIT','APP_ENV','NODE_ENV']){
  const env=entries().map(x=>x.startsWith(key+'=')?key+'=wrong':x);
  assert.throws(()=>verifyDevClaimRuntime({envEntries:env,health:'healthy'}),/LIVE_DEV_CLAIM_FLAG_NOT_READY/);
 }
});
test('unhealthy DEV refused even with every flag set',()=>{
 assert.throws(()=>verifyDevClaimRuntime({envEntries:entries(),health:'starting'}),
  /DEV_NOT_HEALTHY/);
});
test('duplicate admission keys refused',()=>{
 assert.throws(()=>verifyDevClaimRuntime({envEntries:[...entries(),
  'AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED=false'],health:'healthy'}),
  /DUPLICATE_ADMISSION_KEY/);
});
test('worker cannot be enabled before bounded fourth claim',()=>{
 const env=entries().map(x=>x.startsWith('AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED=')?
  'AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED=true':x);
 assert.throws(()=>verifyDevClaimRuntime({envEntries:env,health:'healthy'}),
  /NATIVE_WORKER_PREMATURELY_ENABLED/);
});
test('arbitrary env values cannot spoof a required key',()=>{
 assert.throws(()=>verifyDevClaimRuntime({envEntries:['NODE_ENV=development'],health:'healthy'}),
  /LIVE_DEV_CLAIM_FLAG_NOT_READY/);
});
