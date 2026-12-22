import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {createSopReadQaRouter} from '../src/routes/sop-read-qa.ts';
const binding={jobId:'a1000000-0000-4000-8000-000000000001',commandId:'a1000000-0000-4000-8000-000000000002',eventId:'qa-role-registered'};
const env={APP_ENV:'development',NODE_ENV:'development',CST_SOP_READ_REGISTERED_QA:'1',
 AI_DEV_SAFE_WORKERS_ENABLED:'false',AI_DISPATCHER_ENABLED:'false',
 CST_SOP_READ_QA_JOB_ID:binding.jobId,CST_SOP_READ_QA_COMMAND_ID:binding.commandId,CST_SOP_READ_QA_EVENT_ID:binding.eventId,CST_SOP_READ_QA_TOKEN:'a'.repeat(96)};
async function run(overrides,options={}){
 let calls=0;const app=express();app.set('trust proxy',1);app.use(express.json());
 app.use('/api',createSopReadQaRouter({...env,...overrides},async(b)=>{calls++;assert.deepEqual(b,binding);if(options.error)throw Error('private-db-error');return options.output??{released:true,instruction:'QA_NOOP_READ_ONLY',eventId:binding.eventId}}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
 try{const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/bridge/sop-read/qa/release',{method:'POST',headers:{'content-type':'application/json','x-forwarded-proto':options.tls===false?'http':'https',authorization:'Bearer '+env.CST_SOP_READ_QA_TOKEN},body:JSON.stringify(binding)});return {status:res.status,body:await res.json(),calls}}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
}
test('registered route defaults off before authority call',async()=>{const r=await run({CST_SOP_READ_REGISTERED_QA:undefined});assert.equal(r.status,404);assert.equal(r.calls,0)});
test('registered route cannot activate in PROD',async()=>{const r=await run({APP_ENV:'production'});assert.equal(r.status,404);assert.equal(r.calls,0)});
test('registered route blocks when either global switch not OFF',async()=>{for(const key of ['AI_DEV_SAFE_WORKERS_ENABLED','AI_DISPATCHER_ENABLED']){const r=await run({[key]:'true'});assert.equal(r.status,404);assert.equal(r.calls,0)}});
test('registered route blocks plain ingress',async()=>{const r=await run({}, {tls:false});assert.equal(r.status,403);assert.equal(r.calls,0)});
test('registered route mounted under /api with exact bound event',async()=>{const r=await run({});assert.equal(r.status,200);assert.equal(r.calls,1);assert.equal(r.body.instruction,'QA_NOOP_READ_ONLY')});
test('registered route suppresses unexpected instruction',async()=>{const r=await run({}, {output:{released:true,instruction:'actual-work',eventId:binding.eventId}});assert.equal(r.status,503);assert.equal('instruction' in r.body,false)});
test('registered route suppresses database exception and does not retry',async()=>{const r=await run({}, {error:true});assert.equal(r.status,503);assert.equal(r.calls,1);assert.equal(JSON.stringify(r.body).includes('private-db-error'),false)});
