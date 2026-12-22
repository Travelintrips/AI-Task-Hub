import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGeneration3BridgeHandler} from './b00106-generation3-runtime.mjs';
function response(){return {code:0,body:null,headers:{},set(k,v){this.headers[k]=v;return this},status(n){this.code=n;return this},json(x){this.body=x;return this}}}
test('every G3 runtime endpoint fails closed before any fixture or untrusted input can execute',async()=>{
 for(const a of ['preflight','claim-initial','failure','claim-remedial','plan','result','complete','final-readback']){
  const res=response();await createGeneration3BridgeHandler(a)({method:'POST',query:{jobId:'other'},headers:{},body:{grantsExecution:true}},res);
  assert.equal(res.code,404);assert.equal(res.body.error,'B00106_G3_RUNTIME_DEFAULT_OFF');assert.equal(res.headers['Cache-Control'],'private, no-store');
 }
 assert.throws(()=>createGeneration3BridgeHandler('reserve'),/OPERATION_NOT_MOUNTED/);
 assert.throws(()=>createGeneration3BridgeHandler('generic-dispatch'),/OPERATION_NOT_MOUNTED/);
});
test('G3 route family separates producer and independent receiver and has no reservation route yet',()=>{
 const s=readFileSync(new URL('../routes/job-bridge.ts',import.meta.url),'utf8');
 assert.match(s,/const g3Base=successorBase\+"\/generation3"/);
 assert.match(s,/router\.get\(g3Base\+"\/preflight",requireBridge,createGeneration3BridgeHandler/);
 assert.match(s,/router\.post\(g3Base\+"\/"\+phase,requireBridge,createGeneration3BridgeHandler/);
 assert.match(s,/router\.post\(g3Base\+"\/complete",requireReceipt,createGeneration3BridgeHandler/);
 assert.match(s,/router\.get\(g3Base\+"\/final-readback",requireReceipt,createGeneration3BridgeHandler/);
 assert.doesNotMatch(s,/g3Base\+"\/reserve"/);
});
