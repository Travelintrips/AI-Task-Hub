import {createRequire} from 'node:module';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import assert from 'node:assert/strict';
import http from 'node:http';
import {SCOPE,sourceSigningBytes,receiverSigningBytes,verifyPersistedSourceForReceiver} from '/qa/artifacts/api-server/src/lib/uji10-task195-reconciliation.mjs';
const require=createRequire('/app/artifacts/api-server/package.json'),{Pool}=require('pg'),jwt=require('jsonwebtoken');
if(process.env.UJI10_HTTP_FIXTURE!=='true')throw Error('FIXTURE_ONLY');
const pool=new Pool({host:'uji10-ledger-pg',user:'uji10_fixture',database:'uji10_fixture',password:'local-fixture-only-195'});
const key1=generateKeyPairSync('ed25519'),key2=generateKeyPairSync('ed25519');
const pub=k=>k.publicKey.export({type:'spki',format:'pem'});const fp=k=>createHash('sha256').update(k.publicKey.export({type:'spki',format:'der'})).digest('hex');
const scope={...SCOPE,sessionId:'25cf327b-208e-4a0a-8f62-6d56897c749c',runId:'uji10-195-http-fixture',resultSha256:'b'.repeat(64),sourceLogSha256:'c'.repeat(64)};
const trust={...scope,enabled:true,sourcePublicKey:pub(key1),receiverPublicKey:pub(key2),sourceFingerprint:fp(key1),receiverFingerprint:fp(key2)};
const owner=jwt.sign({id:1,email:'owner@fixture.invalid',name:'fixture',role:'super_admin',companyId:'default',authSource:'supabase_google_identity',authSupabaseId:'fixture-owner-id',authVerifiedAt:Date.now()},'uji10-fixture-session-secret-not-production-195');
const signed=(p,bytes,key)=>({payload:p,signature:sign(null,bytes(p),key.privateKey).toString('base64url')});
const base='http://uji10-ledger-api:8080/api/ai-tasks/195/openclaw-reconciliation';
let cases=0;
async function call(path='',token=null,payload=undefined,status=200,host='dev-ai-task.cstlogistic.co.id'){
 const result=await new Promise((resolve,reject)=>{const r=http.request(base+path,{method:payload===undefined?'GET':'POST',headers:{Host:host,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},timeout:5000},res=>{let raw='';res.on('data',c=>raw+=c);res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(raw)})}catch(e){reject(e)}})});r.on('error',reject);r.on('timeout',()=>r.destroy(Error('TIMEOUT')));r.end(payload===undefined?undefined:JSON.stringify(payload));});
 const {body}=result;assert.equal(result.status,status,JSON.stringify({path,status:result.status,body}));cases++;return body;
}
const receiver='uji10-fixture-receiver-token-32-plus-chars',producer='uji10-fixture-producer-token-32-plus-chars';
try{
 await call('',null,undefined,404,'ai-task.cstlogistic.co.id');
 await call('/reserve',null,{},401);
 await call('/receiver-evidence',producer,undefined,401);
 await call('/source',null,{},503);
 await pool.query(`INSERT INTO ai_task_bridge.uji10_task195_trust(task_id,environment,company_id,enabled,session_id,run_id,result_sha256,source_log_sha256,source_public_key,receiver_public_key,source_fingerprint,receiver_fingerprint) VALUES(195,'CST-DEV','default',true,$1,$2,$3,$4,$5,$6,$7,$8)`,[scope.sessionId,scope.runId,scope.resultSha256,scope.sourceLogSha256,trust.sourcePublicKey,trust.receiverPublicKey,trust.sourceFingerprint,trust.receiverFingerprint]);
 const {ledger}=await call('/reserve',owner,{},200);
 const p={kind:'UJI10_OPENCLAW_AUTHENTICATED_HISTORY_V1',...scope,bindingId:ledger.bindingId,nonce:ledger.nonce,observedAt:new Date().toISOString(),requestCount:1,assistantResultCount:1,hasActiveRun:false,provenance:'AUTHENTICATED_GATEWAY_READBACK',signedAt:new Date().toISOString()};
 await call('/source',null,{payload:p,signature:''},409);
 const src=signed(p,sourceSigningBytes,key1);
 const result=await call('/source',null,src,202);assert.equal(result.reconciliation.finalAckVerified,false);
 await call('/receiver-evidence',producer,undefined,401);
 const ev=await call('/receiver-evidence',receiver,undefined,200),v=verifyPersistedSourceForReceiver({trust,...ev});
 const a={kind:'UJI10_INDEPENDENT_RECEIVER_READBACK_V1',...scope,bindingId:ledger.bindingId,nonce:ledger.nonce,sourceProofSha256:v.sourceProofSha256,resultReceiptId:v.resultReceiptId,verifiedAt:new Date().toISOString(),dispatched:false,verification:'PERSISTED_RESULT_AND_SOURCE_MATCH'};
 await call('/ack',receiver,signed(a,receiverSigningBytes,key1),409);
 const ack=signed(a,receiverSigningBytes,key2);
 await call('/ack',producer,ack,401);
 const out=await call('/ack',receiver,ack,200);assert.equal(out.reconciliation.finalAckVerified,true);
 await call('/ack',receiver,ack,409);
 const last=await call('',owner,undefined,200);assert.equal(last.reconciliation.ackReceiptId,out.reconciliation.ackReceiptId);
 assert.equal(last.reconciliation.finalAckVerified,true);
 console.log(JSON.stringify({httpCases:cases,isolatedAckVerified:true,liveFinalAckVerified:false,dispatched:false}));
}finally{await pool.end();}
